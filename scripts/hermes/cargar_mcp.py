# -*- coding: utf-8 -*-
"""
cargar_mcp.py -- herramientas de CARGA para el perfil de Hermes de una persona autorizada (hoy, Felipe).

Es un servidor MCP (stdio), igual que consultar_mcp.py: Hermes lo arranca desde el config.yaml del perfil, que NO
tiene terminal, archivos ni navegador. Carga cinco cosas, con las mismas validaciones que cargar_evento.py y
anotar_trabajo.py:

    mover_animales   movimiento entre potreros (misma categoria y mismo dueño: no recategoriza ni cambia dueño)
    nacimiento       suma animales a un potrero
    muerte           resta animales
    entore_vacas     suma vacas al entore abierto (IATF con toro, o monta natural). No toca stock
    entore_tacto     un tacto a mano (diagnostico o final). No toca stock

No hay herramienta para deshacer: si algo quedo mal, lo deshace Pedro (decision del 6/12/2026).

EL CANDADO. Cada herramienta valida, arma el evento y, ANTES de escribir, le pregunta a la persona por WhatsApp
"¿Lo cargo? SI / NO" con una pregunta MCP (elicitation). Esa pregunta la manda Hermes y la contesta la persona en
el chat: el modelo no puede contestarla por ella. Solo con SI se escribe. Cualquier otra cosa (NO, sin respuesta,
un cliente que no sabe preguntar, un error) = no se escribe nada: falla cerrado.

Lo fija la variable de entorno con que se arranca el servidor, no un texto que el modelo pueda saltarse:

    HERMES_CARGA_FIRMA    quien firma cada evento (detalle.usuario), p. ej. Felipe. Obligatoria.
    HERMES_CARGA_CAMPOS   la_vuelta | maria_laura | la_vuelta,maria_laura. Obligatoria.
    HERMES_CARGA_AVISAR   opcional: destino de `hermes send` para avisarle a Pedro cada carga
                          (p. ej. whatsapp:<numero>; vive en el config.yaml, nunca en el repo).
    HERMES_CARGA_HERMES_HOME  opcional: HERMES_HOME para ese `hermes send` (la raiz de Hermes, no la del perfil).

Sin las dos obligatorias (o con un valor desconocido) el servidor no arranca.

En el config.yaml del perfil este servidor va con `protocol: legacy`: con el modo nuevo (sin estado) el servidor no
tiene por donde mandarle la pregunta al cliente, `elicit` falla y no se carga nada (falla cerrado, pero no sirve).
Tambien `timeout` (de la herramienta) mayor que `elicitation.timeout` (lo que se espera la respuesta), p. ej. 420 y 300.
Escribe en eventos_sync con la misma llave y la misma clave del campo que cargar_evento.py.
OJO: stdout es el canal del protocolo MCP; aca nada se imprime en stdout.
"""
import asyncio
import functools
import json
import os
import re
import subprocess
import sys
import types
from typing import Literal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import consultar_stock as CS  # noqa: E402
import cargar_evento as CE  # noqa: E402
import anotar_trabajo as AT  # noqa: E402

VERSION_DETALLE = "hermes-mcp-1.0"   # detalle.v: lo escribio esta herramienta (solo diagnostico)
REGEX_FIRMA = re.compile(r"^[A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ .'-]{1,29}$")
SEGUNDOS_AVISO = 30


@functools.lru_cache(maxsize=1)
def esquema_confirmacion():
    """Lo unico que se le pregunta a la persona antes de escribir. pydantic se importa aca y no arriba: viene con
    mcp en el venv de Hermes, pero el CI corre las pruebas sin ninguno de los dos."""
    from pydantic import BaseModel, Field

    class Confirmacion(BaseModel):
        """Confirmacion de la carga."""
        respuesta: Literal["SI", "NO"] = Field(title="¿Lo cargo?",
                                               description="Contestá SI para cargarlo o NO para no cargar nada")
    return Confirmacion


def _config():
    firma = (os.environ.get("HERMES_CARGA_FIRMA") or "").strip()
    campos = [c.strip() for c in (os.environ.get("HERMES_CARGA_CAMPOS") or "").split(",") if c.strip()]
    if not REGEX_FIRMA.match(firma) or firma.lower() == "hermes":
        raise SystemExit("HERMES_CARGA_FIRMA tiene que ser el nombre de quien carga (letras, 2 a 30)")
    if not campos or any(c not in CS.ESTABLECIMIENTOS for c in campos):
        raise SystemExit("HERMES_CARGA_CAMPOS tiene que listar campos conocidos: " + ", ".join(CS.ESTABLECIMIENTOS))
    return firma, campos


# ---------------------------------------------------------------- utilidades
def elegir_campo(campo, campos):
    """El campo pedido (por clave o por nombre), solo si la persona puede cargar ahi. Sin pedirlo: el unico que
    tenga, o La Vuelta si tiene los dos."""
    texto = CS.normalizar(campo)
    if not texto:
        return "la_vuelta" if "la_vuelta" in campos else campos[0]
    for clave, conf in CS.ESTABLECIMIENTOS.items():
        if texto in (CS.normalizar(clave), CS.normalizar(conf["nombre"])):
            if clave in campos:
                return clave
            raise CE.Rechazo("no podés cargar en %s" % conf["nombre"])
    raise CE.Rechazo("no conozco el campo '%s' (podés cargar en: %s)"
                     % (campo, ", ".join(CS.ESTABLECIMIENTOS[c]["nombre"] for c in campos)))


def _texto(valor):
    """None para vacio; si no, el texto sin espacios de mas."""
    t = str(valor if valor is not None else "").strip()
    return t or None


def firmar(evento_, firma):
    """El evento queda firmado por la persona: detalle.usuario y detalle.v. dispositivo sigue siendo hermes-script
    (asi lo encuentra la auditoria de lo que cargo Hermes)."""
    evento_["detalle"]["usuario"] = firma
    evento_["detalle"]["v"] = VERSION_DETALLE
    return evento_


def cambios_de_stock(est, ops, antes, despues):
    """Lineas cortas 'Vacas en 10: 20 → 15' para el resumen que ve la persona."""
    lineas, vistos = [], set()
    for potrero, cat, dueno, _delta in ops:
        k = (potrero, CE.clave_de(cat, dueno))
        if k in vistos:
            continue
        vistos.add(k)
        lineas.append("%s%s en %s: %d → %d" % (cat, CE.texto_firma(est, dueno), potrero,
                                               antes.get(k, 0), despues.get(k, 0)))
    return lineas


def resumen(firma, est, fecha, titulo, lineas_stock=(), extra=()):
    partes = ["%s, esto es lo que voy a cargar en %s (%s):" % (firma, CS.ESTABLECIMIENTOS[est]["nombre"], fecha),
              titulo]
    partes += list(extra)
    if lineas_stock:
        partes.append("Así queda el stock (según la última foto de las apps):")
        partes += ["• " + l for l in lineas_stock]
    return "\n".join(partes)


def escribir(est, evento_):
    """Un solo POST, sin reintentos (lo mismo que CE.escribir pero sin imprimir: stdout es el canal MCP).
    Devuelve (cargado, texto). cargado=None = no se sabe si entro."""
    status, cuerpo = CE.pedir("POST", "eventos_sync", cuerpo=evento_, establecimiento=est,
                              extra={"Prefer": "return=minimal"})
    codigo = ""
    try:
        datos = json.loads(cuerpo) if cuerpo and cuerpo.strip().startswith("{") else {}
        codigo = str(datos.get("code") or "")
    except ValueError:
        pass
    if status in (200, 201, 204):
        return True, "Cargado."
    if status == 409 or codigo == "23505":
        return True, "Ya estaba cargado: no se duplicó nada."
    if status == 0:
        return None, ("No hubo respuesta de la base: NO SE SABE si entró. No lo cargues de nuevo; "
                      "avisale a Pedro para que lo revise.")
    return False, "La base no lo aceptó (HTTP %s, código %s). No se cargó nada; avisale a Pedro." % (status, codigo or "—")


def avisar_pedro(texto):
    """WhatsApp corto a Pedro por `hermes send`. Si falla, se anota en stderr y la carga sigue valiendo."""
    destino = (os.environ.get("HERMES_CARGA_AVISAR") or "").strip()
    if not destino:
        return False
    env = dict(os.environ)
    home = (os.environ.get("HERMES_CARGA_HERMES_HOME") or "").strip()
    if home:
        env["HERMES_HOME"] = home
    try:
        r = subprocess.run(["hermes", "send", "--to", destino, "--quiet", texto], env=env, capture_output=True,
                           text=True, encoding="utf-8", errors="replace", timeout=SEGUNDOS_AVISO)
        if r.returncode != 0:
            print("cargar_mcp: hermes send salió con %s" % r.returncode, file=sys.stderr)
            return False
        return True
    except (OSError, subprocess.SubprocessError) as e:
        print("cargar_mcp: no pude avisar a Pedro (%s)" % e.__class__.__name__, file=sys.stderr)
        return False


async def confirmar(ctx, texto):
    """La pregunta a la persona. True solo si contesto SI. Todo lo demas, False (falla cerrado)."""
    if ctx is None:
        return False
    try:
        r = await ctx.elicit(message=texto, schema=esquema_confirmacion())
    except Exception as e:  # noqa: BLE001  (cliente sin elicitation, cortado, etc.)
        print("cargar_mcp: no pude preguntar (%s)" % e.__class__.__name__, file=sys.stderr)
        return False
    if getattr(r, "action", None) != "accept":
        return False
    datos = getattr(r, "data", None)
    return getattr(datos, "respuesta", None) == "SI"


async def cargar(ctx, firma, est, fecha, evento_, titulo, lineas_stock=(), extra=()):
    """Pregunta, y solo con SI escribe y avisa. Devuelve el dict que lee el modelo."""
    firmar(evento_, firma)
    if not await confirmar(ctx, resumen(firma, est, fecha, titulo, lineas_stock, extra)):
        return {"cargado": False, "motivo": "%s no confirmó con SI (o no contestó): no se cargó nada." % firma}
    cargado, texto = await asyncio.to_thread(escribir, est, evento_)
    salida = {"cargado": cargado, "mensaje": texto, "que": titulo,
              "campo": CS.ESTABLECIMIENTOS[est]["nombre"], "fecha": fecha}
    if cargado is not False:  # cargado o "no se sabe": en los dos casos Pedro tiene que enterarse
        aviso = "%s %s en %s (%s): %s" % (firma, "cargó" if cargado else "intentó cargar (NO SE SABE si entró)",
                                          CS.ESTABLECIMIENTOS[est]["nombre"], fecha, titulo)
        try:  # el evento ya se escribio: un aviso que falla no puede convertirse en "no se cargo"
            await asyncio.to_thread(avisar_pedro, aviso)
        except Exception as e:  # noqa: BLE001
            print("cargar_mcp: el aviso a Pedro falló (%s)" % e.__class__.__name__, file=sys.stderr)
    return salida


def _salida(datos):
    return json.dumps(datos, ensure_ascii=False, separators=(",", ":"), default=str)


def _protegido(fn):
    """Un rechazo se vuelve texto claro; nunca un traceback ni un detalle interno. Para funciones async."""
    @functools.wraps(fn)  # conserva los parametros: el servidor arma el esquema (y detecta ctx) con ellos
    async def envuelta(*args, **kwargs):
        try:
            return _salida(await fn(*args, **kwargs))
        except CE.Rechazo as e:
            return _salida({"cargado": False, "error": "No se carga: %s." % e})
        except Exception as e:  # noqa: BLE001
            return _salida({"cargado": False, "error": "No pude cargar (%s). No se escribió nada." % e.__class__.__name__})
    envuelta.__annotations__ = {**fn.__annotations__, "return": str}
    return envuelta


# ---------------------------------------------------------------- herramientas
def construir(firma, campos, Context=None):
    """{nombre: funcion async} con las cinco cargas. Context es la clase de contexto del servidor MCP (se
    pasa para que el servidor la inyecte en el parametro ctx; en las pruebas va un objeto falso)."""

    def _ops_y_stock(est, ops, filas):
        antes = CE.mapa_stock(filas)
        despues = CE.aplicar_ops(antes, ops)
        CE.revisar_negativos(est, antes, despues, ops)
        return cambios_de_stock(est, ops, antes, despues)

    async def mover_animales(ctx: Context, desde: str, hacia: str, categorias: list[str], campo: str = "",
                             dueno: str = "", fecha: str = "", obs: str = ""):
        """Mueve animales de un potrero a otro (misma categoría y mismo dueño). categorias: lista de
        "Categoria:Cantidad", p. ej. ["Vacas:5", "Toros:1"]. campo: La Vuelta o María Laura. dueno: obligatorio en
        María Laura. fecha dd/mm/aaaa (vacía = hoy). Antes de escribir le pregunta a la persona SI o NO."""
        est = elegir_campo(campo, campos)
        f = CE.fecha_dmy(_texto(fecha))
        if CS.normalizar(desde) == CS.normalizar(hacia):
            raise CE.Rechazo("el potrero de origen y el de destino son el mismo")
        filas = CS.leer_stock(est, pedir_fn=CE.pedir)
        args = types.SimpleNamespace(desde=desde, hacia=hacia, categoria=list(categorias or []),
                                     categoria_destino=None, dueno=_texto(dueno), dueno_destino=None,
                                     obs=_texto(obs))
        evento_, ops, _t = CE.construir_mover(args, est, f, filas)
        lineas = _ops_y_stock(est, ops, filas)
        items = evento_["detalle"]["items"]
        titulo = "Mover %s del potrero %s al %s" % (
            ", ".join("%d %s" % (it["cantidad"], it["categoria"]) for it in items),
            evento_["potrero"], evento_["detalle"]["destino"])
        return await cargar(ctx, firma, est, f, evento_, titulo, lineas)

    async def nacimiento(ctx: Context, potrero: str, cantidad: int, categoria: str = "Terneros", campo: str = "",
                         dueno: str = "", fecha: str = "", obs: str = ""):
        """Anota nacimientos: suma animales a un potrero (categoría por defecto Terneros). campo: La Vuelta o
        María Laura. dueno: obligatorio en María Laura. fecha dd/mm/aaaa (vacía = hoy). Pregunta SI o NO antes."""
        est = elegir_campo(campo, campos)
        f = CE.fecha_dmy(_texto(fecha))
        filas = CS.leer_stock(est, pedir_fn=CE.pedir)
        args = types.SimpleNamespace(potrero=potrero, categoria=categoria, cantidad=cantidad,
                                     dueno=_texto(dueno), obs=_texto(obs))
        evento_, ops, _t = CE.construir_nacimiento(args, est, f, filas)
        lineas = _ops_y_stock(est, ops, filas)
        d = evento_["detalle"]
        titulo = "Nacimiento: %d %s en el potrero %s" % (d["cantidad"], d["categoria"], evento_["potrero"])
        return await cargar(ctx, firma, est, f, evento_, titulo, lineas)

    async def muerte(ctx: Context, potrero: str, categoria: str, cantidad: int, campo: str = "", dueno: str = "",
                     grupo_ternero: str = "", caravana: str = "", fecha: str = "", obs: str = ""):
        """Anota muertes: resta animales de un potrero. En Terneros hay que decir grupo_ternero: temporada o
        marcado. caravana opcional (8 dígitos o más). campo: La Vuelta o María Laura. dueno: obligatorio en
        María Laura. fecha dd/mm/aaaa (vacía = hoy). Pregunta SI o NO antes."""
        est = elegir_campo(campo, campos)
        f = CE.fecha_dmy(_texto(fecha))
        filas = CS.leer_stock(est, pedir_fn=CE.pedir)
        args = types.SimpleNamespace(potrero=potrero, categoria=categoria, cantidad=cantidad, dueno=_texto(dueno),
                                     grupo_ternero=_texto(grupo_ternero), caravana=_texto(caravana),
                                     obs=_texto(obs))
        evento_, ops, _t = CE.construir_muerte(args, est, f, filas)
        lineas = _ops_y_stock(est, ops, filas)
        d = evento_["detalle"]
        titulo = "Muerte: %d %s en el potrero %s" % (d["cantidad"], d["categoria"], evento_["potrero"])
        if d.get("grupoTernero"):
            titulo += " (%s)" % d["grupoTernero"]
        return await cargar(ctx, firma, est, f, evento_, titulo, lineas)

    async def entore_vacas(ctx: Context, via: str, cantidad: int = 0, caravanas: str = "", categoria: str = "Vacas",
                           potrero: str = "", toro: str = "", toro_edad: str = "", toro_raza: str = "",
                           toro_precio: str = "", entore: str = "", campo: str = "", fecha: str = "",
                           obs: str = ""):
        """Suma vacas al entore abierto (no toca el stock). via: IATF o natural. cantidad o caravanas (separadas
        por coma). Con IATF hace falta toro (nombre); toro_edad, toro_raza y toro_precio (USD por dosis) son
        opcionales. entore: solo si hay más de uno abierto. Pregunta SI o NO antes."""
        est = elegir_campo(campo, campos)
        f = CE.fecha_dmy(_texto(fecha))
        pot = None
        if _texto(potrero):
            pot = CE.resolver_potrero(est, potrero, CS.leer_stock(est, pedir_fn=CE.pedir))
        args = types.SimpleNamespace(via=via, cantidad=(cantidad or None), caravanas=_texto(caravanas),
                                     categoria=_texto(categoria), potrero=pot, toro=_texto(toro),
                                     toro_edad=_texto(toro_edad), toro_raza=_texto(toro_raza),
                                     toro_precio=_texto(toro_precio), entore=_texto(entore), obs=_texto(obs),
                                     quien=firma)
        evento_, titulo = AT.construir_entore_vacas(args, est, f, CE.pedir)
        d = evento_["detalle"]
        extra = []
        if d.get("toro"):
            extra.append("Toro: %s" % d["toro"]["nombre"])
        if d.get("caravanas"):
            extra.append("Caravanas: %s" % ", ".join(d["caravanas"]))
        return await cargar(ctx, firma, est, f, evento_, "Entore: " + titulo, extra=extra)

    async def entore_tacto(ctx: Context, clase: str, prenadas: int = 0, vacias: int = 0, categoria: str = "",
                           entore: str = "", campo: str = "", fecha: str = "", obs: str = ""):
        """Anota un tacto del entore (no toca el stock). clase: diagnostico (el de la IATF) o final. prenadas y
        vacias: cuántas. entore: solo si hay más de uno de esta temporada. Pregunta SI o NO antes."""
        est = elegir_campo(campo, campos)
        f = CE.fecha_dmy(_texto(fecha))
        for nombre, valor in (("preñadas", prenadas), ("vacías", vacias)):
            if not isinstance(valor, int) or isinstance(valor, bool):
                raise CE.Rechazo("%s tiene que ser un número entero" % nombre)
        args = types.SimpleNamespace(clase=clase, prenadas=prenadas, vacias=vacias, categoria=_texto(categoria),
                                     entore=_texto(entore), obs=_texto(obs), quien=firma)
        evento_, titulo = AT.construir_entore_tacto(args, est, f, CE.pedir)
        return await cargar(ctx, firma, est, f, evento_, "Entore: " + titulo)

    herramientas = {"mover_animales": mover_animales, "nacimiento": nacimiento, "muerte": muerte,
                    "entore_vacas": entore_vacas, "entore_tacto": entore_tacto}
    return {nombre: _protegido(fn) for nombre, fn in herramientas.items()}


def main():
    firma, campos = _config()
    try:  # mcp 1.x
        from mcp.server.fastmcp import FastMCP as Servidor, Context
    except ImportError:  # mcp 2.x (el del venv de Hermes) lo renombro
        from mcp.server.mcpserver import MCPServer as Servidor, Context
    servidor = Servidor("carga-potreros")
    for nombre, fn in construir(firma, campos, Context).items():
        servidor.tool(name=nombre)(fn)
    servidor.run()  # stdio


if __name__ == "__main__":
    main()
