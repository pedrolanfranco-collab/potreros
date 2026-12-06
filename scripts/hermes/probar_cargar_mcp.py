# -*- coding: utf-8 -*-
"""Pruebas de cargar_mcp.py con la red FALSA y un contexto MCP FALSO (no toca internet ni Supabase).

    python scripts/hermes/probar_cargar_mcp.py      (o: python -I scripts/hermes/probar_cargar_mcp.py)

Corre SIN pydantic ni mcp (asi lo corre el CI). El punto 20 (servidor MCP real en memoria) solo corre si
`import mcp` funciona (venv de Hermes); si no, imprime SALTEADO y no cuenta como falla.
Ninguna prueba abre una conexion: CS.pedir y avisar_pedro estan reemplazados (y subprocess.run en la
prueba del aviso real).
"""
import asyncio
import contextlib
import datetime
import io
import json
import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import consultar_stock as CS  # noqa: E402
import cargar_evento as CE  # noqa: E402
import cargar_mcp as M  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8")  # la consola de Windows no es UTF-8 por defecto
except (AttributeError, ValueError):
    pass

fallas = []
total = 0
REAL_AVISAR = M.avisar_pedro  # guardado antes de reemplazarlo: el punto del aviso real lo usa


def chequear(nombre, cond, detalle=""):
    global total
    total += 1
    print(("  OK    " if cond else "  FALLA ") + nombre + ("" if cond else "  -> " + str(detalle)))
    if not cond:
        fallas.append(nombre)


# ---------------------------------------------------------------- red falsa
RED = []              # cada pedido: (metodo, ruta, establecimiento, cuerpo)
AVISOS = []           # textos que se le mandarian a Pedro
RESPUESTA_POST = {"status": 201, "cuerpo": ""}
STOCK = {
    "la_vuelta": [
        {"potrero": "CERRO", "clave": "Vacas||", "categoria": "Vacas", "dueno": "", "cantidad": 20, "ug": 20},
        {"potrero": "CERRO", "clave": "Terneros||", "categoria": "Terneros", "dueno": "", "cantidad": 10, "ug": 10},
    ],
    "maria_laura": [
        {"potrero": "Casco", "clave": "Vacas||Mili", "categoria": "Vacas", "dueno": "Mili", "cantidad": 20, "ug": 20},
        {"potrero": "Casco", "clave": "Terneros||Mili", "categoria": "Terneros", "dueno": "Mili",
         "cantidad": 10, "ug": 10},
    ],
}
ENTORES = [{"tipo": "entore",
            "detalle": {"id": "8f3c2a10-1111-4b6e-9a00-000000000001", "nombre": "Entore 2026",
                        "fechaInicio": "01/11/2026", "tareaFinId": "t1"},
            "creado_en": "2026-11-01T10:00:00+00:00"}]


def falsa(metodo, ruta, cuerpo=None, establecimiento=None, extra=None):
    RED.append((metodo, ruta, establecimiento, cuerpo))
    if metodo == "GET" and ruta.startswith("stock_potreros"):
        return 200, json.dumps(STOCK.get(establecimiento, []))
    if metodo == "GET" and ruta.startswith("eventos_sync"):
        return 200, json.dumps(ENTORES)
    if metodo == "POST" and ruta == "eventos_sync":
        return RESPUESTA_POST["status"], RESPUESTA_POST["cuerpo"]
    raise AssertionError("pedido no previsto en la prueba: %s %s" % (metodo, ruta))


def aviso_falso(texto):
    AVISOS.append(texto)
    return True


CS.pedir = falsa
M.avisar_pedro = aviso_falso
# Sin pydantic (CI) el esquema no se puede armar, y el contexto falso no lo lee: se reemplaza.
# Con pydantic (venv de Hermes) queda el esquema real, que usa el punto 20.
try:
    import pydantic  # noqa: F401
except ImportError:
    M.esquema_confirmacion = lambda: "esquema-de-prueba"


def limpiar():
    RED.clear()
    AVISOS.clear()
    RESPUESTA_POST.update(status=201, cuerpo="")


def posts():
    return [r for r in RED if r[0] == "POST"]


class CtxFalso:
    """Contexto MCP falso: elicit guarda el texto y contesta lo que se le pide."""

    def __init__(self, action="accept", respuesta="SI", sin_data=False, lanza=None):
        self.action, self.respuesta, self.sin_data, self.lanza = action, respuesta, sin_data, lanza
        self.mensajes = []

    async def elicit(self, message, schema):
        self.mensajes.append(message)
        if self.lanza is not None:
            raise self.lanza
        data = None if self.sin_data else types.SimpleNamespace(respuesta=self.respuesta)
        return types.SimpleNamespace(action=self.action, data=data)


HERR = M.construir("Felipe", ["la_vuelta", "maria_laura"])


def llamar(nombre, ctx, herramientas=None, **args):
    h = herramientas or HERR
    return json.loads(asyncio.run(h[nombre](ctx=ctx, **args)))


@contextlib.contextmanager
def con_env(**vars_):
    """Pone o quita variables de entorno y las restaura al salir."""
    viejas = {k: os.environ.get(k) for k in vars_}
    try:
        for k, v in vars_.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        yield
    finally:
        for k, v in viejas.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def config_sale(firma, campos):
    with con_env(HERMES_CARGA_FIRMA=firma, HERMES_CARGA_CAMPOS=campos):
        try:
            M._config()
        except SystemExit:
            return True
    return False


def main():
    fecha_manana = (CE.hoy_mvd() + datetime.timedelta(days=1)).strftime("%d/%m/%Y")

    print("== mover_animales ==")
    limpiar()
    ctx = CtxFalso()
    s = llamar("mover_animales", ctx, desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"], campo="La Vuelta")
    p = posts()
    ev = p[0][3] if len(p) == 1 else {}
    chequear("1. mover con SI: exactamente 1 POST", len(p) == 1, len(p))
    chequear("1. evento movimiento_multi firmado por Felipe",
             len(p) == 1 and ev.get("tipo") == "movimiento_multi" and ev.get("dispositivo") == "hermes-script"
             and ev["detalle"].get("usuario") == "Felipe" and ev["detalle"].get("v") == "hermes-mcp-1.0"
             and ev["detalle"]["items"][0]["cantidad"] == 5, ev)
    chequear("1. salida cargado true", s.get("cargado") is True, s)
    chequear("1. avisar_pedro 1 vez con 'Felipe cargó'",
             len(AVISOS) == 1 and "Felipe cargó" in AVISOS[0], AVISOS)

    msg = ctx.mensajes[0] if ctx.mensajes else ""
    chequear("2. mensaje: Felipe, campo, origen, destino y '20 → 15'",
             all(x in msg for x in ("Felipe", "La Vuelta", "CERRO", "CERRITO", "20 → 15")), msg)

    print("== respuestas que no son SI ==")
    limpiar()
    s = llamar("mover_animales", CtxFalso(respuesta="NO"), desde="CERRO", hacia="CERRITO",
               categorias=["Vacas:5"], campo="La Vuelta")
    chequear("3. respuesta NO: 0 POST, cargado false, sin aviso",
             len(posts()) == 0 and s.get("cargado") is False and not AVISOS, (s, AVISOS))

    limpiar()
    for accion in ("decline", "cancel"):
        llamar("mover_animales", CtxFalso(action=accion), desde="CERRO", hacia="CERRITO",
               categorias=["Vacas:5"], campo="La Vuelta")
    chequear("4. action decline y cancel: 0 POST", len(posts()) == 0, len(posts()))

    limpiar()
    s = llamar("mover_animales", CtxFalso(lanza=RuntimeError("corte")), desde="CERRO", hacia="CERRITO",
               categorias=["Vacas:5"], campo="La Vuelta")
    chequear("5. elicit lanza excepción: 0 POST, cargado false",
             len(posts()) == 0 and s.get("cargado") is False, s)

    limpiar()
    s = llamar("mover_animales", None, desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"], campo="La Vuelta")
    chequear("6. ctx None: 0 POST, cargado false", len(posts()) == 0 and s.get("cargado") is False, s)

    limpiar()
    llamar("mover_animales", CtxFalso(sin_data=True), desde="CERRO", hacia="CERRITO",
           categorias=["Vacas:5"], campo="La Vuelta")
    llamar("mover_animales", CtxFalso(respuesta="si"), desde="CERRO", hacia="CERRITO",
           categorias=["Vacas:5"], campo="La Vuelta")
    chequear("7. data None y respuesta 'si' minúscula: 0 POST", len(posts()) == 0, len(posts()))

    print("== errores que no llegan a preguntar ==")
    limpiar()
    ctx = CtxFalso()
    s = llamar("mover_animales", ctx, desde="CERRO", hacia="CERRITO", categorias=["Vacas:25"], campo="La Vuelta")
    chequear("8. stock insuficiente: sin elicit, 0 POST, error 'No se carga'",
             not ctx.mensajes and not posts() and "No se carga" in s.get("error", ""), s)

    limpiar()
    herr_lv = M.construir("Felipe", ["la_vuelta"])
    ctx = CtxFalso()
    s = llamar("mover_animales", ctx, herramientas=herr_lv, desde="CERRO", hacia="CERRITO",
               categorias=["Vacas:5"], campo="María Laura")
    chequear("9. campo no permitido: error, sin elicit, 0 POST",
             "error" in s and not ctx.mensajes and not posts(), (s, ctx.mensajes))

    limpiar()
    ctx = CtxFalso()
    s = llamar("mover_animales", ctx, desde="Casco", hacia="Rincon", categorias=["Vacas:5"], campo="María Laura")
    chequear("10a. María Laura sin dueño: error (obligatorio), sin elicit, 0 POST",
             "obligatorio" in s.get("error", "") and not ctx.mensajes and not posts(), s)

    limpiar()
    s = llamar("mover_animales", CtxFalso(), desde="Casco", hacia="Rincon", categorias=["Vacas:5"],
               campo="María Laura", dueno="Mili")
    p = posts()
    chequear("10b. María Laura con dueño Mili y SI: 1 POST en maria_laura",
             len(p) == 1 and p[0][2] == "maria_laura", [x[2] for x in p])

    limpiar()
    ctx = CtxFalso()
    s = llamar("mover_animales", ctx, desde="CERRO", hacia="CERRO", categorias=["Vacas:5"], campo="La Vuelta")
    chequear("11. mismo potrero de origen y destino: error, 0 POST",
             "mismo" in s.get("error", "") and not ctx.mensajes and not posts(), s)

    limpiar()
    ctx = CtxFalso()
    s = llamar("mover_animales", ctx, desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"], campo="La Vuelta",
               fecha=fecha_manana)
    chequear("12. fecha futura: error, 0 POST",
             "futura" in s.get("error", "") and not ctx.mensajes and not posts(), s)

    print("== nacimiento, muerte, entores ==")
    limpiar()
    s = llamar("nacimiento", CtxFalso(), potrero="CERRO", cantidad=3, campo="La Vuelta")
    p = posts()
    ev = p[0][3] if len(p) == 1 else {}
    chequear("13. nacimiento con SI: 1 POST, categoria Terneros, usuario Felipe",
             len(p) == 1 and ev.get("tipo") == "nacimiento" and ev["detalle"].get("categoria") == "Terneros"
             and ev["detalle"].get("usuario") == "Felipe", ev)

    limpiar()
    ctx = CtxFalso()
    s = llamar("muerte", ctx, potrero="CERRO", categoria="Terneros", cantidad=2, campo="La Vuelta")
    chequear("14a. muerte de Terneros sin grupo_ternero: error, 0 POST",
             "error" in s and not ctx.mensajes and not posts(), s)

    limpiar()
    s = llamar("muerte", CtxFalso(), potrero="CERRO", categoria="Terneros", cantidad=2, campo="La Vuelta",
               grupo_ternero="marcado")
    p = posts()
    ev = p[0][3] if len(p) == 1 else {}
    chequear("14b. muerte con grupo marcado y SI: 1 POST tipo muerte con grupoTernero",
             len(p) == 1 and ev.get("tipo") == "muerte" and ev["detalle"].get("grupoTernero") == "marcado", ev)

    limpiar()
    s = llamar("entore_vacas", CtxFalso(), via="IATF", cantidad=10, toro="Tolomeo", campo="La Vuelta")
    p = posts()
    ev = p[0][3] if len(p) == 1 else {}
    chequear("15a. entore IATF con toro, cantidad 10 y SI: 1 POST entore_ingreso",
             len(p) == 1 and ev.get("tipo") == "entore_ingreso" and ev["detalle"].get("usuario") == "Felipe"
             and ev["detalle"]["toro"]["nombre"] == "Tolomeo", ev)

    limpiar()
    ctx = CtxFalso()
    s = llamar("entore_vacas", ctx, via="IATF", cantidad=10, campo="La Vuelta")
    chequear("15b. IATF sin toro: error, 0 POST", "error" in s and not ctx.mensajes and not posts(), s)

    limpiar()
    ctx = CtxFalso()
    s = llamar("entore_vacas", ctx, via="IATF", cantidad=10, toro="Tolomeo", potrero="Marte", campo="La Vuelta")
    chequear("15c. potrero inexistente: error, 0 POST", "error" in s and not ctx.mensajes and not posts(), s)

    limpiar()
    s = llamar("entore_tacto", CtxFalso(), clase="diagnostico", prenadas=8, vacias=2, campo="La Vuelta")
    p = posts()
    ev = p[0][3] if len(p) == 1 else {}
    chequear("16a. tacto diagnostico con SI: 1 POST entore_tacto clase diagnostico_iatf",
             len(p) == 1 and ev.get("tipo") == "entore_tacto" and ev["detalle"].get("clase") == "diagnostico_iatf",
             ev)

    limpiar()
    ctx = CtxFalso()
    s = llamar("entore_tacto", ctx, clase="diagnostico", prenadas=0, vacias=0, campo="La Vuelta")
    chequear("16b. preñadas y vacías en 0: error, 0 POST", "error" in s and not ctx.mensajes and not posts(), s)

    print("== respuestas de la base ==")
    limpiar()
    RESPUESTA_POST.update(status=0, cuerpo="")
    s = llamar("mover_animales", CtxFalso(), desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"],
               campo="La Vuelta")
    chequear("17a. sin respuesta (0): cargado null y 'NO SE SABE', y se avisa a Pedro que no se sabe",
             s.get("cargado") is None and "NO SE SABE" in s.get("mensaje", "") and len(AVISOS) == 1
             and "NO SE SABE" in AVISOS[0], s)

    limpiar()
    RESPUESTA_POST.update(status=400, cuerpo='{"code":"22P02"}')
    s = llamar("mover_animales", CtxFalso(), desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"],
               campo="La Vuelta")
    chequear("17b. 400 (22P02): cargado false, sin aviso", s.get("cargado") is False and not AVISOS, s)

    limpiar()
    RESPUESTA_POST.update(status=409, cuerpo="")
    s = llamar("mover_animales", CtxFalso(), desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"],
               campo="La Vuelta")
    chequear("17c. 409: cargado true", s.get("cargado") is True, s)
    limpiar()

    def aviso_que_explota(texto):
        raise ValueError("falla rara del aviso")
    M.avisar_pedro = aviso_que_explota
    try:
        s = llamar("mover_animales", CtxFalso(), desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"],
                   campo="La Vuelta")
    finally:
        M.avisar_pedro = aviso_falso
    chequear("17d. el aviso a Pedro falla raro: la carga igual dice cargado true (no 'no se escribió')",
             s.get("cargado") is True and "error" not in s and len(posts()) == 1, s)
    limpiar()

    print("== configuración por entorno ==")
    chequear("18a. FIRMA vacía: SystemExit", config_sale("", "la_vuelta"))
    chequear("18b. FIRMA 'Hermes': SystemExit", config_sale("Hermes", "la_vuelta"))
    chequear("18c. FIRMA con caracteres raros ('Fe;lipe'): SystemExit", config_sale("Fe;lipe", "la_vuelta"))
    chequear("18d. CAMPOS vacío: SystemExit", config_sale("Felipe", ""))
    chequear("18e. CAMPOS con uno desconocido: SystemExit", config_sale("Felipe", "narnia"))
    with con_env(HERMES_CARGA_FIRMA="Felipe", HERMES_CARGA_CAMPOS="la_vuelta,maria_laura"):
        bueno = M._config()
    chequear("18f. valores buenos: ('Felipe', ['la_vuelta','maria_laura'])",
             bueno == ("Felipe", ["la_vuelta", "maria_laura"]), bueno)

    print("== aviso real a Pedro (hermes send) ==")
    llamados = []

    def run_falso(args, **kwargs):
        llamados.append((args, kwargs))
        return types.SimpleNamespace(returncode=0)

    run_original = M.subprocess.run
    M.subprocess.run = run_falso
    try:
        with con_env(HERMES_CARGA_AVISAR=None, HERMES_CARGA_HERMES_HOME=None):
            r_vacio = REAL_AVISAR("hola")
        chequear("aviso sin HERMES_CARGA_AVISAR: False y no corre nada", r_vacio is False and not llamados, llamados)

        with con_env(HERMES_CARGA_AVISAR="whatsapp:PRUEBA", HERMES_CARGA_HERMES_HOME="RAIZ_PRUEBA"):
            r_ok = REAL_AVISAR("Felipe cargó algo")
        args, kwargs = llamados[0] if llamados else ([], {})
        chequear("aviso con destino: arma hermes send --to ... --quiet texto y HERMES_HOME",
                 r_ok is True and args == ["hermes", "send", "--to", "whatsapp:PRUEBA", "--quiet",
                                           "Felipe cargó algo"]
                 and kwargs.get("env", {}).get("HERMES_HOME") == "RAIZ_PRUEBA", (args, kwargs.get("env", {}).get("HERMES_HOME")))
    finally:
        M.subprocess.run = run_original

    print("== stdout limpio (es el canal MCP) ==")
    limpiar()
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        llamar("mover_animales", CtxFalso(), desde="CERRO", hacia="CERRITO", categorias=["Vacas:5"],
               campo="La Vuelta")
        llamar("mover_animales", CtxFalso(), desde="CERRO", hacia="CERRO", categorias=["Vacas:5"],
               campo="La Vuelta")
    chequear("19. nada escrito en stdout (con SI y con error)", buf.getvalue() == "", buf.getvalue()[:200])
    limpiar()

    print("== punto 20: servidor MCP real en memoria ==")
    punto_20()


def punto_20():
    try:
        import mcp  # noqa: F401
        from mcp.client import Client
        from mcp.server.mcpserver import MCPServer, Context
        import mcp_types as T
    except ImportError:
        print("SALTEADO: sin mcp (prueba de punta a punta)")
        return

    respuesta = {"r": "SI"}

    async def cb(context, params):
        return T.ElicitResult(action="accept", content={"respuesta": respuesta["r"]})

    def servidor():
        srv = MCPServer("carga-prueba")
        for nombre, fn in M.construir("Felipe", ["la_vuelta", "maria_laura"], Context).items():
            srv.tool(name=nombre)(fn)
        return srv

    async def llamar_real(modo, args):
        async with Client(servidor(), elicitation_callback=cb, mode=modo) as cli:
            return await cli.call_tool("mover_animales", args)

    args = {"desde": "CERRO", "hacia": "CERRITO", "categorias": ["Vacas:5"], "campo": "La Vuelta"}

    limpiar()
    respuesta["r"] = "SI"
    asyncio.run(llamar_real("legacy", args))
    chequear("20a. servidor real, legacy, SI: 1 POST", len(posts()) == 1, len(posts()))

    limpiar()
    respuesta["r"] = "NO"
    asyncio.run(llamar_real("legacy", args))
    chequear("20b. servidor real, legacy, NO: 0 POST", len(posts()) == 0, len(posts()))

    limpiar()
    respuesta["r"] = "SI"
    asyncio.run(llamar_real("auto", args))
    chequear("20c. servidor real, mode auto, SI: 0 POST (falla cerrado)", len(posts()) == 0, len(posts()))

    async def esquema():
        async with Client(servidor(), elicitation_callback=cb, mode="legacy") as cli:
            return (await cli.list_tools()).tools

    herramientas = asyncio.run(esquema())
    sin_ctx = all("ctx" not in json.dumps(t.input_schema) for t in herramientas)
    chequear("20d. ctx no aparece en el esquema de ninguna herramienta", sin_ctx and len(herramientas) == 5,
             len(herramientas))
    limpiar()


if __name__ == "__main__":
    main()
    print("")
    if fallas:
        print("FALLARON %d de %d: %s" % (len(fallas), total, " | ".join(fallas)))
        sys.exit(1)
    print("Todo OK (%d chequeos)." % total)
    sys.exit(0)
