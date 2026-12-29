# Gestión del ejercicio ("Carpeta Verde" propia) — diseño, borrador 3

Estado: **borrador para revisar con Pedro** (1/12/2026). No hay código ni SQL todavía.
- Borrador 2: incorpora la revisión del borrador 1 (balance completo, arranque del registro, seguridad, escrituras).
- Borrador 3: decisiones de Pedro del 1/12/2026 (se empieza de cero, login, tramo julio–agosto a mano).

Objetivo: dejar de llevar la Carpeta Verde en Excel y tener los resultados del ejercicio (1/jul–30/jun) en una
página propia que usa Supabase y lo que ya registran las apps. Uso personal: no hace falta generar el `.xlsm` del
Plan Agropecuario; se toma su método para que los números sean comparables con el monitoreo.

## 1. Alcance

| Carpeta | Campo(s) | Contenido |
|---|---|---|
| La Vuelta | `la_vuelta` | Completa: físico, kilos, caja, resultados |
| María Laura | `maria_laura` | Simple (contenido a definir, ver §10) |
| Consolidada | La Vuelta + María Laura | Suma con eliminaciones entre campos (§7) |

**Pone Chico queda afuera** (decisión de Pedro, 1/12/2026). `la_vuelta_test` se excluye siempre.

### Qué es propio y qué es ajeno

- **La Vuelta:** propios = Pedro Lanfranco, Silvia Dutra y Fideicomiso, una sola firma. Ajeno = Walter Lanfranco
  (Pichino).
- **María Laura** (decisión de Pedro, 1/12/2026, "en principio"): propio = Silvia. Ajenos = Perico, Mili, Juan Pablo
  y Fito.
- **Consolidada:** los propios de La Vuelta más Silvia de María Laura. En la app de María Laura figura como "Silvia";
  `mapeoDuenos` la traduce a "Silvia Dutra".
- La app considera ajeno a quien no está en `CONFIG.duenos` (`esDuenoAjeno()`), y Walter sí está. La página de
  gestión usa su propia lista (`gestion.duenosPropios` en cada config) **sin cambiar el comportamiento de las apps**.
- En La Vuelta la firma puede ser `""` (sin firma): cuenta como propia.

### Tratamiento de lo ajeno (método del Plan Agropecuario)

- No entra en existencias, kilos producidos, valor del ganado, compras, ventas ni muertes propias.
- Sí cuenta en la carga (UG/ha), porque come pasto.
- El pastoreo que se cobra es un ingreso (código 4172). La app no guarda tarifa: el monto sale de la caja de Zureo.
- **Cambio de dueño** (`movimiento_multi` con `duenoDestino`) entre propio y ajeno: la existencia propia cambia sin
  que haya compra o venta. Se muestra como renglón aparte del balance ("pasa a/de ajeno") para que no se pierda.
- Los propios que salen a pastar a un campo de terceros (`envio_campo_ajeno`, `estado.campoAjeno`) **siguen siendo
  existencia propia**. No están en `stock_potreros`, así que el cuadre los suma aparte.

## 2. Indicadores (por hectárea de superficie de pastoreo, por ejercicio)

**Se empieza de cero** (decisión de Pedro, 1/12/2026): la Carpeta 2025-26 casi no tiene datos, así que no se copian
fórmulas de un Excel. Las fórmulas se escriben en `formulas.md` (Fase 0), con el método del Plan Agropecuario
(Ingreso de Capital = Producto Bruto − costos de producción; Ingreso Neto = Ingreso de Capital − renta − intereses).
Cada una queda escrita y probada con un ejemplo a mano antes de programarla. Los parámetros discutibles (factor de la
lana, precios de valoración) quedan en `gestion_parametros`, a la vista y editables.

Las referencias son de una presentación externa: Plan Agropecuario, "Resultados de Carpetas Verdes 2024-25",
criadores del Norte, Litoral Norte y Centro Norte. Se muestran como referencia, con la fuente, no como meta.

| Indicador | Cálculo | Ref. criadores Norte 2024-25 |
|---|---|---|
| Dotación UG/ha (vacuna, ovina, total) | Stock reconstruido al cierre de cada mes desde los eventos (§6), × coeficiente UG de ese mes (`coefUG()`, ternero 0 UG de oct a mar, vaca con ternero 1,2) ÷ ha, promedio de los meses con datos | 0,54 / 0,21 / 0,75 |
| Vacas entoradas/ha | `entore_ingreso` (todavía 0 eventos en la base) | 0,35 |
| Marcación vacuna % | (nacimientos de terneros − muertes de terneros de temporada) ÷ vacas entoradas del entore anterior (definición de Pedro, 1/12/2026; ver `formulas.md` §5) | 82 % |
| Señalada ovina % | `senalada` ÷ ovejas encarneradas (número que hoy se carga a mano) | 85 % |
| Muertes % por especie | Muertes propias (incluye `muerte_desaparecido`, `vecino_muerte` y `vecino_perdida`) ÷ existencia promedio | — |
| Carne vacuna y ovina (kg/ha) | kg vendidos − kg comprados + (kg finales − kg iniciales) + kg de consumo (solo propios) | 77 vacuna |
| Lana (kg/ha) | `esquila` del ejercicio, `lana[].kg` | — |
| Carne equivalente (kg/ha) | carne vacuna + ovina + lana × factor (habitual 2,48; a confirmar) | 104 |
| Precio logrado (US$/kg en pie) | Importe ÷ kilos de las ventas | 1,66–1,98 |
| Producto Bruto (US$/ha) | Ventas − compras + diferencia de valor del inventario + consumo + lana + otros ingresos ganaderos | 204 |
| Costo de producción (US$/ha) | Egresos de producción, sin renta, intereses, inversiones ni gastos de la familia | 108 |
| Relación insumo/producto | Costo ÷ Producto Bruto | 0,53 |
| **Ingreso de Capital** (US$/ha) | Producto Bruto − costo de producción | 96 |
| **Ingreso Neto** (US$/ha) | Ingreso de Capital − renta − intereses | 68 (arrendatarios) |

**Un indicador al que le falta un dato no se muestra como número.** Se muestra "falta X" y va a Pendientes. Por
ejemplo, la UG/ha de María Laura queda bloqueada mientras falte el área de 3 potreros.

## 3. Arranque del registro: el ejercicio 2026-27 es de transición

Los eventos empiezan el **22/08/2026 (La Vuelta)** y el **31/08/2026 (María Laura)**. No hay existencia al
30/06/2026 en ningún sistema propio (la Carpeta 2025-26 casi no tiene datos), y lo que pasó entre el 1/jul y el
arranque no está en la base.

Cómo arrancó el stock en la app (verificado el 1/12/2026, ver `efectos.md` §5):
- La carga inicial **no es un evento**: es `CONFIG.cargaInicialSeed` del 20/08/2026. En La Vuelta son 827 cabezas en
  13 potreros; en María Laura, 36 cabezas en 3 potreros.
- Después hubo `ingreso` cargados a mano que, por cómo se cargaron, **son la carga inicial de hecho** (a confirmar
  por Pedro, §11):
  - María Laura: 21 ingresos, 443 cabezas, el 10 y 11/09/2026. Todos los potreros en una misma tarde, con caballos y
    las ovejas de Perico.
  - La Vuelta: 12 ingresos, 140 cabezas (caballos, yeguas y ovinos que no estaban en el seed), cargados entre el 11/09
    y el 1/10/2026, casi todos con fecha 01/09/2026. Una corrección dice "carga inicial potrero 8".
  - Si se contaran como entrada, esos animales se contarían dos veces.
- **Firmas puestas después de la carga.** En septiembre y octubre se asignó la firma a los animales cargados sin
  firma (`movimiento_multi` con `duenoDestino`):
  - La Vuelta: de `""` a Pedro Lanfranco, Silvia Dutra o Fideicomiso, y 5 Toros a Walter Lanfranco.
  - María Laura: 176 cabezas que figuraban como "Pedro" se pasaron a Mili (75) y a Perico (101) el 9/11/2026.
  - Son **correcciones de etiqueta**, no compras ni ventas. Durante el período de carga (fecha tope por campo en
    `gestion_parametros`), un cambio de dueño que pasa de propio a ajeno o al revés se toma como parte de la carga
    inicial. Pasada esa fecha, sí es un movimiento ("pasa a/de ajeno").

### Movimientos entre firmas propias y traslados a María Laura (verificado en la base, 1/12/2026)

| Fecha | Qué | Cómo lo toma la Carpeta |
|---|---|---|
| 06/10/2026 | Venta de Pedro Lanfranco a Silvia Dutra: 41 Terneros en el potrero PAST, "Venta previa embarque Tambores" (`movimiento_guia`) | **Neutra en La Vuelta**: las dos firmas son la misma para la Carpeta. No es venta ni compra; las existencias no cambian. Si Zureo la registró como ingreso, se excluye de la caja |
| 06/10/2026 | 41 Novillitos de Silvia Dutra a Pedro Lanfranco (`movimiento_multi`) | Neutra, por lo mismo |
| 07/10/2026 | Traslado de La Vuelta (PAST) a María Laura (Uno): 76 Terneros y 9 Novillitos 1-2 años de Silvia Dutra; en María Laura entran como "Silvia" | **La Vuelta**: salida de 85 cabezas, con sus kilos (suman a la producción de La Vuelta). **María Laura**: entrada (restan de su producción). **Consolidada**: se anula, porque las dos patas tienen el mismo `trasladoId` y Silvia es propia en los dos campos |
| 27/10/2026 | Traslado de 1 Vaca, Plazoleta → Tajamar | Anulado el 4/11/2026 (`anular_traslado`): no cuenta |

Regla:
- **Carga inicial por campo** = el seed más los `ingreso` y los cambios de dueño con `fecha_cliente` hasta el
  **30/09/2026 en los dos campos** (decisión de Pedro, 1/12/2026; `cargaHasta` en `gestion_parametros`). No entran al
  balance como entradas.
- **Existencia de arranque** = stock reconstruido justo después de la carga inicial. Es el punto de partida de los
  eventos.
- **Tramo del 1/jul al arranque**: **se carga a mano** (decisión de Pedro, 1/12/2026) en `gestion_tramo_manual`:
  compras, ventas, muertes, consumo y nacimientos por categoría, con kilos e importe cuando los haya.
- **Existencia al 1/jul/2026** = existencia de arranque − entradas del tramo + salidas del tramo, por categoría. Se
  calcula hacia atrás; no hay que cargarla.
- **Control**: compararla con la declaración jurada DICOSE al 30/06/2026, si Pedro la tiene. La diferencia se
  muestra; no se esconde.
- Desde 2027-28 todo sale de eventos: la existencia inicial es la de cierre guardada por "Cerrar ejercicio".

## 4. De dónde sale cada dato

| Dato | Fuente | Estado |
|---|---|---|
| Movimientos de hacienda | `eventos_sync` con correcciones aplicadas (§6) | Existe. Se recalcula con corte 1/jul–30/jun: los resúmenes de la app no sirven tal cual (muertes y nacimientos cortan al 1/ago; lluvia, año calendario) |
| Kilos e importe de compras y ventas | `detalle.fin` de `compra`/`venta` (compras y ventas completas de la PC, comentario del 9/10/2026 en el template) | **Incompleto**: en La Vuelta, 3 de 10 compras y 6 de 8 ventas (contando anuladas). La carga rápida del celular no lleva kilos; se completa con "✍ Completar datos" en la PC |
| Kilos de consumo y de existencias | No los tienen | Peso por categoría (§5), sugerido con el promedio de las pesadas. La pantalla separa kg **medidos** de **estimados** |
| Pesadas | `animales_caravana.pesadas` | La Vuelta ~50 % de los animales con peso; María Laura ~30 % |
| Entore y tacto | `entore`, `entore_ingreso`, `entore_tacto` | Existe; todavía 0 eventos en la base |
| Señalada ovina | `senalada` (+ `_editada` / `_eliminada`) | Existe |
| Esquila y lana | `esquila` (+ `_editada` / `_eliminada`) | Existe desde el 15/11/2026 |
| Lluvias | `lluvia` (+ `_editada` / `_eliminada`) | Existe |
| Superficie | La app: `potrerosGeo[].area` del config; si falta, el área del polígono (`calcAreaHa`), como hace la app (decisión de Pedro, 1/12/2026) | **La Vuelta: 810 ha de pastoreo** (`haFisicas()`, sin contar dos veces 1+2 y 19+20): **654 propias y 156 en pastoreo en zona forestal**. **María Laura: ~410 ha, todo en pastoreo por ahora**: Tajamar 105 y Uno 151 declaradas; Casco 5,8, Rincón 129,7 y Manantial 18,2 por polígono (en Tajamar y Uno el polígono da casi lo declarado, así que es confiable). En La Vuelta los polígonos de 1, 2, 3, 5 y 6 dan 3–4 veces lo declarado: ahí manda lo declarado |
| Coeficientes UG | `ESPECIES` / `estado.ugCoef`, `coefUG()` por mes | Existe. `stock_potreros.ug` es foto de hoy con `UG_DEFAULT`: no sirve para la carga anual |
| Caja | Zureo | **No está en Supabase** (§8) |
| Precios para valorar el ganado (inicio y cierre) | — | **No existe**: lo carga Pedro (§5) |

## 5. Tablas nuevas en Supabase (borrador)

Las tablas iniciales están en `scripts/gestion/gestion_tablas.sql`. Tenencia se agrega con
`scripts/gestion/tenencia_tablas.sql`, que depende de la función `es_usuario_gestion()` del SQL inicial.
Las migraciones son aditivas e idempotentes, con su archivo `_deshacer.sql`. Se corren **antes** del código
(regla 11). Cada tabla lleva permisos explícitos.

| Tabla | Contenido | Quién escribe |
|---|---|---|
| `gestion_existencias` | Foto oficial: establecimiento, ejercicio, momento (`arranque`/`cierre`), especie, categoría, cabezas, kg promedio, US$/kg | La página ("Cerrar ejercicio") como Pedro autenticado |
| `gestion_tramo_manual` | Movimientos del 1/jul al arranque de 2026-27 (§3) | La página, como Pedro |
| `gestion_parametros` | Por establecimiento y ejercicio: superficie de pastoreo, peso por categoría (inicio y cierre), US$/kg por categoría, factor de la lana | La página, como Pedro |
| `gestion_tenencia` | Por establecimiento: fracción, forma, hectáreas, fechas inclusive, potreros, padrón y hectáreas de padrón, contraparte, precio y unidad pactados, observación y anulación. Puede cruzar ejercicios | Gestión v1.10. Los usuarios habilitados pueden agregar por POST y editar, terminar o anular por PATCH. RLS con `es_usuario_gestion()`. |
| `gestion_caja` | Establecimiento, ejercicio, mes, código de la Carpeta, monto US$, lote, archivo de origen, fecha | **Solo el script de la PC con la clave privada** (reemplaza el lote anterior: es DELETE + INSERT, nunca desde la página) |
| `gestion_rubros` | Código → clase (producción, renta, intereses, inversión, familia/retiros, impuestos) | Script o SQL; la página solo lee |

Toda escritura desde la página confirma con `.select('id')`, porque una RLS que bloquea contesta 200 con lista vacía
(regla 12). Ningún agente con navegador prueba `gestion/` contra el Supabase real (regla 17).

### Seguridad: login con mail y contraseña (decidido)

**Decisión de Pedro (1/12/2026):** Supabase Auth con mail y contraseña, por ahora solo para Pedro. Más adelante
quizás Felipe, con su propio usuario. Los usuarios se crean a mano desde el panel de Supabase; la página no tiene
"registrarse". Las políticas permiten solo a los `auth.uid()` de una lista (`gestion_usuarios`), así que sumar o sacar
a alguien es agregar o borrar una fila.

Cómo:
- Las tablas `gestion_*` dan permiso al rol `authenticated` con políticas por `auth.uid()` en `gestion_usuarios`, y
  nada a `anon`.
- **Registro público apagado** en Supabase Auth: si no, cualquiera crea una cuenta y obtiene el rol `authenticated`.
  Antes de activar Auth se revisa que **ninguna política existente** dé permisos a `authenticated` en general.
- La página pide login y, aparte, la clave de cada campo para leer `eventos_sync`.
- Cuidar que `'gestion'` no quede en `establecimientos_permitidos()` ni en `campos_abiertos`, y que ninguna política
  existente acepte "cualquier clave válida".
- Se diseña con la guía 11 antes de crear nada.

Por qué no otra clave compartida (la caja no puede abrirse con la clave del campo, que tienen los empleados, y una
"clave de gestión" con el mismo mecanismo `x-clave-campo` tiene estas debilidades):
- **Fuerza bruta.** Solo `verificar_clave` demora 0,5 s; un GET directo a la tabla, no.
- **Robo de la clave.** Se guardaría en el `localStorage` del mismo origen que las 9 apps y los tableros.
- **Control.** No se puede revocar por persona ni queda registro de quién leyó.

## 6. Cálculo: cómo se lee y cómo se reconstruye

### Lectura

- Paginar siempre: `traerTodo`, `.range()`, orden por `creado_en` con desempate por `id` (regla 10).
- `.select(...)` con todas las columnas que se usan, incluida `potrero` (regla 9).
- Aplicar las `correccion` con sus acciones reales (eliminar, editar, completar datos, anular traslado,
  `vecino_eliminar`, etc., según `ACCIONES_CORRECCION_CONOCIDAS`). Los conteos crudos incluyen anulados.
- **Orden de aplicación** por `creado_en` (las correcciones llegan tarde). **Asignación al ejercicio o mes** por
  `fecha_cliente`, que viene en dd/mm/aaaa o en ISO: se parsean los dos formatos y nunca se compara como texto.
- Los eventos que no son de hacienda (`tarea_*`, `evento_manejo`, `entore_*`, `punto_*`, sanidad) no se usan para
  existencias, y su `fecha_cliente` puede ser futura.
- `movimientos_dicose` se lee por la vista `movimientos_dicose_vigentes`.

### Reconstrucción

- El balance se lleva por clave **`categoría||dueño`**, como la app, y recién después se separa propio y ajeno.
- La foto de fin de cada mes sale de aplicar los eventos hasta esa fecha.

### Tabla de efectos

Es parte del código y está probada. Deriva de `docs/eventos.md`.

| Tipo | Existencia propia | UG | Kilos | Muertes % |
|---|---|---|---|---|
| `nacimiento` | + | + | (entra con el peso de la categoría al cierre) | — |
| `compra` / `venta` | + / − | ± | − kg comprados / + kg vendidos | — |
| `ingreso` / `egreso` | ± (carga inicial: no, §3) | ± | Ingreso de un dueño ajeno: no es compra | — |
| `muerte`, `muerte_desaparecido` | − (la segunda no resta de nuevo) | − | — | sí |
| `desaparecido` / `encontrado` | − / + | ∓ | — | — |
| `consumo` | − | − | + kg de consumo | no |
| `movimiento`, `movimiento_multi`, `movimiento_todo` | 0 entre potreros; cambio de categoría o de dueño = renglón propio | según la categoría nueva | — | — |
| `traslado_salida` / `traslado_entrada` (+ `_ajuste`) | − / + | ∓ | Valorado al peso de la categoría; se anula en la consolidada (§7) | — |
| `movimiento_guia` | según el detalle | | | |
| `vecino_paso` / `vecino_retorno` / `vecino_aparecido` | 0 (sigue siendo propia) | 0 | — | — |
| `vecino_perdida` / `vecino_muerte` | − | − | — | sí |
| `envio_campo_ajeno` / `retorno_campo_ajeno` | 0 (sigue siendo propia) | fuera del campo | — | — |

- Una prueba falla si aparece un `tipo` que no está en esta tabla, con la misma idea que `TIPOS_EVENTO_CONOCIDOS`.
- Los renglones vacíos se completan en la Fase 1 leyendo el código que aplica cada evento.

## 7. Consolidada (La Vuelta + María Laura)

- Superficie y existencias propias: se suman.
- **Traslados entre los dos campos**: no son venta ni compra. Se anulan por `trasladoId` **solo si las dos patas
  están en el ejercicio y ninguna fue anulada** (`anular_traslado`, `traslado_salida_ajuste`).
  - Si una pata queda en otro ejercicio, se muestra como "en tránsito".
  - Las guías sin enlace (`movimiento_guia`) se revisan a mano en Pendientes.
  - Un traslado a un campo fuera del universo (Pone Chico, terceros) sale como salida, no como venta.
- Un pastoreo cobrado entre los dos campos se anula de la misma forma.
- Los indicadores se **recalculan sobre los totales**. No se promedian los de cada campo.

## 8. Caja desde Zureo

Se reusa la extracción de la skill `zureo-carpeta-verde` (`cargar_zureo.py`) y su `mapeo.json` (decisiones del
28/07/2026), cambiando el destino: en vez de escribir las hojas 21 y 22 del `.xlsm`, sube los totales a
`gestion_caja`.

- Script nuevo `scripts/gestion/subir_caja_zureo.py`, con su `probar_*.py` en el CI.
- Corre en la PC con la clave privada de `~/.potreros/.env` (regla 14).
- Mantiene las verificaciones de la skill:
  - la suma subida tiene que dar igual al centavo que el Zureo;
  - los códigos sin mapear frenan la carga y se le preguntan a Pedro.
- Los Mayores de Cuentas (compras de ganado 10300–10304 → 6009/6010) entran igual.
- Intereses: el código 5711 y, para separar capital de interés, la skill `brou-interes-amortizacion`.
- **Carga provisoria de BROU (10/12/2026, recargada el 22/12 y diciembre completado el 29/12/2026).** Hasta que llegue la caja de Zureo, `gestion_caja` tiene
  un lote `brou_dashboard` con el interés y la amortización de los préstamos de La Vuelta de jul a dic 2026 (ejercicio
  2026 = 2026-27; **diciembre completo**), salidos del dashboard BROU v36 (base `BROU_Base_Prestamos_2026-12-29.json`
  con Puente 2 y Puente 5 corregidos). Cada recarga borra el lote entero y lo vuelve a insertar con la base nueva; el
  29/12 solo se actualizaron las dos filas de diciembre (los demás meses dan igual con la base nueva).
  - Rubros propios en `gestion_rubros`: `BROU_INT` (clase `intereses`) y `BROU_AMORT` (clase `excluir`, es devolución de capital).
  - Egresos en positivo. Totales jul–dic: interés 8.620,63 y amortización en caja 63.208,94 (US$). Lo refinanciado sin caja
    no entra: el Puente 5 (772701148) se renovó el 28/12 por 6 meses y en caja solo se pagó el interés (132,75).
  - El interés del descuento de cheque 779269826 (393,23) el dashboard lo cuenta en feb/2027, al cancelarse; Zureo lo
    tiene el 14/12 en la 5712 (mismo ejercicio).
  - **Al subir la caja de Zureo con los intereses separados (5711) hay que borrar este lote**, para no contarlos dos veces:
    `delete from public.gestion_caja where establecimiento='la_vuelta' and lote='brou_dashboard';` y
    `delete from public.gestion_rubros where codigo in ('BROU_INT','BROU_AMORT');`
  - Al construir la lectura del panel, confirmar que los montos de egreso se leen en positivo.
- **Privacidad**: el script no muestra montos por rubro en logs que vayan al repo o a un chat. Los montos no se
  mandan a modelos externos (regla 16). `mapeo.json` lleva solo códigos, nunca montos.

## 9. La página `gestion/`

- Página hecha a mano para la PC. Lee eventos y escribe solo en sus tablas `gestion_*`.
- CSP estricta, sin scripts de terceros. Después de editar su `<script>`: `node template/csp_paginas.js`.
- Arriba: campo (La Vuelta / María Laura / Consolidada) y ejercicio.
- Pestañas:
  1. **Resumen**: indicadores con la referencia al lado.
  2. **Existencias**: balance por categoría con existencia de arranque o inicial, cada tipo de la tabla de efectos,
     cambios de categoría y "pasa a/de ajeno", y el final calculado. Al lado, el stock real (`stock_potreros` + campo
     ajeno) y la diferencia.
  3. **Movimientos por mes**: compras, ventas, muertes, consumo y lana.
  4. **Caja**: rubro × mes y saldo.
  5. **Pendientes**: lo que falta para cada indicador. Ventas y compras sin kilos, kilos estimados, potreros sin
     superficie, parámetros sin cargar, códigos de Zureo sin mapear, traslados sin pareja, tipos sin clasificar.
- El cálculo va en funciones puras (sin DOM ni Supabase), probadas en `tests/probar_gestion.js`, que se agrega a
  `.github/workflows/probar.yml` (el CI falla si falta).
- Si se agrega un enlace desde las apps, eso sí lleva subir la versión, el instructivo y las Novedades (reglas 2 y 3).

## 10. Fases (cada una con su PR, CI y OK de Pedro; el SQL se corre antes del código)

| Fase | Qué | Necesita |
|---|---|---|
| 0 | Escribir las fórmulas en `docs/carpeta-verde/formulas.md`, cada una con un ejemplo numérico hecho a mano, y la tabla de efectos de cada tipo de evento sacada del código que lo aplica | Nada de afuera |
| 1 | Motor de cálculo (`gestion/calculo.js`, funciones puras) con pruebas en jsdom que usan los ejemplos de la Fase 0. Sin pantalla ni SQL | Fase 0 aprobada |
| 2 | SQL + login + página: físico de La Vuelta 2026-27 (arranque, tramo manual, existencia al 1/jul, balance y cuadre, UG/ha, lluvias, muertes, nacimientos, señalada, esquila) | Usuario de Pedro creado, superficie |
| 3 | Kilos y carne equivalente: pesos por categoría, kilos faltantes, medidos y estimados | Parámetros cargados |
| 4 | Caja y resultados: importador de Zureo, clasificación de rubros, Producto Bruto, costo, Ingreso de Capital, Ingreso Neto | Clasificación confirmada |
| 5 | María Laura y la Consolidada | Respuestas de abajo |
| 6 | "Cerrar ejercicio" y, si las Carpetas N° 1–5 tienen datos, cargar solo sus resultados para comparar | — |

## Proyección de caja

La pestaña Proyección muestra 19 meses en US$ para la empresa entera, con hacienda propia de La Vuelta y María Laura.
Usa el último saldo bancario ingresado, gastos del mismo mes de 2025-26, cuotas de préstamos y movimientos cargados
a mano. Los gastos del mes de corte se prorratean por los días restantes. Un ajuste reemplaza el gasto del grupo en
ese mes. Los movimientos mensuales empiezan en el mes indicado y una baja conserva la fila como anulada.

`gestion/proyeccion.js` calcula la caja. La pantalla carga los datos al entrar a la pestaña y los vuelve a leer
después de guardar. La base de gastos y cuotas se actualiza con `scripts/gestion/subir_proyeccion.py`.

## 11. Preguntas abiertas para Pedro

Resueltas el 1/12/2026: en María Laura solo Silvia es propia; login con mail y contraseña (Pedro; quizás Felipe más
adelante); el tramo julio–agosto se carga a mano; se empieza de cero, sin la Carpeta 2025-26.

1. María Laura: ¿qué querés ver en su carpeta? ¿Tiene contabilidad propia en Zureo, cuentas separadas o va por fuera?
   ¿Los otros dueños pagan pastoreo?
2. ~~Superficie~~ Resuelto: sale de la app. La Vuelta 810 ha (654 propias + 156 en pastoreo forestal); María Laura ~410 ha, en pastoreo. Lo que se pague por el pastoreo forestal o por María Laura va como **renta** (resta en el Ingreso Neto, no en el costo de producción).
3. Clasificación de los gastos: ¿qué códigos son de la casa o la familia (no entran en el costo de producción)?
4. Precios para valorar el ganado al inicio y al cierre: ¿de dónde los tomamos (ACG/INAC, tus propias ventas, un
   valor fijo)?
5. ~~Marcación vacuna~~ Resuelto: nacimientos de terneros − muertes de terneros de temporada (1/12/2026).
6. ¿Tenés la declaración jurada DICOSE al 30/06/2026? Sirve para controlar la existencia al 1/jul calculada hacia
   atrás.
7. ~~Ingresos de septiembre y período de carga~~ Resuelto: período de carga hasta el 30/09/2026 en los dos campos.
8. ~~Stock que faltaba en la app~~ Resuelto (opción A): la Carpeta cuenta lo que pasó de verdad; lo que faltaba en la
   app queda negativo y va a Pendientes.
9. Compras de prueba del 8 y 9/10/2026 en La Vuelta ("PRUEBA", "Remate" de 100 Terneros, etc.): la mayoría se
   borraron. El motor va a listar en Pendientes las compras que sigan vigentes, para que confirmes cuáles son reales.
