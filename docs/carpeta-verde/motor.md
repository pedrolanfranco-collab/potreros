# Gestión — motor de cálculo (Fase 1): especificación

Archivo: `gestion/calculo.js`. Funciones **puras**: sin DOM, sin Supabase, sin `Date.now()` implícito (la fecha de
hoy entra como parámetro). Debe cargar igual en el navegador (`window.Gestion`) y en Node (`module.exports`).

Prueba: `tests/probar_gestion.js` (Node puro, sin jsdom). Corre en el CI (`.github/workflows/probar.yml`).

Base: `formulas.md` (qué se calcula) y `efectos.md` (qué hace cada evento). Si algo de acá contradice `efectos.md`,
manda `efectos.md` y se corrige este archivo.

## Decisión de arquitectura: hechos, no réplica de la app

No se reimplementa `aplicarEventoRemoto()`. El motor arma una lista de **hechos**: cada evento vigente se traduce a
deltas por (lugar, categoría, dueño). Una corrección se traduce con su `d.reversar`, que es exactamente lo que la app
deshace. Sin piso en 0: una celda que da negativa es un animal que **faltaba en la app**, y va a Pendientes. Así la
diferencia contra la app sale sola, sin replicar el piso.

## Entrada

`filas`: renglones de `eventos_sync` con `{id, event_id, establecimiento, tipo, potrero, detalle, fecha_cliente,
creado_en}`. Se ordenan por `creado_en` y después por `id`.

`opciones` (por campo):

| Campo | Qué es |
|---|---|
| `establecimiento` | `la_vuelta` / `maria_laura` |
| `nombreEstablecimiento` | El texto que la app pone en `potrero` para los eventos del establecimiento entero |
| `seed` | `CONFIG.cargaInicialSeed`: `{potrero: {animales: {"cat||dueño" o "cat": n}}}`. Sin `||` = dueño `""` |
| `fechaSeed` | `'2026-08-20'` |
| `duenosPropios` | Por ejemplo `['Pedro Lanfranco', 'Silvia Dutra', 'Fideicomiso', '']` |
| `cargaHasta` | ISO. Los `ingreso` y los cambios de dueño con `fecha_cliente` ≤ esta fecha son carga inicial |
| `especieDe` | Función o mapa categoría → `bovino` / `ovino` / `equino` (de `ESPECIES`) |

## 1. `parsearFecha(texto)` → `'AAAA-MM-DD'` o `null`

Acepta `dd/mm/aaaa`, `d/m/aaaa` y ISO (`aaaa-mm-dd`, con hora o sin hora). Cualquier otra cosa da `null`.

## 2. `ejercicioDe(fechaISO)` → número

Año en que empieza el ejercicio. `'2026-07-01'` → 2026; `'2027-06-30'` → 2026; `'2026-06-30'` → 2025.

## 3. `armarHechos(filas, opciones)` → `{hechos, pendientes}`

Un **hecho** tiene esta forma:

```
{fecha, ejercicio, eventId, tipo, clase, lugar, categoria, dueno, delta, ...}
```

- `lugar` es un nombre de potrero, `'vecino:<nombre>'` o `'campoAjeno'`.
- `delta` es un entero: positivo suma, negativo resta.
- Un evento puede dar varios hechos: un movimiento da uno en el origen y otro en el destino.

`clase` es una de estas:

| Grupo | Clases |
|---|---|
| Entradas y salidas | `nacimiento`, `compra`, `venta`, `muerte`, `consumo`, `ingreso`, `carga` |
| Traslados entre campos | `traslado_salida`, `traslado_entrada` |
| Casos de desaparecido | `desaparecido`, `encontrado`, `cierre_caso` |
| Vecino | `vecino_paso`, `vecino_retorno`, `vecino_aparecido`, `vecino_perdida`, `vecino_muerte` |
| Campo ajeno | `envio_campo_ajeno`, `retorno_campo_ajeno` |
| Movimientos internos | `movimiento` (entre potreros, misma clave), `cambio_categoria`, `cambio_dueno`, `cambio_dueno_carga` |
| Correcciones y otros | `reversion`, `potrero_eliminado` |

Además, cuando corresponda: `kilos`, `kilosEstimado` (bool), `importe`, `esMuerte` (bool), `trasladoId`,
`casoId`, `grupoTernero`.

**Qué hace cada `tipo`** (según `efectos.md` §1):

- **`nacimiento`, `compra`, `ingreso`, `encontrado`, `traslado_entrada`:** +`cantidad` (o +cada item) en
  `row.potrero`.
  - Un `ingreso` con `fecha_cliente` ≤ `cargaHasta` es `clase: 'carga'`.
- **`muerte`, `venta`, `desaparecido`, `traslado_salida`:** −`cantidad` (o −cada item) en `row.potrero`.
- **`consumo`:** −`cantidad`, la cantidad real; **no** se resta `faltante`.
- **`perdida`:** ningún delta. Es `clase: 'cierre_caso'`.
- **`muerte_desaparecido`:** ningún delta. Es `clase: 'cierre_caso'` con `esMuerte: true`.
- **`movimiento`, `movimiento_todo`, `movimiento_multi`:** −en el origen con la clave original y +en `destino` con
  `categoriaDestino || categoria` y `duenoDestino` (si viene definido) o `dueno`.
  - Si cambia la categoría: `cambio_categoria`. Si cambia el dueño: `cambio_dueno` (o `cambio_dueno_carga` si la
    fecha es ≤ `cargaHasta`). Si no cambia ninguna: `movimiento`.
  - Un destino vacío no produce hechos.
- **`movimiento_guia`:** en `row.potrero`, −`(cat, desde)` y +`(cat, hacia)` por cada item. Es `cambio_dueno`, o
  `cambio_dueno_carga` según la fecha.
- **`envio_campo_ajeno`:** −potrero y +`'campoAjeno'`. **`retorno_campo_ajeno`:** al revés.
- **`vecino_paso`:** −potrero y +`'vecino:<detalle.vecino>'`. **`vecino_retorno`:** al revés.
- **`vecino_aparecido`:** +vecino. **`vecino_perdida`:** −vecino. **`vecino_muerte`:** −vecino con `esMuerte: true`.
- **`muerte`:** `esMuerte: true`, y conserva `grupoTernero`.
- **`potrero_eliminado`:** se guarda como hecho especial. El balance lo muestra en Pendientes si el potrero tenía
  animales; no borra nada.
- **Tipos que no tocan animales** (`efectos.md` §2): ningún hecho.
- **Tipo desconocido:** va a `pendientes`, con `motivo: 'tipo_desconocido'`.

**Kilos e importe** (solo `compra` y `venta`, sacados de `detalle.fin`):

| Dato | Venta | Compra |
|---|---|---|
| kilos | `fin.kilosPie` → `fin.kilos` | `fin.kilosNeto` → `fin.kilosBrutos` |
| importe | `fin.importe` | `fin.importe` |

- Si no hay kilos: `kilos: null`, y va a `pendientes` con `motivo: 'sin_kilos'`.
- Si no hay importe: `motivo: 'sin_importe'`.

**Correcciones** (`tipo: 'correccion'`):

- **`eliminar`, `editar`, sin `accion`, `vecino_eliminar`:**
  1. Si trae `eventIdOriginal` y existe un evento con ese `event_id`: **se descartan todos los hechos de ese
     evento**, con sus kilos, importe y muerte. No se usa `reversar`.
  2. Si no: se agregan hechos con el **inverso** de `reversar`, `clase: 'reversion'`. Esto apunta a deshacer el
     stock:
     - `restar` → −cantidad en `reversar.potrero`. `sumar` → +cantidad.
     - `mover` / `mover_todo` / `mover_multi` → −en `reversar.origen` con la clave de destino y +en
       `reversar.destino` con la clave original.
     - `traslado_salida_ajuste` → +items en el potrero.
     - `envio_campo_ajeno_ajuste` / `retorno_campo_ajeno_ajuste` → el inverso entre el potrero y `campoAjeno`.
     - `vecino_ajuste` → `potreroDelta` y `vecinoDelta`.
     - `movimiento_guia_ajuste` → `desde` y `hacia` invertidos.
  3. Además, si `tipoOriginal` es `compra`, `venta` o `muerte` y no hubo `eventIdOriginal`, se busca el original
     **por parecido**: mismo `tipo`, `categoria`, `cantidad` y potrero, fecha igual a `fechaOriginal` (o a la
     `fecha_cliente` de la corrección), anterior en `creado_en` y todavía no anulado. Se toma el más reciente y se le
     sacan kilos, importe y `esMuerte`, dejando los deltas que ya puso la reversión.
  4. Si no hay `reversar` ni original: va a `pendientes` con `motivo: 'correccion_sin_datos'`.
- **`anular_traslado`:** descarta los hechos de la `traslado_entrada` con ese `trasladoId`.
- **`reclasificar`:** al original (por `eventIdOriginal` o por parecido) se le pone `esMuerte: false`. El delta
  queda. Va a `pendientes` con `motivo: 'baja_sin_causa'`.
- **`completar_datos`:** pone `fin.kilos` / `fin.importe` en el original por `eventIdOriginal`.
- **`agregar_guia`, `agregar_caravana`:** ningún efecto.

## 4. `existencias(hechos, seed, hastaISO, filtro?)` → mapa

El resultado es `{lugar: {"cat||dueño": n}}`: el seed más los deltas de los hechos con `fecha` ≤ `hastaISO`. Las
celdas que dan negativas quedan negativas, porque son los faltantes.

## 5. `balance(hechos, opciones, desdeISO, hastaISO, inicial)` → filas por categoría (solo propios)

`inicial` es un mapa `{categoria: n}`. Si es `null`, se calcula con `existencias` hasta el día anterior a
`desdeISO`, sumando todos los lugares y solo los dueños propios.

Columnas, todas en cabezas:

| Grupo | Columnas |
|---|---|
| Inicial | `inicial` |
| Entradas | `nacimientos`, `compras`, `entradas` (`traslado_entrada`, `ingreso`, `encontrado`, `vecino_aparecido`) |
| Salidas | `ventas`, `muertes` (`muerte`, `vecino_muerte`), `consumo`, `salidas` (`traslado_salida`, `desaparecido`, `vecino_perdida`) |
| Cambios | `cambioCategoria` (neto), `pasaDeAjeno` (+), `pasaAAjeno` (−), `reversiones` (neto) |
| Cierre | `final` |

Reglas:
- Los movimientos entre lugares propios (potrero, vecino, campo ajeno) y la `carga` / `cambio_dueno_carga` no
  aparecen como columnas.
- La `carga` y el `cambio_dueno_carga` del período **forman parte de `inicial`** si caen antes de `desdeISO`. Si
  caen dentro del período, van en la columna `carga` y se avisan en Pendientes.
- Debe cumplirse `final = inicial + Σ columnas`, y además coincidir con `existencias(...)` en `hastaISO` para los
  propios. La prueba lo verifica.

## 6. Kilos y resultado (formulas.md §2, §3, §6)

- **`kilosProducidos({balance, hechos, pesos, especie})`**
  - `pesos` es `{categoria: {ini, fin}}`.
  - Devuelve `{kgVendidos, kgComprados, kgTrasladoSalida, kgTrasladoEntrada, kgIni, kgFin, kgConsumo, produccion,
    estimados: [...]}`.
- **`lanaDelEjercicio(filas, ejercicio)`**
  - Suma `lana[].kg` de los `esquila` vigentes, aplicando `esquila_editada` y `esquila_eliminada` por `id`.
- **`resultado({ventas, compras, trasladosSalida, trasladosEntrada, valorIni, valorFin, consumo, lana,
  otrosIngresos, costoProduccion, renta, intereses, superficie})`**
  - Devuelve PB, costo, IK, IN, I/P y los "por ha", según `formulas.md` §6.

## 7. Carga (formulas.md §4)

- **`ugDelMes(existenciasMes, fechaFinDeMesISO, coef)`**
  - `existenciasMes` = solo los potreros, sin vecinos ni campo ajeno. Incluye propios y ajenos.
  - Usa la regla de la app: `UG_MESES_SIN`, vaca con ternero 1,2 de octubre a marzo, calculada **por potrero** con
    `min(Vacas, Terneros)`.
  - Devuelve `{total, ajena, porEspecie}`.

## 8. Reproductivos (formulas.md §5)

- **`marcacion(hechos, ejercicio, vacasEntoradas)`**
  - (nacimientos de Terneros + Terneras del ejercicio − muertes con `grupoTernero === 'temporada'` del ejercicio) ÷
    `vacasEntoradas`.
  - Devuelve `{nacidos, muertosTemporada, marcados, porcentaje}`.
- **`senalada(filas, ejercicio, ovejasEncarneradas)`**
  - Aplica `senalada`, `senalada_editada` y `senalada_eliminada` por `id`.

## Pruebas obligatorias (`tests/probar_gestion.js`)

1. El ejemplo de `formulas.md` §7 da exactamente: 6.800 kg, 7.792 kg, PB 17.900, costo 10.000, IK 7.900, IN 7.100,
   I/P 0,56 y 97 UG (18 ajenas).
2. `parsearFecha` y `ejercicioDe` en los bordes (30/6, 1/7 y las fechas ISO con hora).
3. Una venta de 5 cuando la app tenía 0: la existencia queda en −5 y aparece como faltante.
4. Un `consumo` con `faltante: 2`: la existencia baja la `cantidad` entera.
5. `eliminar` con `eventIdOriginal`: descarta el hecho y los kilos. Sin `eventIdOriginal`: la `reversion` deja el
   neto en 0 y la venta pierde el importe por parecido.
6. `desaparecido` → `muerte_desaparecido`: una sola muerte y un solo −1.
7. `vecino_paso` y `envio_campo_ajeno`: la existencia propia total no cambia, pero `ugDelMes` no los cuenta.
8. `movimiento_multi` de un dueño propio a uno ajeno después de `cargaHasta`: aparece en `pasaAAjeno`. Antes de
   `cargaHasta`: `cambio_dueno_carga`, que no aparece.
9. `anular_traslado`: la `traslado_entrada` no cuenta en el balance del campo destino.
10. `final = inicial + Σ columnas` en todos los casos anteriores.
