# Gestión del ejercicio ("Carpeta Verde" propia) — diseño, borrador 1

Estado: **borrador para revisar con Pedro** (1/12/2026). No hay código ni SQL todavía.
Objetivo: dejar de llevar la Carpeta Verde en Excel y tener los resultados del ejercicio (1/jul–30/jun) en una
página que lee Supabase y lo que ya registran las apps. Uso personal: no hace falta generar el `.xlsm` del Plan
Agropecuario; se toma su método para que los números sean comparables con el monitoreo.

## 1. Alcance

| Carpeta | Campo(s) | Contenido |
|---|---|---|
| La Vuelta | `la_vuelta` | Completa: físico, kilos, caja, resultados |
| María Laura | `maria_laura` | Simple (contenido a definir, ver §9) |
| Consolidada | La Vuelta + María Laura | Suma con eliminaciones entre campos (§6) |

**Pone Chico queda afuera** (decisión de Pedro, 1/12/2026). `la_vuelta_test` se excluye siempre.

**Qué es propio y qué es ajeno**
- La Vuelta: **propios** = Pedro Lanfranco, Silvia Dutra y Fideicomiso, una sola firma. **Ajeno** = Walter
  Lanfranco (Pichino).
- María Laura (decisión de Pedro, 1/12/2026, "en principio"): **propio** = Silvia. **Ajenos** = Perico, Mili, Juan
  Pablo y Fito.
- Consolidada: propios = Pedro Lanfranco, Silvia Dutra y Fideicomiso en La Vuelta, más Silvia en María Laura (en la
  app de María Laura figura como "Silvia" y se mapea a "Silvia Dutra", `mapeoDuenos`).
- Ojo: la app considera ajeno a quien no está en `CONFIG.duenos` (`esDuenoAjeno()`), y Walter sí está. La página de
  gestión usa su propia lista (`gestion.duenosAjenos` en el config) **sin cambiar el comportamiento de las apps**.

Tratamiento de lo ajeno (método del Plan Agropecuario):
- No entra en existencias, en kilos producidos ni en el valor del ganado.
- Sí cuenta en la carga (UG/ha), porque come pasto.
- El pastoreo que se cobra es un ingreso (código 4172).
- Los animales propios mandados a pastar a un campo ajeno (`envio_campo_ajeno`) siguen siendo existencia propia.

## 2. Indicadores (por hectárea de superficie de pastoreo, por ejercicio)

| Indicador | Cálculo | Referencia: criadores del Norte 2024-25 |
|---|---|---|
| Dotación UG/ha (vacuna, ovina, total) | Promedio de las 12 fotos de fin de mes × coeficiente UG del mes ÷ ha | 0,54 / 0,21 / 0,75 |
| Vacas entoradas/ha, marcación vacuna % | Eventos de entore y tacto; terneros marcados ÷ vacas entoradas | 0,35 VE/ha, 82 % |
| Señalada ovina % | `senalada` ÷ ovejas encarneradas | 85 % |
| Muertes % por especie | Muertes ÷ existencia promedio | — |
| Carne vacuna y ovina (kg/ha) | kg vendidos − kg comprados + (kg finales − kg iniciales) + kg de consumo | 77 vacuna |
| Lana (kg/ha) | kg de la esquila del ejercicio | — |
| Carne equivalente (kg/ha) | carne vacuna + carne ovina + lana × **factor** (habitual 2,48; confirmar con la Carpeta) | 104 |
| Precio logrado (US$/kg en pie) | Importe ÷ kilos de las ventas | 1,66–1,98 |
| Producto Bruto (US$/ha) | Ventas − compras + diferencia de valor del inventario + consumo + lana + otros ingresos ganaderos | 204 |
| Costo de producción (US$/ha) | Egresos de producción, sin renta, intereses, inversiones ni gastos de la familia | 108 |
| Relación insumo/producto | Costo ÷ Producto Bruto | 0,53 |
| **Ingreso de Capital** (US$/ha) | Producto Bruto − costo de producción | 96 |
| **Ingreso Neto** (US$/ha) | Ingreso de Capital − renta − intereses | 68 (arrendatarios) |

Las fórmulas exactas (factor de la lana, cómo valora la diferencia de inventario, qué entra en el costo) **se
copian de la Carpeta 2025-26 de La Vuelta** antes de programar (Fase 0). Fuente de las referencias: Plan
Agropecuario, "Presentación Resultados de Carpetas Verdes. Ejercicio 2024-2025".

## 3. De dónde sale cada dato

| Dato | Fuente | Estado |
|---|---|---|
| Nacimientos, muertes, consumo, compras, ventas, traslados, cambios de categoría | `eventos_sync` | Existe. Se recalcula con corte 1/jul–30/jun: los resúmenes de la app usan temporada 1/ago (muertes, nacimientos) o año calendario (lluvia) |
| Kilos e importe de compras y ventas | `detalle.fin` de `compra` y `venta` (PC, desde el 9/10/2026) | **Incompleto**: en La Vuelta 3 de 10 compras y 6 de 8 ventas lo tienen. La carga rápida del celular no lleva kilos; se completa con "✍ Completar datos" en la PC |
| Kilos de consumo | No los tiene | Se estiman con el peso de la categoría |
| Entore y tacto | `entore`, `entore_ingreso`, `entore_tacto` | Existe; todavía 0 eventos en la base |
| Señalada ovina | `senalada` | Existe. **No hay marcación vacuna**: se toma de `nacimiento` de Terneros o se agrega un registro |
| Esquila y lana | `esquila` (`lana[].kg`) | Existe desde el 15/11/2026 |
| Lluvias | `lluvia` | Existe |
| Pesadas | `animales_caravana.pesadas` | La Vuelta ~50 % de los animales con peso; María Laura ~30 % |
| Superficie | `potrerosGeo[].area` del config | La Vuelta 810 ha físicas (838 contando dos veces los dobles 1+2 y 19+20; ya lo resuelve `haFisicas()`). María Laura 256 ha + 3 potreros sin área. Los polígonos no sirven: algunos dan 3–4 veces lo declarado |
| Coeficientes UG por mes | `ESPECIES` / `estado.ugCoef` | Existe: ternero 0 UG de oct a mar, vaca con ternero 1,2 UG, etc. |
| **Existencia inicial al 1/jul/2026** | — | **No existe**: la app arranca el 22/08/2026. Se toma de la existencia final de la Carpeta 2025-26 (hoja 7) |
| **Caja (ingresos y egresos por rubro y mes)** | Zureo | **No está en Supabase.** Ver §5 |
| Precio para valorar el ganado (inicio y cierre) | — | **No existe**: tabla anual que carga Pedro |

## 4. Tablas nuevas en Supabase (borrador; SQL aditivo, con `grant` explícito, antes del código)

1. **`gestion_existencias`**: la foto oficial al 1/jul y al 30/jun.
   - Columnas: establecimiento, ejercicio, momento (`inicio`/`cierre`), especie, categoría, cabezas, kg promedio y
     US$/kg.
   - La de inicio de 2026-27 se carga una vez desde la Carpeta 2025-26.
   - La de cierre la guarda la página con "Cerrar ejercicio", y pasa a ser la de inicio del ejercicio siguiente.
     Reemplaza a la skill `cierre-ejercicio-carpeta-verde`.
2. **`gestion_parametros`**: por establecimiento y ejercicio.
   - Superficie de pastoreo, peso por categoría (sugerido con el promedio de las pesadas), precios de valoración y
     factor de la lana.
3. **`gestion_caja`**: un renglón por establecimiento, ejercicio, mes, código de la Carpeta y monto en US$.
   - Lleva también el lote de importación, el archivo de origen y la fecha.
   - Cada importación reemplaza el lote anterior de los mismos meses. Es un resumen contable, no `eventos_sync`.
4. **`gestion_rubros`**: clasificación de cada código de caja.
   - Clases: producción, renta, intereses, inversión, familia/retiros, impuestos.
   - Separa el **costo de producción** de los gastos de la casa (Gastos Rivera, casa nueva, viajes): eso lo tiene que
     confirmar Pedro.

**Seguridad (decisión importante):** hoy las tablas operativas se leen con la **clave del campo**, que tienen los
empleados. La caja y los resultados económicos **no deberían** abrirse con esa clave.

Propuesta: crear una **clave de gestión** aparte (mismo mecanismo `x-clave-campo`, otro valor). Las tablas
`gestion_*` la exigen; la tienen solo Pedro y quien él diga. Se diseña con la guía 11 antes de crear nada.

## 5. Caja desde Zureo

Se reusa la extracción de la skill `zureo-carpeta-verde` (`cargar_zureo.py`) y su `mapeo.json` (decisiones del
28/07/2026), cambiando el destino: en vez de escribir las hojas 21 y 22 del `.xlsm`, sube los totales a
`gestion_caja`.

- Script nuevo `scripts/gestion/subir_caja_zureo.py`. Corre en la PC con la clave privada de `~/.potreros/.env`
  (regla 14) y tiene su `probar_*.py` en el CI.
- Mantiene las verificaciones de la skill:
  - la suma subida tiene que dar igual al centavo que el Zureo;
  - los códigos sin mapear frenan la carga y se le preguntan a Pedro.
- Los Mayores de Cuentas (compras de ganado 10300–10304 → 6009/6010) entran igual.
- Intereses: el código 5711 y, para separar capital de interés, la skill `brou-interes-amortizacion`.

## 6. Consolidada (La Vuelta + María Laura)

- Superficie y existencias propias: se suman.
- **Traslados La Vuelta → María Laura**: no son venta ni compra. En cada campo se tratan como salida y entrada,
  valoradas a los kilos de la categoría. En la consolidada se anulan, porque están enlazados por `trasladoId`.
- Un pastoreo cobrado entre los dos campos se anula de la misma forma.
- Los indicadores se **recalculan sobre los totales**. No se promedian los de cada campo.

## 7. La página

- Página hecha a mano, solo lectura: `gestion/`, como `tablero-campos/`, con CSP (`node template/csp_paginas.js`).
  Pensada para la PC.
- Arriba: campo (La Vuelta / María Laura / Consolidada) y ejercicio.
- Pestañas:
  1. **Resumen**: indicadores con la referencia del Plan Agropecuario al lado.
  2. **Existencias**: balance por categoría con inicial, + nacimientos, + compras, + entradas, ± cambios de
     categoría, − ventas, − muertes, − consumo, − salidas, = final calculado. Al lado, el **stock real de la app**
     y la diferencia (eventos que faltan).
  3. **Movimientos por mes**: lo de las hojas 10 a 14: compras, ventas, muertes, consumo y lana.
  4. **Caja**: rubro × mes y saldo.
  5. **Pendientes**: ventas y compras sin kilos, potreros sin superficie, parámetros sin cargar, códigos de Zureo sin
     mapear.
- El cálculo va en funciones puras (sin DOM ni Supabase), probadas en `tests/probar_gestion.js`. El archivo de prueba
  se agrega a la lista de `probar.yml`.

**Reglas de lectura** (de la guía y de errores pasados):
- Paginar siempre (`traerTodo`, `.range()`).
- Aplicar las `correccion`: los conteos crudos incluyen anulados.
- Fecha del hecho = `fecha_cliente`, que viene en dd/mm/aaaa o en ISO. Nunca comparar como texto.
- Excluir `tarea_*`: su fecha es el vencimiento y puede ser futura.
- `movimientos_dicose` se lee por la vista `_vigentes`.

## 8. Fases (cada una con su PR, CI y OK de Pedro; el SQL se corre antes)

| Fase | Qué | Necesita |
|---|---|---|
| 0 | Leer la Carpeta 2025-26: fórmulas de resultados, existencia final, códigos de caja | El `.xlsm` |
| 1 | Físico de La Vuelta 2026-27: existencias, balance y cuadre, UG/ha, lluvias, muertes, nacimientos, señalada, esquila | Fase 0, `gestion_existencias`, superficie |
| 2 | Kilos y carne equivalente: pesos por categoría, lista de kilos faltantes | `gestion_parametros` |
| 3 | Caja y resultados: importador de Zureo, clasificación de rubros, Producto Bruto, costo, Ingreso de Capital e Ingreso Neto | Clave de gestión, clasificación de rubros confirmada |
| 4 | María Laura y la Consolidada | Respuestas de §9 |
| 5 | "Cerrar ejercicio" y serie histórica: cargar solo los resultados de las Carpetas anteriores (N° 1–6) para comparar | — |

## 9. Preguntas abiertas para Pedro

1. ~~María Laura: ¿quiénes son propios?~~ Resuelto: solo Silvia (1/12/2026).
2. María Laura: ¿qué querés ver en su carpeta? ¿Tiene contabilidad propia en Zureo, cuentas separadas o va por fuera?
3. Superficie de pastoreo de cada campo, y el área de los 3 potreros de María Laura que no la tienen.
4. Clasificación de los gastos: ¿qué códigos son de la casa o la familia (no entran en el costo de producción)?
5. Precios para valorar el ganado al inicio y al cierre: ¿de dónde los tomamos (ACG/INAC, tus propias ventas, un
   valor fijo)?
6. Marcación vacuna: ¿alcanza con los nacimientos de terneros o se agrega un registro de marcación?
7. ¿Quién más, además de Pedro, debería ver los números económicos?
8. Archivo `CARPETA VERDE 2025-2026.xlsm` (subirlo o conectar la carpeta de OneDrive).
