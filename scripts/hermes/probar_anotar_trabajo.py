# -*- coding: utf-8 -*-
"""Pruebas de anotar_trabajo.py con una red FALSA (no toca internet ni Supabase).

    python scripts/hermes/probar_anotar_trabajo.py      (o: python -I scripts/hermes/probar_anotar_trabajo.py)

Verifica:
  - simular (sin --aplicar) no hace ningun POST;
  - --aplicar sin SI no escribe; con SI hay exactamente 1 POST con la forma que pide la app
    (event_id UUID, detalle.v, detalle.usuario, fecha dd/mm/aaaa, dispositivo, Prefer return=minimal);
  - --tipo evento arma un `evento_manejo` con el trabajo en detalle.tipo (potrero, categoria, cantidad, obs);
  - --tipo destete arma un `evento_manejo` "Destete";
  - --tipo tarea arma un `tarea_creada` con fecha prevista FUTURA (los hitos de un protocolo);
  - falta --trabajo, tipo de tarea que no existe en el tema, punto inexistente y fecha futura en un hecho
    abortan SIN POST;
  - --tipo limpieza busca el punto por nombre y arma `limpieza_punto`.
Ninguna prueba abre una conexion: urllib.request.urlopen esta reemplazado por una guardia que falla.
"""
import builtins
import contextlib
import datetime
import io
import json
import os
import sys
import urllib.request
import uuid
from urllib import parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cargar_evento as CE  # noqa: E402
import anotar_trabajo as AT  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8")  # la consola de Windows no es UTF-8 por defecto
except (AttributeError, ValueError):
    pass
fallas = []


def chequear(nombre, cond, detalle=""):
    print(("  OK  " if cond else "  MAL ") + nombre + ("" if cond else "  -> " + str(detalle)))
    if not cond:
        fallas.append(nombre)


def _red_prohibida(*a, **k):
    raise AssertionError("una prueba intento abrir una conexion real")


urllib.request.urlopen = _red_prohibida  # guardia: ninguna prueba sale a la red

PUNTOS = [
    {"tipo": "punto_creado", "detalle": {"id": "p1", "nombre": "Bebedero 1", "subtipo": "bebedero"}},
    {"tipo": "punto_creado", "detalle": {"id": "p2", "nombre": "Tanque del Cerro", "subtipo": "tanque"}},
    {"tipo": "punto_renombrado", "detalle": {"id": "p1", "nombre": "Bebedero del monte"}},
]


class FakeSupa:
    """Un PostgREST falso: responde los GET de puntos y el POST de eventos_sync."""

    def __init__(self, post=(201, ""), entores=None):
        self.post = post
        self.entores = entores or []   # filas que devuelve la lectura de entores (tipo=in.(entore...))
        self.llamadas = []

    def posts(self):
        return [c for c in self.llamadas if c["metodo"] == "POST"]

    def __call__(self, metodo, ruta, cuerpo=None, establecimiento=None, extra=None):
        self.llamadas.append({"metodo": metodo, "ruta": ruta, "cuerpo": cuerpo,
                              "extra": dict(extra or {}), "est": establecimiento})
        if metodo == "POST":
            return self.post
        tabla, _, _q = ruta.partition("?")
        if tabla == "eventos_sync" and "tipo=in." in ruta and "entore" in parse.unquote(ruta):
            return 200, json.dumps(self.entores)
        if tabla == "eventos_sync":
            return 200, json.dumps(PUNTOS)
        return 404, "{}"


def correr(argv, fake, entrada=None):
    """Corre main() con la red falsa. `entrada` es lo que se escribe en el SI (None = no se pregunta)."""
    viejo = CE.pedir
    viejo_input = builtins.input
    CE.pedir = fake
    if entrada is not None:
        builtins.input = lambda prompt="": entrada
    else:
        def no_debe_preguntar(prompt=""):
            raise AssertionError("pidió el SI sin hacer falta")
        builtins.input = no_debe_preguntar
    out, err = io.StringIO(), io.StringIO()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            codigo = AT.main(argv)
    finally:
        CE.pedir = viejo
        builtins.input = viejo_input
    return codigo, out.getvalue(), err.getvalue()


IATF = ["--tipo", "evento", "--trabajo", "IATF - dia 0: colocacion del implante",
        "--potrero", "11", "--categoria", "Vacas", "--cantidad", "98", "--fecha", "21/11/2026",
        "--obs", "RIC-BE 2 ml + implante"]


print("== un trabajo cualquiera (la IATF del dia 0) ==")
fake = FakeSupa()
cod, out, err = correr(IATF, fake)
chequear("simula sin escribir", cod == 0 and not fake.posts(), cod)
chequear("avisa que no escribio", "Nada se escribió" in out, out)
chequear("muestra el evento_manejo", "evento_manejo" in out, out)

fake = FakeSupa()
cod, out, err = correr(IATF + ["--aplicar"], fake, entrada="no")
chequear("--aplicar sin SI: no escribe", cod == 1 and not fake.posts(), (cod, out, err))

fake = FakeSupa()
cod, out, err = correr(IATF + ["--aplicar", "--si"], fake)
posts = fake.posts()
chequear("--aplicar --si: 1 POST", cod == 0 and len(posts) == 1, (cod, len(posts), err))
if posts:
    c = posts[0]["cuerpo"]
    chequear("tipo evento_manejo", c["tipo"] == "evento_manejo", c["tipo"])
    chequear("el trabajo va en detalle.tipo", c["detalle"]["tipo"].startswith("IATF"), c["detalle"].get("tipo"))
    chequear("potrero en la columna y en el detalle", c["potrero"] == "11" and c["detalle"]["potrero"] == "11")
    chequear("categoria y cantidad", c["detalle"]["categoria"] == "Vacas" and c["detalle"]["cantidad"] == 98)
    chequear("obs", c["detalle"]["obs"] == "RIC-BE 2 ml + implante")
    chequear("fecha dd/mm/aaaa", c["fecha_cliente"] == "21/11/2026", c["fecha_cliente"])
    chequear("event_id UUID v4", str(uuid.UUID(c["event_id"])) == c["event_id"], c["event_id"])
    chequear("establecimiento", c["establecimiento"] == "la_vuelta")
    chequear("dispositivo", c["dispositivo"] == CE.DISPOSITIVO, c["dispositivo"])
    chequear("detalle.v y detalle.usuario", c["detalle"]["v"] == CE.VERSION_DETALLE
             and c["detalle"]["usuario"] == CE.USUARIO)
    chequear("Prefer return=minimal", posts[0]["extra"].get("Prefer") == "return=minimal", posts[0]["extra"])

print("== lo que NO se carga ==")
fake = FakeSupa()
cod, out, err = correr(["--tipo", "evento", "--potrero", "11"], fake)
chequear("evento sin --trabajo: no carga", cod == 1 and not fake.posts() and "NO SE CARGA" in err, (cod, err))

fake = FakeSupa()
# 1/12/2026: era "30/11/2026" fijo y la prueba empezó a fallar ese día (dejó de ser futura).
FUTURA = (datetime.date.today() + datetime.timedelta(days=30)).strftime("%d/%m/%Y")
cod, out, err = correr(["--tipo", "evento", "--trabajo", "Pesada", "--fecha", FUTURA], fake)
chequear("hecho con fecha futura: no carga", cod == 1 and not fake.posts(), (cod, err))

fake = FakeSupa()
cod, out, err = correr(["--tipo", "tarea", "--tema", "Ganado", "--tipo-tarea", "Alambrado",
                        "--fecha-prevista", "28/11/2026"], fake)
chequear("tipo de tarea que no es del tema: no carga", cod == 1 and not fake.posts(), (cod, err))

fake = FakeSupa()
cod, out, err = correr(["--tipo", "limpieza", "--punto", "bebedero 9", "--aplicar", "--si"], fake)
chequear("punto inexistente: no carga", cod == 1 and not fake.posts() and "no encuentro" in err, (cod, err))

print("== la tarea programada para adelante (un hito del protocolo) ==")
fake = FakeSupa()
cod, out, err = correr(["--tipo", "tarea", "--tema", "Ganado", "--tipo-tarea", "Destete final",
                        "--fecha-prevista", "28/11/2026", "--potrero", "11",
                        "--obs", "IATF dia 7: retiro del implante + eCG", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("tarea futura: 1 POST", cod == 0 and len(posts) == 1, (cod, len(posts), err))
if posts:
    c = posts[0]["cuerpo"]
    chequear("tipo tarea_creada", c["tipo"] == "tarea_creada", c["tipo"])
    chequear("tema y tipo", c["detalle"]["temaGrupo"] == "Ganado" and c["detalle"]["tipo"] == "Destete final")
    chequear("fecha prevista futura", c["detalle"]["fechaPrevista"] == "28/11/2026"
             and c["fecha_cliente"] == "28/11/2026")
    chequear("el tema es lo observado", c["detalle"]["tema"] == "IATF dia 7: retiro del implante + eCG")

print("== destete y limpieza ==")
fake = FakeSupa()
cod, out, err = correr(["--tipo", "destete", "--potrero", "11", "--categoria", "Terneros",
                        "--cantidad", "40", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("destete: 1 POST evento_manejo Destete", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["tipo"] == "evento_manejo"
         and posts[0]["cuerpo"]["detalle"]["tipo"] == "Destete", (cod, err))
if posts:
    chequear("destete: fecha de hoy", posts[0]["cuerpo"]["fecha_cliente"]
             == CE.hoy_mvd().strftime("%d/%m/%Y"), posts[0]["cuerpo"]["fecha_cliente"])

fake = FakeSupa()
cod, out, err = correr(["--tipo", "limpieza", "--punto", "tanque del cerro", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("limpieza: 1 POST limpieza_punto", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["tipo"] == "limpieza_punto", (cod, err))
if posts:
    d = posts[0]["cuerpo"]["detalle"]
    chequear("limpieza: el punto es el del nombre", d["puntoId"] == "p2" and d["puntoNombre"] == "Tanque del Cerro")

fake = FakeSupa()
cod, out, err = correr(["--tipo", "limpieza", "--punto", "monte", "--aplicar", "--si"], fake)
chequear("limpieza: el nombre renombrado cuenta", cod == 0 and fake.posts()
         and fake.posts()[0]["cuerpo"]["detalle"]["puntoId"] == "p1", (cod, err))

print("== corregir y anular un evento ya cargado ==")
ID_MANEJO = "0bc31e29-7883-428a-aa6e-9a96de130b8b"
fake = FakeSupa()
cod, out, err = correr(["--tipo", "corregir", "--event-id", ID_MANEJO,
                        "--trabajo", "Destete temporario - tablillas nasales", "--potrero", "11",
                        "--categoria", "Terneros", "--cantidad", "98", "--fecha", "21/11/2026",
                        "--obs", "Tablillas nasales 11 dias + Ectosules Plus 10 cc", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("corregir: 1 POST evento_manejo_editado", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["tipo"] == "evento_manejo_editado", (cod, err))
if posts:
    d = posts[0]["cuerpo"]["detalle"]
    chequear("corregir: el mismo id", d["id"] == ID_MANEJO, d["id"])
    chequear("corregir: el tipo corregido", d["tipo"] == "Destete temporario - tablillas nasales", d["tipo"])
    chequear("corregir: la fecha del hecho", d["fecha"] == "21/11/2026", d.get("fecha"))

fake = FakeSupa()
cod, out, err = correr(["--tipo", "corregir", "--event-id", ID_MANEJO, "--fecha", "21/11/2026"], fake)
chequear("corregir sin --trabajo: no carga", cod == 1 and not fake.posts() and "NO SE CARGA" in err, (cod, err))

fake = FakeSupa()
cod, out, err = correr(["--tipo", "anular"], fake)
chequear("anular sin --event-id: no carga", cod == 1 and not fake.posts() and "NO SE CARGA" in err, (cod, err))

fake = FakeSupa()
cod, out, err = correr(["--tipo", "anular", "--event-id", ID_MANEJO, "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("anular: 1 POST evento_manejo_eliminado con el id", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["tipo"] == "evento_manejo_eliminado"
         and posts[0]["cuerpo"]["detalle"]["id"] == ID_MANEJO, (cod, err))

print("== corregir una tarea (por ejemplo, agregarle repeticion) ==")
ID_TAREA = "e42dbce5-e119-4b19-b80d-a7b4dfb85959"
fake = FakeSupa()
cod, out, err = correr(["--tipo", "tarea-corregir", "--event-id", ID_TAREA, "--tema", "Otras",
                        "--tipo-tarea", "Otra…", "--fecha-prevista", "12/12/2026", "--cada-dias", "20",
                        "--obs", "Comprar pastillas para los perros (Lola y Miley)", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("tarea-corregir: 1 POST tarea_editada", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["tipo"] == "tarea_editada", (cod, err))
if posts:
    d = posts[0]["cuerpo"]["detalle"]
    chequear("tarea-corregir: el mismo id", d["id"] == ID_TAREA, d["id"])
    chequear("tarea-corregir: la repeticion", d.get("cadaDias") == 20, d.get("cadaDias"))
    chequear("tarea-corregir: fecha prevista futura", d["fechaPrevista"] == "12/12/2026", d.get("fechaPrevista"))
    chequear("tarea-corregir: tema y tipo", d["temaGrupo"] == "Otras" and d["tipo"] == "Otra…")

fake = FakeSupa()
cod, out, err = correr(["--tipo", "tarea-corregir", "--tema", "Otras", "--tipo-tarea", "Otra…"], fake)
chequear("tarea-corregir sin --event-id: no carga", cod == 1 and not fake.posts() and "NO SE CARGA" in err, (cod, err))

print("== entore: vacas al entore abierto (entore-vacas) ==")
ENT_A = {"tipo": "entore", "detalle": {"id": "ea000000-0000-4000-8000-000000000001", "nombre": "Otoño 2026",
                                       "fechaInicio": "01/10/2026", "tareaFinId": "fin-a"}}
ENT_B = {"tipo": "entore", "detalle": {"id": "eb000000-0000-4000-8000-000000000002", "nombre": "Primavera",
                                       "fechaInicio": "01/09/2026", "tareaFinId": None}}
ENT_CERRADO = {"tipo": "entore", "detalle": {"id": "ec000000-0000-4000-8000-000000000003", "nombre": "Viejo",
                                             "fechaInicio": "01/01/2026", "tareaFinId": "fin-c"}}
HECHA_FIN_C = {"tipo": "tarea_hecha", "detalle": {"id": "fin-c", "fechaHecha": "01/06/2026"}}
ENT_BORRADO = {"tipo": "entore", "detalle": {"id": "ed000000-0000-4000-8000-000000000004", "nombre": "Fantasma",
                                             "fechaInicio": "01/08/2026"}}
BORRADO = {"tipo": "entore_eliminado", "detalle": {"id": "ed000000-0000-4000-8000-000000000004"}}
ENTORE_IATF = ["--tipo", "entore-vacas", "--via", "IATF", "--toro", "Bravo", "--toro-edad", "4 años",
               "--toro-raza", "Angus", "--toro-precio", "12,5",
               "--caravanas", "858000012345678, 12345679", "--fecha", "21/11/2026"]
FUTURO = (CE.hoy_mvd() + datetime.timedelta(days=1)).strftime("%d/%m/%Y")

fake = FakeSupa(entores=[])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("sin entores: no carga y lo dice", cod == 1 and not fake.posts()
         and "no hay ningún entore abierto" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A, ENT_B])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("dos abiertos sin --entore: no carga y nombra los dos",
         cod == 1 and not fake.posts() and "Otoño 2026" in err and "Primavera" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A, ENT_B])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5",
                        "--entore", "primav"], fake)
chequear("--entore por nombre (sin mayusculas): usa ese", cod == 0 and "Primavera" in out, (cod, err, out))

fake = FakeSupa(entores=[ENT_A, ENT_B])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5",
                        "--entore", "eb000000"], fake)
chequear("--entore por comienzo del id: usa ese", cod == 0 and "Primavera" in out, (cod, err))

fake = FakeSupa(entores=[ENT_A, ENT_CERRADO, HECHA_FIN_C])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("entore con tarea de fin hecha no cuenta como abierto (queda solo Otoño)",
         cod == 0 and "Otoño 2026" in out, (cod, err, out))

# 13/12/2026 (6A): el cierre es del entore. Cerrado propio sin tarea hecha = cerrado; abierto propio con la tarea
# hecha = abierto; un entore_editado de una version vieja (sin `cerrado`) no lo cambia.
ENT_PROPIO = {"tipo": "entore", "detalle": {"id": "ef000000-0000-4000-8000-000000000005", "nombre": "Propio",
                                            "fechaInicio": "01/10/2026", "tareaFinId": "fin-p", "fechaFin": "31/01/2027",
                                            "cerrado": False}}
CIERRE_PROPIO = {"tipo": "entore_editado", "detalle": dict(ENT_PROPIO["detalle"], cerrado=True)}
EDIT_VIEJO = {"tipo": "entore_editado", "detalle": {"id": "ef000000-0000-4000-8000-000000000005", "nombre": "Propio",
                                                    "fechaInicio": "01/10/2026", "tareaFinId": "fin-p"}}
HECHA_FIN_P = {"tipo": "tarea_hecha", "detalle": {"id": "fin-p", "fechaHecha": "01/12/2026"}}
fake = FakeSupa(entores=[ENT_A, ENT_PROPIO, CIERRE_PROPIO, EDIT_VIEJO])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("entore cerrado con su dato propio (sin tarea hecha) no cuenta como abierto, aunque llegue una edicion vieja",
         cod == 0 and "Otoño 2026" in out, (cod, err, out))
fake = FakeSupa(entores=[ENT_PROPIO, HECHA_FIN_P])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("entore abierto con su dato propio sigue abierto aunque la tarea de fin este hecha",
         cod == 0 and "Propio" in out, (cod, err, out))

fake = FakeSupa(entores=[ENT_A, ENT_CERRADO, HECHA_FIN_C])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5",
                        "--entore", "viejo"], fake)
chequear("--entore sobre el cerrado: elige ese (no cambia la regla de abiertos)",
         cod == 0 and "Viejo" in out, (cod, err, out))

fake = FakeSupa(entores=[ENT_B, ENT_BORRADO, BORRADO])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("entore eliminado (tombstone) no cuenta: queda Primavera",
         cod == 0 and "Primavera" in out, (cod, err, out))

# El tacto final se hace DESPUES del fin del entore: tiene que poder ir a un entore ya cerrado.
# Fechas relativas a hoy: con fechas fijas la prueba fallaría dentro de un año.
HACE_UN_MES = (CE.hoy_mvd() - datetime.timedelta(days=30)).strftime("%d/%m/%Y")
HACE_DOS_ANIOS = (CE.hoy_mvd() - datetime.timedelta(days=730)).strftime("%d/%m/%Y")
ENT_CERRADO_RECIENTE = {"tipo": "entore", "detalle": {"id": "ef000000-0000-4000-8000-000000000005",
                                                      "nombre": "Entore 2026", "fechaInicio": HACE_UN_MES,
                                                      "tareaFinId": "fin-r"}}
HECHA_FIN_R = {"tipo": "tarea_hecha", "detalle": {"id": "fin-r", "fechaHecha": "15/01/2027"}}
ENT_MUY_VIEJO = {"tipo": "entore", "detalle": {"id": "e0000000-0000-4000-8000-000000000006",
                                               "nombre": "Entore 2024", "fechaInicio": HACE_DOS_ANIOS,
                                               "tareaFinId": "fin-v"}}
HECHA_FIN_V = {"tipo": "tarea_hecha", "detalle": {"id": "fin-v", "fechaHecha": "15/01/2025"}}
TACTO_FINAL = ["--tipo", "entore-tacto", "--clase", "final", "--prenadas", "40", "--vacias", "5",
               "--fecha", "21/11/2026"]

fake = FakeSupa(entores=[ENT_CERRADO_RECIENTE, HECHA_FIN_R, ENT_MUY_VIEJO, HECHA_FIN_V])
cod, out, err = correr(TACTO_FINAL, fake)
chequear("tacto en un entore ya cerrado de esta temporada: lo usa (el de hace 2 años no cuenta)",
         cod == 0 and "Entore 2026" in out and "ef000000-0000-4000-8000-000000000005" in out, (cod, err, out))

fake = FakeSupa(entores=[ENT_CERRADO_RECIENTE, HECHA_FIN_R, ENT_MUY_VIEJO, HECHA_FIN_V])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "5"], fake)
chequear("sumar vacas a un entore cerrado sin --entore: no carga (solo abiertos)",
         cod == 1 and not fake.posts() and "no hay ningún entore abierto" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A, ENT_CERRADO_RECIENTE, HECHA_FIN_R])
cod, out, err = correr(TACTO_FINAL, fake)
chequear("tacto con un abierto y un cerrado de esta temporada: pide --entore y nombra los dos",
         cod == 1 and not fake.posts() and "Otoño 2026" in err and "Entore 2026" in err, (cod, err))

fake = FakeSupa(entores=[ENT_MUY_VIEJO, HECHA_FIN_V])
cod, out, err = correr(TACTO_FINAL, fake)
chequear("tacto sin entores de esta temporada: no carga y lo dice",
         cod == 1 and not fake.posts() and "de esta temporada" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "IATF", "--caravanas", "12345678",
                        "--fecha", "21/11/2026"], fake)
chequear("IATF sin --toro: Rechazo", cod == 1 and not fake.posts() and "falta --toro" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(ENTORE_IATF + ["--aplicar", "--si"], fake)
posts = fake.posts()
chequear("IATF con toro, precio 12,5 y caravanas: 1 POST", cod == 0 and len(posts) == 1, (cod, err))
if posts:
    c = posts[0]["cuerpo"]
    d = c["detalle"]
    chequear("entore_ingreso", c["tipo"] == "entore_ingreso", c["tipo"])
    chequear("via IATF", d["via"] == "IATF", d.get("via"))
    chequear("toro precio 12.5", d["toro"]["precioDosisUSD"] == 12.5 and d["toro"]["nombre"] == "Bravo"
             and d["toro"]["edad"] == "4 años" and d["toro"]["raza"] == "Angus", d.get("toro"))
    chequear("caravanas tomadas a 8 digitos", d["caravanas"] == ["12345678", "12345679"], d.get("caravanas"))
    chequear("cantidad = cantidad de caravanas", d["cantidad"] == 2, d.get("cantidad"))
    chequear("entoreId correcto", d["entoreId"] == ENT_A["detalle"]["id"], d.get("entoreId"))
    chequear("categoria por defecto Vacas", d["categoria"] == "Vacas", d.get("categoria"))
    chequear("fecha dd/mm/aaaa", c["fecha_cliente"] == "21/11/2026", c["fecha_cliente"])

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "IATF", "--toro", "Bravo", "--toro-precio", "12,5",
                        "--caravanas", "12ab", "--fecha", "21/11/2026"], fake)
chequear("caravana inválida (12ab): Rechazo", cod == 1 and not fake.posts() and "12ab" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "IATF", "--toro", "Bravo",
                        "--toro-precio", "caro", "--cantidad", "3", "--fecha", "21/11/2026"], fake)
chequear("precio de dosis no numérico: Rechazo", cod == 1 and not fake.posts(), (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--toro", "Bravo",
                        "--cantidad", "3", "--fecha", "21/11/2026"], fake)
chequear("monta natural con --toro: Rechazo", cod == 1 and not fake.posts()
         and "se anota solo en la IATF" in err, (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "monta natural", "--cantidad", "4",
                        "--fecha", "21/11/2026", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("monta natural sin toro: toro None, 1 POST", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["detalle"]["toro"] is None
         and posts[0]["cuerpo"]["detalle"]["via"] == "Monta natural", (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "4",
                        "--fecha", "21/11/2026"], fake)
chequear("sin --aplicar no se escribe nada", cod == 0 and not fake.posts(), (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-vacas", "--via", "natural", "--cantidad", "4",
                        "--fecha", FUTURO], fake)
chequear("fecha futura: Rechazo", cod == 1 and not fake.posts() and "futura" in err, (cod, err))

print("== entore: tactos (entore-tacto) ==")
fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-tacto", "--clase", "final", "--prenadas", "40", "--vacias", "5",
                        "--fecha", "21/11/2026", "--aplicar", "--si"], fake)
posts = fake.posts()
chequear("tacto final: 1 POST entore_tacto clase final", cod == 0 and len(posts) == 1
         and posts[0]["cuerpo"]["tipo"] == "entore_tacto" and posts[0]["cuerpo"]["detalle"]["clase"] == "final"
         and posts[0]["cuerpo"]["detalle"]["prenadas"] == 40 and posts[0]["cuerpo"]["detalle"]["vacias"] == 5,
         (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-tacto", "--clase", "cualquiera", "--prenadas", "1",
                        "--fecha", "21/11/2026"], fake)
chequear("clase cualquiera: Rechazo", cod == 1 and not fake.posts() and "no es diagnostico ni final" in err,
         (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-tacto", "--clase", "diagnostico", "--prenadas", "0", "--vacias", "0",
                        "--fecha", "21/11/2026"], fake)
chequear("prenadas y vacias en 0: Rechazo", cod == 1 and not fake.posts(), (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-tacto", "--clase", "diagnostico", "--prenadas", "60",
                        "--vacias", "38", "--fecha", FUTURO], fake)
chequear("tacto con fecha futura: Rechazo", cod == 1 and not fake.posts(), (cod, err))

fake = FakeSupa(entores=[ENT_A])
cod, out, err = correr(["--tipo", "entore-tacto", "--clase", "dx", "--prenadas", "60", "--vacias", "38",
                        "--fecha", "21/11/2026"], fake)
chequear("dx = diagnostico_iatf, sin --aplicar no escribe", cod == 0 and not fake.posts()
         and "diagnostico_iatf" in out, (cod, err, out))

print("")
if fallas:
    print("FALLARON %d: %s" % (len(fallas), " | ".join(fallas)))
    sys.exit(1)
print("Todo OK")
