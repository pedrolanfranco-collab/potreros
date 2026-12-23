"""Prepara la base de proyección a partir de un Excel de egresos y del JSON del BROU."""

import argparse
import base64
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal, DecimalException, ROUND_HALF_UP
import json
import os
from pathlib import Path
import re
import sys
from urllib import error, request
from zipfile import BadZipFile


SUPABASE = "https://skkknfjpwcstefcroqjt.supabase.co"
RPC = "/rest/v1/rpc/gestion_proy_reemplazar_base"
VARIABLE_CLAVE = "SUPABASE_SECRET_KEY"
EXCEL = Path("01 Carpetas Verdes/Registros/Egresos USD 2025-2026 (Zureo + BCU).xlsx")
BROU = Path("02 Contabilidad/BROU")
PATRON_BROU = re.compile(r"BROU_Base_Prestamos_(\d{4}-\d{2}-\d{2})(?: \(\d+\))?\.json")
# Se cargan también las cuotas recién vencidas: si el último saldo es anterior, la página todavía las tiene que restar.
DIAS_ATRAS = 60
CENTAVO = Decimal("0.01")
EXCLUIDOS = {
    "Amortización Deudas BROU", "Pago de Intereses Deudas BROU", "Compra de vacunos",
    "Compra de lanares", "Compra de ganado lechero", "Compra de otros animales",
    "Inversiones", "Nuevos Préstamos Financieros", "No entra",
}
GRUPOS = {
    rubro: "campo" for rubro in (
        "Sueldos, jornales, cargas sociales y manutención", "Honorarios y servicios asimilables",
        "Comisiones de compra y venta", "Servicios de terceros", "Esquila", "Sanidad",
        "Raciones", "Riego", "Semillas y fertilizantes", "Alambrados",
        "Energía, combustibles y lubricantes", "Repuestos, reparaciones y mantenimiento",
        "Seguros", "Fletes y locomoción", "Arrendamientos, pastoreos, aparcerías, etc.",
        "Otros egresos operativos", "Otros egresos no operativos",
    )
}
GRUPOS.update({"Impuestos, tasas y contribuciones": "impuestos", "Retiros de la familia": "familia"})


def carpeta_gestion():
    onedrive = os.environ.get("OneDrive")
    if not onedrive:
        raise ValueError("Falta la variable OneDrive. Indicá las rutas con --excel y --brou.")
    return Path(onedrive) / "Gestion Ganadera"


def brou_mas_nuevo(carpeta):
    candidatos = []
    for ruta in carpeta.glob("BROU_Base_Prestamos_*.json"):
        nombre = PATRON_BROU.fullmatch(ruta.name)
        if nombre and ruta.is_file():
            try:
                candidatos.append((date.fromisoformat(nombre[1]), ruta.stat().st_mtime, ruta))
            except ValueError:
                continue
    if not candidatos:
        raise ValueError(f"No hay archivos BROU_Base_Prestamos_AAAA-MM-DD.json en {carpeta}.")
    return max(candidatos)[2]


def numero(valor):
    if isinstance(valor, (int, float, Decimal)) and not isinstance(valor, bool):
        monto = Decimal(str(valor))
        if monto.is_finite():
            return monto
    return None


def fecha_excel(valor):
    if isinstance(valor, datetime):
        return valor.date()
    return valor if isinstance(valor, date) else None


def fila(tipo, grupo, rubro, mes=None, fecha=None, monto=None):
    return {"tipo": tipo, "grupo": grupo, "rubro": rubro, "mes": mes,
            "fecha": fecha.isoformat() if fecha is not None else None, "monto_usd": monto}


def leer_gastos(ruta):
    try:
        from openpyxl import load_workbook
        from openpyxl.utils.exceptions import InvalidFileException
    except ImportError:
        raise ValueError("Hace falta openpyxl para leer el Excel.") from None
    try:
        libro = load_workbook(ruta, read_only=True, data_only=True)
    except (BadZipFile, InvalidFileException):
        raise ValueError(f"El archivo no es un Excel .xlsx válido: {ruta}.") from None
    try:
        if not {"Detalle", "Resumen"}.issubset(libro.sheetnames):
            raise ValueError("El Excel debe tener las hojas Detalle y Resumen.")
        detalle = libro["Detalle"].values
        encabezado = next(detalle, ())
        columnas = ("Fecha", "Fila del balance", "USD")
        if any(encabezado.count(columna) != 1 for columna in columnas):
            raise ValueError("Detalle debe tener una columna Fecha, una Fila del balance y una USD.")
        col_fecha, col_rubro, col_usd = (encabezado.index(columna) for columna in columnas)
        por_mes = defaultdict(Decimal)
        totales = defaultdict(Decimal)
        incompletas = 0
        for valores in detalle:
            if all(valor is None for valor in valores):
                continue
            rubro = str(valores[col_rubro] or "").strip()
            if rubro in EXCLUIDOS:
                continue
            if rubro not in GRUPOS:
                raise ValueError(f"Rubro desconocido en Detalle: {rubro or '(vacío)'}.")
            fecha = fecha_excel(valores[col_fecha])
            usd = numero(valores[col_usd])
            if fecha is None or usd is None:
                incompletas += 1
                continue
            por_mes[rubro, fecha.month] += usd
            totales[rubro] += usd
        if incompletas:
            raise ValueError(f"Detalle tiene {incompletas} fila(s) sin fecha o USD válido.")

        resumen = defaultdict(Decimal)
        for valor_rubro, valor_usd in libro["Resumen"].iter_rows(max_col=2, values_only=True):
            usd = numero(valor_usd)
            if usd is not None:
                rubro = str(valor_rubro or "").strip()
                if rubro not in EXCLUIDOS:
                    resumen[rubro] += usd
        for rubro in sorted(totales.keys() | resumen.keys()):
            detalle_usd = totales.get(rubro, Decimal(0))
            resumen_usd = resumen.get(rubro, Decimal(0))
            if rubro in totales and rubro not in resumen:
                raise ValueError(f"{rubro} no tiene un importe numérico en Resumen.")
            if abs(detalle_usd - resumen_usd) > 1:
                raise ValueError(f"{rubro} no cierra con Resumen. Detalle: {detalle_usd:.2f} USD, "
                                 f"Resumen: {resumen_usd:.2f} USD.")
    finally:
        libro.close()

    filas = []
    for (rubro, mes), usd in sorted(por_mes.items()):
        monto = usd.quantize(CENTAVO, rounding=ROUND_HALF_UP)
        if monto:
            filas.append(fila("gasto", GRUPOS[rubro], rubro, mes=mes, monto=monto))
    return filas


def fecha_brou(valor, campo):
    try:
        return datetime.strptime(valor, "%d/%m/%Y").date()
    except (TypeError, ValueError):
        raise ValueError(f"Fecha inválida en {campo} del JSON del BROU.") from None


def leer_prestamos(ruta, hoy):
    try:
        datos = json.loads(ruta.read_text(encoding="utf-8-sig"), parse_float=Decimal)
    except (UnicodeError, json.JSONDecodeError):
        raise ValueError("El archivo del BROU no contiene JSON válido.") from None
    if (not isinstance(datos, dict) or not isinstance(datos.get("prestamos"), dict)
            or not isinstance(datos.get("planes"), dict)):
        raise ValueError("El JSON del BROU debe tener los objetos prestamos y planes.")

    filas = []
    avisos = []
    try:
        for codigo, prestamo in datos["prestamos"].items():
            if prestamo.get("cancelado") is not None:
                continue
            nombre = prestamo["nombre"]
            if not isinstance(nombre, str) or not nombre.strip():
                raise ValueError("Hay un préstamo vigente sin nombre en el JSON del BROU.")
            cuotas = defaultdict(Decimal)
            plan = datos["planes"].get(codigo)
            for renglon in plan["filas"] if plan is not None else ():
                fecha = fecha_brou(renglon.get("hasta"), f"hasta de {nombre}")
                if fecha < hoy - timedelta(days=DIAS_ATRAS):
                    continue
                capital = numero(renglon.get("capital"))
                interes = numero(renglon.get("interes"))
                if capital is None or interes is None:
                    raise ValueError(f"{nombre} tiene una cuota sin capital o interés válido.")
                cuotas[fecha] += capital + interes
            futuras = [fecha for fecha in cuotas if fecha >= hoy]
            if not futuras:
                motivo = "sin plan" if plan is None else "sin cuotas futuras en el plan"
                avisos.append(f"{nombre}: {motivo}.")
                filas.append(fila("aviso", "prestamo", nombre))

            for fecha, monto in sorted(cuotas.items()):
                if monto < 0:
                    raise ValueError(f"{nombre} tiene una cuota negativa el {fecha:%d/%m/%Y}.")
                filas.append(fila("cuota", "prestamo", nombre, fecha=fecha, monto=monto))

            snapshots = prestamo.get("snapshots")
            if not snapshots or not futuras:
                continue
            vigente = max(snapshots, key=lambda s: fecha_brou(s.get("fecha_reporte"), f"fecha_reporte de {nombre}"))
            fecha_banco = fecha_brou(vigente.get("prox_vencimiento"), f"prox_vencimiento de {nombre}")
            primera = min(futuras)
            if primera != fecha_banco:
                avisos.append(f"{nombre}: la primera cuota del plan vence el {primera:%d/%m/%Y} "
                              f"y el BROU informa {fecha_banco:%d/%m/%Y}.")
                filas.append(fila("aviso", "prestamo", nombre))
            else:
                importe_banco = numero(vigente.get("importe_cuota"))
                if importe_banco is None or importe_banco < 0:
                    raise ValueError(f"{nombre} tiene un importe_cuota inválido en el último reporte del BROU.")
                if abs(cuotas[primera] - importe_banco) > importe_banco * Decimal("0.15"):
                    avisos.append(f"{nombre}: la cuota del plan ({cuotas[primera]:.2f} USD) difiere "
                                  f"más del 15 % de la del BROU ({importe_banco:.2f} USD).")
    except (AttributeError, KeyError, TypeError):
        raise ValueError("El JSON del BROU tiene un préstamo, plan o reporte con estructura inválida.") from None
    return filas, avisos


def clave_privada():
    # Mismo origen y formato que scripts/hermes/cargar_factura.py.
    clave = os.environ.get(VARIABLE_CLAVE, "").strip().strip("\"'")
    if not clave:
        ruta = Path(os.environ.get("POTREROS_ENV") or Path.home() / ".potreros" / ".env")
        try:
            with ruta.open(encoding="utf-8-sig") as archivo:
                for linea in archivo:
                    nombre, separador, valor = linea.strip().removeprefix("export ").partition("=")
                    if separador and nombre.strip() == VARIABLE_CLAVE:
                        clave = valor.strip().strip("\"'")
                        break
        except (OSError, UnicodeError):
            raise ValueError(f"No se pudo leer {VARIABLE_CLAVE} del archivo de configuración.") from None
    if clave.startswith("sb_secret_"):
        return clave
    if clave.startswith("eyJ"):
        try:
            carga = clave.split(".")[1]
            if json.loads(base64.urlsafe_b64decode(carga + "=" * (-len(carga) % 4))).get("role") == "service_role":
                return clave
        except (ValueError, IndexError, AttributeError):
            pass
    raise ValueError(f"Falta una clave privada válida en {VARIABLE_CLAVE}.")


class SinRedirecciones(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def subir_base(filas, cliente=None):
    if not filas:
        raise ValueError("La base está vacía. No se puede subir.")
    clave = clave_privada()
    cabeceras = {"apikey": clave, "Content-Type": "application/json"}
    if clave.startswith("eyJ"):
        cabeceras["Authorization"] = "Bearer " + clave
    # PostgREST convierte el texto decimal a numeric, sin pasar por un float.
    datos = [{**f, "monto_usd": str(f["monto_usd"]) if f["monto_usd"] is not None else None} for f in filas]
    pedido = request.Request(SUPABASE + RPC, data=json.dumps({"filas": datos}).encode("utf-8"),
                             headers=cabeceras, method="POST")
    abrir = cliente if cliente is not None else request.build_opener(SinRedirecciones()).open
    try:
        with abrir(pedido, timeout=60) as respuesta:
            cantidad = json.load(respuesta)
    except error.HTTPError as exc:
        raise ValueError(f"Supabase rechazó la carga (HTTP {exc.code}).") from None
    except OSError:
        raise ValueError("No se pudo completar la comunicación con Supabase.") from None
    except (ValueError, UnicodeError):
        raise ValueError("Supabase devolvió una respuesta inválida.") from None
    if type(cantidad) is not int or cantidad != len(filas):
        raise ValueError(f"Supabase no confirmó la cantidad enviada ({len(filas)} filas).")


def mostrar_resumen(filas, avisos):
    totales = dict.fromkeys(("campo", "impuestos", "familia", "prestamo"), Decimal(0))
    cuotas = defaultdict(Decimal)
    for registro in filas:
        monto = registro["monto_usd"]
        if monto is not None:
            totales[registro["grupo"]] += monto
        if registro["tipo"] == "cuota":
            cuotas[registro["fecha"][:7]] += monto
    for grupo, monto in totales.items():
        print(f"{grupo}: {monto:.2f} USD")
    print("Cuotas por mes:")
    for mes, monto in sorted(cuotas.items()):
        print(f"  {mes}: {monto:.2f} USD")
    if not cuotas:
        print("  Sin cuotas futuras.")
    print("Avisos:")
    for aviso in avisos:
        print(f"  {aviso}")
    if not avisos:
        print("  Sin avisos.")
    print(f"{len(filas)} filas.")


class Argumentos(argparse.ArgumentParser):
    def error(self, message):
        self.exit(1, f"Error en los argumentos: {message}. Consultá --help.\n")


def main(argv=None, cliente=None):
    parser = Argumentos(description=__doc__)
    parser.add_argument("--excel", type=Path, metavar="RUTA")
    parser.add_argument("--brou", type=Path, metavar="RUTA")
    parser.add_argument("--hoy", metavar="AAAA-MM-DD")
    parser.add_argument("--subir", action="store_true", help="reemplaza la base en Supabase")
    args = parser.parse_args(argv)
    try:
        try:
            hoy = date.fromisoformat(args.hoy) if args.hoy is not None else date.today()
            if args.hoy is not None and hoy.isoformat() != args.hoy:
                raise ValueError()
        except ValueError:
            raise ValueError("--hoy debe ser una fecha válida en formato AAAA-MM-DD.") from None
        gastos = leer_gastos(args.excel or carpeta_gestion() / EXCEL)
        ruta_brou = args.brou or brou_mas_nuevo(carpeta_gestion() / BROU)
        print(f"Base del BROU: {ruta_brou.name}")
        prestamos, avisos = leer_prestamos(ruta_brou, hoy)
        filas = gastos + prestamos
        mostrar_resumen(filas, avisos)
        if args.subir:
            subir_base(filas, cliente)
            print("Carga confirmada en Supabase.")
        else:
            print("Simulación. Sin carga en Supabase.")
    except (ValueError, OSError, DecimalException) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    for salida in (sys.stdout, sys.stderr):
        salida.reconfigure(errors="backslashreplace")
    sys.exit(main())
