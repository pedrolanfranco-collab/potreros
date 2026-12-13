# -*- coding: utf-8 -*-
"""Pruebas de consultar_mcp.py con la red falsa: no toca Supabase ni imprime claves."""
import json
import os
import subprocess
import sys
import tempfile
from urllib import error as urllib_error
from urllib import request as urllib_request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import consultar_stock as cs  # noqa: E402
import consultar_mcp as mcp  # noqa: E402

pedidos = []
CLAVE_FALSA = "CLAVE-FALSA-NO-REAL-4242"        # clave de campo de prueba: nunca debe salir en la respuesta
RESUMEN_CLIMA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures_clima", "resumen.json")


def pruebas_clima():
    """Herramienta clima con el resumen real guardado como fixture y urlopen falso (sin red).
    Restaura el entorno y urlopen al terminar."""
    with open(RESUMEN_CLIMA, encoding="utf-8") as fh:
        resumen_txt = fh.read()
    llamadas = []
    respuesta = {"v": None}          # ("ok", texto) | ("http", codigo) | ("red", None)
    salidas = []

    class Resp:
        status = 200

        def __init__(self, texto):
            self._t = texto

        def read(self):
            return self._t.encode("utf-8")

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen_falso(req, timeout=None):
        llamadas.append(req)
        tipo, valor = respuesta["v"]
        if tipo == "http":
            raise urllib_error.HTTPError(req.full_url, valor, "falso", {}, None)
        if tipo == "red":
            raise urllib_error.URLError("sin red simulada")
        return Resp(valor)

    res = []

    def chequear(nombre, ok):
        res.append((nombre, bool(ok)))

    def llamar(herr, **kw):
        s = herr(**kw)
        salidas.append(s)
        return json.loads(s)

    env_viejo = {k: os.environ.get(k) for k in ("CLAVE_CAMPO_LA_VUELTA", "CLAVE_CAMPO_MARIA_LAURA", "POTREROS_ENV")}
    url_vieja = urllib_request.urlopen
    try:
        os.environ["CLAVE_CAMPO_LA_VUELTA"] = CLAVE_FALSA
        os.environ["CLAVE_CAMPO_MARIA_LAURA"] = "OTRA-FALSA-7777"
        os.environ["POTREROS_ENV"] = os.path.join(tempfile.gettempdir(), "no-existe-clima-prueba.env")
        urllib_request.urlopen = urlopen_falso

        basico = mcp.construir("basico", ["maria_laura"])
        completo = mcp.construir("completo", ["la_vuelta", "maria_laura"])

        chequear("clima: esta en el perfil basico y en el completo",
                 "clima" in basico and "clima" in completo)
        chequear("basico tiene 5 herramientas y completo 6", len(basico) == 5 and len(completo) == 6)

        respuesta["v"] = ("ok", resumen_txt)
        c = llamar(completo["clima"])                 # sin campo: La Vuelta por defecto
        chequear("clima: campo por defecto La Vuelta", c.get("campo") == "La Vuelta")
        chequear("clima: trae campo, datos_al, avisos, pronostico, inia y fuentes",
                 all(k in c for k in ("campo", "datos_al", "avisos_vigentes", "pronostico", "inia", "fuentes")))
        av = c.get("avisos_vigentes", [])
        chequear("clima: el aviso vigente sale con color, desde, hasta y alcance",
                 len(av) == 1 and av[0].get("color") == "amarillo" and av[0].get("desde") == "13/12 17:05"
                 and av[0].get("hasta") == "13/12 19:05" and av[0].get("evento") == "Tormentas fuertes"
                 and av[0].get("alcance") == "la zona del aviso cubre el campo")
        chequear("clima: lluvia de 24, 48 y 72 h", c["pronostico"]["lluvia"]["24h"]["mm"] == 37
                 and "48h" in c["pronostico"]["lluvia"] and "72h" in c["pronostico"]["lluvia"])
        chequear("clima: INIA con su nota (no es el campo) y lluvia de 30 dias",
                 c["inia"]["nota"] == "Medido en la estación de INIA, no en el campo."
                 and c["inia"]["lluvia_30d"] == 78.5)
        chequear("clima: fuentes exactas",
                 c["fuentes"] == "Pronóstico: Yr (MET Norway). Avisos: INUMET. Medido: INIA GRAS.")
        dias = mcp.resumir_clima(json.loads(resumen_txt), "la_vuelta", hoy="2026-12-13")["pronostico"]["dias"]
        chequear("clima: pronostico por dia con min, max y lluvia",
                 len(dias) == 10 and {"fecha", "temp_min", "temp_max", "lluvia_mm"} <= set(dias[0]))
        ultimo = {k.lower(): v for k, v in llamadas[-1].headers.items()}
        chequear("clima: va a la ruta de La Vuelta con la clave del campo en x-clave-clima",
                 llamadas[-1].full_url.endswith("/clima/v1/la-vuelta/resumen")
                 and ultimo.get("x-clave-clima") == CLAVE_FALSA)

        # alertas que no alcanzan el campo o estan vencidas no salen
        extra = json.loads(resumen_txt)
        extra["alertas"].append(dict(extra["alertas"][0], nivel_afectacion="fuera", identifier="x1"))
        extra["alertas"].append(dict(extra["alertas"][0], estado="vencida", identifier="x2"))
        respuesta["v"] = ("ok", json.dumps(extra))
        chequear("clima: 'fuera' y 'vencida' no aparecen en avisos_vigentes",
                 len(llamar(completo["clima"])["avisos_vigentes"]) == 1)

        # campo restringido
        n = len(llamadas)
        neg = llamar(basico["clima"], campo="La Vuelta")
        chequear("clima: sin acceso a La Vuelta da error y no sale a la red",
                 "No tenes acceso" in neg.get("error", "") and len(llamadas) == n)
        respuesta["v"] = ("ok", resumen_txt)
        chequear("clima: el campo permitido funciona", llamar(basico["clima"]).get("campo") == "María Laura")
        pc = mcp.construir("completo", ["pone_chico", "la_vuelta"])
        chequear("clima: Pone Chico no tiene clima", "error" in llamar(pc["clima"], campo="Pone Chico"))

        # errores: claros, sin traceback y sin la clave
        for nombre, r in (("401", ("http", 401)), ("503", ("http", 503)), ("sin red", ("red", None))):
            respuesta["v"] = r
            e = llamar(basico["clima"])
            chequear("clima: error %s es claro, sin traceback ni clave" % nombre,
                     "error" in e and "Traceback" not in json.dumps(e) and CLAVE_FALSA not in json.dumps(e))

        respuesta["v"] = ("http", 403)
        e403 = llamar(basico["clima"])
        chequear("clima: 403 dice que el servicio rechazo el pedido (no habla de la clave)",
                 e403.get("error") == "El servicio de clima rechazó el pedido (403)."
                 and CLAVE_FALSA not in json.dumps(e403))

        # sin clave configurada: error claro y ni siquiera sale a la red
        del os.environ["CLAVE_CAMPO_MARIA_LAURA"]
        n = len(llamadas)
        sin = llamar(basico["clima"])
        chequear("clima: sin clave del campo da error y no sale a la red",
                 "error" in sin and len(llamadas) == n)
        chequear("clima: ninguna salida contiene la clave de prueba",
                 all(CLAVE_FALSA not in s for s in salidas))
    finally:
        urllib_request.urlopen = url_vieja
        for k, v in env_viejo.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
    return res

FILAS = {
    "stock_potreros": [
        {"potrero": "Casco", "clave": "Vacas||Mili", "categoria": "Vacas", "dueno": "Mili", "cantidad": 10, "ug": 10},
        {"potrero": "Casco", "clave": "Vacas||Perico", "categoria": "Vacas", "dueno": "Perico", "cantidad": 5, "ug": 5},
    ],
    "sanidad_ultimos": [{"fecha_txt": "01/10/2026", "categoria": "Vacas", "potrero": "Casco", "cantidad": 15,
                         "productos": "Ivermectina", "dosis": "1 cc", "costo_animal": 3.5}],
    "sanidad_proximos": [{"categoria": "Vacas", "sanidad": "Aftosa", "animales": 15, "dias": 10}],
    "animales_caravana": [{"id8": "123", "categoria": "Vacas", "estado_carencia": "En carencia",
                           "propietario": "Mili", "ultimo_peso": 400, "en_snig": True, "ultima_lectura": "2026-10-13"},
                          # 9/11/2026 (revisión): en el SNIG y el bastón nunca la leyó: sin datos, no es "sin carencia"
                          {"id8": "999", "categoria": None, "estado_carencia": None, "en_snig": True,
                           "ultima_lectura": None},
                          # sin SNIG y sin lectura: no es solo-SNIG, no lleva aviso
                          {"id8": "555", "categoria": "Vacas", "estado_carencia": None, "en_snig": None,
                           "ultima_lectura": None}],
    "eventos_sync": [{"tipo": "venta", "potrero": "Casco", "detalle": {"fin": 1000}}],
}


def falsa(metodo, ruta, cuerpo=None, establecimiento=None, extra=None):
    pedidos.append((metodo, ruta, establecimiento))
    tabla = ruta.split("?")[0]
    filas = [dict(f) for f in FILAS[tabla]]
    cols = dict(parse_qs(ruta)).get("select", "")
    if tabla != "stock_potreros" and cols:  # como PostgREST: solo las columnas pedidas
        pedidas = cols.split(",")
        filas = [{k: v for k, v in f.items() if k in pedidas} for f in filas]
    return 200, json.dumps(filas)


def parse_qs(ruta):
    from urllib import parse
    return parse.parse_qsl(ruta.split("?", 1)[1]) if "?" in ruta else []


def j(texto):
    return json.loads(texto)


def main():
    cs.pedir = falsa
    pruebas = []

    basico = mcp.construir("basico", ["maria_laura"])
    completo = mcp.construir("completo", ["la_vuelta", "maria_laura"])

    pruebas += [
        ("basico no tiene la herramienta de eventos", "eventos" not in basico),
        ("completo si la tiene", "eventos" in completo),
        ("ninguna herramienta escribe: solo hay lecturas",
         set(basico) == {"stock", "sanidad_realizada", "sanidad_proxima", "animales", "clima"}),
    ]
    pruebas += pruebas_clima()

    # stock: el basico suma por categoria y no muestra propietarios
    s = j(basico["stock"]())
    texto = json.dumps(s)
    pruebas += [
        ("basico: stock sin propietarios", "Mili" not in texto and "Perico" not in texto and "dueno" not in texto),
        ("basico: suma las categorias de los duenos", s["potreros"][0]["filas"][0]["cantidad"] == 15),
        ("basico: total de animales", s["total_animales"] == 15),
    ]
    c = j(completo["stock"](campo="maria laura"))
    pruebas.append(("completo: ve los propietarios", "Mili" in json.dumps(c) and "Perico" in json.dumps(c)))

    # sanidad: el basico no ve costos
    pruebas += [
        ("basico: sanidad sin costos", "costo_animal" not in basico["sanidad_realizada"]()),
        ("completo: sanidad con costos", "costo_animal" in completo["sanidad_realizada"]()),
        ("basico: proximos funciona", j(basico["sanidad_proxima"]())["cantidad"] == 1),
    ]

    # animales: el basico no ve propietario ni pesos
    a = basico["animales"](caravana="123")
    pruebas += [
        ("basico: animales sin propietario ni peso", "propietario" not in a and "ultimo_peso" not in a),
        ("basico: si ve la carencia", "En carencia" in a),
        ("completo: animales con propietario y peso",
         "propietario" in completo["animales"](caravana="123") and "ultimo_peso" in completo["animales"](caravana="123")),
    ]
    pruebas.append(("completo: eventos devuelve el historial", j(completo["eventos"]())["cantidad"] == 1))

    # 9/11/2026 (revisión): filas solo-SNIG (en_snig true, sin ultima_lectura) con aviso y sin "sin carencia"
    todos = j(basico["animales"]())["animales"]
    por_id = {x.get("id8"): x for x in todos}
    solo, leida, sin_snig = por_id.get("999", {}), por_id.get("123", {}), por_id.get("555", {})
    pruebas += [
        ("solo-SNIG: sale con el aviso de no asumir apto", solo.get("aviso") == mcp.AVISO_SOLO_SNIG),
        ("solo-SNIG: la carencia queda vacia (no se lee como sin carencia)", solo.get("estado_carencia") is None),
        ("animal leido por el baston: sin aviso", "aviso" not in leida and leida.get("ultima_lectura") == "2026-10-13"),
        ("sin SNIG y sin lectura: sin aviso", "aviso" not in sin_snig),
        ("el pedido de animales trae en_snig y ultima_lectura",
         any("animales_caravana" in p[1] and "en_snig" in p[1] and "ultima_lectura" in p[1] for p in pedidos)),
    ]

    # acceso por campo
    antes = len(pedidos)
    negado = basico["stock"](campo="La Vuelta")
    pruebas += [
        ("sin pedir campo usa el unico que tiene", j(basico["stock"]())["campo"] == "María Laura"),
        ("basico de Maria Laura NO ve La Vuelta", "No tenes acceso" in negado),
        ("el pedido a La Vuelta ni sale a la red", len(pedidos) == antes + 1 and pedidos[-1][2] == "maria_laura"),
        ("completo de los dos campos usa La Vuelta por defecto", j(completo["stock"]())["campo"] == "La Vuelta"),
    ]

    # nombres malos: error claro, nunca "0"
    pruebas += [
        ("categoria desconocida da error", "No existe la categoria" in basico["stock"](categoria="dinosaurios")),
        ("potrero desconocido da error", "No existe el potrero" in basico["stock"](potrero="Marte")),
        ("caravana con caracteres raros se rechaza", "no es valido" in basico["animales"](caravana="1),(or=")),
        ("campo desconocido da error", "No conozco el campo" in completo["stock"](campo="Narnia")),
    ]

    # solo lecturas
    pruebas.append(("todos los pedidos fueron GET", all(p[0] == "GET" for p in pedidos)))

    # falla cerrado sin configuracion
    env = {k: v for k, v in os.environ.items() if not k.startswith("HERMES_CONSULTA_")}
    r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "consultar_mcp.py")],
                       env=env, capture_output=True, timeout=30)
    pruebas.append(("sin variables el servidor no arranca", r.returncode != 0))
    env.update(HERMES_CONSULTA_PERFIL="completo", HERMES_CONSULTA_CAMPOS="narnia")
    r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "consultar_mcp.py")],
                       env=env, capture_output=True, timeout=30)
    pruebas.append(("con un campo desconocido no arranca", r.returncode != 0))

    fallos = sum(not ok for _, ok in pruebas)
    for etiqueta, ok in pruebas:
        print(("✓ " if ok else "✗ ") + etiqueta)
    print("\n%d/%d pruebas correctas" % (len(pruebas) - fallos, len(pruebas)))
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
