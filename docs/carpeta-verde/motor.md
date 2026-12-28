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

**Potreros renombrados (`nombresViejos`).** Un evento viejo puede decir el nombre anterior de un potrero (en María
Laura, "Cerro" es "Rincon" desde el 10/09/2026). La app los traduce al leer cada evento (`aplicarEventoRemoto()`), así
que el motor hace lo mismo, con los mismos campos y antes de cualquier otra cosa: `row.potrero`, `detalle.destino` y
`detalle.reversar.origen`, `.destino` y `.potrero`. No toca `detalle.items`, `detalle.origen` ni `potrero_eliminado`,
porque la app tampoco los traduce. Las filas de entrada no se modifican (se trabaja con copias). Sin
`nombresViejos` el motor no traduce nada, como antes.

`opciones` (por campo):

| Campo | Qué es |
|---|---|
| `establecimiento` | `la_vuelta` / `maria_laura` |
| `nombreEstablecimiento` | El texto que la app pone en `potrero` para los eventos del establecimiento entero |
| `seed` | `CONFIG.cargaInicialSeed`: `{potrero: {animales: {"cat||dueño" o "cat": n}}}`. Sin `||` = dueño `""` |
| `fechaSeed` | `'2026-08-20'`. Solo informativo: el seed se aplica siempre, como `estadoInicial()` en la app |
| `duenosPropios` | Por ejemplo `['Pedro Lanfranco', 'Silvia Dutra', 'Fideicomiso', '']` |
| `cargaHasta` | ISO. Los `ingreso` y los cambios de dueño con `fecha_cliente` ≤ esta fecha son carga inicial |
| `nombresViejos` | `CONFIG.nombresViejosPotrero` del campo, ej. `{Cerro: 'Rincon'}` (María Laura). Cada nombre viejo se traduce al nuevo **antes** de armar los hechos. Sin la opción (o `{}`) los nombres no se tocan |
| `eventosDescartados` | Lista de `id` de filas de `eventos_sync` que no hay que contar. La Vuelta: 2 filas hacia Piquete (11 y 13/9/2026) que la app descartó porque el potrero no existía y se cargaron de nuevo; 2 correcciones (8 y 12/9/2026, potreros 10 y 11) de nacimientos que nunca llegaron a la base; 5 nacimientos del 11/9 cargados otra vez el 12/9 (potrero 11); y 1 ajuste del 28/12/2026 (−1 en el potrero 10) que solo precisa la app: compensa la vuelta de una vaquillona de un vecino que la app ya contaba, porque recorta en 0 y el motor no. El motor no las cuenta. Se fijan en `gestion/generar.js` |
| (no es opción) | La especie sale de `ESPECIES` (`especieDe(cat)`). `kilosProducidos` recibe `especie` aparte |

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

Banderas:

- `propio`: el dueño está en `duenosPropios` (el dueño `''` cuenta como propio si la lista lo incluye). Sin lista, todo
  es propio.
- `principal`: el primer renglón de una compra o venta. Lleva kilos e importe del evento. Los demás items van con
  `kilos: 0` e `importe: 0`, así no se duplican kilos ni se piden datos que `completar_datos` nunca podría cargar.
- `anulado`: true en hechos anulados por parecido o por `casoId`. Quedan en la lista con su delta (ya neteado por la
  reversión), pero no cuentan en kilos, muertes ni Pendientes. Los anulados por `eventIdOriginal` o por
  `anular_traslado` se sacan de la lista.
- `usado_anular`, `usado_completar`, `usado_reclasificar`: internas, por evento original. Cada corrección por parecido
  toma un original que todavía no tenga su bandera. Así `completar_datos` sobre un gemelo no le quita a `eliminar` el
  gemelo que le toca.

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
- **`potrero_eliminado`:** hecho `clase: 'potrero_eliminado'`, sin delta. Desde esa fecha el potrero no tiene
  existencias, igual que en la app, que borra lo que tenía sin evento de baja. Los eventos posteriores de ese potrero
  van a Pendientes con `potrero_eliminado_descartado`. Ver `perdidasPorPotrero` (sección 5) y `kgPotreroEliminado`
  (sección 6).
- **Tipos que no tocan animales** (`efectos.md` §2): ningún hecho.
- **Tipo desconocido:** va a `pendientes`, con `motivo: 'tipo_desconocido'`.

**Kilos e importe** (solo `compra` y `venta`, sacados de `detalle.fin`):

| Dato | Venta | Compra |
|---|---|---|
| kilos | `fin.kilosPie`. Si falta y es venta de res (trae `kilosRes`, `rendimiento` o `precioTipo` `2ª`): `kilosRes / rendimiento`. Si no es de res: `fin.kilos` | `fin.kilosNeto` → `fin.kilosBrutos` |
| importe | `fin.importe` | `fin.importe` |

- `fin.kilos` de una venta de res nunca se toma como kilos en pie (son kg de res).
- Si no hay kilos: `kilos: null`, y va a `pendientes` con `motivo: 'sin_kilos'`.
- Si no hay importe: `motivo: 'sin_importe'`.
- Los items que no son el primero van con `kilos: 0` e `importe: 0` (ver `principal` en las banderas).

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
  3. Sin `eventIdOriginal`, si `tipoOriginal` está en `TIPOS_ANULABLES` (`compra`, `venta`, `muerte`, `vecino_muerte`,
     `muerte_desaparecido`), el original se busca **por parecido**: mismo `tipo`, `categoria`, `cantidad`, dueño y
     potrero, fecha igual a `fechaOriginal` (o a la `fecha_cliente` de la corrección), anterior en `creado_en` y sin
     usar para anular. La clave sale de `det` o, si no está, de `det.reversar` (`items[0]` si es una lista). Se toma el
     más reciente, se le sacan kilos, importe y `esMuerte`, y se marca `anulado`. Los deltas quedan neteados por la
     reversión de arriba.
  3b. **Cierre de desaparecido** (`perdida`, `muerte_desaparecido`) sin `eventIdOriginal`: la corrección real
     (`datosCorreccionDeCaso` en el template) trae `reversar: null`, `casoId` y `cantidad`, sin categoría. Se busca el
     cierre de ese `casoId` del mismo establecimiento, anterior en `creado_en` y sin usar; se toma el más reciente y
     se le pone `esMuerte: false` y `anulado: true`. Deja de contar como muerte.
  4. Si no hay `reversar` ni original: va a `pendientes` con `motivo: 'correccion_sin_datos'`.
  5. Si `tipoOriginal` no es un tipo que el motor aplica al stock (`TIPOS_STOCK`, p. ej. `ajuste_manual`) y el original
     no está en el registro (`eventIdOriginal` ausente o inexistente): **no se reversa**. Va a `pendientes` con
     `motivo: 'correccion_sin_original'` (fecha, potrero, categoría, cantidad, `tipoOriginal`). El original nunca llegó
     a `eventos_sync`, así que revertirlo restaría animales que nunca se sumaron.
  6. Par anulado: si el original se anula por parecido y su reversión suma cero por lugar, categoría y dueño, ambos
     hechos llevan `parejaAnulada`. El balance los saca de sus columnas (original y reversión). Una reversión sin par
     queda en `reversiones`.
- **`anular_traslado`:** descarta los hechos de la `traslado_entrada` con ese `trasladoId`.
- **`reclasificar`:** al original (por `eventIdOriginal` o por parecido) se le pone `esMuerte: false`. El delta
  queda. Va a `pendientes` con `motivo: 'baja_sin_causa'`.
- **`completar_datos`:** pone kilos (con la regla de la tabla de arriba) e importe solo en el hecho `principal` del
  original. El original sale por `eventIdOriginal` o por parecido, con su propia bandera. Sin original:
  `correccion_sin_datos`.
- **`agregar_guia`, `agregar_caravana`:** ningún efecto.

## 3 bis. `propiosPorLugar(exist, duenosPropios)` → `{potreros, vecinos, campoAjeno}`

Las mismas existencias propias que `propiosPorCategoria`, separadas por lugar: `potreros` (lo que cuenta la app, la
foto de `stock_potreros`), `vecinos` (los `vecino:<nombre>`) y `campoAjeno`. La suma de las tres es el total de
`propiosPorCategoria`. La página la muestra como nota ("en potreros N · en vecinos N · en campo ajeno N", solo las
partes distintas de cero) para que el total se pueda comparar con la app.

## 4. `existencias(hechos, seed, hastaISO, filtro?)` → mapa

El resultado es `{lugar: {"cat||dueño": n}}`: el seed más los deltas de los hechos con `fecha` ≤ `hastaISO`. Las
celdas que dan negativas quedan negativas, porque son los faltantes. El seed se aplica siempre (ver `fechaSeed`).
Un potrero eliminado en o antes de `hastaISO` se descarta (ver `perdidasPorPotrero`).

Funciones exportadas (`module.exports` o `window.Gestion`): `ESPECIES`, `UG_MESES_SIN`, `UG_DEFAULT`,
`UG_VACA_CON_TERNERO`, `FACTOR_LANA_DEFAULT`, `parsearFecha`, `ejercicioDe`, `armarHechos`, `existencias`, `balance`,
`pendientesDelPeriodo`, `perdidasPorPotrero`, `propiosPorCategoria`, `especieDe`, `kilosProducidos`,
`carneEquivalente`, `valorInventario`, `lanaDelEjercicio`, `resultado`, `ugDelMes`, `dotacionPorDueno`, `conDuenosCorregidos`, `marcacion`, `senalada`.

## 5. `balance(hechos, opciones, desdeISO, hastaISO, inicial)` → filas por categoría (solo propios)

`inicial` es un mapa `{categoria: n}`. Si es `null`, se calcula con `existencias` hasta el día anterior a
`desdeISO`, sumando todos los lugares y solo los dueños propios.

Columnas, todas en cabezas:

| Grupo | Columnas |
|---|---|
| Inicial | `inicial` |
| Entradas | `nacimientos`, `compras`, `entradas` (`traslado_entrada`, `ingreso`, `encontrado`, `vecino_aparecido`) |
| Salidas | `ventas`, `muertes` (`muerte`, `vecino_muerte`), `consumo`, `salidas` (`traslado_salida`, `desaparecido`, `vecino_perdida`) |
| Cambios | `cambioCategoria` (neto), `pasaDeAjeno` (+), `pasaAAjeno` (−), `reversiones` (solo reversiones sin par; ver corrección 6) |
| Carga | `carga`: `ingreso` y `cambio_dueno_carga` que caen dentro del período (también en Pendientes) |
| Potrero eliminado | `potreroEliminado`: propios que la app pierde al borrar un potrero (negativo) |
| Cierre | `final` |

Reglas:
- Los movimientos entre lugares propios (potrero, vecino, campo ajeno) y la `carga` / `cambio_dueno_carga` no
  aparecen como columnas.
- La `carga` y el `cambio_dueno_carga` del período **forman parte de `inicial`** si caen antes de `desdeISO`. Si
  caen dentro del período, van en la columna `carga` y se avisan en Pendientes.
- Debe cumplirse `final = inicial + Σ columnas`, y además coincidir con `existencias(...)` en `hastaISO` para los
  propios. La prueba lo verifica.
- `potreroEliminado` usa `opciones.seed`: son las existencias propias de cada potrero eliminado en el período, justo
  antes de su fecha.

### `pendientesDelPeriodo(hechos, opciones, desdeISO, hastaISO)` → lista

Pendientes que dependen del período y no de un evento solo:

- `carga_en_periodo`: `carga` o `cambio_dueno_carga` que caen dentro del período. Una vez por evento.
- `potrero_eliminado_con_animales`: potrero eliminado dentro del período con animales justo antes. Trae `propios` y
  `ajenos` **por separado** (cantidades de animales, no kilos). Sin animales no se reporta.

Los demás motivos salen de `armarHechos(...).pendientes`: `sin_kilos` y `sin_importe` (compra/venta sin dato),
`tipo_desconocido`, `correccion_sin_datos` (corrección sin original ni `reversar`), `correccion_sin_original` (`tipoOriginal` que el
motor no aplica al stock y sin original en el registro), `baja_sin_causa` (`reclasificar`).
Además existen `fecha_invalida`, `cantidad_invalida`, `movimiento_sin_destino`, `vecino_sin_nombre`,
`accion_desconocida`, `reversar_desconocido` y `potrero_eliminado_descartado`.

## 6. Kilos y resultado (formulas.md §2, §3, §6)

- **`kilosProducidos({balance, hechos, pesos, especie})`**
  - `pesos` es `{categoria: {ini, fin}}`.
  - Devuelve `{kgVendidos, kgComprados, kgTrasladoSalida, kgTrasladoEntrada, kgIni, kgFin, kgConsumo,
    kgPotreroEliminado, produccion, estimados}`.
  - `produccion = vendidos − comprados + trasladoSalida − trasladoEntrada + (kgFin − kgIni) + consumo +
    kgPotreroEliminado`.
  - `kgPotreroEliminado` = Σ (animales propios perdidos al borrar un potrero × peso final de la categoría). Se suma de
    vuelta para que la producción no baje por ellos: son un dato de error, no producción. Cada categoría queda en
    `estimados` con `motivo: 'potrero_eliminado'`. El caso se reporta en Pendientes (`potrero_eliminado_con_animales`).
  - Con el peso final la producción queda exactamente igual que si el potrero no se hubiera borrado: como si esos
    animales siguieran en el campo (decisión del 1/12/2026).
- **`lanaDelEjercicio(filas, ejercicio)`** → `{kg, esquilas, esquilasSinKg}`
  - Suma `lana[].kg` de los `esquila` vigentes, aplicando `esquila_editada` y `esquila_eliminada` por `id`.
    `esquilasSinKg` cuenta las esquilas del ejercicio sin ningún kg; la página muestra "falta kg de lana" si son todas.
- **`resultado({ventas, compras, trasladosSalida, trasladosEntrada, valorIni, valorFin, consumo, lana,
  otrosIngresos, costoProduccion, renta, intereses, superficie})`**
  - Devuelve `{pb, costo, ingresoCapital, ingresoNeto, ip, diferenciaInventario, lana, porHa: {pb, costo,
    ingresoCapital, ingresoNeto}}`, según `formulas.md` §6. `ingresoCapital` es IK (PB − costo) e `ingresoNeto` es IN
    (IK − renta − intereses). `ip` es costo / PB, o `null` si la PB es 0.

## 7. Carga (formulas.md §4)

- **`ugDelMes(existenciasMes, fechaFinDeMesISO, coef, duenosPropios)`**
  - `existenciasMes` = solo los potreros, sin vecinos ni campo ajeno. Incluye propios y ajenos.
  - `duenosPropios` (4º parámetro): los dueños que no están en la lista cuentan como `ajena`. Sin lista, nada es ajeno.
    El dueño `''` no cuenta como ajeno.
  - Usa la regla de la app: `UG_MESES_SIN`, vaca con ternero 1,2 de octubre a marzo, calculada **por potrero** con
    `min(Vacas, Terneros)`.
  - Devuelve `{total, ajena, porEspecie, porDueno}`. Cada firma en `porDueno` tiene `{total, porEspecie}`
    e incluye su parte del extra de vaca con ternero, proporcional a sus vacas en el potrero.
- **`dotacionPorDueno(ug, ha, reparto)`**
  - Con el resultado de `ugDelMes` y el reparto configurado, devuelve `{filas, aparte, total}`. Sin reparto devuelve `null`.
  - Cada fila suma las firmas del dueño, aunque no tenga animales, y recibe `ha × partes / suma de partes`.
    Si no hay una superficie mayor que cero, las hectáreas y la dotación quedan en `null`.
  - `aparte` lista en orden alfabético a los demás dueños con UG distintas de cero, sin hectáreas ni dotación.
    La firma vacía se muestra como «Sin asignar». El total usa las UG y hectáreas de todo el campo.
- **`conDuenosCorregidos(hechos, corregidos)`**
  - Devuelve los hechos con los eventos de `corregidos.eventos` pasados a la fecha `corregidos.desde`, si era posterior.
    No modifica los originales. Lo usa solo la dotación por dueño. Sin `corregidos` devuelve los mismos hechos.

## 7 bis. Tenencia (formulas.md §4)

Las funciones puras reciben renglones de `gestion_tenencia`, con fechas ISO:

- `haVigentes(renglones, fecha)` suma las hectáreas con el signo de la forma en esa fecha y excluye los anulados.
- `diasDeUso(renglon, desde, hasta)` cruza los dos intervalos en UTC, incluyendo ambos extremos.
- `haEfectivas(renglones, desde, hasta)` devuelve el total ponderado, los días del período y, por cada renglón sin
  anular, el renglón original, sus días, su fracción del período y sus hectáreas ponderadas con signo. Incluye las
  filas con cero días.
- `rentaPactada(renglon, fraccion)` prorratea el precio anual. Convierte de US$/ha/año con las hectáreas del
  renglón, de US$/mes multiplicando por 12 y de US$/ha/mes multiplicando por hectáreas y por 12.
  Devuelve `null` sin precio o para campo propio. Un cobro y un pago
  se expresan ambos con importe positivo o cero.

Gestión usa `haVigentes` al cierre de cada mes para la carga. El promedio divide la suma de UG por la suma de
hectáreas de los cierres con superficie positiva. `haEfectivas` se calcula del 1/jul al 30/jun para el resumen y
la pestaña Tenencia.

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

El archivo tiene además las pruebas 10 a 25 (identidad final, desaparecidos, cierres por `casoId`, dos ventas iguales,
kilos de venta de res, potrero eliminado con propios y ajenos, y producción con el término `kgPotreroEliminado`).

## Cambios respecto de la especificación original

- Balance: columnas `carga` y `potreroEliminado`.
- Nueva función `pendientesDelPeriodo`, con los motivos de la sección 5.
- `ugDelMes` recibe `duenosPropios` como 4º parámetro.
- `resultado` devuelve `ingresoCapital` e `ingresoNeto`, no IK/IN.
- Kilos: `kilosPie`, rendimiento de la venta de res, items no principales con kilos 0.
- Banderas `anulado` y `usado_*`.
- `fechaSeed` es informativo: el seed se aplica siempre.
- Correcciones: cierre de desaparecido por `casoId` (3b). `potrero_eliminado`: `kgPotreroEliminado` en la producción.
10. `final = inicial + Σ columnas` en todos los casos anteriores.
