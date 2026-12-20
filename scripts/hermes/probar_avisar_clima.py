# -*- coding: utf-8 -*-
"""Pruebas de avisar_clima.py con red falsa: no llama a Hermes, no toca internet ni ~/.potreros.

    python -I scripts/hermes/probar_avisar_clima.py
"""
import copy
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import avisar_clima as av  # noqa: E402
import consultar_mcp as cm  # noqa: E402

FIXTURES = os.path.join(AQUI, "fixtures_clima")
NUM = {"Pedro": "59800000001", "Felipe": "59800000002"}   # numeros FALSOS de prueba
AHORA = datetime(2026, 12, 13, 21, 0, tzinfo=timezone.utc)


def _fixture(nombre):
    with open(os.path.join(FIXTURES, nombre), encoding="utf-8") as fh:
        return json.load(fh)


ALERTA = _fixture("resumen.json")["alertas"][0]     # Moderate, zona_comprende_campo, vigente
ID = ALERTA["identifier"]


PUNTOS = av.PUNTOS_CAMPO
# Poligonos REALES de las dos alertas del 19/12/2026 (21:14 y 23:00), "Tormentas fuertes", zona sudoeste.
# En el texto aparecia "Tacuarembo : Paso de los Toros": el motor las marco "departamental" para Maria Laura
# y salio un aviso que no correspondia.
POL_19_1214 = [[-35.072221, -56.891671], [-34.845579, -57.323114], [-34.490666, -58.004031], [-34.408256, -58.126868], [-33.889443, -58.096999], [-33.392661, -58.399827], [-33.132069, -58.342946], [-33.098137, -58.231023], [-33.078865, -58.175748], [-33.049229, -58.128713], [-32.970632, -58.112576], [-32.893118, -58.1088], [-32.742506, -58.11498], [-32.643788, -58.134941], [-32.450898, -57.153205], [-32.362782, -56.927985], [-32.348861, -56.760443], [-32.34422, -56.592902], [-33.985717, -56.219367], [-35.072221, -56.891671]]
POL_19_2300 = [[-33.044703, -58.127783], [-32.970632, -58.112576], [-32.898058, -58.109041], [-32.249187, -56.477362], [-32.638591, -56.301581], [-32.987151, -55.958258], [-33.481077, -55.944526], [-33.949423, -55.859381], [-34.469567, -56.037909], [-35.011239, -56.54328], [-34.785974, -57.103583], [-33.969926, -56.938788], [-33.044703, -58.127783]]


def cuadrado(punto, d=0.05):
    lat, lon = punto
    return [[lat - d, lon - d], [lat - d, lon + d], [lat + d, lon + d], [lat + d, lon - d], [lat - d, lon - d]]


def alerta(campo="la_vuelta", **cambios):
    """Alerta vigente con un poligono alrededor del punto del campo (el punto queda adentro)."""
    a = copy.deepcopy(ALERTA)
    a["poligonos"] = [cuadrado(PUNTOS[campo])]
    a.update(cambios)
    return a


class Escenario:
    def __init__(self):
        self.dir = tempfile.mkdtemp(prefix="avisar_clima_prueba_")
        self.estado = os.path.join(self.dir, "estado.json")
        self.personas = os.path.join(self.dir, "personas.json")
        self.log = os.path.join(self.dir, "log.txt")
        self.lock = os.path.join(self.dir, "clima.lock")
        personas = {"numeros": {NUM["Pedro"]: {"nombre": "Pedro", "rol": "dueno", "campo": "x"},
                                NUM["Felipe"]: {"nombre": "Felipe", "rol": "dueno", "campo": "x"}}}
        with open(self.personas, "w", encoding="utf-8") as fh:
            json.dump(personas, fh)
        self.respuestas = {"la_vuelta": (200, "[]"), "maria_laura": (200, "[]")}
        self.fallar = set()
        self.envios = []          # (nombre, texto): nunca se guarda el numero

    def limpiar(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def avisos(self, la_vuelta=None, maria_laura=None):
        if la_vuelta is not None:
            self.respuestas["la_vuelta"] = (200, json.dumps(la_vuelta))
        if maria_laura is not None:
            self.respuestas["maria_laura"] = (200, json.dumps(maria_laura))

    def obtener(self, est, recurso):
        st, cuerpo = self.respuestas[est]
        if st == "excepcion":
            raise OSError("sin red simulada")
        return st, cuerpo

    def enviar(self, numero, texto):
        nombre = next(n for n, v in NUM.items() if v == numero)
        self.envios.append((nombre, texto))
        if nombre in self.fallar:
            return False, "fallo simulado hacia %s" % numero   # el numero debe salir enmascarado en el log
        return True, ""

    def correr(self, nombres=("Pedro", "Felipe"), simular=False, con_lock=False, ahora=AHORA):
        return av.correr(simular=simular, estado_path=self.estado, personas_path=self.personas,
                         nombres=list(nombres), obtener=self.obtener, enviar=self.enviar,
                         ahora=ahora, log_path=self.log, lock_path=self.lock if con_lock else None)

    def leer_estado(self):
        if not os.path.exists(self.estado):
            return None
        with open(self.estado, encoding="utf-8") as fh:
            return json.load(fh)

    def escribir_estado(self, datos):
        with open(self.estado, "w", encoding="utf-8") as fh:
            json.dump(datos, fh)

    def texto_log(self):
        if not os.path.exists(self.log):
            return ""
        with open(self.log, encoding="utf-8") as fh:
            return fh.read()


def pruebas():
    res = []

    def chequear(nombre, ok):
        res.append((nombre, bool(ok)))

    # 1. aviso nuevo de zona: sale a Pedro y a Felipe
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    c = e.correr()
    chequear("1. aviso nuevo de zona sale a Pedro y a Felipe, exit 0",
             c == 0 and [n for n, _ in e.envios] == ["Pedro", "Felipe"])
    chequear("1b. el texto nombra el aviso y el campo, y ya no lleva el link del CAP",
             e.envios and "Tormentas fuertes" in e.envios[0][1] and "Campo: La Vuelta" in e.envios[0][1]
             and "Más info" not in e.envios[0][1])
    e.envios = []
    c = e.correr()
    chequear("2. segunda corrida no manda nada, exit 0", c == 0 and e.envios == [])
    e.limpiar()

    # 3. fuera y vencida: no se mandan
    e = Escenario()
    e.avisos(la_vuelta=[alerta(poligonos=[cuadrado((-33.0, -57.0))], identifier="id-lejos"),
                        alerta(identifier="id-vencida", estado="vencida")])
    c = e.correr()
    chequear("3. aviso 'fuera' o 'vencida' no se manda, exit 0", c == 0 and e.envios == [])
    e.limpiar()

    # 4. mismo identificador en los dos campos: un solo mensaje por persona que nombra los dos
    e = Escenario()
    e.avisos(la_vuelta=[alerta()], maria_laura=[alerta("maria_laura")])
    c = e.correr()
    pedro = [t for n, t in e.envios if n == "Pedro"]
    chequear("4a. mismo aviso en los dos campos: un mensaje por persona", c == 0 and len(pedro) == 1
             and len(e.envios) == 2)
    chequear("4b. ese mensaje nombra los dos campos",
             pedro and "Campo: La Vuelta" in pedro[0] and "Campo: María Laura" in pedro[0])
    e.limpiar()

    # 5. falla el envio solo a Felipe: Felipe se reintenta, Pedro no
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    e.fallar = {"Felipe"}
    c1 = e.correr()
    st1 = e.leer_estado()
    chequear("5a. si falla el envio a Felipe: exit 1 y Pedro lo recibio",
             c1 == 1 and [n for n, _ in e.envios] == ["Pedro", "Felipe"])
    chequear("5b. el estado guarda solo a Pedro como enviado",
             st1 is not None and st1["avisos"][ID]["enviados"] == ["Pedro"])
    e.envios = []
    e.fallar = set()
    c2 = e.correr()
    chequear("5c. la corrida siguiente manda solo a Felipe", c2 == 0 and [n for n, _ in e.envios] == ["Felipe"])
    e.limpiar()

    # 6. 401, 5xx o sin red: exit 1 y el estado queda igual
    for caso, resp in (("401", (401, "")), ("503", (503, "")), ("sin red", ("excepcion", None))):
        e = Escenario()
        e.respuestas["la_vuelta"] = resp
        e.escribir_estado({"avisos": {"vigente": {"expires": "2026-12-20T00:00:00Z", "enviados": ["Pedro"]}}})
        with open(e.estado, encoding="utf-8") as fh:
            antes = fh.read()
        c = e.correr()
        with open(e.estado, encoding="utf-8") as fh:
            despues = fh.read()
        chequear("6. %s: exit 1, no se manda nada y el estado no cambia" % caso,
                 c == 1 and e.envios == [] and antes == despues)
        e.limpiar()

    # 7. identificadores vencidos hace mas de 2 dias se olvidan
    e = Escenario()
    e.escribir_estado({"avisos": {
        "viejo": {"expires": "2026-12-10T12:00:00Z", "enviados": ["Pedro"]},
        "reciente": {"expires": "2026-12-12T12:00:00Z", "enviados": ["Pedro"]}}})
    c = e.correr()
    st = e.leer_estado()
    chequear("7. se olvidan los vencidos hace mas de 2 dias y se conservan los recientes",
             c == 0 and st is not None and "viejo" not in st["avisos"] and "reciente" in st["avisos"])
    e.limpiar()

    # 8. un nombre sin numero: exit 1 y el resto igual sale
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    c = e.correr(nombres=("Pedro", "Ana"))
    chequear("8. nombre sin numero: exit 1 y Pedro igual recibe", c == 1 and [n for n, _ in e.envios] == ["Pedro"])
    e.limpiar()

    # 8b. nombre repetido en la lista de personas: no se elige uno, exit 1 y el resto sale
    e = Escenario()
    with open(e.personas, "w", encoding="utf-8") as fh:
        json.dump({"numeros": {NUM["Pedro"]: {"nombre": "Pedro"}, NUM["Felipe"]: {"nombre": "Felipe"},
                               "59800000003": {"nombre": "felipe"}}}, fh)
    e.avisos(la_vuelta=[alerta()])
    c = e.correr()
    chequear("8b. nombre con dos numeros: exit 1, no adivina, Pedro recibe",
             c == 1 and [n for n, _ in e.envios] == ["Pedro"])
    e.limpiar()

    # 8c. sin archivo de personas: exit 1 y no se manda nada
    e = Escenario()
    e.personas = os.path.join(e.dir, "no-existe.json")
    e.avisos(la_vuelta=[alerta()])
    c = e.correr()
    chequear("8c. sin archivo de personas: exit 1, nada enviado", c == 1 and e.envios == [])
    e.limpiar()

    # 9. --simular: no manda ni guarda estado
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    c = e.correr(simular=True)
    chequear("9a. --simular: no manda nada, exit 0", c == 0 and e.envios == [])
    chequear("9b. --simular: no escribe el estado", e.leer_estado() is None)
    e.limpiar()

    # 9c. el log no lleva numeros ni digitos de telefono, aunque el envio falle con el numero en el detalle
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    e.fallar = {"Felipe"}
    e.correr()
    txt = e.texto_log()
    chequear("9c. el log no tiene numeros de telefono ni secuencias de 7 digitos",
             txt != "" and not re.search(r"\d{7,}", txt) and NUM["Felipe"] not in txt and NUM["Pedro"] not in txt)
    chequear("9d. el log anota el fallo de Felipe y que se reintenta", "Felipe" in txt and "reintent" in txt)
    e.limpiar()

    # 9e. forma {"alertas": [...]} tambien se acepta
    e = Escenario()
    e.respuestas["la_vuelta"] = (200, json.dumps({"alertas": [alerta()]}))
    c = e.correr()
    chequear("9e. la respuesta con forma {alertas: [...]} tambien se lee", c == 0 and len(e.envios) == 2)
    e.limpiar()

    # 10. color segun severidad
    chequear("10a. Moderate = amarillo", cm.color_de("Moderate") == "amarillo")
    chequear("10b. Severe = naranja", cm.color_de("Severe") == "naranja")
    chequear("10c. Extreme = rojo", cm.color_de("Extreme") == "rojo")
    chequear("10d. otra severidad = amarillo", cm.color_de("Minor") == "amarillo" and cm.color_de(None) == "amarillo")
    chequear("10e. el mensaje trae el nivel con el color", "Nivel: NARANJA" in av.componer(
        alerta(severity="Severe"), ["La Vuelta"]))

    # 11. horas en Uruguay (UTC-3)
    texto = av.componer(ALERTA, ["La Vuelta"])
    chequear("11a. horas en UTC-3: 20:05Z es 17:05 y 22:05Z es 19:05",
             "Desde 13/12 17:05 hasta 13/12 19:05" in texto)
    chequear("11b. hora_local convierte a UTC-3", cm.hora_local("2026-12-13T20:05:00Z") == "13/12 17:05")
    chequear("11c. el mensaje trae Nivel y Tipo, y ya no habla del departamento",
             "Nivel: AMARILLO" in texto and "Tipo: Tormentas fuertes" in texto and "departamento" not in texto)

    # ---- revision del coordinador ----
    # L1. lock reciente: otra corrida en curso; sale 0, no manda y no borra el lock ajeno
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    with open(e.lock, "w") as fh:
        fh.write("999")
    c = e.correr(con_lock=True)
    chequear("L1. lock reciente: exit 0, no manda, no borra el lock ajeno, lo dice en el log",
             c == 0 and e.envios == [] and os.path.exists(e.lock) and "otra corrida" in e.texto_log())
    e.limpiar()

    # L2. lock viejo (mas de 15 min): se reemplaza, la corrida sigue y al final se suelta
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    with open(e.lock, "w") as fh:
        fh.write("999")
    viejo = time.time() - 20 * 60
    os.utime(e.lock, (viejo, viejo))
    c = e.correr(con_lock=True)
    chequear("L2. lock viejo: se reemplaza, la corrida manda y al final el lock se borra",
             c == 0 and len(e.envios) == 2 and not os.path.exists(e.lock))
    e.limpiar()

    # L3. excepcion inesperada: main devuelve 1, suelta el lock y solo anota el nombre de la clase
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    logp = os.path.join(e.dir, "main.log")
    original = av.cargar_destinos

    def roto(*a, **k):
        raise RuntimeError("secreto-del-error")
    av.cargar_destinos = roto
    horario_original = av.en_horario
    av.en_horario = lambda ahora: True   # main usa el reloj real: que la prueba no dependa de la hora
    try:
        c = av.main(["--estado", e.estado], obtener=e.obtener, enviar=e.enviar, lock_path=e.lock, log_path=logp)
    finally:
        av.cargar_destinos = original
        av.en_horario = horario_original
    txt = open(logp, encoding="utf-8").read() if os.path.exists(logp) else ""
    chequear("L3. excepcion: exit 1, lock soltado, log con el nombre de la clase y sin el mensaje",
             c == 1 and not os.path.exists(e.lock) and "RuntimeError" in txt and "secreto-del-error" not in txt)
    e.limpiar()

    # L4. estado que no es un objeto: se empieza de cero, se anota y la corrida sigue
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    with open(e.estado, "w", encoding="utf-8") as fh:
        fh.write("[1, 2]")
    c = e.correr()
    chequear("L4. estado que no es objeto: exit 0, manda y lo anota",
             c == 0 and len(e.envios) == 2 and "no es valido" in e.texto_log())
    e.limpiar()

    # L5. personas que no es un objeto: exit 1, nada enviado
    e = Escenario()
    with open(e.personas, "w", encoding="utf-8") as fh:
        fh.write("[]")
    e.avisos(la_vuelta=[alerta()])
    c = e.correr()
    chequear("L5. personas que no es objeto: exit 1, nada enviado", c == 1 and e.envios == [])
    e.limpiar()

    # L6. el envio: stdin DEVNULL, usa HERMES_EXE, sin ventana, y el fallo solo dice el codigo
    capturado = {}

    class Resultado:
        returncode = 3
        stderr = "texto-de-stderr-5980"
        stdout = ""

    def falso_run(argv, **kw):
        capturado["argv"] = argv
        capturado["kw"] = kw
        return Resultado()

    viejo_run = subprocess.run
    viejo_exe = os.environ.get("HERMES_EXE")
    subprocess.run = falso_run
    os.environ["HERMES_EXE"] = "C:/prueba/hermes.exe"
    try:
        ok, det = av.enviar_hermes(NUM["Pedro"], "hola")
    finally:
        subprocess.run = viejo_run
        if viejo_exe is None:
            os.environ.pop("HERMES_EXE", None)
        else:
            os.environ["HERMES_EXE"] = viejo_exe
    chequear("L6a. el envio recibe stdin=DEVNULL", capturado.get("kw", {}).get("stdin") == subprocess.DEVNULL)
    chequear("L6b. usa el ejecutable de HERMES_EXE", capturado.get("argv", [""])[0] == "C:/prueba/hermes.exe")
    chequear("L6c. en Windows no abre ventana",
             sys.platform != "win32" or capturado.get("kw", {}).get("creationflags") == subprocess.CREATE_NO_WINDOW)
    chequear("L6d. un fallo solo deja el codigo, no el texto de stderr",
             not ok and "codigo 3" in det and "texto-de-stderr" not in det)

    # L7. resolucion de hermes: sin HERMES_EXE, usa lo que encuentre en el PATH
    viejo_which = av.shutil.which
    av.shutil.which = lambda nombre: "X:/camino/hermes.exe"
    os.environ.pop("HERMES_EXE", None)
    try:
        r_path = av.resolver_hermes()
    finally:
        av.shutil.which = viejo_which
    chequear("L7. sin HERMES_EXE, usa el hermes del PATH", r_path == "X:/camino/hermes.exe")

    # L8. el tmp del estado es unico por corrida (lleva el pid)
    chequear("L8. el nombre temporal del estado lleva el pid", str(os.getpid()) in av._nombre_tmp("a.json"))

    # L9. con una farm que responde, se poda aunque la otra falle
    e = Escenario()
    e.respuestas["la_vuelta"] = (401, "")
    e.escribir_estado({"avisos": {"viejo": {"expires": "2026-12-10T12:00:00Z", "enviados": ["Pedro"]}}})
    c = e.correr()
    st = e.leer_estado()
    chequear("L9. con una farm que responde, se poda aunque la otra falle",
             c == 1 and st is not None and "viejo" not in st["avisos"])
    e.limpiar()

    # L10. sin 'expires': se poda 3 dias despues de primer_envio; los nuevos se guardan con primer_envio
    e = Escenario()
    e.escribir_estado({"avisos": {
        "sinfin_viejo": {"enviados": ["Pedro"], "primer_envio": "2026-12-09T12:00:00+00:00"},
        "sinfin_nuevo": {"enviados": ["Pedro"], "primer_envio": "2026-12-11T12:00:00+00:00"}}})
    c = e.correr()
    st = e.leer_estado()
    chequear("L10a. sin 'expires': se poda tras 3 dias desde primer_envio",
             c == 0 and "sinfin_viejo" not in st["avisos"] and "sinfin_nuevo" in st["avisos"])
    e.limpiar()
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    e.correr()
    chequear("L10b. un aviso nuevo se guarda con primer_envio",
             "primer_envio" in e.leer_estado()["avisos"][ID])
    e.limpiar()

    # M. mensaje: sin link CAP, con la descripcion cortada a 300 caracteres y el aviso del poligono
    e = Escenario()
    e.avisos(la_vuelta=[alerta(description="d" * 400)])
    e.correr()
    t = e.envios[0][1]
    chequear("M1. la descripcion sale cortada a 300 caracteres", ("d" * 300) in t and ("d" * 301) not in t)
    chequear("M2. se conserva la advertencia del poligono regional", ALERTA["aviso"] in t)
    e.limpiar()

    # N. enmascarado de telefonos (con +, espacios, guiones y parentesis)
    m1 = av.enmascarar("tel +598 99 123 456 fin")
    m2 = av.enmascarar("x (099) 123-456 y")
    chequear("N1. un telefono con +, espacios y guiones no queda", "598" not in m1 and "123" not in m1)
    chequear("N2. un telefono con parentesis y guiones no queda", "099" not in m2 and "123" not in m2)
    chequear("N3. horas y cifras cortas no se tocan",
             av.enmascarar("13/12 17:05 y 1500 mm") == "13/12 17:05 y 1500 mm")
    # H. horario (pedido de Pedro, 13/12/2026): WhatsApp solo de 6 a 22 (hora de Uruguay, UTC-3).
    noche = datetime(2026, 12, 14, 2, 0, tzinfo=timezone.utc)      # 23:00 en Uruguay
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    c = e.correr(ahora=noche)
    chequear("H1. a las 23 no manda nada, exit 0 y no guarda estado",
             c == 0 and e.envios == [] and e.leer_estado() is None)
    chequear("H1b. el log dice que esta fuera de horario", "fuera de horario" in e.texto_log())
    c = e.correr(ahora=datetime(2026, 12, 14, 1, 0, tzinfo=timezone.utc))   # 22:00 en punto: ya no
    chequear("H2. a las 22:00 en punto tampoco manda", c == 0 and e.envios == [])
    c = e.correr(ahora=datetime(2026, 12, 14, 8, 59, tzinfo=timezone.utc))  # 5:59
    chequear("H3. a las 5:59 tampoco", c == 0 and e.envios == [])
    c = e.correr(ahora=datetime(2026, 12, 14, 9, 0, tzinfo=timezone.utc))   # 6:00: el aviso todavia vigente sale
    chequear("H4. a las 6:00 sale el aviso que sigue vigente, a los dos",
             c == 0 and [n for n, _ in e.envios] == ["Pedro", "Felipe"])
    e = Escenario()
    e.avisos(la_vuelta=[alerta()])
    c = e.correr(ahora=datetime(2026, 12, 14, 0, 59, tzinfo=timezone.utc))  # 21:59: todavia si
    chequear("H5. a las 21:59 todavia manda", c == 0 and len(e.envios) == 2)

    # P. punto en poligono (20/12/2026): solo avisa si el punto del campo esta ADENTRO del poligono
    e = Escenario()
    a1 = alerta(identifier="real-1214", estado="vigente", nivel_afectacion="departamental", poligonos=[POL_19_1214])
    a2 = alerta(identifier="real-2300", estado="vigente", nivel_afectacion="departamental", poligonos=[POL_19_2300])
    e.avisos(la_vuelta=[], maria_laura=[a1, a2])
    c = e.correr()
    chequear("P1. alertas reales del 19/12 (departamental, poligono lejos): no avisa a ningun campo, exit 0",
             c == 0 and e.envios == [] and e.leer_estado() in (None, {"avisos": {}}))
    e.limpiar()

    e = Escenario()
    e.avisos(la_vuelta=[a1, a2], maria_laura=[a1, a2])
    c = e.correr()
    chequear("P1b. lo mismo si el motor las devolviera para La Vuelta tambien", c == 0 and e.envios == [])
    e.limpiar()

    chequear("P2. el punto de La Vuelta esta adentro del poligono de la fixture (control positivo)",
             av.punto_en_poligono(PUNTOS["la_vuelta"], ALERTA["poligonos"][0]))
    chequear("P3. el punto de Maria Laura NO esta adentro del poligono del 19/12 21:14",
             not av.punto_en_poligono(PUNTOS["maria_laura"], POL_19_1214))
    triangulo = [[0.0, 0.0], [0.0, 10.0], [10.0, 0.0]]
    chequear("P4. ray casting: adentro y afuera de un triangulo",
             av.punto_en_poligono((2.0, 2.0), triangulo) and not av.punto_en_poligono((8.0, 8.0), triangulo))

    e = Escenario()
    e.avisos(la_vuelta=[alerta(poligonos=[])], maria_laura=[alerta("maria_laura", poligonos=None)])
    c = e.correr()
    chequear("P5. alerta sin poligonos: no avisa (el departamento no alcanza)", c == 0 and e.envios == [])
    e.limpiar()

    e = Escenario()
    e.avisos(la_vuelta=[alerta()], maria_laura=[alerta()])      # poligono de La Vuelta; Maria Laura queda afuera
    c = e.correr()
    pedro = [t for n, t in e.envios if n == "Pedro"]
    chequear("P6. el poligono cubre La Vuelta pero no Maria Laura: el mensaje nombra solo La Vuelta",
             c == 0 and len(pedro) == 1 and "Campo: La Vuelta" in pedro[0] and "Campo: Mar" not in pedro[0])
    e.limpiar()

    chequear("P7. el aviso trae Campo, Nivel y Tipo",
             all(x in av.componer(ALERTA, ["La Vuelta"]) for x in ("Campo: La Vuelta", "Nivel: AMARILLO", "Tipo: ")))
    chequear("P8. cada campo con alertas tiene su punto (Pone Chico queda afuera hasta tener coordenadas)",
             set(cm.CAMPOS_CLIMA) <= set(av.PUNTOS_CAMPO) and "pone_chico" not in av.PUNTOS_CAMPO)

    return res


def main():
    res = pruebas()
    fallos = sum(not ok for _, ok in res)
    for nombre, ok in res:
        print(("[ok] " if ok else "[FALLA] ") + nombre)
    print("\n%d/%d pruebas correctas" % (len(res) - fallos, len(res)))
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
