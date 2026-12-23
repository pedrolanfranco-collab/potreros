"""Baja fotos de Sentinel-2 y sube el verde (NDVI) de cada potrero a Supabase (tabla verde_satelite).

    python scripts/satelite/bajar_verde.py                      # corrida diaria (tarea programada, 9:20)
    python scripts/satelite/bajar_verde.py --simular            # hace todo menos escribir, guardar estado y avisar
    python scripts/satelite/bajar_verde.py --desde 2026-10-01   # primera carga

Que hace (La Vuelta y Maria Laura, PC):
  - Pide a Earth Search (catalogo publico, sin cuenta) las fotos de los ultimos 20 dias.
  - Saltea las que ya estan en Supabase y las que tienen 5 % o mas del campo con nubes o sombra: el borde de una nube baja
    el indice y parece falta de pasto. La mascara de nubes se agranda 150 m antes de contar.
  - Pinta el NDVI recortado a los potreros y guarda la imagen y un resumen por potrero (upsert, clave privada).

El satelite ve todo lo verde (tambien arboles) y no mide kilos de pasto. Al catalogo se le manda un punto redondeado
de la zona, no los potreros. Necesita las librerias de requirements.txt (el instalador arma su propio entorno).

Avisos (ntfy y WhatsApp por Hermes): solo fallas, una vez por mensaje distinto, a partir de la segunda corrida
seguida que falla; y si pasan 45 dias sin foto limpia. Estado en ~/.potreros/satelite_estado.json, log en
~/.potreros/satelite.log. Exit: 0 = bien o nada nuevo; 1 = falla.
"""
import argparse
import base64
import datetime as dt
import io
import json
import math
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))
sys.path.insert(0, os.path.join(RAIZ, "scripts", "ipasto"))
import bajar_crecimiento as base  # noqa: E402  (avisos, log, estado, transporte y clave privada)

FallaUrgente = base.FallaUrgente
CATALOGO = "https://earth-search.aws.element84.com/v1/search"
COLECCION = "sentinel-2-c1-l2a"
CAMPOS = {"la_vuelta": {"config": "la-vuelta.js", "tesela": "T21JXF", "punto": [-55.45, -31.4]},
          "maria_laura": {"config": "maria-laura.js", "tesela": "T21HWE", "punto": [-56.4, -31.95]}}
DIAS_ATRAS = 20
DIAS_SIN_FOTO = 45
NUBE_MAX = 5.0                          # % del campo tapado (con la mascara agrandada); lo tapado queda sin color
AGRANDAR_M = 150
PASO_M = 10
MALAS = (0, 1, 3, 8, 9, 10, 11)         # SCL: sin dato, saturado, sombra de nube, nubes, cirros, nieve
RADIO = 6378137.0
# Escala fija: el mismo color quiere decir lo mismo en todas las fechas. La leyenda de la app usa estos colores.
ESCALA = [(.25, (125, 60, 30)), (.45, (205, 135, 70)), (.58, (245, 222, 150)),
          (.70, (165, 205, 110)), (.80, (70, 150, 60)), (.90, (12, 75, 35))]


def potreros_de(establecimiento):
    """[(nombre, coords)] de la config de la app."""
    ruta = os.path.join(RAIZ, "template", "configs", CAMPOS[establecimiento]["config"])
    with open(ruta, encoding="utf-8") as fh:
        texto = fh.read()
    marca = '"potrerosGeo":'
    i = texto.find(marca)
    if i < 0:
        raise FallaUrgente("no encontré potrerosGeo en la config de %s" % establecimiento)
    resto = texto[i + len(marca):].lstrip()
    geo, _ = json.JSONDecoder().raw_decode(resto)
    return [(p["nombre"], p["coords"]) for p in geo if len(p.get("coords") or []) >= 3]


# ---------------------------------------------------------------- catalogo
def buscar_fotos(transp, establecimiento, desde, hasta):
    """{fecha: {banda: url}} de la tesela del campo, de la mas vieja a la mas nueva."""
    campo = CAMPOS[establecimiento]
    cuerpo = json.dumps({"collections": [COLECCION], "limit": 200,
                         "intersects": {"type": "Point", "coordinates": campo["punto"]},
                         "datetime": "%sT00:00:00Z/%sT23:59:59Z" % (desde, hasta)}).encode("utf-8")
    st, resp = transp.pedir("POST", CATALOGO, cuerpo, {"Content-Type": "application/json"})
    if st != 200:
        raise FallaUrgente("el catálogo de fotos contestó %s" % st)
    fotos = {}
    for f in json.loads(resp.decode("utf-8")).get("features") or []:
        a = f.get("assets") or {}
        if campo["tesela"] in f.get("id", "") and all(k in a for k in ("red", "nir", "scl")):
            fotos.setdefault(f["properties"]["datetime"][:10], {k: a[k] for k in ("red", "nir", "scl")})
    return dict(sorted(fotos.items()))


# ---------------------------------------------------------------- cuentas
def a_mercator(lat, lon):
    return (math.radians(lon) * RADIO, RADIO * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))


def grilla_de(potreros):
    """Rectangulo del campo en Web Mercator (la proyeccion del mapa) con pixeles de ~10 m reales."""
    pol = {n: [a_mercator(a, b) for a, b in c] for n, c in potreros}
    xs = [x for p in pol.values() for x, _ in p]
    ys = [y for p in pol.values() for _, y in p]
    lats = [a for _, c in potreros for a, _ in c]
    lons = [b for _, c in potreros for _, b in c]
    paso = PASO_M / math.cos(math.radians(sum(lats) / len(lats)))
    caja = (min(xs), min(ys), max(xs), max(ys))
    return {"pol": pol, "caja": caja, "paso": paso,
            "ancho": max(1, round((caja[2] - caja[0]) / paso)), "alto": max(1, round((caja[3] - caja[1]) / paso)),
            "limites": [[min(lats), min(lons)], [max(lats), max(lons)]]}


def leer_bandas(assets, g):
    """(red, nir, scl) en la grilla: reflectancia en red y nir, clase en scl. Baja solo el pedazo del campo."""
    import numpy as np
    import rasterio
    from rasterio.transform import from_bounds
    from rasterio.warp import Resampling, reproject, transform_bounds
    destino = from_bounds(*g["caja"], g["ancho"], g["alto"])
    salida = []
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", AWS_NO_SIGN_REQUEST="YES",
                      GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_RETRY_DELAY="2"):
        for banda in ("red", "nir", "scl"):
            with rasterio.open(assets[banda]["href"]) as d:
                x0, y0, x1, y1 = transform_bounds("EPSG:3857", d.crs, *g["caja"])
                v = rasterio.windows.from_bounds(x0 - 60, y0 - 60, x1 + 60, y1 + 60, d.transform)
                v = v.round_offsets().round_lengths()
                a = d.read(1, window=v).astype("float32")
                out = np.zeros((g["alto"], g["ancho"]), "float32")
                reproject(a, out, src_transform=d.window_transform(v), src_crs=d.crs, dst_transform=destino,
                          dst_crs="EPSG:3857", resampling=Resampling.nearest)
            if banda != "scl":
                info = (assets[banda].get("raster:bands") or [{}])[0]
                sin_dato = out == 0
                out = out * info.get("scale", 0.0001) + info.get("offset", 0)
                out[sin_dato] = np.nan
            salida.append(out)
    return salida


def agrandar(mascara, pixeles):
    """Agranda la mascara en un cuadrado de `pixeles` para cada lado."""
    import numpy as np
    m = mascara.copy()
    for eje in (0, 1):
        ac = np.cumsum(np.pad(m.astype("int32"), [(pixeles + 1, pixeles) if e == eje else (0, 0) for e in (0, 1)]), axis=eje)
        n = m.shape[eje]
        m = (np.take(ac, range(2 * pixeles + 1, 2 * pixeles + 1 + n), eje) - np.take(ac, range(0, n), eje)) > 0
    return m


def mascaras_de(g):
    """{potrero: mascara} con los pixeles de adentro."""
    import numpy as np
    from PIL import Image, ImageDraw
    x0, _, x1, y1 = g["caja"]
    fx, fy = g["ancho"] / (x1 - x0), g["alto"] / (g["caja"][3] - g["caja"][1])
    out = {}
    for n, p in g["pol"].items():
        im = Image.new("1", (g["ancho"], g["alto"]))
        ImageDraw.Draw(im).polygon([((x - x0) * fx - .5, (y1 - y) * fy - .5) for x, y in p], fill=1, outline=1)
        out[n] = np.array(im, dtype=bool)
    return out


def calcular(bandas, g, mascaras):
    """(% tapado del campo, {potrero: resumen}, ndvi, mascara valida)."""
    import numpy as np
    red, nir, scl = bandas
    campo = np.any(list(mascaras.values()), axis=0)
    suma = nir + red
    with np.errstate(invalid="ignore", divide="ignore"):
        ndvi = np.where(suma > 0.001, (nir - red) / suma, np.nan)
    ndvi = np.clip(ndvi, -1, 1)
    malos = agrandar(np.isin(np.rint(scl), MALAS), AGRANDAR_M // PASO_M) | ~np.isfinite(ndvi)
    nube = 100.0 * float(malos[campo].mean())
    resumen = {}
    for n, m in mascaras.items():
        v = ndvi[m & ~malos]
        if m.sum() and len(v) >= 0.5 * m.sum():
            resumen[n] = {"prom": round(float(v.mean()), 2), "flojo": round(float(np.percentile(v, 10)), 2),
                          "mejor": round(float(np.percentile(v, 90)), 2)}
    return nube, resumen, ndvi, campo & ~malos


def pintar(ndvi, valido):
    """PNG con paleta (64 colores y transparente afuera) como data URL."""
    import numpy as np
    from PIL import Image
    lo, hi, n = ESCALA[0][0], ESCALA[-1][0], 64
    idx = np.where(valido, 1 + np.rint((np.clip(np.nan_to_num(ndvi), lo, hi) - lo) / (hi - lo) * (n - 1)), 0).astype("uint8")
    niveles = np.linspace(lo, hi, n)
    paleta = [0, 0, 0]
    canales = [np.interp(niveles, [e[0] for e in ESCALA], [e[1][i] for e in ESCALA]) for i in range(3)]
    for k in range(n):
        paleta += [int(round(c[k])) for c in canales]
    im = Image.fromarray(idx)
    im.putpalette(paleta)
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True, transparency=0)
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode("ascii")


# ---------------------------------------------------------------- Supabase
def fechas_guardadas(transp, clave, establecimiento, desde):
    st, cuerpo = transp.pedir("GET", base.SUPABASE_URL + "/rest/v1/verde_satelite?establecimiento=eq.%s"
                              "&fecha=gte.%s&select=fecha&order=fecha.desc&limit=1000" % (establecimiento, desde),
                              None, base.cab_supabase(clave))
    if st != 200:
        raise FallaUrgente("Supabase contestó %s al leer verde_satelite" % st)
    return {f["fecha"] for f in json.loads(cuerpo.decode("utf-8") or "[]")}


def guardar(transp, clave, fila):
    cab = dict(base.cab_supabase(clave))
    cab.update({"Content-Type": "application/json", "Prefer": "resolution=merge-duplicates,return=representation"})
    st, cuerpo = transp.pedir("POST", base.SUPABASE_URL + "/rest/v1/verde_satelite?select=fecha",
                              json.dumps([fila]).encode("utf-8"), cab)
    if st not in (200, 201):
        raise FallaUrgente("Supabase contestó %s al guardar una foto de satélite" % st)
    if len(json.loads(cuerpo.decode("utf-8") or "[]")) != 1:
        raise FallaUrgente("Supabase no guardó la foto de satélite (RLS o clave)")


# ---------------------------------------------------------------- flujo
def correr(args, transp, hoy, avisar, estado, leer):
    """Cada campo por separado: si uno falla, el otro igual se hace."""
    fallas = []
    for est in ([args.establecimiento] if args.establecimiento else sorted(CAMPOS)):
        try:
            correr_campo(est, args, transp, hoy, avisar, estado.setdefault(est, {}), leer)
        except Exception as e:
            fallas.append("%s: %s" % (est, str(e) if isinstance(e, FallaUrgente) else "falla inesperada (%s)" % type(e).__name__))
    if fallas:
        raise FallaUrgente("; ".join(fallas))


def correr_campo(est, args, transp, hoy, avisar, estado, leer):
    clave, problema = base.clave_privada(base.leer_env(base.ruta_env()))
    if problema:
        raise FallaUrgente(problema)
    base._secretos[:] = [clave]
    desde = args.desde or (hoy - dt.timedelta(days=DIAS_ATRAS)).isoformat()
    # con --simular tambien se lee: asi muestra lo que de verdad subiria (salvo --sin-base, antes de crear la tabla)
    ya = set() if args.sin_base else fechas_guardadas(transp, clave, est, desde)
    fotos = buscar_fotos(transp, est, desde, hoy.isoformat())
    g = grilla_de(potreros_de(est))
    mascaras = mascaras_de(g)
    descartadas = estado.setdefault("con_nubes", {})
    subidas = 0
    for fecha, assets in fotos.items():
        if fecha in ya or (fecha in descartadas and not args.desde):
            continue
        nube, resumen, ndvi, valido = calcular(leer(assets, g), g, mascaras)
        if nube >= NUBE_MAX:
            descartadas[fecha] = round(nube)
            # las fechas con nubes no se vuelven a bajar en la corrida diaria
            base.anotar("%s %s: con nubes sobre el campo (%d %%), no se usa" % (est, fecha, round(nube)))
            continue
        fila = {"establecimiento": est, "fecha": fecha, "imagen": pintar(ndvi, valido), "limites": g["limites"],
                "potreros": resumen, "nube": round(nube, 1)}
        if args.simular:
            base.anotar("SIMULAR: subiría %s %s (%d KB, %d potreros)" % (est, fecha, len(fila["imagen"]) // 1024, len(resumen)))
            if args.guardar_en:
                with open(os.path.join(args.guardar_en, est + "_" + fecha + ".json"), "w", encoding="utf-8") as fh:
                    json.dump(fila, fh)
        else:
            guardar(transp, clave, fila)
            base.anotar("subida %s %s (%d potreros)" % (est, fecha, len(resumen)))
        subidas += 1
        estado["ultima_foto"] = max(fecha, estado.get("ultima_foto") or "")
        estado["aviso_45"] = False
    corte = (hoy - dt.timedelta(days=60)).isoformat()
    estado["con_nubes"] = {f: n for f, n in descartadas.items() if f >= corte}
    if ya:
        estado["ultima_foto"] = max(max(ya), estado.get("ultima_foto") or "")
    if not subidas:
        base.anotar("%s: sin fotos nuevas limpias" % est)
    ultima = estado.setdefault("ultima_foto", hoy.isoformat())
    dias = (hoy - dt.date.fromisoformat(ultima)).days
    if dias > DIAS_SIN_FOTO and not estado.get("aviso_45") and not args.simular:
        avisar("Mapa verde: sin fotos nuevas", "%s: hace %d días que no hay una foto de satélite sin nubes." % (est, dias), False)
        estado["aviso_45"] = True
    return 0


def principal(argv=None, http=None, hoy=None, avisar=None, leer=None):
    ap = argparse.ArgumentParser(description="Baja el verde por satélite y lo sube a Supabase.")
    ap.add_argument("--simular", action="store_true", help="hace todo menos escribir, guardar estado y avisar")
    ap.add_argument("--sin-base", action="store_true", help="con --simular: no lee Supabase (antes de crear la tabla)")
    ap.add_argument("--guardar-en", help="con --simular: carpeta donde dejar las filas en .json")
    ap.add_argument("--desde", metavar="AAAA-MM-DD", help="primera carga: fotos desde esa fecha")
    ap.add_argument("--establecimiento", choices=sorted(CAMPOS), default=None, help="solo ese campo (por defecto, todos)")
    ap.add_argument("--estado", default=None)
    ap.add_argument("--log", default=None)
    args = ap.parse_args(argv)
    if args.desde:
        try:
            args.desde = dt.date.fromisoformat(args.desde).isoformat()
        except ValueError:
            ap.error("--desde tiene que ser AAAA-MM-DD")
    if (args.sin_base or args.guardar_en) and not args.simular:
        ap.error("--sin-base y --guardar-en van solo con --simular")
    base._RUTA_LOG = args.log or base.ruta_en_potreros("satelite.log")
    ruta = args.estado or base.ruta_en_potreros("satelite_estado.json")
    avisar = avisar or base.avisar_todos
    estado = base.cargar_estado(ruta)
    try:
        correr(args, http or base.Transporte(), hoy or dt.date.today(), avisar, estado, leer or leer_bandas)
        estado.update({"fallas": 0, "ultimo_error": None})
        codigo = 0
    except Exception as e:
        mensaje = base.redactar(str(e)) if isinstance(e, FallaUrgente) else "falla inesperada (%s)" % type(e).__name__
        base.anotar("FALLA: " + mensaje)
        estado["fallas"] = estado.get("fallas", 0) + 1
        if not args.simular and estado["fallas"] >= 2 and estado.get("ultimo_error") != mensaje:
            avisar("Mapa verde: falla", mensaje, True)
            estado["ultimo_error"] = mensaje
        codigo = 1
    if not args.simular:
        base.guardar_estado(ruta, estado)
    return codigo


if __name__ == "__main__":
    sys.exit(principal())
