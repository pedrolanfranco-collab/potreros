# Efectos verificados de cada evento sobre el stock (y sobre la existencia PROPIA de la Carpeta)

Relevado del código y verificado contra `template/potreros.template.html` el 1/12/2026 (Fase 0 de `diseno.md`). Los números de línea son del template a esa fecha y pueden correrse. No existe ningún tipo `egreso` (no está en `TIPOS_EVENTO_CONOCIDOS` 3451-3465, ni en `docs/eventos.md`, ni se emite): las salidas son `venta`, `muerte`, `consumo`, `desaparecido`, `traslado_salida`, `envio_campo_ajeno`, `vecino_paso`, `vecino_perdida`, `vecino_muerte`.

Convenciones: la app guarda el stock por potrero y por clave `categoría||dueño` (`claveAnimal`, 2369). "Piso 0" = `Math.max(0, …)` sobre esa celda (potrero × categoría × dueño). "Propia" = dueño dentro de `CONFIG.duenos` (`esDuenoAjeno`, 2378: ajeno = dueño con nombre que no está en esa lista; `""` NO es ajeno). Qué dueños son "propios" de la Carpeta lo decide `diseno.md` §1, no la app.

## 1. Tipos que tocan animales

| tipo | efecto en el stock de la app (piso o no) | efecto en la existencia PROPIA de la Carpeta (cabezas) | ¿cuenta como muerte? | ¿kg/valor? | líneas |
|---|---|---|---|---|---|
| `ingreso` | + en `row.potrero`. Sin piso. Sin validar categoría | + (entrada). También "agregar animales" y cargas iniciales hechas a mano (María Laura: 21 eventos). Si el dueño es ajeno, no es existencia propia (pastoreo recibido) | no | no trae kg ni precio | 4942-4943 |
| `nacimiento` | + en `row.potrero`. Sin piso | + (nacimientos). Ajeno: no | no (cuenta como nacido de la temporada) | no | 4942-4943 |
| `compra` | + en `row.potrero`. Sin piso. Más renglón en `estado.transacciones`. Sin mapeo de variante: usa `d.categoria` tal cual | + (compras) | no | sí: `precio` USD/cab y `fin` (kilos, importe) si se completó; el celular carga `fin=null`, se completa con `correccion/completar_datos` | 4942-4943, 4978-4986 |
| `venta` | − en `row.potrero`, **piso 0**. Más renglón en `transacciones` | − (ventas). Con piso: si faltaba stock en la app se resta menos que `cantidad` (la venta real sí fue de `cantidad`) | no | sí: igual que compra | 4944-4946, 4978-4986 |
| `muerte` | − en `row.potrero`, **piso 0** | − (muertes) | **sí** (incluye `grupoTernero`, solo Terneros, y `lat/lon`) | no | 4944-4946; grupo 4964-4967; ubic 4976 |
| `consumo` | − `cantidad − faltante` en `row.potrero`, **piso 0**. `faltante` lo escribe el emisor cuando la app no tenía el stock; el receptor solo lo lee para restar menos. `sin_stock` no lo lee nadie | − (consumo) por `cantidad` (el hecho real); el stock de la app baja solo `cantidad − faltante` | no | sin kg: estimar con peso promedio | 4944-4946 |
| `movimiento` | origen: − clave(`categoria`,`dueno`), **SIN piso (puede quedar negativo)**; destino: + clave(`categoriaDestino||categoria`, `dueno`). Si destino = origen es un cambio de categoría. Destino inexistente: se estaciona (si `creado_en` >= `CORTE_PENDIENTES`) o no hace nada (tampoco resta en origen) | Neto 0 entre potreros. Si cambia la categoría: − cat. origen, + cat. destino. El dueño no cambia | no | no | 4761-4802 (resta 4769, suma 4771) |
| `movimiento_todo` | por item: origen − (**sin piso**), destino + (misma clave). Sin `destino` válido: estaciona o no hace nada | Neto 0 | no | no | 4804-4832 (4813-4814) |
| `movimiento_multi` | por item: origen − clave(`categoria`,`dueno`) **sin piso**; destino + clave(`categoriaDestino||categoria`, `duenoDestino` si `!== undefined`, si no `dueno`). `duenoDestino:""` es un dueño válido (sin asignar). Destino inexistente: estaciona o no hace nada | Neto 0 salvo cambio de categoría (− una, + otra) o de dueño: si `dueno` es propio y `duenoDestino` ajeno (o al revés) la existencia propia cambia (pasa de propio a ajeno / ajeno a propio) | no | no | 4834-4883 (4849-4850) |
| `movimiento_guia` | Total del potrero no cambia: `moverTitularidad` pasa `min(max(0,disponible), cantidad)` de la clave (cat, `desde`) a (cat, `hacia`); si no alcanza mueve lo que haya, sin avisar | Depende de los dueños: propio -> propio = 0; propio -> ajeno = salida (venta entre dueños, sin importe en el evento); ajeno -> propio = entrada | no | solo guía; no trae precio ni kg | 4454-4474; función 5953-5960 |
| `desaparecido` | − en `row.potrero`, **piso 0**. Abre un caso (`entry.id = casoId`) | − (salida provisoria: queda "pendiente" hasta que `encontrado`/`vecino_aparecido` lo devuelva) | no (hasta `muerte_desaparecido`) | no | 4885-4905 |
| `encontrado` | + en `row.potrero`. Sin piso. Cierra el caso | + (vuelve) | no | no | 4907-4936 (suma 4912) |
| `perdida` | **Ninguno** (ya se restó en `desaparecido`). Solo cierra el caso | 0 (la salida ya contó en `desaparecido`) | no | no | 4907-4936 |
| `muerte_desaparecido` | **Ninguno**. Cierra el caso como muerte | 0 sobre existencia (ya restó el `desaparecido`) | **sí** (es una muerte; contarla una sola vez) | no | 4907-4936 (`ubic` 4934) |
| `envio_campo_ajeno` | `items[]`: − en `row.potrero` (**piso 0**) y + en `estado.campoAjeno.animales` (sin piso). campoAjeno NO es un potrero ni entra en `stock_potreros`/UG | 0: **siguen siendo existencia propia** (están en campo de un tercero). Salen de UG de la carga | no | no (guía) | 4372-4415 (4387-4388) |
| `retorno_campo_ajeno` | `items[]`: + en `row.potrero` (sin piso) y − de campoAjeno (**piso 0**) | 0 | no | no | 4372-4415 (4389-4390) |
| `traslado_salida` | − en `row.potrero` (**piso 0**). No toca el otro campo. Enlaza por `trasladoId`. No es compra/venta ni transacción | − (salida a otro establecimiento; en la Consolidada, anula con la entrada) | no | sin importe (guía); kg se estiman | 4416-4453 (4430) |
| `traslado_entrada` | + en `row.potrero` (sin piso). Se escribe en el stream del campo destino; dueño ya convertido al vocabulario del destino | + (entrada desde otro establecimiento) | no | idem | 4416-4453 (4431) |
| `vecino_paso` | − en `row.potrero` (**piso 0**) y + en `estado.vecinos[n].animales` (sin piso). El vecino es un potrero virtual: NO está en `stock_potreros`, ni en UG, ni en el mapa | 0: **siguen siendo existencia propia** ("animales nuestros", `docs/eventos.md` 73). Salen de la carga UG | no | no | 3506-3592 (resta 3524, suma 3533) |
| `vecino_retorno` | + en `row.potrero` (sin piso) y − del vecino (**piso 0**, borra la clave si queda 0) | 0 | no | no | 3524-3537 |
| `vecino_aparecido` | + en el vecino (sin piso). No toca el potrero (el `desaparecido` ya lo restó). Cierra el caso | + (vuelve a existencia propia: compensa el `desaparecido`) | no | no | 3533; renglón con `casoId` en el potrero |
| `vecino_perdida` | − del vecino (**piso 0**). `row.potrero` = nombre del establecimiento, no se usa | − (salida; no es muerte) | no | no | 3535-3536; despacho 4354-4357 |
| `vecino_muerte` | − del vecino (**piso 0**) | − | **sí** | no | 3535-3536; `grupoTernero` válido |
| `potrero_eliminado` | **Borra** `estado.potreros[n]` entero (stock e historial; no mueve animales). Los eventos posteriores a ese potrero se descartan | Si el potrero tenía animales se **pierden de la cuenta** sin evento. Un recálculo por categoría que no replique esto no cuadra | no | no | 4322-4352 (4336) |
| `potrero_creado` | crea el potrero con `animales:{}` | 0 | no | no | 4266-4286 |
| `potrero_limite_actualizado` / `_revertido` | 0 | 0 | no | no | 4287-4321 |

## 2. Tipos que NO tocan animales (verificado: ninguna referencia a `animales` en sus funciones)

`lluvia*`, `evento_clima*`, `evento_manejo*` (3701), `entore*`, `entore_ingreso*`, `entore_tacto*` (`aplicarEntoreRemoto` 3770), `tarea_*`, `reporte_programado` (3666), `limpieza_punto*`, `aborto*` (el feto no cuenta como animal), `senalada*`, `esquila*` (los `items` de esquila no pasan a stock; `lana[].kg` es el dato de lana), `punto_*`, `reporte_*`, `punto_foto`, `muerte_foto`, `proximo_confirmado`. Efecto 0 en la existencia. `esquila` y `senalada` aportan lana y cabezas señaladas, no existencia.

## 3. Correcciones (`tipo = correccion`, 4475-4758)

El equipo aplica la corrección **aunque no encuentre el renglón original** (solo `vecino_ajuste` exige renglón): la reversión sale de `d.reversar`, no de buscar el original (4736). Por eso un recálculo debe aplicar `d.reversar` y no "deshacer el original".

| acción | efecto en el stock de la app (piso o no) | efecto en la existencia propia | ¿muerte? | ¿kg/valor? | líneas |
|---|---|---|---|---|---|
| sin `accion`, `eliminar`, `editar` | Tacha renglones y aplica `aplicarAjusteReversion(d.reversar)`: deshace el efecto del original (ver sección 4). Para `compra`/`venta` también quita la transacción; para envío/retorno de campo ajeno quita el renglón de campoAjeno. `editar`: el evento nuevo llega aparte | Revierte el original (anular entrada, devolver salida, etc.) | Si `tipoOriginal` es `muerte`, `muerte_desaparecido` o `vecino_muerte`, resta de la cuenta de muertes (19447+) | Anula el `fin`/importe de la compra o venta | 4631-4758; reversión 4736 |
| `vecino_eliminar` | Sin `potrero` en el `reversar` (perdida/muerte/aparecido): `aplicarCorreccionVecino` revierte solo el vecino. Con potrero (paso/retorno): rama anterior con `vecino_ajuste` (potrero y vecino, piso 0). No revierte dos veces si ya está tachado | Revierte | idem para `vecino_muerte` | no | 4349-4353, 3571-3584, 3593-3610, 4488-4493 |
| `anular_traslado` | Lo manda el campo de ORIGEN al stream del DESTINO; ubica la `traslado_entrada` por `trasladoId` y resta sus items del potrero (**piso 0**), marca ANULADO. Si la entrada no está, solo deja un aviso | − en el campo destino (anula la entrada) | no | no | 4494-4525 |
| `reclasificar` | **Ninguno** (solo marca "no fue real") | 0 sobre existencia. OJO: si era una `muerte`, deja de contarse como muerte **pero el stock ya había bajado**: es una baja sin causa, hay que tratarla como ajuste | **deja de contarse** (resta `d.cantidad` de muertes) | no | 4526-4543; 19447+ |
| `agregar_caravana` | Ninguno | 0 | no | no | 4544-4579 |
| `completar_datos` | Ninguno: agrega `fin`, `precio`, `contraparte` a la compra/venta y a su transacción | 0 | no | **sí: es la fuente de kilos e importe de compras/ventas** cuando se cargaron desde el celular | 4580-4605 |
| `agregar_guia` | Ninguno | 0 | no | no | 4606-4630 |

## 4. Reversiones (`d.reversar`, `aplicarAjusteReversion` 5962-6049; las arma `construirAjusteInverso` 6142-6218)

| `reversar.tipo` (quién lo genera) | efecto | piso |
|---|---|---|
| `restar` (borrar ingreso, nacimiento, compra, encontrado) | − en el potrero | piso 0 |
| `sumar` (borrar muerte, venta, consumo, desaparecido) | + `cantidad − faltante` (el `faltante` solo aplica a consumo) | sin piso (suma) |
| `mover` (borrar movimiento) | origen del ajuste − (**piso 0**), destino + | piso 0 al restar (al revés que el movimiento original) |
| `mover_todo` | idem por item | piso 0 |
| `mover_multi` | resta con la clave actual (`categoriaDestino`/`duenoDestino`) y suma con la clave original | piso 0 al restar |
| `movimiento_guia_ajuste` | `moverTitularidad` con `desde`/`hacia` invertidos | tope = lo disponible |
| `traslado_salida_ajuste` | + items en el potrero de origen | sin piso |
| `envio_campo_ajeno_ajuste` / `retorno_campo_ajeno_ajuste` | mueven entre potrero y campoAjeno | piso 0 en el lado que resta |
| `vecino_ajuste` | `potreroDelta` y `vecinoDelta`, ambos con piso 0 | piso 0 |
| `perdida`, `muerte_desaparecido` | `construirAjusteInverso` devuelve `null`: no se pueden revertir por esta vía | n/a |

`traslado_entrada` no se borra desde el destino: solo se anula con `anular_traslado` desde el origen.

## 5. Orden de aplicación y piso

- **Orden**: sincronización y Verificar stock leen `eventos_sync` por `establecimiento`, `order creado_en asc`, desempate `id asc`, paginando de a 1000 (`traerTodo` 3134). Se aplica en ese orden, no por `fecha_cliente`. Como el piso depende del orden, **el orden de `creado_en` cambia el resultado**.
- **Verificar stock** (5087-5126) aplica TODAS las filas (también las propias, sin filtro por `dispositivo`), partiendo de `estadoInicial()` = `CONFIG.cargaInicialSeed` migrado a claves `cat||dueño` (`migrarClavesSinFirma`), y después agrega la cola local. La foto (`fotoStock` 5074) incluye potreros, campoAjeno y vecinos, sin ceros (**los negativos sí se listan**).
- **Piso por celda**: se aplica por (potrero, categoría, dueño). Un recálculo por categoría agregada NO lo reproduce: hay que simular por potrero y clave, con la misma regla de cada tipo.
  - Con piso 0: `muerte`, `venta`, `consumo`, `desaparecido`, `envio_campo_ajeno` (potrero), `retorno_campo_ajeno` (campoAjeno), `traslado_salida`, `vecino_paso` (potrero), `vecino_retorno`/`vecino_perdida`/`vecino_muerte` (vecino), `anular_traslado`, todas las reversiones al restar.
  - SIN piso (pueden dejar negativos): `movimiento`, `movimiento_todo`, `movimiento_multi` (origen).
  - Sin piso por ser sumas: `ingreso`, `nacimiento`, `compra`, `encontrado`, `traslado_entrada`.
- **Eventos que la app descarta o estaciona** (y un recálculo puro contaría): sin `potrero` o con potrero que este equipo no tiene: se estaciona si `creado_en >= 2026-10-07T09:00:00Z` (`CORTE_PENDIENTES`, 3410), si no se descarta; `detalle` con números inválidos se descarta; eventos de tipo desconocido van a `eventosDesconocidos`. Después de `potrero_eliminado`, los eventos de ese potrero se descartan.
- **Carga inicial**: NO es un evento. `CONFIG.cargaInicialSeed` (2681) existe en La Vuelta (13 potreros, **827 cabezas**, fecha 20/08/2026) y en María Laura (3 potreros, **36 cabezas**, 20/08/2026); Pone Chico `{}`. Los 21 eventos `ingreso` (443 cab.) de María Laura son ingresos reales cargados con la app ("agregar animales"), **aparte** del seed de 36. El seed es de 20/08/2026, no del 1/jul: no hay existencia al 1/jul/2026 en el sistema.

## 6. No se pudo determinar

- Qué dueños son "propios" para la Carpeta (`diseno.md` §1): afecta `movimiento_guia`, `movimiento_multi` con `duenoDestino`, `ingreso` de ajenos.
- Si los ingresos de septiembre fueron la carga inicial de hecho. SELECT del 1/12/2026: María Laura, 21 `ingreso` (443 cab.) cargados el 10 y 11/09/2026 desde 2 equipos; La Vuelta, 12 `ingreso` (140 cab.) entre el 11/09 y el 1/10/2026. Lo confirma Pedro (`diseno.md` §11).
- Si hubo `potrero_eliminado` con animales adentro, o eventos descartados por potrero desconocido (necesita SELECT por tipo `potrero_eliminado` y comparar contra la reconstrucción de Verificar stock).
- El flujo completo de `editar` (orden entre la corrección y el evento nuevo) y el servidor (`creado_en`, RLS): no revisados.
- Dónde guarda Supabase el campo ajeno y los vecinos: no están en `stock_potreros`; solo existen reconstruidos desde eventos (o en `movimientos_dicose` para campo ajeno, anulado el único envío).
