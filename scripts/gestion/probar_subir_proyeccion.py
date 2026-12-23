"""Pruebas del cargador con archivos temporales y un cliente falso, sin red ni credenciales.

    python scripts/gestion/probar_subir_proyeccion.py
"""

from contextlib import redirect_stderr, redirect_stdout
from datetime import date
from decimal import Decimal
import io
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from openpyxl import Workbook

sys.dont_write_bytecode = True
import subir_proyeccion as S


HOY = date(2030, 1, 10)


def excel(ruta, detalle, resumen):
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Detalle"
    hoja.append(["USD", "Otra", "Fila del balance", "Fecha"])
    for rubro, fecha, usd in detalle:
        hoja.append([usd, None, rubro, fecha])
    hoja = libro.create_sheet("Resumen")
    hoja.append(["Título inventado"])
    hoja.append(["Rubro", "Total USD"])
    for rubro, usd in resumen:
        hoja.append([rubro, usd])
    libro.save(ruta)
    libro.close()


def esperar_error(funcion, mensaje):
    try:
        funcion()
    except ValueError as exc:
        assert mensaje in str(exc), str(exc)
    else:
        raise AssertionError(f"Se esperaba un error que dijera {mensaje}")


def plan(*filas):
    return {"filas": [{"hasta": fecha, "capital": capital, "interes": interes, "paga": True}
                      for fecha, capital, interes in filas]}


def snapshot(reporte, vence, importe):
    return {"fecha_reporte": reporte, "prox_vencimiento": vence, "importe_cuota": importe}


def probar(carpeta):
    ruta_excel = carpeta / "egresos.xlsx"
    excel(ruta_excel, [("Rubro inventado", HOY, 2)], [])
    esperar_error(lambda: S.leer_gastos(ruta_excel), "Rubro inventado")
    excel(ruta_excel, [("Sanidad", HOY, 2)], [("Sanidad", 4)])
    esperar_error(lambda: S.leer_gastos(ruta_excel), "Sanidad no cierra")
    excel(ruta_excel, [("Sanidad", HOY, 2)], [("Sanidad", 3.01)])
    esperar_error(lambda: S.leer_gastos(ruta_excel), "Sanidad no cierra")
    excel(ruta_excel, [("Sanidad", HOY, 2)], [("Sanidad", 3)])
    assert len(S.leer_gastos(ruta_excel)) == 1
    excel(ruta_excel, [("Sanidad", HOY, 2)], [])
    esperar_error(lambda: S.leer_gastos(ruta_excel), "Sanidad no tiene un importe numérico")
    excel(ruta_excel, [], [("Retiros de la familia", 2)])
    esperar_error(lambda: S.leer_gastos(ruta_excel), "Retiros de la familia no cierra")
    excel(ruta_excel, [("Sanidad", None, 1), ("Fletes y locomoción", HOY, None)], [])
    esperar_error(lambda: S.leer_gastos(ruta_excel), "2 fila(s)")

    impuestos = "Impuestos, tasas y contribuciones"
    excel(ruta_excel, [
        ("Sanidad", HOY, 7.335), ("Sanidad", date(2030, 1, 15), 2),
        ("Sanidad", date(2029, 11, 1), -1.25), (impuestos, HOY, 3),
        ("Retiros de la familia", HOY, 4), ("Raciones", HOY, 0),
        ("Compra de vacunos", None, None), ("Amortización Deudas BROU", HOY, 100),
    ], [("Sanidad", 9.085), (impuestos, 3), ("Retiros de la familia", 4), ("Raciones", 0),
        ("Compra de vacunos", 1000), ("Amortización Deudas BROU", 999)])
    gastos = S.leer_gastos(ruta_excel)
    assert {(f["grupo"], f["mes"], f["monto_usd"]) for f in gastos} == {
        ("campo", 1, Decimal("9.34")), ("campo", 11, Decimal("-1.25")),
        ("impuestos", 1, Decimal(3)), ("familia", 1, Decimal(4)),
    } and len(gastos) == 4
    print("  OK  Excel: encabezados, validación, exclusiones, sumas y devoluciones")

    ruta_brou = carpeta / "BROU_Base_Prestamos_2030-01-10.json"
    (carpeta / "BROU_Base_Prestamos_2029-12-31.json").touch()
    os.utime(carpeta / "BROU_Base_Prestamos_2029-12-31.json", (2_000_000_000, 2_000_000_000))
    (carpeta / "BROU_Base_Prestamos_2030-02-30.json").touch()
    ruta_brou.write_text(json.dumps({
        "prestamos": {
            "1": {"nombre": "Cancelado", "cancelado": {}},
            "2": {"nombre": "Sin plan", "cancelado": None},
            "3": {"nombre": "Vencido", "cancelado": None},
            "4": {"nombre": "Fecha distinta", "cancelado": None, "snapshots": [
                snapshot("09/01/2030", "11/01/2030", 20),
                snapshot("08/01/2030", "10/01/2030", 20),
            ]},
            "5": {"nombre": "Sin snapshots", "cancelado": None},
            "6": {"nombre": "Importe distinto", "cancelado": None, "snapshots": [
                snapshot("09/01/2030", "10/01/2030", 20),
            ]},
            "7": {"nombre": "Snapshots vacíos", "cancelado": None, "snapshots": []},
        },
        "planes": {
            "1": plan(("10/01/2030", 100, 30)),
            "3": plan(("10/11/2029", 5, 1), ("11/11/2029", 10, 2)),
            "4": plan(("09/01/2030", 2, 1), ("10/01/2030", 10, 2), ("10/01/2030", 7, 1)),
            "5": plan(("10/02/2030", 12, 3)),
            "6": plan(("10/01/2030", 10, 1)),
            "7": plan(("10/02/2030", 12, 3)),
        },
    }), encoding="utf-8")
    assert S.brou_mas_nuevo(carpeta) == ruta_brou
    copia = carpeta / "BROU_Base_Prestamos_2030-01-10 (1).json"
    copia.touch()
    os.utime(copia, (2_000_000_000, 2_000_000_000))
    assert S.brou_mas_nuevo(carpeta) == copia
    prestamos, avisos = S.leer_prestamos(ruta_brou, HOY)
    assert {f["rubro"] for f in prestamos if f["tipo"] == "aviso"} == {
        "Sin plan", "Vencido", "Fecha distinta",
    }
    assert {(f["rubro"], f["fecha"], f["monto_usd"]) for f in prestamos if f["tipo"] == "cuota"} == {
        ("Vencido", "2029-11-11", 12), ("Fecha distinta", "2030-01-09", 3), ("Fecha distinta", "2030-01-10", 20), ("Sin snapshots", "2030-02-10", 15),
        ("Importe distinto", "2030-01-10", 11), ("Snapshots vacíos", "2030-02-10", 15),
    } and len(prestamos) == 9
    assert len(avisos) == 4 and any("15 %" in aviso for aviso in avisos)
    print("  OK  BROU: selección por nombre, vigencia, cuotas y avisos")

    args = ["--excel", str(ruta_excel), "--brou", str(ruta_brou), "--hoy", str(HOY)]
    cliente = Mock(side_effect=AssertionError("La simulación intentó usar la red"))
    with patch.object(S, "clave_privada", side_effect=AssertionError("La simulación pidió la clave")):
        with redirect_stdout(io.StringIO()) as salida:
            assert S.main(args, cliente=cliente) == 0
    cliente.assert_not_called()
    assert "Simulación" in salida.getvalue() and "2030-01: 34.00 USD" in salida.getvalue()
    assert "13 filas." in salida.getvalue()
    print("  OK  Simulación sin red ni lectura de clave")

    def post(pedido, timeout):
        assert pedido.full_url == S.SUPABASE + "/rest/v1/rpc/gestion_proy_reemplazar_base"
        assert pedido.get_method() == "POST" and timeout == 60
        assert pedido.get_header("Apikey") == "sb_secret_inventada"
        cuerpo = json.loads(pedido.data)
        assert set(cuerpo) == {"filas"}
        recibidas = cuerpo["filas"]
        assert all(set(f) == {"tipo", "grupo", "rubro", "mes", "fecha", "monto_usd"} for f in recibidas)
        assert any(f["monto_usd"] == "9.34" for f in recibidas)
        assert any(f["tipo"] == "aviso" and f["monto_usd"] is None for f in recibidas)
        return io.BytesIO(str(len(recibidas)).encode())

    cliente = Mock(side_effect=post)
    with patch.object(S, "clave_privada", return_value="sb_secret_inventada"):
        with redirect_stdout(io.StringIO()) as salida, redirect_stderr(io.StringIO()) as errores:
            assert S.main(args + ["--subir"], cliente=cliente) == 0
            cliente.assert_called_once()
            assert "Carga confirmada" in salida.getvalue()
            assert S.main(args + ["--subir"], cliente=lambda *a, **k: io.BytesIO(b"1")) == 1
            assert "la cantidad enviada" in errores.getvalue()
    assert "sb_secret_inventada" not in salida.getvalue() + errores.getvalue()
    print("  OK  POST falso y comprobación de cantidad")


if __name__ == "__main__":
    with TemporaryDirectory(dir=Path(__file__).resolve().parent) as temporal:
        probar(Path(temporal))
