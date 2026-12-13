# -*- coding: utf-8 -*-
"""anotar_trabajo.py -- anota trabajos de campo dictados por Pedro en `eventos_sync`.

Tres cosas, que son las que pide por WhatsApp:
  - *destete*   -> `evento_manejo` tipo "Destete" (potrero, categoria, cantidad, obs). No toca stock.
  - *evento*    -> `evento_manejo` de un trabajo cualquiera: IATF, caravaneo, pesada, recuento, recorrida.
  - *limpieza*  -> `limpieza_punto` (limpieza de un bebedero o un tanque; el punto se busca por nombre).
  - *arreglo* / *tarea* -> `tarea_creada` (Infraestructura/Mantenimiento: algo roto para reparar;
                  con --tema Ganado sirve para programar un trabajo, p. ej. el dia 7 de una IATF).
  - *corregir*  -> `evento_manejo_editado`: rehace un evento de manejo ya cargado (mismo id) cuando se anoto mal.
  - *anular*    -> `evento_manejo_eliminado`: lo deja sin efecto (tombstone por id).
  - *entore-vacas* -> entore_ingreso: suma vacas al entore abierto (IATF con toro, o monta natural). No toca stock.
  - *entore-tacto* -> entore_tacto: un tacto a mano (diagnostico_iatf o final) del entore abierto.

Simula siempre por defecto: para escribir hay que pasar `--aplicar` (y pide el SI; con `--si` no lo pide,
que es lo que usa Hermes despues del OK de Pedro).
"""
import argparse
import datetime
import math
import os
import re
import sys
import unicodedata
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cargar_evento as CE  # noqa: E402

TEMAS = ("Ganado", "Infraestructura", "Mantenimiento", "Otras")
TEMAS_TAREA = {
    "Ganado": ["Inicio de entore", "Fin de entore", "Inicio destete temporario (DT)",
               "Fin destete temporario (DT)", "Destete final", "Otra…"],
    "Infraestructura": ["Alambrado", "Bebedero", "Tajamar", "Portera", "Otra…"],
    "Mantenimiento": ["Limpieza de tanque", "Limpieza de bebedero", "Otra…"],
    "Otras": ["Otra…"],
}


def fecha_prevista(texto):
    """dd/mm/aaaa para una tarea: a diferencia del resto, puede ser futura."""
    import re as _re
    if texto is None:
        return CE.hoy_mvd().strftime("%d/%m/%Y")
    if not _re.match(r"^\d{2}/\d{2}/\d{4}$", texto):
        raise CE.Rechazo("la fecha tiene que ser dd/mm/aaaa (llegó %r)" % texto)
    try:
        datetime.datetime.strptime(texto, "%d/%m/%Y")
    except ValueError:
        raise CE.Rechazo("la fecha %s no existe" % texto)
    return texto


def confirmar(mensaje, log=print):
    """Confirmacion por teclado (solo cuando se corre a mano, sin --si)."""
    try:
        return input(mensaje).strip().upper() == "SI"
    except EOFError:
        return False


def puntos_de(est, pedir_fn, log=print):
    """Los puntos (bebederos, tanques, ...) reconstruidos de los eventos, por nombre en minusculas."""
    from urllib import parse
    q = {"select": "tipo,detalle", "order": "creado_en.asc,id.asc"}
    status, cuerpo = pedir_fn("GET", "eventos_sync?" + parse.urlencode(q, quote_via=parse.quote),
                              establecimiento=est)
    if status != 200:
        raise CE.Rechazo("no pude leer los puntos (HTTP %s)" % status)
    import json
    puntos = {}
    for fila in json.loads(cuerpo or "[]"):
        d = fila.get("detalle") or {}
        pid = d.get("id")
        if not pid:
            continue
        if fila["tipo"] == "punto_creado":
            puntos[pid] = {"id": pid, "nombre": str(d.get("nombre") or "").strip(),
                           "subtipo": str(d.get("subtipo") or d.get("tipo") or "").strip()}
        elif fila["tipo"] == "punto_renombrado" and pid in puntos:
            puntos[pid]["nombre"] = str(d.get("nombre") or "").strip()
        elif fila["tipo"] == "punto_eliminado":
            puntos.pop(pid, None)
    return [p for p in puntos.values() if p["nombre"]]


def buscar_punto(est, texto, pedir_fn):
    """Busca un punto por nombre (o por parte del nombre). Si hay varios, los muestra y no elige."""
    puntos = puntos_de(est, pedir_fn)
    if not puntos:
        raise CE.Rechazo("no encontre ningun punto cargado en %s" % est)
    t = str(texto or "").strip().lower()
    exacto = [p for p in puntos if p["nombre"].lower() == t]
    if len(exacto) == 1:
        return exacto[0]
    parecidos = [p for p in puntos if t and t in p["nombre"].lower()]
    if len(parecidos) == 1:
        return parecidos[0]
    if not parecidos:
        nombres = ", ".join(sorted(p["nombre"] for p in puntos)[:12])
        raise CE.Rechazo("no encuentro el punto '%s'; los que hay son: %s" % (texto, nombres))
    raise CE.Rechazo("'%s' coincide con varios puntos: %s"
                     % (texto, ", ".join(p["nombre"] for p in parecidos)))


def construir_destete(args, est, fecha, pedir_fn):
    if not str(args.potrero or "").strip():
        raise CE.Rechazo("falta --potrero")
    potrero = str(args.potrero).strip()
    detalle = {"id": str(uuid.uuid4()), "tipo": "Destete",
               "usuario": (args.quien or "Hermes").strip()}
    if potrero:
        detalle["potrero"] = potrero
    if args.categoria:
        detalle["categoria"] = str(args.categoria).strip()
    if args.cantidad:
        detalle["cantidad"] = int(args.cantidad)
    if args.obs:
        detalle["obs"] = str(args.obs).strip()
    return CE.evento(est, "evento_manejo", potrero, detalle, fecha), "Destete"


def construir_limpieza(args, est, fecha, pedir_fn):
    if not str(args.punto or "").strip():
        raise CE.Rechazo("falta --punto (el nombre del bebedero o del tanque)")
    p = buscar_punto(est, args.punto, pedir_fn)
    detalle = {"id": str(uuid.uuid4()), "puntoId": p["id"], "puntoNombre": p["nombre"],
               "puntoSubtipo": p["subtipo"], "fecha": fecha, "quien": (args.quien or "").strip(),
               "obs": (args.obs or "").strip(), "usuario": (args.quien or "Hermes").strip()}
    return CE.evento(est, "limpieza_punto", est, detalle, fecha), "Limpieza de %s" % p["nombre"]


def _detalle_tarea(args, fecha, pedir_fn, est, ident=None):
    """El detalle de una tarea (lo comparten el alta `tarea_creada` y la correccion `tarea_editada`)."""
    tema = str(args.tema or "Mantenimiento").strip()
    if tema not in TEMAS:
        raise CE.Rechazo("tema '%s' (tiene que ser uno de: %s)" % (tema, ", ".join(TEMAS)))
    tipo = str(args.tipo_tarea or (TEMAS_TAREA[tema][0])).strip()
    if tipo not in TEMAS_TAREA[tema]:
        raise CE.Rechazo("tipo '%s' no esta en el tema %s (hay: %s)"
                         % (tipo, tema, ", ".join(TEMAS_TAREA[tema])))
    detalle = {"ts": datetime.datetime.now().isoformat(timespec="seconds"),
               "temaGrupo": tema, "tema": str(args.obs or tipo).strip()[:160], "tipo": tipo,
               "fechaPrevista": fecha, "usuario": (args.quien or "Hermes").strip()}
    if ident:
        detalle["id"] = ident
    else:
        detalle["id"] = str(uuid.uuid4())
    if args.punto:
        p = buscar_punto(est, args.punto, pedir_fn)
        detalle["puntoId"] = p["id"]
        detalle["puntoNombre"] = p["nombre"]
    elif args.potrero:
        detalle["potrero"] = str(args.potrero).strip()
    if args.cada_dias:
        detalle["cadaDias"] = int(args.cada_dias)
    if args.obs:
        detalle["obs"] = str(args.obs).strip()
    return detalle


def construir_arreglo(args, est, fecha, pedir_fn):
    detalle = _detalle_tarea(args, fecha, pedir_fn, est)
    return CE.evento(est, "tarea_creada", detalle.get("potrero") or (detalle.get("puntoNombre") or est),
                     detalle, fecha), "%s (%s)" % (detalle["tipo"], detalle["temaGrupo"])


def construir_tarea_corregir(args, est, fecha, pedir_fn):
    """Rehace una tarea ya creada (mismo id): `tarea_editada`. Sirve, por ejemplo, para agregarle repeticion."""
    ident = str(args.event_id or "").strip()
    if not ident:
        raise CE.Rechazo("falta --event-id (el id de la tarea que se corrige)")
    detalle = _detalle_tarea(args, fecha, pedir_fn, est, ident=ident)
    return CE.evento(est, "tarea_editada", detalle.get("potrero") or (detalle.get("puntoNombre") or est),
                     detalle, fecha), "correccion de la tarea %s: %s (%s)" % (ident[:8], detalle["tipo"],
                                                                            detalle["temaGrupo"])


def construir_evento(args, est, fecha, pedir_fn):
    """Un trabajo de campo cualquiera (IATF, caravaneo, pesada, recuento, recorrida...).

    Es un `evento_manejo`: queda en el historial y en el Calendario de la app, y no toca el stock.
    """
    trabajo = str(args.trabajo or "").strip()
    if not trabajo:
        raise CE.Rechazo("falta --trabajo (que se hizo, p. ej. 'IATF - dia 0: colocacion del implante')")
    potrero = str(args.potrero or "").strip()
    detalle = {"id": str(uuid.uuid4()), "tipo": trabajo[:80],
               "usuario": (args.quien or "Hermes").strip()}
    if potrero:
        detalle["potrero"] = potrero
    if args.categoria:
        detalle["categoria"] = str(args.categoria).strip()
    if args.cantidad:
        detalle["cantidad"] = int(args.cantidad)
    if args.obs:
        detalle["obs"] = str(args.obs).strip()
    return CE.evento(est, "evento_manejo", potrero or est, detalle, fecha), trabajo


def construir_corregir(args, est, fecha, pedir_fn):
    """Corrige un evento de manejo ya cargado (mismo id): `evento_manejo_editado`."""
    ident = str(args.event_id or "").strip()
    if not ident:
        raise CE.Rechazo("falta --event-id (el id del evento de manejo que se corrige)")
    trabajo = str(args.trabajo or "").strip()
    if not trabajo:
        raise CE.Rechazo("falta --trabajo (el tipo corregido)")
    potrero = str(args.potrero or "").strip()
    detalle = {"id": ident, "ts": datetime.datetime.now().isoformat(timespec="seconds"),
               "fecha": fecha, "tipo": trabajo[:80], "usuario": (args.quien or "Hermes").strip()}
    if potrero:
        detalle["potrero"] = potrero
    if args.categoria:
        detalle["categoria"] = str(args.categoria).strip()
    if args.cantidad:
        detalle["cantidad"] = int(args.cantidad)
    if args.obs:
        detalle["obs"] = str(args.obs).strip()
    return CE.evento(est, "evento_manejo_editado", potrero or est, detalle, fecha), \
        "correccion de %s" % ident[:8]


def construir_anular(args, est, fecha, pedir_fn):
    """Anula un evento de manejo ya cargado: `evento_manejo_eliminado` (deja el tombstone por id)."""
    ident = str(args.event_id or "").strip()
    if not ident:
        raise CE.Rechazo("falta --event-id (el id del evento de manejo que se anula)")
    detalle = {"id": ident, "ts": datetime.datetime.now().isoformat(timespec="seconds")}
    return CE.evento(est, "evento_manejo_eliminado", est, detalle, fecha), \
        "anulacion de %s" % ident[:8]


def _sin_acentos(texto):
    """Minusculas y sin tildes, para comparar lo que escribe Pedro (IATF, 'monta natural', ...)."""
    t = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode("ascii")
    return t.strip().lower()


def entores_de(est, pedir_fn):
    """Los entores no eliminados, reconstruidos de eventos_sync, con `abierto` (`cerrado` del entore; en un entore
    viejo sin ese dato, la tarea de fin no hecha).

    Cada entore: {id, nombre, fechaInicio, tareaFinId, abierto}. Lo que no es entore (tareas hechas)
    solo sirve para saber si la tarea de fin ya se hizo.
    """
    from urllib import parse
    import json
    q = {"select": "tipo,detalle,creado_en",
         "tipo": "in.(entore,entore_editado,entore_eliminado,tarea_hecha)",
         "order": "creado_en.asc,id.asc"}
    status, cuerpo = pedir_fn("GET", "eventos_sync?" + parse.urlencode(q, quote_via=parse.quote),
                              establecimiento=est)
    if status != 200:
        raise CE.Rechazo("no pude leer los entores (HTTP %s)" % status)
    entores, hechas = {}, set()
    for fila in json.loads(cuerpo or "[]"):
        d = fila.get("detalle") or {}
        tipo = fila.get("tipo")
        if tipo == "tarea_hecha":
            if d.get("id"):
                hechas.add(str(d["id"]))
            continue
        eid = str(d.get("id") or "").strip()
        if not eid:
            continue
        if tipo == "entore_eliminado":
            entores[eid] = {"id": eid, "eliminado": True}
        else:
            fin = str(d.get("tareaFinId") or "").strip() or None
            # 13/12/2026 (decision 6A de Pedro): el cierre es un dato del entore (`cerrado`). Un snapshot de una
            # version vieja de la app no lo trae: se conserva el que ya habia.
            previo = entores.get(eid) or {}
            cerrado = bool(d["cerrado"]) if "cerrado" in d else previo.get("cerrado")
            entores[eid] = {"id": eid, "eliminado": False,
                            "nombre": str(d.get("nombre") or "").strip() or "Entore",
                            "fechaInicio": str(d.get("fechaInicio") or "").strip(),
                            "tareaFinId": fin, "cerrado": cerrado}
    lista = []
    for e in entores.values():
        if e.get("eliminado"):
            continue
        if e.get("cerrado") is not None:
            e["abierto"] = not e["cerrado"]
        else:  # entore viejo, sin cierre propio: abierto mientras la tarea de fin no este hecha
            e["abierto"] = not (e["tareaFinId"] and e["tareaFinId"] in hechas)
        lista.append(e)
    return lista


def _inicio_entore(e):
    """fechaInicio del entore como date (dd/mm/aaaa o aaaa-mm-dd); None si no se puede leer."""
    s = str(e.get("fechaInicio") or "").strip()
    for formato in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.datetime.strptime(s[:10], formato).date()
        except ValueError:
            pass
    return None


def elegir_entore(args, est, pedir_fn, para_tacto=False):
    """Con --entore: el que coincide por nombre (contiene) o por comienzo del id. Si no, el unico candidato.

    Para sumar vacas el candidato es el entore abierto. Para un tacto tambien vale uno ya cerrado: el tacto
    final se hace despues del fin del entore (pedido de Pedro, 29/11/2026). Para que no aparezcan entores
    de otras temporadas, en un tacto se miran los que empezaron hace menos de un año.
    """
    entores = entores_de(est, pedir_fn)
    texto = str(getattr(args, "entore", None) or "").strip()
    if texto:
        t = _sin_acentos(texto)
        hallados = [e for e in entores
                    if t in _sin_acentos(e["nombre"]) or e["id"].lower().startswith(texto.lower())]
        if len(hallados) == 1:
            return hallados[0]
        if not hallados:
            nombres = ", ".join(e["nombre"] for e in entores) or "ninguno"
            raise CE.Rechazo("no encuentro el entore '%s'; los que hay son: %s" % (texto, nombres))
        raise CE.Rechazo("'%s' coincide con varios entores: %s"
                         % (texto, ", ".join("%s (%s)" % (e["nombre"], e["id"][:8]) for e in hallados)))
    if para_tacto:
        desde = CE.hoy_mvd() - datetime.timedelta(days=365)
        candidatos = [e for e in entores if e["abierto"] or ((_inicio_entore(e) or desde) >= desde)]
        que = "de esta temporada"
    else:
        candidatos = [e for e in entores if e["abierto"]]
        que = "abierto"
    if not candidatos:
        raise CE.Rechazo("no hay ningún entore %s: hay que crearlo desde la app (botón Entore)" % que)
    if len(candidatos) > 1:
        raise CE.Rechazo("hay %d entores %s: decime cuál con --entore (%s)"
                         % (len(candidatos), que + ("s" if que == "abierto" else ""),
                            ", ".join("%s (%s)" % (e["nombre"], e["id"][:8]) for e in candidatos)))
    return candidatos[0]


VIAS_ENTORE = {"iatf": "IATF", "ia": "IATF", "inseminacion": "IATF",
               "natural": "Monta natural", "monta natural": "Monta natural", "toro": "Monta natural"}
CLASES_TACTO = {"diagnostico": "diagnostico_iatf", "diagnostico_iatf": "diagnostico_iatf",
                "dx": "diagnostico_iatf", "final": "final", "tacto final": "final"}


def construir_entore_vacas(args, est, fecha, pedir_fn):
    """Suma vacas al entore abierto: `entore_ingreso` (IATF con toro, o monta natural). No toca stock."""
    via_txt = _sin_acentos(args.via)
    if not via_txt:
        raise CE.Rechazo("falta --via (IATF o natural)")
    via = VIAS_ENTORE.get(via_txt)
    if via is None:
        raise CE.Rechazo("la vía %r no es IATF ni monta natural" % args.via)

    caravanas = []
    for tok in re.split(r"[,\s]+", str(args.caravanas or "").strip()):
        if not tok:
            continue
        if not re.fullmatch(r"[0-9]+", tok) or len(tok) < 8:
            raise CE.Rechazo("la caravana %r no es válida (tiene que tener 8 dígitos o más)" % tok)
        c = tok[-8:]
        if not re.fullmatch(r"[0-9]{8}", c):
            raise CE.Rechazo("la caravana %r no es válida (tiene que quedar en 8 dígitos)" % tok)
        if c in caravanas:
            raise CE.Rechazo("la caravana %s está repetida" % c)
        caravanas.append(c)

    if args.cantidad is not None:
        cantidad = CE.cantidad_valida(args.cantidad)
    elif caravanas:
        cantidad = len(caravanas)
    else:
        raise CE.Rechazo("falta --cantidad o --caravanas (cuántas vacas entran al entore)")

    categoria = CE.resolver_categoria(args.categoria or "Vacas")
    potrero = str(args.potrero or "").strip()

    toro = None
    if via == "IATF":
        if not str(args.toro or "").strip():
            raise CE.Rechazo("falta --toro (el nombre del toro de la IATF)")
        precio = None
        if str(args.toro_precio or "").strip():
            try:
                precio = float(str(args.toro_precio).strip().replace(",", "."))
            except ValueError:
                raise CE.Rechazo("el precio de la dosis %r no es un número" % args.toro_precio)
            if not math.isfinite(precio) or precio < 0:
                raise CE.Rechazo("el precio de la dosis tiene que ser un número 0 o mayor (llegó %r)"
                                 % args.toro_precio)
        toro = {"nombre": str(args.toro).strip(),
                "edad": str(args.toro_edad or "").strip() or None,
                "raza": str(args.toro_raza or "").strip() or None,
                "precioDosisUSD": precio}
    elif any(str(x or "").strip() for x in (args.toro, args.toro_edad, args.toro_raza, args.toro_precio)):
        raise CE.Rechazo("el toro se anota solo en la IATF")

    entore = elegir_entore(args, est, pedir_fn)
    detalle = {"id": str(uuid.uuid4()), "entoreId": entore["id"], "fecha": fecha, "via": via,
               "categoria": categoria, "cantidad": cantidad, "caravanas": caravanas, "toro": toro,
               "obs": str(args.obs).strip() if args.obs else None,
               "usuario": (args.quien or "Hermes").strip(),
               "ts": datetime.datetime.now().isoformat(timespec="seconds")}
    if potrero:
        detalle["potrero"] = potrero
    return CE.evento(est, "entore_ingreso", potrero or est, detalle, fecha), \
        "%d vacas al entore %s (%s)" % (cantidad, entore["nombre"], via)


def construir_entore_tacto(args, est, fecha, pedir_fn):
    """Un tacto a mano del entore abierto: `entore_tacto` (diagnostico_iatf o final). No toca stock."""
    clase_txt = _sin_acentos(args.clase)
    if not clase_txt:
        raise CE.Rechazo("falta --clase (diagnostico o final)")
    clase = CLASES_TACTO.get(clase_txt)
    if clase is None:
        raise CE.Rechazo("la clase %r no es diagnostico ni final" % args.clase)
    prenadas = 0 if args.prenadas is None else args.prenadas
    vacias = 0 if args.vacias is None else args.vacias
    if prenadas < 0 or vacias < 0:
        raise CE.Rechazo("preñadas y vacías tienen que ser 0 o más")
    if prenadas == 0 and vacias == 0:
        raise CE.Rechazo("hay que decir cuántas preñadas o vacías (al menos una tiene que ser mayor que 0)")
    categoria = CE.resolver_categoria(args.categoria) if str(args.categoria or "").strip() else None

    entore = elegir_entore(args, est, pedir_fn, para_tacto=True)
    detalle = {"id": str(uuid.uuid4()), "entoreId": entore["id"], "fecha": fecha, "clase": clase,
               "prenadas": prenadas, "vacias": vacias,
               "usuario": (args.quien or "Hermes").strip(),
               "ts": datetime.datetime.now().isoformat(timespec="seconds")}
    if categoria:
        detalle["categoria"] = categoria
    if args.obs:
        detalle["obs"] = str(args.obs).strip()
    return CE.evento(est, "entore_tacto", est, detalle, fecha), \
        "tacto %s del entore %s: %d preñadas, %d vacías" % (clase, entore["nombre"], prenadas, vacias)


CONSTRUCTORES = {"destete": construir_destete, "limpieza": construir_limpieza,
                 "arreglo": construir_arreglo, "tarea": construir_arreglo,
                 "tarea-corregir": construir_tarea_corregir,
                 "evento": construir_evento, "corregir": construir_corregir,
                 "anular": construir_anular,
                 "entore-vacas": construir_entore_vacas, "entore-tacto": construir_entore_tacto}
TAREAS = ("arreglo", "tarea", "tarea-corregir")   # los unicos que pueden programarse para adelante


def main(argv=None):
    ap = argparse.ArgumentParser(description="Anota un trabajo de campo en eventos_sync (simula por defecto).")
    ap.add_argument("--tipo", required=True, choices=sorted(CONSTRUCTORES),
                    help="destete | evento | tarea (arreglo) | tarea-corregir | limpieza | corregir | anular | "
                         "entore-vacas | entore-tacto")
    ap.add_argument("--event-id", dest="event_id", help="con corregir/anular: el id del evento de manejo")
    ap.add_argument("--establecimiento", default="la_vuelta",
                    choices=("la_vuelta", "maria_laura", "pone_chico"))
    ap.add_argument("--fecha", "--fecha-prevista", dest="fecha",
                    help="dd/mm/aaaa (por defecto hoy). En tarea/arreglo es la fecha prevista de la tarea")
    ap.add_argument("--potrero")
    ap.add_argument("--categoria")
    ap.add_argument("--cantidad", type=int)
    ap.add_argument("--trabajo", help="con --tipo evento: que se hizo (IATF, caravaneo, pesada, ...)")
    ap.add_argument("--punto", help="nombre del punto (bebedero, tanque, ...)")
    ap.add_argument("--tema", help="Ganado | Infraestructura | Mantenimiento | Otras") 
    ap.add_argument("--tipo-tarea", dest="tipo_tarea", help="el tipo dentro del tema")
    ap.add_argument("--cada-dias", dest="cada_dias", type=int)
    ap.add_argument("--entore", help="con entore-vacas / entore-tacto: nombre (o comienzo del id) del entore; "
                                     "hace falta solo si hay más de uno abierto")
    ap.add_argument("--via", help="con entore-vacas: IATF o natural")
    ap.add_argument("--caravanas", help="con entore-vacas: caravanas separadas por coma o espacio")
    ap.add_argument("--toro", help="con entore-vacas por IATF: nombre del toro")
    ap.add_argument("--toro-edad", dest="toro_edad", help="con IATF: edad del toro, p. ej. '4 años'")
    ap.add_argument("--toro-raza", dest="toro_raza", help="con IATF: raza del toro")
    ap.add_argument("--toro-precio", dest="toro_precio", help="con IATF: USD por dosis, p. ej. 12,5")
    ap.add_argument("--clase", help="con entore-tacto: diagnostico | final")
    ap.add_argument("--prenadas", type=int, help="con entore-tacto: vacas preñadas")
    ap.add_argument("--vacias", type=int, help="con entore-tacto: vacas vacías")
    ap.add_argument("--quien", help="quien lo hizo (texto libre)")
    ap.add_argument("--obs")
    ap.add_argument("--aplicar", action="store_true", help="ESCRIBE en la base real")
    ap.add_argument("--si", action="store_true", help="no pide el SI por teclado")
    args = ap.parse_args(argv)

    est = args.establecimiento
    fecha = args.fecha or CE.hoy_mvd().strftime("%d/%m/%Y")
    try:
        if args.fecha:
            # destete y limpieza son hechos (no futuros); la tarea puede programarse para adelante
            fecha = fecha_prevista(args.fecha) if args.tipo in TAREAS else CE.fecha_dmy(args.fecha)
        evento_, titulo = CONSTRUCTORES[args.tipo](args, est, fecha, CE.pedir)
    except CE.Rechazo as e:
        print("NO SE CARGA: %s." % e, file=sys.stderr)
        return 1
    except RuntimeError as e:
        print("ERROR: %s. No se escribió nada." % e, file=sys.stderr)
        return 2

    print("Trabajo para anotar: %s — %s — %s" % (titulo, est, fecha))
    print("Tipo de evento: %s" % evento_["tipo"])
    print("Detalle: %s" % evento_["detalle"])
    if not args.aplicar:
        print("")
        print("Nada se escribió. Para anotarlo: el mismo comando con --aplicar (pide el SI).")
        return 0
    if not args.si and not confirmar("Escribí SI para confirmar: "):
        print("No se cargó: no se escribió SI.")
        return 1
    return CE.escribir(est, evento_, CE.pedir)


if __name__ == "__main__":
    sys.exit(main())
