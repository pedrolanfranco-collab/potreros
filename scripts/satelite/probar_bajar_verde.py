"""Pruebas de bajar_verde.py con red falsa y bandas inventadas. No toca la red ni la base."""
import base64, datetime as dt, io, json, os, sys, tempfile
os.environ["SUPABASE_SECRET_KEY"] = "sb_secret_prueba"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import bajar_verde as v

fallas = 0
def chequear(nombre, ok, detalle=""):
    global fallas
    print(("  OK  " if ok else "  MAL ") + nombre + ("" if ok else " -- %s" % (detalle,)))
    fallas += not ok

HOY = dt.date(2026, 12, 23)

class Red:
    def __init__(self, fechas, ya=(), st_get=200, vacio=False):
        self.fechas, self.ya, self.st_get, self.vacio, self.subidas, self.catalogo = fechas, ya, st_get, vacio, [], []
    def pedir(self, metodo, url, datos=None, cab=None):
        if url == v.CATALOGO:
            c = json.loads(datos); self.catalogo.append((c, cab))
            tes = "T21JXF" if c["intersects"]["coordinates"][0] == -55.45 else "T21HWE"
            f = [{"id": "S2_%s_%s" % (t, d), "properties": {"datetime": d + "T13:00:00Z"},
                  "assets": {k: {"href": d} for k in ("red", "nir", "scl")}} for d in self.fechas for t in (tes, "T99ZZZ")]
            return 200, json.dumps({"features": f}).encode()
        if metodo == "GET":
            return self.st_get, json.dumps([{"fecha": d} for d in self.ya]).encode()
        filas = json.loads(datos); self.subidas += filas
        return 201, json.dumps([] if self.vacio else [{"fecha": filas[0]["fecha"]}]).encode()

def bandas(assets, g):
    """NDVI 0,6 parejo; las fechas del 20 tienen una nube grande y la del 12 una de un pixel."""
    forma = (g["alto"], g["ancho"])
    red, nir, scl = np.full(forma, .1), np.full(forma, .4), np.full(forma, 4.)
    if assets["red"]["href"].endswith("-20"):
        scl[: forma[0] // 2] = 9
    if assets["red"]["href"].endswith("-12"):
        scl[forma[0] // 2, forma[1] // 2] = 9
    return red, nir, scl

def correr(red, *args, leer=bandas, estado=None):
    avisos = []
    d = tempfile.mkdtemp()
    est = estado or os.path.join(d, "e.json")
    cod = v.principal([*args, "--estado", est, "--log", os.path.join(d, "l.log")], http=red, hoy=HOY,
                      avisar=lambda *a: avisos.append(a), leer=leer)
    return cod, avisos, est

red = Red(["2026-12-10", "2026-12-12", "2026-12-20"], ya=["2026-12-10"])
cod, avisos, est = correr(red)
sub = [(f["establecimiento"], f["fecha"]) for f in red.subidas]
chequear("sube solo la limpia y nueva, en los dos campos", sorted(sub) == [("la_vuelta", "2026-12-12"), ("maria_laura", "2026-12-12")], sub)
chequear("sale con 0 y sin avisos", cod == 0 and not avisos)
chequear("al catalogo no le manda claves ni potreros", all("apikey" not in c[1] and len(json.dumps(c[0])) < 300 for c in red.catalogo))
f = next(x for x in red.subidas if x["establecimiento"] == "la_vuelta")
chequear("estan los 33 potreros de La Vuelta, incluido el doble 1+2", len(f["potreros"]) == 33 and "1+2" in f["potreros"], len(f["potreros"]))
chequear("NDVI (0,4-0,1)/(0,4+0,1) = 0,6", f["potreros"]["CERRO"] == {"prom": .6, "flojo": .6, "mejor": .6}, f["potreros"]["CERRO"])
im = Image.open(io.BytesIO(base64.b64decode(f["imagen"].split(",")[1]))).convert("RGBA")
a = np.array(im)
chequear("imagen: transparente en la esquina, pintada en un potrero y con hueco en la nube", a[0, 0, 3] == 0 and (a[..., 3] == 255).any(), a.shape)
esperado = [np.interp(.6, [e[0] for e in v.ESCALA], [e[1][i] for e in v.ESCALA]) for i in range(3)]
color = a[a[..., 3] == 255][0][:3]
chequear("el color es el de la escala", max(abs(color - esperado)) < 8, (color, esperado))
(s, o), (n, e) = f["limites"]
chequear("limites en orden sur-oeste, norte-este", s < n < -31 and o < e < -55, f["limites"])

leidas = []
red2 = Red(["2026-12-20"])
correr(red2, estado=est, leer=lambda x, g: leidas.append(1) or bandas(x, g))
chequear("una fecha con nubes no se vuelve a bajar", not leidas)

m = np.zeros((41, 41), bool); m[20, 20] = True
g = v.agrandar(m, 5)
chequear("agrandar: cuadrado de 11 x 11 centrado", g.sum() == 121 and g[15, 15] and g[25, 25] and not g[14, 20] and not g[26, 20], g.sum())
m = np.zeros((9, 9), bool); m[0, 0] = True
chequear("agrandar en el borde no da la vuelta", v.agrandar(m, 2).sum() == 9)

red3 = Red(["2026-12-12"])
cod, _, est3 = correr(red3, "--simular")
chequear("--simular no escribe ni guarda estado", cod == 0 and not red3.subidas and not os.path.exists(est3))

def rompe(x, g):
    if g["limites"][0][1] < -56: raise ValueError("x")
    return bandas(x, g)
red4 = Red(["2026-12-12"])
cod, avisos, est4 = correr(red4, leer=rompe)
chequear("si falla un campo, el otro se sube y sale con 1", cod == 1 and [x["establecimiento"] for x in red4.subidas] == ["la_vuelta"])
chequear("la primera falla no avisa", not avisos)
chequear("la segunda seguida avisa", len(correr(Red(["2026-12-12"]), leer=rompe, estado=est4)[1]) == 1)
chequear("la tercera igual no repite", not correr(Red(["2026-12-12"]), leer=rompe, estado=est4)[1])
chequear("Supabase que contesta vacio es falla", correr(Red(["2026-12-12"], vacio=True))[0] == 1)
chequear("Supabase que no deja leer es falla", correr(Red(["2026-12-12"], st_get=401))[0] == 1)

print("\n%s" % ("%d fallaron" % fallas if fallas else "Todo OK"))
sys.exit(1 if fallas else 0)
