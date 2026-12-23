# Verde por satélite

`bajar_verde.py` busca fotos nuevas de Sentinel-2 (catálogo público Earth Search, sin cuenta ni clave), deja solo las que
casi no tienen nubes sobre el campo y sube a la tabla `verde_satelite` la imagen pintada y un resumen por potrero. Campos: La Vuelta y
María Laura (`CAMPOS`). El detalle de la app está en `docs/guia/04-potreros-y-mapa.md`.

Usa `SUPABASE_SECRET_KEY` de `~/.potreros/.env`. Estado: `~/.potreros/satelite_estado.json`. Log: `~/.potreros/satelite.log`.

## Orden para ponerlo en marcha
1. Correr `verde_satelite.sql` en Supabase (antes de publicar la app). Se deshace con `verde_satelite_deshacer.sql`.
2. Merge a main y actualizar `C:\Users\Pedro\repos\potreros`.
3. Instalar la tarea diaria:
```powershell
powershell -ExecutionPolicy Bypass -File C:\Users\Pedro\repos\potreros\scripts\satelite\instalar_tarea_satelite.ps1
```
4. Primera carga (tarda unos minutos):
```powershell
& "$env:USERPROFILE\.potreros\venv-satelite\Scripts\python.exe" C:\Users\Pedro\repos\potreros\scripts\satelite\bajar_verde.py --desde 2026-10-28
```

`--simular` no escribe nada; con `--sin-base` tampoco lee Supabase.

## Pruebas
`python scripts/satelite/probar_bajar_verde.py`, con las librerías de `requirements.txt`. No tocan la red ni la base.
