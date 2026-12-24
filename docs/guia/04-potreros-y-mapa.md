# Potreros, mapa, vecinos y límites

> Parte de la guía del repo (ver `CLAUDE.md` en la raíz). Texto movido sin cambios desde el `CLAUDE.md` anterior al 7/11/2026.

### Potreros dobles (4/11/2026, a pedido de Pedro, `CONFIG.potrerosDobles`, hoy solo La Vuelta)

A veces el 1 y el 2 (y el 19 y el 20) se usan juntos con la portera abierta. El doble (`"1+2"`, `"19+20"`) es **un potrero más de
`potrerosGeo`** (al final, con el contorno de los dos juntos calculado con shapely; `area` = suma de las de las partes: 15 y 13 ha) y
`potrerosDobles` = `{doble: [partes]}` (María Laura y Pone Chico: `{}`). **No hay eventos nuevos**: unir = "Mover todo" de las partes al
doble; separar = mover del doble a cada parte. En el mapa (`refrescarColoresMapa()`), un doble vacío se saca del mapa (`mostrarPoligono()`,
`item.oculto`) salvo que esté elegido; con animales se ve arriba y sus partes quedan punteadas (`parteTapada()`); tocar una parte tapada
abre el doble y el GPS de la móvil devuelve el doble. La tarjeta de la lista dice "🔗 1 y 2 unidos" / "🔗 Unido en 1+2".
El Lector (`sanidad_puente.py`) toma los nombres de `template/configs/la-vuelta.js` de `~/repos/potreros`: después del merge, Pedro hace
`git pull` ahí para que acepte "1+2". Copias de la lista que hay que tocar si se agrega otro doble: `completar-sanidad/index.html` y
`scripts/hermes/consultar_stock.py`. El tablero de campos (`tablero-campos/`) los toma solo (`dobles`). Test: `tests/probar_potreros_dobles.js`.

### Vecinos (29/10/2026, a pedido de Pedro)

Animales nuestros que están en el campo de un vecino: un potrero virtual "Vecino". No es un potrero: no está en
`POTREROS_GEO` ni en `estado.potreros`, no sale en el mapa, no cuenta en UG ni en `stock_potreros`. Vive en
`estado.vecinos = { "<Nombre>": {animales: {"cat||dueño": n}, historial: [...]} }` (`obtenerVecino()`, `buscarVecino()`
por `claveVecino()`: "fulano" y "Fulano" son el mismo balde; `normalizarVecino()` tiene la misma limpieza que
`limpiarTextoRemoto()`). `estadoInicial()` y `cargarEstado()` lo crean vacío.

Eventos (`docs/eventos.md`): `vecino_paso` (sale del potrero, queda en el vecino), `vecino_aparecido` (cierra un
desaparecido), `vecino_retorno` (vuelve a un potrero), `vecino_perdida` y `vecino_muerte` (sin potrero: llevan el
establecimiento en `potrero`; la muerte cuenta en `calcularEstadisticasMuertes()`). Para corregirlos: `correccion` con
`accion: 'vecino_eliminar'` y `reversar: {tipo:'vecino_ajuste', ...}` (acciones nuevas: las versiones viejas las
guardan en `estado.eventosDesconocidos` hasta actualizarse). Un evento que llega antes que su potrero se estaciona como
cualquier otro, y su corrección se estaciona detrás de él.

UI: en todas las variantes, "🏡 Al vecino" en la ficha del potrero (al lado de ❓ Desaparecido), el botón
"🏡 Vecinos" en Herramientas (móvil, Campo y PC › Consultar: ventana `#modal-vecinos`, con ↩ Volvió, ❌ Dar por perdido
y 🪦 Muerte por vecino), "🏡 Apareció en vecino" en ❓ Desaparecidos y el aviso en 📊 Stock total donde existe.
Borrar un registro de vecino (🗑) es solo PC: en el historial del potrero y en la ventana Vecinos; no hay ✏️ en ningún
lado (se borra y se vuelve a cargar). Verificar stock (PC) compara también los vecinos. **Varias categorías (30/10/2026):** "Al vecino" y "↩ Volvió" tienen filas (`filaPasoVecinoHTML()` /
`filaVolvioVecinoHTML()`, "＋ Otra categoría"); se valida todo junto (`faltanteFilasVecino()` suma por `categoría||dueño`) y sale **un evento por
fila** con su `eventId`, así el contrato, el 🗑 por categoría y Verificar stock no cambian. Pérdida y Muerte siguen de a una. Test: `tests/probar_vecinos.js`
(en el workflow, las 9 variantes; en Pone Chico crea dos potreros por `potrero_creado` para correr igual).

### Editing paddock boundaries at runtime (`Importar KML/KMZ`)

Since `POTREROS_GEO` is a fixed literal, boundary edits and new paddocks
can't mutate it permanently by themselves — they're layered on top via two
`localStorage` keys, both namespaced by `ESTABLECIMIENTO`:
- `LIMITES_KEY` — `{nombre: {coords, area}}` overrides for existing paddocks.
- `POTREROS_NUEVOS_KEY` — array of whole new paddock objects created when an
  imported placemark name doesn't match anything existing (user is prompted
  via `confirm()` per unmatched name before creating one).

**Ordering matters and has bitten this codebase before**: the
`POTREROS_NUEVOS_KEY` merge runs immediately after `ESTABLECIMIENTO` is
defined, near the top of the script — *before* `let estado = cargarEstado()`
runs. If a new-paddock merge were moved to run later (e.g. next to the
`LIMITES_KEY` override, which only needs to run before the map draws), a
paddock created in a previous session would render on the map but have no
`estado.potreros[...]` entry until a second reload. The `"🗑 Eliminar
potrero"` feature is the inverse of this: it either deletes a
`POTREROS_NUEVOS_KEY` entry outright (paddock didn't exist before the
import) or just clears its `LIMITES_KEY` entry (paddock existed, only its
shape was overwritten by mistake) — it never mutates the original
`POTREROS_GEO` literal, it only clears the overlay and reloads.

**Since 13/9/2026, this DOES sync across devices** (it didn't before —
Pedro hit a real bug where a paddock imported on the phone was invisible
on PC, and asked for it to be fixed). `importarLimitesKML()`/
`eliminarPotrero()` send `potrero_creado`/`potrero_limite_actualizado`/
`potrero_limite_revertido`/`potrero_eliminado` events (see "Sync:
Supabase" above) alongside the local `LIMITES_KEY`/`POTREROS_NUEVOS_KEY`
writes, so another device picks up the paddock (with geometry) just by
syncing, no need to re-import the same KML there. `eliminarPotrero()` is
now `async` and awaits the event send before its `location.reload()` — a
fire-and-forget send there could get cut off mid-flight by the reload.

**Renaming a paddock already in `POTREROS_GEO` is not a plain string
replace.** María Laura's "Cerro" was renamed to "Rincon" (same land,
mis-named since the original data load) — since `eventos_sync` rows are
immutable and every device has its own `localStorage` cache keyed by the old
name, the rename needed two mechanisms, both generic over
`CONFIG.nombresViejosPotrero` (`{viejo: nuevo}`, `{}` for establishments with
no renames — La Vuelta and Pone Chico today) so the template code needs no
per-establishment branch: a one-time migration in `cargarEstado()` (renames
an already-cached `estado.potreros[viejo]` key for every entry in
`NOMBRES_VIEJOS_POTRERO`, before the "ensure every `POTREROS_GEO` entry
exists" loop would otherwise create an empty new one) and a
`renombrarPotrero()` alias applied at the top of `aplicarEventoRemoto()` (so
a device with no local cache replaying historical events that still say
`"Cerro"` redirects them to `"Rincon"` instead of silently dropping them).
Any future paddock rename is a one-line addition to that establishment's
`configs/<name>.js` — no code changes.


### Mapa de la PC: tooltip y "Pintar por" (5/11/2026, a pedido de Pedro)

En las 3 PC (bloques `@pc`): al pasar el mouse por un potrero, `tooltipPotreroPC()` muestra animales, UG, hectáreas y carga UG/ha (una parte
tapada de un doble en uso muestra los datos del doble; sin área dice "sin dato" y "—"). El selector **"Pintar por"** (arriba a la derecha del
mapa) elige **Dotación (UG/ha)** (por defecto; cortes 0,5 / 0,8 / 1,2 UG/ha, gris sin animales o sin área), **Eventos de manejo** (potreros con
eventos en los últimos 30 días; solo con `CONFIG.manejo`) u **Ocupado**. La elección se acuerda en
`localStorage['<ESTABLECIMIENTO>_pintar_por']` y la leyenda (abajo a la izquierda) explica los colores con texto. La móvil no cambia.
Test: `tests/probar_mapa_pc.js`.

**"Pintar por: Pasto" y el cartelito con iPasto (23/11/2026, solo La Vuelta PC).** Se activa con `CONFIG.ipasto` (`cruce`: nombre del potrero
de la app → nombre del potrero en iPasto, p. ej. `"18": "LV 11"`; `consumoUG`, 10 por defecto). Los datos vienen de la tabla
`crecimiento_pasto` (la escribe `scripts/ipasto` con la clave privada; las apps solo leen con la clave del campo). `pastoAlSincronizar()`
lee el último mes y lo guarda en `localStorage['<ESTABLECIMIENTO>_pasto_ipasto']` (`{anio, mes, filas, leidoEn}`) para que ande sin señal;
no vuelve a leer antes de 6 horas. iPasto va **un mes atrás**: el dato es del último mes medido y el texto siempre dice de qué mes es.
Sin cruce, el potrero usa el promedio simple del campo. La fórmula es `cubre = tc × ha efectiva / (UG × consumoUG) × 100`: colores
rojo < 60 %, naranja 60–99 %, verde claro 100–149 %, verde ≥ 150 %; gris sin animales o dato de más de 2 meses. Lo calcula `pastoPotrero()`
(en el bloque `@pc` antes de `tooltipPotreroPC`); el cartelito agrega el renglón "Pasto de <mes>…". Los potreros de María Laura y Pone Chico no
tienen `ipasto`, así que la opción se saca sola. Test: `tests/probar_pasto_ipasto.js`.

**🛰 "Pintar por: Verde (satélite)" (23/12/2026, a pedido de Pedro, PC de La Vuelta 5.10 y María Laura 5.9, `CONFIG.verdeSatelite`).** `scripts/satelite/bajar_verde.py` (tarea diaria de la PC) busca fotos de Sentinel-2 en un catálogo público sin cuenta, descarta las que tienen 5 % o más del campo con nubes o sombra (máscara agrandada 150 m: el borde de una nube parece falta de pasto), pinta el NDVI recortado a los potreros y lo sube a `verde_satelite` (una fila por campo y fecha: imagen PNG como data URL, límites y resumen por potrero). Escala de color **fija**, repetida en `ESCALA` (script) y `COLORES_VERDE` (template): si se cambia una, se cambia la otra. La app lee la lista de hasta 40 fechas sin la imagen (`verdeAlSincronizar()`, cada 6 horas) y pide la imagen solo de la fecha que se mira (`actualizarCapaVerde()`, `L.imageOverlay` en el pane `verde`, abajo de los potreros, que quedan transparentes con borde blanco). `localStorage['<ESTABLECIMIENTO>_verde_satelite']` guarda la lista y la última imagen vista. El script toma los límites de `potrerosGeo` del config, no los importados por KML en la app. NDVI mide verde, no kilos: los árboles también dan alto. Pruebas: `tests/probar_verde_satelite.js` y `scripts/satelite/probar_bajar_verde.py`.

**🚰 Red de agua (23/12/2026, a pedido de Pedro, PC La Vuelta 5.13).** Botón `btn-capa-red` en `.capas-puntos`, solo para mirar: caños, llaves y tanques del Monitor Hidráulico (repo `monitor-infra`). **Desde la 5.14 (24/12/2026)** lee los datos vivos del Monitor: se publican en el mismo sitio, así que en el Panel de gestión (mismo perfil de navegador) comparten `localStorage`. `leerRedAgua()` lee `mhe_v1` (**nunca lo escribe**) y se repasa con el evento `storage` y al volver a la ventana. Si no está, no se entiende o su último movimiento (`hist`) es anterior a `ultimoCambio` de la foto, usa la foto; el cartelito dice cuál de las dos es y por qué. La conversión es una sola: `convertir()` de `importar_red_agua.js`, que el generador copia en la app (tiene que ser autocontenida). La foto está en `template/configs/la-vuelta-red-agua.json` (`redAguaArchivo` en el config); el generador lo mete como `CONFIG.redAgua` y activa el marcador `@redAgua` **solo en la PC**. Para actualizarlo: "Exportar JSON" en el Monitor del panel, `node template/importar_red_agua.js <export.json> <dd/mm/aaaa>`, subir `versionPc` y regenerar. Arranca apagada y se recuerda en `<ESTABLECIMIENTO>_capa_red_agua`. No está en el celular: el botón tapa "🛰 Satelital". Test: `tests/probar_red_agua.js`.

**📊 Ranking de pasto (24/11/2026, PC La Vuelta 4.12).** Ventana `modal-ranking-pasto`, botón `btn-ranking-pasto` (solo con `CONFIG.ipasto`, también en `SECCIONES_PC.potreros`). Lee toda la historia de `crecimiento_pasto` con `.range()` de a 1000 (orden anio, mes, potrero_ipasto) y la guarda en `<establecimiento>_pasto_ipasto_historia`. Vista mes: `tc_actual` del último mes y % de `tc_promedio` (rojo < 80 %). Vista 12 meses: suma de `tc_actual` × días del mes de los 12 meses que terminan en el último mes. Prueba: `tests/probar_ranking_pasto.js`.

**📈 Pasto estimado (16/12/2026, PC La Vuelta 5.8).** Función pura `estimarPasto(tc, prom, normal, h)` = `normal × (1 + (tc/prom − 1) × 0,5^(h−1))`, con `h` los meses desde el último medido (si `h < 1` no se estima). `tc/prom` es del último mes medido del potrero (`filas`), y `normal` es el `tc_promedio` de la fila más reciente de ese mismo mes calendario. Los normales se guardan en `<establecimiento>_pasto_ipasto` como `normales = {potrero_ipasto: {mes: tc_promedio}}` (la primera fila con `tc_promedio > 0` de cada potrero y mes); una copia sin ese campo se vuelve a bajar aunque tenga menos de 6 horas. `pastoEstimadoPotrero(nombre, hoy)` da el mes actual (cartelito "Estimado <mes>" y opción "Pasto estimado" de Pintar por) con el cubre igual que `pastoPotrero`. La vista **Próximos meses** del ranking usa la historia (`calcularProximosPasto`): el mes actual y los 5 siguientes, con el `h` de cada potrero. Prueba: `tests/probar_pasto_estimado.js`.
