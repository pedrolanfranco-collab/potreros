# Contrato de eventos (`eventos_sync`)

Las apps de potreros no comparten un "estado": comparten un **registro de eventos de solo
agregar**. Cada dispositivo escribe una fila por cada cosa que hace y reconstruye el estado
aplicando las filas de los demás. Este documento es el contrato entre quien escribe esas filas
(la app, `template/potreros.template.html`) y quien las lee (la propia app, los scripts de la PC
y Hermes).

> **Regla de oro.** Agregar un campo opcional al `detalle` es compatible. **Renombrar, quitar o
> cambiar el tipo de un campo, o cambiar el sentido de un `tipo`, rompe a los lectores**: hay que
> actualizar este documento, `tests/probar_contrato_eventos.js` y avisar a los dueños de los
> scripts de la última sección. El CI falla si un `tipo` del template no está en la tabla de abajo.

## La fila

Tabla `eventos_sync` (Supabase, proyecto `skkknfjpwcstefcroqjt`):

| Columna | Tipo | Quién la pone | Notas |
|---|---|---|---|
| `id` | uuid | servidor | clave primaria, no es el id del evento |
| `event_id` | uuid, **UNIQUE** | la app (`crypto.randomUUID()`) | identifica al evento. Un reintento manda el mismo id y el servidor contesta `23505`, que la app cuenta como "ya enviado". Tiene que ser un UUID real: un id de otro formato rompió producción un día entero |
| `establecimiento` | text | la app | el *stream*: `la_vuelta`, `maria_laura`, `pone_chico`. Cada app lee y escribe su stream; solo los traslados escriben en el del otro campo |
| `dispositivo` | text | la app | id de este equipo (no es el nombre de la persona) |
| `tipo` | text | la app | ver la tabla de tipos |
| `potrero` | text | la app | nombre del potrero. Para eventos del establecimiento entero (lluvias, puntos, reportes, y `vecino_perdida` / `vecino_muerte`, que no tienen potrero) lleva el nombre del establecimiento |
| `detalle` | jsonb | la app | ver cada tipo. En las apps móviles lleva además `usuario` (texto libre, "quién soy"). Desde el paso 4 de la Fase 3 (11/10/2026) todas las apps agregan `v`: la variante y la versión que escribió el evento (`pc-3.67`, `movil-3.66`, `campo-1.47`), solo para diagnosticar; ningún lector la necesita y no forma parte del contrato de cada tipo |
| `fecha_cliente` | text `dd/mm/aaaa` | la app | fecha **del hecho** (puede ser anterior a hoy). Nunca tiene hora |
| `creado_en` | timestamptz | **servidor** | orden de aplicación y cursor de sincronización. Un trigger lo fuerza a `now()` aunque el cliente mande otro valor (Fase 2, 10/10/2026) |

Lo que no está en la fila y conviene saber:

- Los eventos son **inmutables**. Corregir o anular algo es escribir un evento nuevo, `correccion`.
  Nunca se hace UPDATE ni DELETE de `eventos_sync` (la llave pública no puede).
- El orden de aplicación es `creado_en` ascendente. El cursor de cada dispositivo es el último
  `creado_en` visto.
- Con `CONFIG.colaOrdenada` (Fase 3, 11/10/2026; los 3 establecimientos) cada equipo manda sus
  eventos **de a uno y en el orden en que los cargó**: todo evento entra primero a
  `estado.colaSync` (guardado en el equipo) y sale de ahí recién cuando el servidor confirma. Sin
  el flag, un evento con señal se manda directo aunque haya otros esperando en la cola (hallazgo 1).
- PostgREST corta cada respuesta en 1000 filas sin avisar. Con `CONFIG.colaOrdenada` (Fase 3,
  paso 3, 11/10/2026; los 3 establecimientos) la app pagina con `traerTodo()`: lotes de 1000 con
  `.range()`, en orden `creado_en` + `id` (hay eventos con el mismo `creado_en` hasta el
  microsegundo).
- Una versión de la app anterior al paso 4 de la Fase 3 **descarta** los tipos que no conoce y el cursor
  avanza igual (hallazgo 8 de la auditoría): un tipo nuevo no se reaplica nunca en esos equipos. Desde ese
  paso, un `tipo` (o una `accion` de `correccion`) que la versión no conoce se guarda en
  `estado.eventosDesconocidos` (tope 500) y se aplica en la sincronización siguiente a la que la app ya
  lo conozca. **Un tipo o una acción nueva se agrega entonces en tres lugares**: la tabla de abajo,
  `TIPOS_EVENTO_CONOCIDOS` / `ACCIONES_CORRECCION_CONOCIDAS` del template y el código que lo aplica;
  `tests/probar_eventos_desconocidos.js` compara el primero con el segundo.

## Tipos

<!-- tipos:start -->
Stock de un potrero (la app los aplica sumando o restando en `potreros[potrero].animales`):

| `tipo` | `potrero` | `detalle` | Efecto |
|---|---|---|---|
| `ingreso` | destino | `{categoria, dueno, cantidad}` | suma. Carga inicial y "agregar animales" |
| `nacimiento` | potrero | `{categoria, dueno, cantidad, obs?}` | suma y cuenta como nacido de la temporada |
| `muerte` | potrero | `{categoria, dueno, cantidad, obs?, caravana?, grupoTernero?, lat?, lon?}` | resta y cuenta como muerte (`grupoTernero`, solo en Terneros: `temporada` o `marcado`; `lat`/`lon`, opcionales: dónde se encontró el animal, para "Ver en el mapa") |
| `consumo` | potrero | `{categoria, dueno, cantidad, obs?, faltante?, sin_stock?}` | resta (solo lo que había: `faltante` = cuántos de `cantidad` no estaban en el stock de la app, con `sin_stock:true`; las apps viejas lo ignoran y restan con piso en 0); animales faenados para consumo del establecimiento (ovinos y eventualmente un vacuno). NO cuenta como muerte; tiene su propio resumen por ejercicio 1/jul–30/jun |
| `movimiento` | origen | `{categoria, dueno, cantidad, destino}` | resta en el origen, suma en `destino`. Lo genera el comando de voz |
| `movimiento_multi` | origen | `{destino, items:[{categoria, categoriaDestino, dueno, duenoDestino?, cantidad}], obs?}` | varias categorías al mismo destino; con `destino` = el propio potrero es una recategorización o un cambio de dueño. También lo manda "Mover TODO" cuando se elige una sola especie (movimiento_multi con categoría y dueño sin cambios, solo de esa especie); con "Todas las especies" sigue saliendo `movimiento_todo` |
| `movimiento_todo` | origen | `{destino, items:[{categoria, dueno, cantidad}]}` | vacía el potrero hacia `destino` |
| `compra` | potrero | `{categoria, dueno, cantidad, precio, contraparte, guia, obs, fin?}` | suma. `precio` USD por cabeza o `null`; `guia` `A123456` o `null`; `fin` el detalle financiero completo (solo PC) |
| `venta` | potrero | igual que `compra` | resta |
| `desaparecido` | origen | `{categoria, dueno, cantidad, obs, casoId}` | resta y abre un caso |
| `encontrado` | destino | `{categoria, dueno, cantidad, casoId}` | suma y cierra (parcial o total) el caso |
| `perdida` | origen | `{categoria, dueno, cantidad, casoId}` | cierra el caso sin devolver stock |
| `muerte_desaparecido` | origen | `{categoria, dueno, cantidad, caravana, casoId, lat?, lon?}` | cierra el caso como muerte |

En una `venta` con varios precios para una categoría, `fin.lotes` es un campo opcional con 1 a 50 objetos
`{cant, kilosPie, kilosRes, precioKg, kilos, importe, rendimiento}`. Todos los valores son números finitos.
`kilosPie` (bruto), `kilosRes` y `rendimiento` pueden ser `null`. `kilos` es el peso pagado, neto del destare
en 1ª o peso de res en 2ª. `importe` se redondea a centavos por lote y `rendimiento` es res / neto en pie.
Las cabezas de los lotes suman `detalle.cantidad` y hay un solo evento y una sola salida por categoría.
Los kilos y los importes de `fin` llevan los totales, `precioKg` es importe total / kilos pagados y los
promedios y el rendimiento se calculan sobre los totales. En 2ª, si ningún lote trae kilos en pie,
`fin.kilosPie` puede traer el total de la categoría. Las ventas sin lotes omiten la clave.

Potrero virtual "Vecino" (29/10/2026, a pedido de Pedro): animales nuestros que están en el campo de un vecino. NO es un
potrero: no está en el mapa, no cuenta en dotación/UG ni en `stock_potreros`. `detalle.vecino` es el nombre del vecino
(texto libre, máx. 40 caracteres; se compara sin mayúsculas ni tildes, así "fulano" y "Fulano" son el mismo vecino).
Los que no tienen potrero real llevan el nombre del establecimiento en la columna `potrero` (como `lluvia`), y el
receptor no lo usa:

| `tipo` | `potrero` | `detalle` | Efecto |
|---|---|---|---|
| `vecino_paso` | origen | `{vecino, categoria, dueno, cantidad, caravana?, obs?}` | resta del potrero y suma al vecino |
| `vecino_aparecido` | origen del caso | `{vecino, categoria, dueno, cantidad, casoId, caravana?, obs?}` | suma al vecino y **cierra** (parcial o total) el caso de desaparecido `casoId`; no toca el potrero (ya se había restado) |
| `vecino_retorno` | destino | `{vecino, categoria, dueno, cantidad, obs?}` | suma al potrero y resta al vecino (tope 0) |
| `vecino_perdida` | establecimiento (no se usa) | `{vecino, categoria, dueno, cantidad, obs?}` | resta del vecino (no vuelven); no toca ningún potrero |
| `vecino_muerte` | establecimiento (no se usa) | `{vecino, categoria, dueno, cantidad, caravana?, grupoTernero?, obs?}` | resta del vecino y cuenta como muerte (`grupoTernero` como en `muerte`) |

Movimientos entre dueños y entre campos (los lee `pasar_traslados_a_excel.py`):

| `tipo` | `potrero` | `detalle` | Efecto |
|---|---|---|---|
| `envio_campo_ajeno` | origen | `{items:[{categoria, dueno, cantidad}], guia, obs}` | resta del potrero y suma al "campo ajeno" |
| `retorno_campo_ajeno` | destino | `{items:[…], guia, obs}` | vuelve del campo ajeno |
| `traslado_salida` | origen | `{items:[{categoria, dueno, cantidad}], guia, obs, trasladoId, destino:{establecimiento, nombre, potrero}}` | **stream del origen**. Resta |
| `traslado_entrada` | potrero de destino | `{items:[…con el dueño de allá], guia, obs, trasladoId, origen:{establecimiento, nombre, potrero}}` | **stream del destino** (único caso en que se escribe en el stream ajeno). Suma. Su `event_id` se deriva del de la salida (`uuidDerivado(idSalida,'entrada')`) |
| `movimiento_guia` | potrero | `{items:[{categoria, cantidad}], desde, hacia, guia, obs, movId}` | cambio de dueño dentro del mismo campo, solo guía: el total no cambia |

Registros del establecimiento (no tocan el stock):

| `tipo` | `detalle` |
|---|---|
| `lluvia` | `{id, mm, usuario}` |
| `lluvia_editada` | `{id, fecha, mm}` |
| `lluvia_eliminada` | `{id}` |
| `evento_clima` | `{id, tipo, obs, usuario}` |
| `evento_clima_editado` | `{id, fecha, tipo, obs}` |
| `evento_clima_eliminado` | `{id}` |
| `limpieza_punto` | `{id, puntoId, puntoNombre, puntoSubtipo, fecha, quien, obs, usuario}`; limpieza de un bebedero o tanque; `quien` = quién limpió (texto libre), `usuario` = quién lo anotó; alta idempotente por id; en PC/móvil cumple la tarea de limpieza pendiente de ese punto y deja otra a 6 meses (`tarea_hecha`/`tarea_creada` con `event_id` derivado del id) |
| `limpieza_punto_editada` | snapshot igual a `limpieza_punto`; reemplaza fecha, quien y obs por id; solo la PC la genera |
| `limpieza_punto_eliminada` | `{id}`; solo la PC la genera |
| `evento_manejo` | `{id, ts?, tipo, potrero?, categoria?, cantidad?, caravanas?, toros?, obs?, usuario}`; `toros` solo en "Cambio de toros" (ver abajo); fecha en `fecha_cliente`; alta idempotente por id; no modifica stock |
| `evento_manejo_editado` | snapshot `{id, ts?, fecha, tipo, potrero?, categoria?, cantidad?, caravanas?, obs?}`; reemplaza el registro por id; no modifica stock |
| `evento_manejo_eliminado` | `{id, ts?}`; conserva tombstone por id para impedir que una alta tardía lo reviva |
| `entore` | `{id, ts?, nombre, fechaInicio, fechaFin?, cerrado?, tareaFinId?, sesionesBaston?, obs?, usuario}`; período de servicio; `fechaInicio` y `fechaFin` en dd/mm/aaaa; `fechaFin` (o `null`) y `cerrado` (booleano) son del entore desde la v5.3 (13/12/2026); sin esas claves (entore viejo) el fin y el cierre salen de la tarea "Fin de entore" de `tareaFinId`; `tareaFinId` es solo el recordatorio; `sesionesBaston` = clase por sesión del bastón (`diagnostico_iatf`, `final` o `ignorar`); alta idempotente por id; no modifica stock |
| `entore_editado` | snapshot igual a `entore`; reemplaza los datos por id; una clave que no viene (`fechaFin`, `cerrado` desde una versión vieja) conserva el valor anterior |
| `entore_eliminado` | `{id, ts?}`; conserva tombstone por id para impedir que una alta tardía lo reviva |
| `entore_ingreso` | `{id, ts?, entoreId, fecha, via, categoria?, potrero?, caravanas?, cantidad?, toro?, repasoDe?, obs?, usuario}`; `via` = `IATF` o `Monta natural`; `toro` solo con IATF; las vacas del ingreso son `max(caravanas, cantidad)`: la cantidad puede ser el total con caravanas de solo una parte (v5.3); una caravana cuenta una sola vez; `repasoDe` (solo `Monta natural`, desde la v5.3) = id del ingreso cuyas vacas sin caravana vuelven al toro: no se suman de nuevo y cuentan como repasadas; no modifica stock |
| `entore_ingreso_editado` | snapshot igual a `entore_ingreso`; reemplaza el ingreso por id; sin `repasoDe` (versión vieja) conserva el anterior |
| `entore_ingreso_eliminado` | `{id, ts?}`; tombstone por id |
| `entore_tacto` | `{id, ts?, entoreId, fecha, clase, categoria?, prenadas, vacias, obs?, usuario}`; `clase` = `diagnostico_iatf` o `final` (otra clase se descarta); tacto a mano; no modifica stock |
| `entore_tacto_editado` | snapshot igual a `entore_tacto`; reemplaza el tacto por id |
| `entore_tacto_eliminado` | `{id, ts?}`; tombstone por id |
| `tarea_creada` | `{id, ts, temaGrupo, tema, tipo, fechaPrevista, potrero?, puntoId?, puntoNombre?, cadaDias?, responsable?, obs?, usuario?}`; crea una tarea pendiente; `responsable` = nombre de "Quién soy" de quien la tiene que hacer |
| `tarea_editada` | snapshot igual a `tarea_creada`; reemplaza los datos por id; sin la clave `responsable` (versión vieja) conserva el anterior, `null` lo saca; solo la PC puede editar o deshacer una tarea hecha (`fechaHecha:null`) |
| `tarea_hecha` | `{id, ts, fechaHecha, siguiente?:{id, serieId, serieN, fechaPrevista}, quien?, nota?, usuario?}`; marca la tarea hecha; `quien` = quién la hizo, `usuario` = quién la marcó; entre acciones concurrentes gana la primera por `(ts, event_id)` |
| `tarea_eliminada` | `{id, ts}`; conserva tombstone por id para impedir que una creación o edición anterior la resucite |
| `reporte_programado` | `{id, ts, fechaPrevista}`; agrega una fecha prevista a un reporte de infraestructura ya existente, sin duplicar sus datos ni sus fotos |

| `aborto` | `{id, motivo, cantidad, obs, usuario}` |
| `aborto_editado` | `{id, fecha, motivo, cantidad, obs}` |
| `aborto_eliminado` | `{id}` |
| `senalada` | `{id, machos, hembras, obs, usuario}` |
| `senalada_editada` | `{id, fecha, machos, hembras, obs}` |
| `senalada_eliminada` | `{id}` |
| `esquila` | `{id, trabajo, items:[{categoria, cantidad}], lana:[{tipo, bultos, kg}], maquina, modalidad, precioLata, moneda, latas, total, obs, usuario}`; `trabajo` = `esquila` o `limpieza` (desoje y descole); solo ovinos; `lana[].tipo` = `vellon`, `punta_quemada` u `otros`; latas = 1 por ovino y 2 por carnero; `moneda` = `UYU` o `USD`; no modifica stock |
| `esquila_editada` | snapshot igual a `esquila` más `fecha`; reemplaza el registro por id |
| `esquila_eliminada` | `{id}` |
| `punto_creado` | `{id, tipo, subtipo, nombre, lat, lon}` |
| `punto_eliminado` | `{id}` |
| `reporte_creado` | `{id, categoria, subtipo, obs, fecha, lat, lon, nivel?}`; `nivel` = `rojo`, `naranja` o `amarillo` (urgencia); ausente o con otro valor se muestra amarillo |
| `reporte_nivel` | `{id, nivel}`; cambia el nivel de urgencia (`rojo` / `naranja` / `amarillo`) de un reporte ya creado; un nivel inválido o un id desconocido se ignora. Un reporte resuelto se ve verde, sin evento aparte |
| `punto_renombrado` | `{id, nombre}`; cambia el nombre de un punto sin cambiar su id (sus limpiezas, tareas y fotos siguen con él); solo la app completa lo genera, todas lo aplican |
| `reporte_resuelto` | `{id, fecha}` |
| `reporte_eliminado` | `{id}` |
| `reporte_foto` | `{id, fotoId, path, momento, fecha}` (foto del reporte ya subida a Storage, bucket `fotos-reportes`; `path` = `<establecimiento>/<id>/<fotoId>.jpg`, `momento` = `reporte` o `resuelto`) |
| `punto_foto` | `{id, fotoId, path, momento, fecha}` (foto de un punto —aguada, manga, corral, embarcadero…— ya subida al mismo bucket; `id` = id del punto `pt_…`, `momento` = `registro`) |
| `muerte_foto` | `{id, fotoId, path, momento, fecha}` (foto de una muerte ya subida al mismo bucket; `id` = `event_id` del evento `muerte` o `muerte_desaparecido`, `momento` = `registro`) |
| `tarea_foto` | `{id, fotoId, path, momento, fecha}` (foto de una tarea hecha ya subida al mismo bucket; `id` = id de la tarea, en `path` el `#` de una serie va como `_`; `momento` = `hecha`) |
| `proximo_confirmado` | `{id}` |

**Esquila → Carpeta Verde (previsto, todavía no se traduce).** Hoja `14 - Lana & Cueros`: esquila de vellón → filas 6–12 por categoría adulta (D bultos, F cabezas, G kg); esquila de `Corderos/as` → fila 16; `limpieza` → fila 17 «Otra (descole, desoje)», sin sumar cabezas; `punta_quemada` → fila 15 (Barriga) y `otros` → fila 17, a confirmar con Pedro; la esquila más temprana del ejercicio → L5 y `modalidad` → L7. El costo (latas × precio) no pasa a la Carpeta: entra por la caja de Zureo.

Potreros:

| `tipo` | `detalle` |
|---|---|
| `potrero_creado` | `{coords, area}` |
| `potrero_limite_actualizado` | `{coords, area}` |
| `potrero_limite_revertido` | `{}` |
| `potrero_eliminado` | `{}` |

Correcciones:

| `tipo` | `detalle` |
|---|---|
| `correccion` | `{tipoOriginal, accion, fechaOriginal, …}`: ver la sección siguiente |
<!-- tipos:end -->

**Cambio de toros (30/12/2026):** es un `evento_manejo` con `tipo` = `Cambio de toros`, `potrero` = el del rodeo y
`toros: {salen, entran}`; cada parte es `null` o `{cantidad, dueno, potrero, eventId}` (`potrero` = a dónde van o de dónde vienen).
El evento no toca el stock: antes salen hasta dos `movimiento_multi` comunes y `eventId` es el `event_id` de cada uno. Borrarlo
manda una `correccion` por movimiento y después `evento_manejo_eliminado`. No se edita: se borra y se carga de nuevo. Un snapshot
sin `toros` (versión vieja) conserva el que había.

El entore (período de servicio de bovinos: IATF y monta natural) se registra con `entore`, `entore_ingreso` y `entore_tacto`.
Desde la v5.3 (13/12/2026, decisiones de Pedro) el fin y el cierre se guardan en el entore (`fechaFin`, `cerrado`); la tarea "Fin de entore"
es un recordatorio y borrarla o moverla no cambia el entore. Un entore viejo, sin esas claves, sigue sacando el fin de su tarea.
Una caravana cuenta una sola vez aunque aparezca en varios ingresos. Cada dosis de IATF se cuenta y se cobra a su precio (dos IA a
la misma vaca = 2 dosis), y cada preñez del diagnóstico se atribuye al toro de la última IA de esa caravana hasta la fecha del tacto.
El tacto a mano es solo de las vacas que el bastón no leyó: la app no deja cargar más que las que quedan sin tactar en la clase. El diagnóstico IATF no entra en el procreo (el final
cuenta solo sus propios tactos). Ningún evento de entore toca el stock.

`evento_manejo` es el mismo registro para lote y animal: sin `caravanas` se carga por lote (la cantidad es opcional);
con `caravanas` lleva hasta 1000 valores únicos `id8` de ocho dígitos y la cantidad se completa con ese total,
pero se puede ajustar. `evento_manejo` usa `detalle.id` UUID como identidad. Altas repetidas hacen upsert por ese id;
ediciones y bajas son snapshots/tombstones. Los registros nuevos llevan `detalle.ts`, un ISO del momento de la acción;
se ordenan por `(detalle.ts, event_id)` en todos los dispositivos, y las filas antiguas sin `ts` usan `creado_en`.
Las
caravanas que llegan de un dispositivo remoto se aceptan solo si ya son `id8` válidos. El CSV de Datamars no crea
eventos: se lee para extraer EID/IDE, usando VID/IDV si la columna EID/IDE está vacía, y rellenar el formulario.

Los eventos de tareas no modifican stock. La opción está disponible en PC y móvil completa de La Vuelta y María Laura
(`CONFIG.manejo=true`); Pone Chico la mantiene oculta. Campo las muestra y las marca hechas desde el 23/12/2026, sin crearlas ni editarlas. `detalle.id` identifica la tarea y
cada evento tiene su propio `event_id`. Las acciones llevan `detalle.ts` ISO y se ordenan por `(ts,event_id)`. Si
`tarea_hecha` llega antes del alta, se conserva hasta que llegue la tarea. En completados concurrentes gana el primero;
la PC puede deshacerlo enviando `tarea_editada` con `fechaHecha:null`.

Los temas son Ganado, Infraestructura, Mantenimiento y Otras. Ganado incluye Inicio/Fin de entore, Inicio/Fin de
destete temporario (DT), Destete final y Otra; Infraestructura incluye Alambrado, Bebedero, Tajamar, Portera y Otra;
Mantenimiento incluye Limpieza de tanque, Limpieza de bebedero y Otra. La repetición opcional `cadaDias` acepta 1–730.
Al completar una tarea repetida, el evento contiene el siguiente id de serie (`<serieId>#<serieN>`) y su
`fechaPrevista`; solo la primera completación aceptada genera la siguiente tarea. El origen de la serie también se
ordena por `(ts,event_id)`, por lo que un segundo cierre que llegue primero no deja su tarea siguiente cuando después
llega el cierre ganador.

La columna `potrero` de `eventos_sync` usa el nombre del establecimiento; el lote opcional va en `detalle.potrero`.
`fecha_cliente` contiene `fechaPrevista`. `puntoId` identifica un punto de `estado.puntos`; se guarda también
`puntoNombre` para conservar la referencia si el punto se borra. Los reportes pendientes y resueltos se muestran desde
`estado.reportes` con sus fotos existentes. `reporte_programado` guarda la fecha por separado en
`estado.reportesProgramados[id]`; cumplirlo usa el evento `reporte_resuelto` ya existente. Las tareas de limpieza se
relacionan con puntos de agua por `puntoId` y alimentan su resumen e historial.

Los campos remotos se limpian con `limpiarTextoRemoto` y se limitan antes de guardarse: `temaGrupo` 40, `tipo` 80,
`tema` 160, `obs` 500, `potrero`/`puntoId`/`puntoNombre` 80 `responsable`, `quien` y `usuario` 80 caracteres; `nota` 500.

## Correcciones

Un `correccion` anula, edita o completa un evento anterior. El evento original **no se toca**.

| `accion` | Campos | Qué hace |
|---|---|---|
| `eliminar` | `{tipoOriginal, historialId, fechaOriginal, reversar, eventIdOriginal?, casoId?, cantidad?}` | deshace el efecto de `reversar` |
| `editar` | igual que `eliminar` | deshace `reversar` y el evento corregido llega como un evento nuevo aparte |
| `agregar_guia` | `{tipoOriginal, categoria, cantidad, dueno, guia, fechaOriginal, eventIdOriginal?}` | pone o borra la guía de una compra/venta |
| `agregar_caravana` | `{tipoOriginal, casoId, categoria, cantidad, dueno, caravana, fechaOriginal, eventIdOriginal?}` | pone la caravana de una muerte |
| `completar_datos` | `{tipoOriginal, categoria, cantidad, dueno, fin, precio, contraparte, fechaOriginal, eventIdOriginal?}` | agrega el detalle financiero a una compra/venta cargada rápido. Para una venta puede incluir `fin.lotes` con el mismo formato que `venta`. El stock queda igual |
| `vecino_eliminar` | `{tipoOriginal, historialId, fechaOriginal, reversar, eventIdOriginal?, casoId?, cantidad?}` | borra un evento de vecino (`vecino_paso`, `vecino_retorno`, `vecino_aparecido`, `vecino_perdida`, `vecino_muerte`): deshace el efecto de `reversar` (un `vecino_ajuste`, ver abajo) y tacha el renglón del potrero y el del vecino. Es **una acción nueva** (29/10/2026): las versiones que no la conocen la guardan en `estado.eventosDesconocidos` y la aplican cuando se actualizan, en vez de aplicar mal un `eliminar` antes de conocer el evento original. Para `vecino_perdida` y `vecino_muerte` el `potrero` del evento es el nombre del establecimiento (no hay potrero real). En `vecino_muerte` `tipoOriginal` cuenta en `calcularEstadisticasMuertes()` como un `eliminar` |
| `anular_traslado` | `{tipoOriginal:'traslado_entrada', trasladoId, guia, fechaOriginal, origenEstablecimiento}` | **stream del destino**: anula la entrada de un traslado cuando se borra su salida. `origenEstablecimiento` (desde la Fase 4, 13/10/2026) es el id del campo que anula (`la_vuelta`, `maria_laura`, `pone_chico`; el mismo que `ESTABLECIMIENTO` en la app de origen): la política del cierre deja pasar este evento si el pedido trae la clave de ese campo. Los eventos anteriores no lo traen |

`reversar` es un ajuste que la app sabe aplicar al revés. Sus `tipo` son: `sumar`, `restar`,
`mover`, `mover_todo`, `mover_multi`, `traslado_salida_ajuste` (lleva `trasladoId`),
`movimiento_guia_ajuste` (lleva `movId`), `envio_campo_ajeno_ajuste`, `retorno_campo_ajeno_ajuste`,
y `vecino_ajuste` (29/10/2026, potrero virtual "Vecino"):

`{tipo:'vecino_ajuste', vecino, categoria, dueno, cantidad, potrero, potreroDelta, vecinoDelta, grupoTernero?}`

- `vecino` es el nombre del vecino tal como lo guarda el balde (se ubica por `claveVecino`: sin mayúsculas ni tildes).
- `potrero` es el potrero real a ajustar, o `null` cuando el evento no toca potrero (aparecido, perdida, muerte).
- `potreroDelta` se suma al stock del potrero (0 si no toca potrero) y `vecinoDelta` al del vecino; ambos con tope en 0.
  Paso: `potreroDelta: +n, vecinoDelta: -n`. Retorno: `potreroDelta: -n, vecinoDelta: +n`. Aparecido: `vecinoDelta: -n`
  (y el caso vuelve a pendiente). Perdida y muerte: `vecinoDelta: +n` (la muerte lleva `grupoTernero` si lo tenía).

Las correcciones de `vecino_perdida` y `vecino_muerte` llevan el nombre del establecimiento en la columna `potrero`
(no hay potrero real); las de paso, retorno y aparecido llevan el potrero del renglón.

**Cómo se ubica el original.**

1. **Por `eventIdOriginal`** (Fase 3, paso 4, 11/10/2026): es el `event_id` del evento que se
   corrige. Cada renglón de historial de la app guarda el `event_id` de su evento (`eventId`; las dos
   puntas de un movimiento entre potreros comparten el mismo) y la corrección lo lleva en
   `eventIdOriginal` (`eliminar`, `editar`, `agregar_guia`, `agregar_caravana`, `completar_datos`).
   Quien recibe la corrección busca ese id en todos los potreros: si hay renglones con ese id (aunque
   ya estén anulados) actúa sobre ésos y **no** busca por parecido. Es lo que evita que dos ventas
   iguales del mismo día se confundan (hallazgo 7). Los scripts de la PC hacen lo mismo con
   `event_id` de las filas de `eventos_sync`.
2. **Por parecido**, solo como respaldo para los eventos de antes de esta versión (la corrección no
   trae `eventIdOriginal`, o ningún renglón tiene ese id): potrero + categoría + dueño + cantidad +
   fecha original, tomando el más cercano a la fecha original que no esté anulado. Cubre `compra`,
   `venta`, `muerte`, `consumo`, `movimiento*`, `envio/retorno_campo_ajeno`, `agregar_guia`,
   `agregar_caravana` y `completar_datos`.
3. Además, id propio y estable de algunos tipos, que se sigue usando: `trasladoId` (traslados),
   `movId` (`movimiento_guia`), `casoId` (desaparecidos, muertes de un caso) y, desde la app,
   `historialId`.

`eventIdOriginal` es opcional: una corrección sin él es válida y se ubica por parecido.

Una corrección de vecino (`vecino_eliminar`) siempre lleva `eventIdOriginal`. Si el original no se aplicó en el equipo
(su potrero todavía no existe y el evento quedó estacionado), la corrección se estaciona detrás de él; si no está en
ningún lado, no se aplica nada. Una corrección repetida no revierte el stock otra vez: si todos los renglones del
original ya están tachados, se ignora.

## Clave del campo y eventos que cruzan de stream

Desde la Fase 4 (release 1, 13/10/2026) cada app manda en el encabezado HTTP `x-clave-campo` la clave de
su establecimiento (la que cargó la persona en la ventana "🔑 Clave del campo"; se guarda en
`localStorage['clave_campo_<establecimiento>']`, fuera del estado, y no sale en ningún backup). La clave
**no viaja dentro del `detalle`** ni de ninguna columna: solo en el encabezado, y el servidor la compara
contra un hash (`public.establecimientos_con_clave()`). En el release 1 las políticas siguen abiertas y el
servidor solo anota qué equipos ya la mandan (`private.equipos_vistos`); desde el cierre (release 2,
`scripts/seguridad/fase4_cierre.sql`) cada tabla exige la clave del campo al que pertenece la fila.

Con la clave de un campo se lee y se escribe en el stream de ese campo (`establecimiento` de la fila).
**Hay exactamente dos eventos que una app escribe en el stream de OTRO campo** (traslado entre campos), y
para esos la política mira un campo del `detalle`, que por eso es parte del contrato y no puede faltar ni
cambiar de significado:

| Evento | Se escribe en | La política lo deja pasar si la clave es la de | Campo que mira |
|---|---|---|---|
| `traslado_entrada` | stream del destino | el campo de origen | `detalle.origen.establecimiento` (id del campo, no el nombre para mostrar) |
| `correccion` con `accion = 'anular_traslado'` | stream del destino | el campo de origen | `detalle.origenEstablecimiento` |

Cualquier otro evento tiene que llevar la clave del campo de su propio `establecimiento`. Un evento nuevo
que se escriba en el stream de otro campo necesita su propia excepción en la política **antes** de
publicarse.

## Quién lee estos eventos

| Lector | Qué lee | Qué lo protege |
|---|---|---|
| La app (`aplicarEventoRemoto`, `calcularEstadisticas*`) | todos los tipos de su stream | las ~50 pruebas de `tests/` |
| `pasar_traslados_a_excel.py` (`Ganaderia\Macros & phyton`) | `traslado_salida`, `traslado_entrada`, `movimiento_guia`, `compra`, `venta`, `envio/retorno_campo_ajeno` y sus `correccion` (`eliminar`, `editar`, `agregar_guia`, `completar_datos`, `anular_traslado`) | `tests/probar_contrato_eventos.js` genera los eventos con la app y `test_contrato_eventos.py` los pasa por las funciones `construir_*` del script |
| Hermes (conector MCP, solo lectura) | `eventos_sync` completa | su propio token; una tabla o columna nueva requiere `hermes gateway restart` |
| `backup_supabase.py` | todas las filas, sin interpretarlas | `scripts/backup/probar_backup.py` |

Campos que esos lectores **usan hoy** y por lo tanto no se pueden renombrar:
`trasladoId`, `items[].categoria|dueno|cantidad`, `destino.establecimiento|potrero`,
`origen.establecimiento|potrero`, `guia`, `movId`, `desde`, `hacia`, `categoria`, `dueno`,
`cantidad`, `precio`, `contraparte`, `fin`, `tipoOriginal`, `accion`, `fechaOriginal`,
`reversar.trasladoId`, `reversar.movId`, `reversar.items`, `reversar.potrero`.
