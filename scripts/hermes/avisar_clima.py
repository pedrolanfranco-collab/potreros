# -*- coding: utf-8 -*-
"""
avisar_clima.py -- avisa por WhatsApp (Hermes) los avisos vigentes de INUMET que alcanzan un campo.

La corre una tarea programada de Windows cada 10 minutos (este script no instala la tarea):

    pythonw "C:\\Users\\Pedro\\repos\\potreros\\scripts\\hermes\\avisar_clima.py"   # sin ventana; lo que pasa queda en el log
    python scripts/hermes/avisar_clima.py --simular         # muestra lo que mandaria; no llama a Hermes ni guarda estado
    python scripts/hermes/avisar_clima.py --estado RUTA     # otro archivo de estado (pruebas)

Que hace en cada corrida:
  - Toma un lock (~/.potreros/clima_avisos.lock). Si hay otra corrida reciente (menos de 15 min), sale con 0.
  - Pide /alertas de cada campo (La Vuelta, Maria Laura) con su clave del campo (consultar_mcp.pedir_clima).
  - Toma los avisos vigentes cuyo poligono contiene el PUNTO del campo (punto en poligono). Que el departamento
    aparezca en el texto del aviso NO alcanza (cambio del 20/12/2026).
  - Cada aviso se manda una vez a cada persona. Si un envio falla, esa persona lo recibe en la proxima corrida.
  - Las personas salen de whatsapp_personas.json por nombre (Pedro y Felipe). HERMES_CLIMA_DESTINOS
    cambia los nombres (separados por coma) y HERMES_PERSONAS cambia el archivo.
  - Olvida los avisos que ya terminaron (3 dias desde el primer envio si no traen fin).

Estado: ~/.potreros/clima_avisos_estado.json. Log: ~/.potreros/clima_avisos.log (sin numeros ni claves).
Hermes: HERMES_EXE, o el hermes del PATH, o C:\\Users\\Pedro\\AppData\\Local\\hermes\\bin\\hermes.exe.

Exit: 0 = todo bien (tambien si no habia nada que mandar, o si otra corrida tiene el lock);
1 = hubo algun error (red, 401, 5xx, nombre sin numero o con dos numeros, envio fallido, archivo que no se lee,
o una excepcion inesperada).
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import consultar_mcp as cm  # noqa: E402
import consultar_stock as cs  # noqa: E402

DIAS_RETENER = 2              # avisos con fin (expires) vencido hace mas de esto se olvidan
DIAS_SIN_FIN = 3              # avisos sin expires: se olvidan esto dias despues del primer envio
TIMEOUT_ENVIO = 60
LOCK_VIGENCIA_S = 15 * 60     # un lock mas viejo que esto es de una corrida muerta
DESCRIPCION_MAX = 300
PERSONAS_DEFAULT = r"C:\Users\Pedro\AppData\Local\hermes\whatsapp_personas.json"
HERMES_RESPALDO = r"C:\Users\Pedro\AppData\Local\hermes\bin\hermes.exe"
DESTINOS_DEFAULT = "Pedro,Felipe"
CARPETA_POTREROS = os.path.join(os.path.expanduser("~"), ".potreros")
ESTADO_DEFAULT = os.path.join(CARPETA_POTREROS, "clima_avisos_estado.json")
LOG_DEFAULT = os.path.join(CARPETA_POTREROS, "clima_avisos.log")
LOCK_DEFAULT = os.path.join(CARPETA_POTREROS, "clima_avisos.lock")

# Un punto (lat, lon) por campo: el centro de la caja de los potreros de la app (potreros-clima/src/campos.js).
# Pone Chico todavia no tiene punto (no tiene potreros dibujados): se agrega aca cuando Pedro pase sus coordenadas.
PUNTOS_CAMPO = {
    "la_vuelta": (-31.3978, -55.4456),
    "maria_laura": (-31.9672, -56.3707),
}


def punto_en_poligono(punto, poligono):
    """Ray casting. punto = (lat, lon); poligono = lista de [lat, lon]. Igual que puntoEnPoligono de potreros-clima."""
    lat, lon = punto
    dentro = False
    j = len(poligono) - 1
    for i in range(len(poligono)):
        lat_i, lon_i = poligono[i]
        lat_j, lon_j = poligono[j]
        if (lat_i > lat) != (lat_j > lat) and lon < (lon_j - lon_i) * (lat - lat_i) / (lat_j - lat_i) + lon_i:
            dentro = not dentro
        j = i
    return dentro


def enmascarar(texto):
    """Ningun telefono llega al log ni a la pantalla: cualquier tramo con 7 digitos o mas se tapa."""
    def _tapar(m):
        return "***" if sum(c.isdigit() for c in m.group(0)) >= 7 else m.group(0)
    return re.sub(r"[\d\s\-+()]{7,}", _tapar, texto)


def componer(alerta, campos):
    """Texto del aviso que recibe la persona. campos = [nombre del campo]."""
    color = cm.color_de(alerta.get("severity")).upper()
    lineas = ["\u26a0\ufe0f Aviso de INUMET"]
    for nombre in campos:
        lineas.append("Campo: %s" % nombre)
    lineas.append("Nivel: %s" % color)
    lineas.append("Tipo: %s" % (alerta.get("event") or ""))
    desde, hasta = cm.hora_local(alerta.get("onset")), cm.hora_local(alerta.get("expires"))
    if desde and hasta:
        lineas.append("Desde %s hasta %s" % (desde, hasta))
    elif desde:
        lineas.append("Desde %s" % desde)
    elif hasta:
        lineas.append("Hasta %s" % hasta)
    if alerta.get("description"):
        lineas.append(str(alerta["description"])[:DESCRIPCION_MAX])
    if alerta.get("aviso"):
        lineas.append(alerta["aviso"])
    return "\n".join(lineas)


def _avisa(alerta, punto):
    """Vigente y con el punto del campo ADENTRO de algun poligono. Sin poligonos no se avisa; el departamento no cuenta."""
    if alerta.get("estado") != "vigente":
        return False
    for pol in alerta.get("poligonos") or []:
        try:
            if len(pol) >= 3 and punto_en_poligono(punto, pol):
                return True
        except (TypeError, ValueError, IndexError):
            continue
    return False


def _lista_alertas(cuerpo):
    datos = json.loads(cuerpo or "[]")          # ValueError si no es JSON
    if isinstance(datos, dict):
        datos = datos.get("alertas")
    if not isinstance(datos, list):
        raise ValueError("forma de respuesta no esperada")
    return [a for a in datos if isinstance(a, dict)]


def cargar_destinos(personas_path, nombres):
    """([(nombre, numero)], problemas). Un nombre sin numero o con dos numeros es un problema: no se adivina."""
    with open(personas_path, encoding="utf-8-sig") as fh:
        datos = json.load(fh)
    if not isinstance(datos, dict):
        raise ValueError("el archivo de personas no es un objeto")
    numeros = datos.get("numeros") or {}
    if not isinstance(numeros, dict):
        raise ValueError("'numeros' no es un objeto")
    destinos, problemas = [], []
    for nombre in nombres:
        buscado = nombre.strip().casefold()
        hallados = [num for num, p in numeros.items()
                    if str((p or {}).get("nombre", "")).strip().casefold() == buscado]
        if not hallados:
            problemas.append("no encuentro a %s en whatsapp_personas.json" % nombre)
        elif len(hallados) > 1:
            problemas.append("hay %d numeros para %s: no elijo uno solo" % (len(hallados), nombre))
        else:
            destinos.append((nombre.strip(), hallados[0]))
    return destinos, problemas


def leer_estado(ruta):
    """(estado, aviso). Un archivo que no es un objeto valido se trata como vacio, y se anota."""
    if not os.path.exists(ruta):
        return {"avisos": {}}, None
    with open(ruta, encoding="utf-8") as fh:
        texto = fh.read()
    try:
        datos = json.loads(texto)
    except ValueError:
        datos = None
    if not isinstance(datos, dict) or not isinstance(datos.get("avisos"), dict):
        return {"avisos": {}}, "el estado de los avisos no es valido: se empieza de cero"
    return datos, None


def _nombre_tmp(ruta):
    return "%s.%d.tmp" % (ruta, os.getpid())


def guardar_estado(ruta, estado):
    os.makedirs(os.path.dirname(os.path.abspath(ruta)), exist_ok=True)
    tmp = _nombre_tmp(ruta)
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(estado, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, ruta)


def _podar(estado, ahora):
    """Quita los avisos que ya terminaron. Devuelve cuantos quito."""
    corte_fin = ahora - timedelta(days=DIAS_RETENER)
    corte_sin_fin = ahora - timedelta(days=DIAS_SIN_FIN)
    quitar = []
    for ident, entrada in estado["avisos"].items():
        entrada = entrada if isinstance(entrada, dict) else {}
        fin = cm.fecha_iso(entrada.get("expires"))
        if fin is not None:
            vence = fin < corte_fin
        else:
            primero = cm.fecha_iso(entrada.get("primer_envio"))
            vence = primero is not None and primero < corte_sin_fin
        if vence:
            quitar.append(ident)
    for ident in quitar:
        del estado["avisos"][ident]
    return len(quitar)


def resolver_hermes():
    """HERMES_EXE, o el hermes del PATH, o el de la instalacion. None si no hay ninguno."""
    exe = (os.environ.get("HERMES_EXE") or "").strip()
    if exe:
        return exe
    encontrado = shutil.which("hermes")
    if encontrado:
        return encontrado
    if os.path.exists(HERMES_RESPALDO):
        return HERMES_RESPALDO
    return None


def enviar_hermes(numero, texto):
    """Manda el texto con hermes send. (ok, detalle). Nunca trae el numero, ni el texto de stderr."""
    exe = resolver_hermes()
    if not exe:
        return False, "no encuentro hermes (HERMES_EXE)"
    kw = {"timeout": TIMEOUT_ENVIO, "stdin": subprocess.DEVNULL, "capture_output": True,
          "text": True, "encoding": "utf-8", "errors": "replace"}
    if sys.platform == "win32":
        kw["creationflags"] = subprocess.CREATE_NO_WINDOW
    try:
        r = subprocess.run([exe, "send", "--to", "whatsapp:" + numero, texto], **kw)
    except subprocess.TimeoutExpired:
        return False, "tardo mas de %d segundos" % TIMEOUT_ENVIO
    except OSError as e:
        return False, e.__class__.__name__
    if r.returncode != 0:
        return False, "codigo %s" % r.returncode
    return True, ""


def obtener_clima(est, recurso):
    """GET real del motor de clima. Devuelve (status, texto)."""
    return cm.pedir_clima(est, recurso)


def _imprimir(texto):
    try:
        print(texto)
    except UnicodeEncodeError:
        print(texto.encode("ascii", "replace").decode("ascii"))


def _anotador(ruta, ahora):
    def anotar(linea):
        linea = enmascarar(linea)
        _imprimir(linea)
        if ruta:
            os.makedirs(os.path.dirname(os.path.abspath(ruta)), exist_ok=True)
            with open(ruta, "a", encoding="utf-8") as fh:
                fh.write("%s %s\n" % (ahora.astimezone(cm.MVD).strftime("%Y-%m-%d %H:%M"), linea))
    return anotar


def _tomar_lock(ruta):
    """True si se tomo el lock. Un lock de mas de LOCK_VIGENCIA_S se reemplaza; uno reciente no."""
    os.makedirs(os.path.dirname(os.path.abspath(ruta)), exist_ok=True)
    for _ in range(3):
        try:
            fd = os.open(ruta, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            try:
                edad = time.time() - os.path.getmtime(ruta)
            except FileNotFoundError:
                continue
            if edad < LOCK_VIGENCIA_S:
                return False
            try:
                os.remove(ruta)
            except FileNotFoundError:
                pass
            continue
        with os.fdopen(fd, "w") as fh:
            fh.write(str(os.getpid()))
        return True
    return False


def _soltar_lock(ruta):
    try:
        os.remove(ruta)
    except FileNotFoundError:
        pass


def correr(*, simular, estado_path, personas_path, nombres, obtener, enviar, ahora=None, log_path=None,
           lock_path=None):
    """Una corrida. Devuelve el codigo de salida (0 bien, 1 con errores). Todo lo externo entra por parametro.
    Con lock_path, toma el lock y lo suelta al terminar (aunque haya una excepcion)."""
    ahora = ahora or datetime.now(timezone.utc)
    anotar = _anotador(log_path, ahora)
    if lock_path is None:
        return _ejecutar(anotar, simular=simular, estado_path=estado_path, personas_path=personas_path,
                         nombres=nombres, obtener=obtener, enviar=enviar, ahora=ahora)
    if not _tomar_lock(lock_path):
        anotar("otra corrida en curso (lock de menos de 15 minutos): salgo sin mandar nada")
        return 0
    try:
        return _ejecutar(anotar, simular=simular, estado_path=estado_path, personas_path=personas_path,
                         nombres=nombres, obtener=obtener, enviar=enviar, ahora=ahora)
    finally:
        _soltar_lock(lock_path)


# Horario de los WhatsApp (pedido de Pedro, 13/12/2026): de 6 a 22, hora de Uruguay. Fuera de horario no se
# manda ni se marca nada: a las 6 sale lo que siga vigente (lo vencido de noche ya no se manda).
HORA_DESDE = 6
HORA_HASTA = 22


def en_horario(ahora):
    return HORA_DESDE <= ahora.astimezone(cm.MVD).hour < HORA_HASTA


def _ejecutar(anotar, *, simular, estado_path, personas_path, nombres, obtener, enviar, ahora):
    errores = 0
    if not simular and not en_horario(ahora):
        anotar("fuera de horario (los WhatsApp salen de %d a %d): no mando nada" % (HORA_DESDE, HORA_HASTA))
        return 0

    try:
        estado, aviso_estado = leer_estado(estado_path)
    except (OSError, ValueError) as e:
        anotar("no pude leer el estado de los avisos (%s): no cambio nada" % e.__class__.__name__)
        return 1
    if aviso_estado:
        anotar(aviso_estado)
    try:
        destinos, problemas = cargar_destinos(personas_path, nombres)
    except (OSError, ValueError) as e:
        anotar("no pude leer la lista de personas (%s): no mando nada" % e.__class__.__name__)
        return 1
    for p in problemas:
        anotar("destinatario: " + p)
    errores += len(problemas)

    # 1. avisos vigentes de cada campo, agrupados por identificador
    vistos = {}
    farmas_ok = 0
    for est in cm.CAMPOS_CLIMA:
        nombre_campo = cs.ESTABLECIMIENTOS[est]["nombre"]
        punto = PUNTOS_CAMPO.get(est)
        if punto is None:
            anotar("%s: no tiene punto en PUNTOS_CAMPO; no puedo avisar" % nombre_campo)
            errores += 1
            continue
        try:
            st, cuerpo = obtener(est, "alertas")
        except Exception as e:  # noqa: BLE001
            anotar("%s: no pude pedir los avisos (%s); no cambio el estado de este campo"
                   % (nombre_campo, e.__class__.__name__))
            errores += 1
            continue
        if st != 200:
            anotar("%s: el servicio de clima contesto %s; no cambio el estado de este campo"
                   % (nombre_campo, st or "sin respuesta"))
            errores += 1
            continue
        try:
            alertas = _lista_alertas(cuerpo)
        except ValueError:
            anotar("%s: la respuesta de avisos no se pudo leer; no cambio el estado de este campo" % nombre_campo)
            errores += 1
            continue
        farmas_ok += 1
        n = 0
        for a in alertas:
            if not _avisa(a, punto):
                continue
            ident = a.get("identifier")
            if not ident:
                anotar("%s: un aviso no trae identificador: lo salteo" % nombre_campo)
                continue
            entrada = vistos.setdefault(ident, {"alerta": a, "campos": []})
            entrada["campos"].append(nombre_campo)
            n += 1
        anotar("%s: %d aviso(s) vigente(s) con el punto del campo adentro" % (nombre_campo, n))

    # 2. cada aviso, a cada persona que todavia no lo tiene
    cambio = False
    mandados = 0
    for ident, entrada in vistos.items():
        a = entrada["alerta"]
        registro = estado["avisos"].get(ident)
        if not isinstance(registro, dict):
            registro = {"expires": a.get("expires"), "primer_envio": ahora.isoformat(), "enviados": []}
        ya = set(registro.get("enviados") or [])
        por_mandar = [(nombre, numero) for nombre, numero in destinos if nombre not in ya]
        if not por_mandar:
            continue
        texto = componer(a, entrada["campos"])
        if simular:
            _imprimir("--- simular: se mandaria a %s\n%s" % (", ".join(n for n, _ in por_mandar), texto))
            continue
        for nombre, numero in por_mandar:
            try:
                ok, detalle = enviar(numero, texto)
            except Exception as e:  # noqa: BLE001
                ok, detalle = False, e.__class__.__name__
            if ok:
                registro.setdefault("enviados", []).append(nombre)
                estado["avisos"][ident] = registro
                guardar_estado(estado_path, estado)
                cambio = True
                mandados += 1
                anotar("aviso '%s' mandado a %s" % (a.get("event"), nombre))
            else:
                errores += 1
                anotar("no se pudo mandar el aviso '%s' a %s (%s): se reintenta en la proxima corrida"
                       % (a.get("event"), nombre, str(detalle or "")[:160]))

    if simular:
        anotar("simular: no se mando nada ni se guardo el estado")
        return 1 if errores else 0

    # 3. olvidar lo que ya termino: si al menos una farm respondio bien
    if farmas_ok > 0:
        podados = _podar(estado, ahora)
        if podados:
            cambio = True
            anotar("olvide %d aviso(s) que ya terminaron" % podados)
    if cambio:
        guardar_estado(estado_path, estado)

    if errores:
        anotar("corrida con %d error(es)" % errores)
        return 1
    anotar("corrida sin errores: %d aviso(s) mandado(s)" % mandados)
    return 0


def main(argv=None, obtener=None, enviar=None, lock_path=LOCK_DEFAULT, log_path=LOG_DEFAULT):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    anotar = _anotador(log_path, datetime.now(timezone.utc))
    try:
        p = argparse.ArgumentParser(description="Avisos de INUMET por WhatsApp (Hermes)")
        p.add_argument("--simular", action="store_true", help="muestra los mensajes y no manda ni guarda nada")
        p.add_argument("--estado", default=ESTADO_DEFAULT, help="archivo de estado (por defecto ~/.potreros)")
        a = p.parse_args(argv)
        nombres = [x.strip() for x in (os.environ.get("HERMES_CLIMA_DESTINOS") or DESTINOS_DEFAULT).split(",")
                   if x.strip()]
        personas = os.environ.get("HERMES_PERSONAS") or PERSONAS_DEFAULT
        return correr(simular=a.simular, estado_path=a.estado, personas_path=personas, nombres=nombres,
                      obtener=obtener or obtener_clima, enviar=enviar or enviar_hermes, log_path=log_path,
                      lock_path=lock_path)
    except Exception as e:  # noqa: BLE001 -- red de seguridad: solo el nombre de la clase, nunca el mensaje
        anotar("error inesperado (%s): corrida cortada, no mando nada mas" % e.__class__.__name__)
        return 1


if __name__ == "__main__":
    sys.exit(main())
