# Gestión del ejercicio — fórmulas (Fase 0, borrador)

Complemento de `diseno.md`. Acá queda escrito **qué calcula la página y cómo**, con un ejemplo hecho a mano que
después se vuelve prueba automática (`tests/probar_gestion.js`). Si un número de la página no coincide con esto, está
mal la página.

Método: el del Plan Agropecuario para la Carpeta Verde (Ingreso de Capital = Producto Bruto − costos de producción;
Ingreso Neto = Ingreso de Capital − renta − intereses). Donde los documentos públicos no dicen el detalle, la decisión
queda marcada **[decisión]** para que Pedro la confirme o la cambie.

## 0. Convenciones

- **Ejercicio** `E` = del 1/jul del año `a` al 30/jun de `a+1`. Un evento cae en el ejercicio por su `fecha_cliente`.
  Una corrección cae en el ejercicio del evento que corrige, no en el de su propia `fecha_cliente`. Si no, un error
  corregido en julio quedaría contado en el ejercicio anterior.
- **Propio**: la clave `categoría||dueño` cuyo dueño está en la lista de propios del campo (`diseno.md` §1), **no** el
  criterio de la app (`esDuenoAjeno`). Todo lo demás es ajeno. `""` (sin firma) es propio.
- **Hechos, sin piso** (la app resta con piso 0 por celda, ver `efectos.md` §5): el motor cuenta lo que pasó de verdad
  (ventas, muertes y consumo por su `cantidad`) y no corta en 0. Una celda potrero × categoría × dueño que da
  negativa es un animal que **faltaba en la app**, y va a Pendientes (**decisión de Pedro, 1/12/2026: opción A**). No se
  replica el piso de la app (ver `motor.md`).
- **Especies**: bovino y ovino entran en producción y resultados. Los equinos cuentan solo en la carga (UG) y, si se
  venden, como venta **[decisión]**.
- **SP** = superficie de pastoreo en ha. Con tenencia cargada, para la dotación se toma la superficie del cierre
  de cada mes y para los indicadores anuales por hectárea se usa la superficie ponderada por días (§4).
  Si no hay renglones sin anular, se usa la superficie de `gestion_parametros` o, si falta, la de los potreros.
- `P_ini(c)`, `P_fin(c)` = peso promedio de la categoría `c` al 1/jul y al 30/jun (kg). `$_ini(c)`, `$_fin(c)` = precio
  de valoración (US$/kg en pie) en esas fechas. Los cuatro son parámetros del ejercicio.
- `P_med(c)` = (`P_ini(c)` + `P_fin(c)`) / 2: peso para lo que no se pesó (consumo, traslados, ventas o compras sin
  kilos) **[decisión]**. Todo kilo estimado queda marcado como estimado.

## 1. Existencias (cabezas, solo propios, por categoría)

```
N_fin(c) = N_ini(c)
         + nacimientos + compras
         + entradas (traslado_entrada, ingreso que no es carga inicial, encontrado, vecino_aparecido)
         + llega a la categoría (cambio de categoría) + pasa de ajeno a propio
         − ventas − muertes (muerte, vecino_muerte) − consumo
         − salidas (traslado_salida, desaparecido, vecino_perdida)
         − deja la categoría (cambio de categoría) − pasa de propio a ajeno
```

- **No existe un evento `egreso`.** Las salidas son las de la fórmula.
- **Siguen siendo existencia propia** los animales que pasaron al vecino (`vecino_paso`) o se mandaron a un campo
  ajeno (`envio_campo_ajeno`). La app los guarda en un balde aparte (`estado.vecinos`, `estado.campoAjeno`), fuera
  de los potreros.
- **Casos de desaparecido.** `desaparecido` resta y abre el caso. Al cerrarlo:
  - `encontrado` o `vecino_aparecido`: suman.
  - `perdida`: no hace nada, porque ya restó el desaparecido.
  - `muerte_desaparecido`: no resta otra vez, pero **cuenta como muerte**.
- **`reclasificar`** de una muerte la saca del conteo de muertes, pero el stock ya había bajado: queda una baja sin
  causa, que se muestra en Pendientes.
- **Cambio de dueño** por `movimiento_multi` (`duenoDestino`) o `movimiento_guia` puede pasar animales de propio a
  ajeno o al revés.
- **Carga inicial**: es el seed del config (20/08/2026) más los `ingreso` que Pedro marque como carga (`diseno.md`
  §3). No cuenta como entrada.
- **Cuadre**: las existencias por potrero contra `stock_potreros` (la app) a la misma fecha. Las diferencias son las
  celdas donde la app cortó en 0. Vecinos y campo ajeno no están en `stock_potreros`: se muestran aparte.
- La regla exacta de cada `tipo` y de cada corrección está en `efectos.md`.

## 2. Kilos producidos (por especie)

```
KG_ini = Σ_c N_ini(c) × P_ini(c)
KG_fin = Σ_c N_fin(c) × P_fin(c)

Producción (kg) = kg vendidos − kg comprados
                + kg salidos por traslado − kg entrados por traslado
                + (KG_fin − KG_ini)
                + kg de consumo
```

- **kg vendidos / comprados**: `detalle.fin.kilos` en pie. Si la venta es a rendimiento (kilos de res), en pie =
  kilos de res ÷ rendimiento. Si falta, `N × P_med(c)`, marcado como estimado.
- **kg de consumo** = `cantidad × P_med(c)` (la cantidad real, aunque la app haya restado menos por `faltante`).
- **Traslados** entre campos propios: se valoran a `P_med(c)`. En la Consolidada se anulan (las dos patas).
- **Muertes y desaparecidos no se suman**: ya están en el stock final (son pérdida de producción).
- **Ajenos**: no entran en ningún término.
- **kg/ha** = Producción ÷ SP.

## 3. Lana y carne equivalente

```
Lana (kg) = Σ lana[].kg de los eventos esquila del ejercicio (vellón + punta quemada + otros)
Carne equivalente (kg) = kg bovinos + kg ovinos + factor_lana × Lana
```

- `factor_lana` es un parámetro; arranca en **2,48** **[decisión]**, el factor habitual en Uruguay.

## 4. Carga (UG/ha)

Para cada mes `m` del ejercicio, `d_m` = último día del mes:

```
S_m = stock reconstruido con los eventos de fecha_cliente ≤ d_m (aplicados en orden de creado_en)
UG_m = Σ_potreros Σ_claves N × coefUG(categoría, d_m)  + extra de vacas con ternero
ha_m = superficie vigente en d_m
Dotación del mes = UG_m ÷ ha_m
Dotación promedio = Σ UG_m ÷ Σ ha_m (meses cerrados con datos y ha_m > 0)
```

- Se usa la **misma regla que la app**:
  - Terneros y Terneras valen 0 de octubre a marzo; Corderos/as valen 0 de septiembre a diciembre.
  - De octubre a marzo, las vacas con ternero al pie (tantas como Terneros haya en el potrero, hasta el total de Vacas)
    valen 1,2.
  - Coeficientes: `ESPECIES` / `estado.ugCoef`.
- **Cuenta todo lo que está en los potreros del campo, propio y ajeno.** Se muestra separada: vacuna, ovina,
  equina, total, y de eso cuánto es ajeno.
- Los propios que están en el vecino o en un campo ajeno **no cuentan en la carga**, porque no comen pasto de este
  campo, pero sí en la existencia.
- Sale de las existencias por potrero (no del total), porque la regla de la vaca con ternero es por potrero. Las celdas
  negativas cuentan como 0 para la carga.
- **Meses antes del arranque** (2026-27: julio y agosto) se calculan por campo, no por potrero, con la existencia al
  1/jul más el tramo manual. Los ajenos de esos meses se toman iguales a los del arranque, marcados como estimados.

### Superficie según la tenencia

El campo propio, el arrendamiento tomado y el pastoreo tomado suman. El arrendamiento dado resta.
El pastoreo dado aporta cero a la suma porque el campo sigue disponible. La entrada y la salida cuentan
como días de uso. Si falta la salida, el renglón sigue vigente.

La superficie ponderada del ejercicio suma, para cada renglón sin anular, sus hectáreas con signo por
los días de uso dentro del ejercicio, dividido por los días del ejercicio (365 o 366). Una fracción
inventada de 100 ha que entra el 1/1 en un ejercicio de 365 días aporta 100 × 181 ÷ 365 = 49,589 ha.
Un contrato que cruza ejercicios aporta en cada uno los días que le corresponden.

Con superficie mensual igual o menor que cero se muestra «falta superficie» y el mes queda fuera del
promedio. La UG ajena del último cierre se divide por las hectáreas de ese cierre.

### Dotación por dueño en María Laura

La superficie de pastoreo se reparte en tercios entre Silvia, Mili y Perico. Para cada mes cerrado se dividen
las UG de cada uno por las hectáreas de su tercio. Las firmas Silvia y Silvia Dutra se suman en el mismo tercio.
El extra de vaca con ternero sigue el reparto proporcional a las vacas de cada dueño en el potrero.
Los demás dueños figuran aparte con sus UG y se incluyen en el total del campo. Para cada dueño,
el promedio divide la suma de sus UG por la suma de sus hectáreas en los mismos meses que usa el campo.
Los movimientos que solo corrigieron el dueño (`duenosCorregidos` en `gestion/generar.js`) cuentan acá desde el
ingreso de los animales, el 11/9/2026 (decisión de Pedro, 25/12/2026). El balance, la UG ajena y las existencias
siguen con la fecha real de la corrección.

Ejemplo inventado con 300 ha y 100 ha por tercio. Con 60 UG de Silvia, 30 de Mili, 0 de Perico y 15 UG aparte,
las dotaciones son 0,60, 0,30 y 0,00 UG/ha. El total del campo es 105 UG / 300 ha = 0,35 UG/ha.
Cuando se calculen resultados por hectárea de María Laura, los de Silvia se dividen por su tercio de la
superficie de pastoreo.

## 5. Indicadores reproductivos y de mortandad

| Indicador | Fórmula |
|---|---|
| Vacas entoradas (VE) | Σ `entore_ingreso` (cantidad o caravanas) de los entores que empiezan en el ejercicio |
| VE/ha | VE ÷ SP |
| Marcación vacuna % | (nacimientos de Terneros/Terneras del ejercicio − muertes de terneros "de temporada" del ejercicio, `grupoTernero = temporada`) ÷ VE del entore anterior. **Definición de Pedro (1/12/2026).** Si el entore no está registrado en la app, VE es un parámetro del ejercicio |
| Señalada ovina % | (machos + hembras de `senalada` del ejercicio) ÷ ovejas encarneradas (parámetro) |
| Mortandad % (por especie) | muertes propias ÷ existencia propia promedio (promedio de las fotos de fin de mes con datos: en 2026-27, desde el arranque) |

## 6. Resultado económico (US$)

```
Valor_ini = Σ_c N_ini(c) × P_ini(c) × $_ini(c)
Valor_fin = Σ_c N_fin(c) × P_fin(c) × $_fin(c)
Diferencia de inventario = Valor_fin − Valor_ini

Producto Bruto = ventas de ganado − compras de ganado
               + valor de traslados salidos − valor de traslados entrados   (a P_med × $_fin)
               + diferencia de inventario
               + consumo (kg de consumo × $_fin)
               + lana (kg × precio de la lana)
               + otros ingresos ganaderos (pastoreo cobrado, etc., de la caja)

Costo de producción = egresos de caja de clase "producción" + "impuestos"
Ingreso de Capital  = Producto Bruto − Costo de producción
Ingreso Neto        = Ingreso de Capital − renta − intereses
Relación I/P        = Costo de producción ÷ Producto Bruto
Precio logrado      = Σ importe de ventas ÷ Σ kg vendidos (solo ventas con kilos)
```

- La diferencia de inventario usa el precio de cada fecha, así que incluye la **valorización** (suba o baja de
  precio), como el Plan Agropecuario. La página la muestra separada en "por más kilos" y "por precio".
- **Ventas y compras** salen de los eventos (`detalle.fin`), a la fecha del negocio, no de cuando se cobra.
  - Lo que no tiene importe queda en Pendientes y el Producto Bruto no se muestra hasta completarlo.
  - **[decisión]** Comisiones, fletes e impuestos de la venta (IMEBA, INIA, MEVIR, etc.) van como **costo**, desde la
    caja. Hay que confirmar en la Fase 4 si Zureo registra la liquidación neta, para no descontarlos dos veces.
- **Precio de la lana**: el de la venta del ejercicio (importe de caja 4141 ÷ kg vendidos). Si no se vendió, un
  parámetro **[decisión]**.
- **Inversiones, retiros y gastos de la familia no son costo.** La clase de cada código sale de `gestion_rubros`.
- **Para los futuros resultados:** lo pagado por tomar campo en arrendamiento o pastoreo es renta. El pastoreo
  cobrado (4172) es ingreso ganadero. El arrendamiento cobrado se computa como «otro ingreso», fuera del Producto
  Bruto. Los importes pactados de Tenencia se muestran por separado de la caja de Zureo. En US$/ha/mes,
  el importe pactado es hectáreas × precio × 12 × fracción del ejercicio por días. En María Laura, los
  resultados de Silvia por hectárea se dividen por su tercio de la superficie ponderada.
- **[decisión]** Amortizaciones de mejoras y maquinaria: por ahora no entran. Se pueden agregar como parámetro anual.

## 7. Ejemplo hecho a mano (será la prueba automática)

Campo de **100 ha**, todo propio salvo lo que se indica.

**Inicio (1/jul):**

| Categoría | Cabezas | kg/cab | US$/kg |
|---|---|---|---|
| Vacas | 50 | 400 | 1,20 |
| Vaquillonas 1-2 años | 10 | 250 | 1,80 |
| Ovejas | 100 | 45 | 1,00 |

**En el ejercicio:**
- Nacen 40 Terneros.
- Se compra 1 Toro de 600 kg en US$ 1.800.
- Se venden 18 Terneros, 3.060 kg, a 2,20 US$/kg = US$ 6.732.
- Mueren 2 Vacas.
- Las 10 Vaquillonas 1-2 años pasan a Vaquillonas 2-3 años.
- Esquila: 400 kg de lana, vendida a 4,00 US$/kg.
- Caja:
  - pastoreo cobrado: US$ 500;
  - costo de producción: US$ 9.000;
  - impuestos: US$ 1.000;
  - intereses: US$ 800;
  - renta: 0.

**Cierre (30/jun):**

| Categoría | Cabezas | kg/cab | US$/kg |
|---|---|---|---|
| Vacas | 48 | 400 | 1,30 |
| Toros | 1 | 600 | 1,50 |
| Terneros | 22 | 170 | 2,20 |
| Vaquillonas 2-3 años | 10 | 330 | 1,60 |
| Ovejas | 100 | 45 | 1,00 |

**Cuentas:**

| Concepto | Cálculo | Resultado |
|---|---|---|
| Cuadre vacuno (cabezas) | 60 + 40 + 1 − 18 − 2 | 81 = 48 + 1 + 22 + 10 ✓ |
| KG_ini vacuno | 50×400 + 10×250 | 22.500 |
| KG_fin vacuno | 48×400 + 1×600 + 22×170 + 10×330 | 26.840 |
| Producción vacuna | 3.060 − 600 + (26.840 − 22.500) + 0 | **6.800 kg = 68 kg/ha** |
| Producción ovina | 0 − 0 + (4.500 − 4.500) + 0 | 0 |
| Carne equivalente | 6.800 + 0 + 2,48 × 400 | **7.792 kg = 77,9 kg/ha** |
| Valor_ini | 20.000×1,20 + 2.500×1,80 + 4.500×1,00 | 33.000 |
| Valor_fin | 19.200×1,30 + 600×1,50 + 3.740×2,20 + 3.300×1,60 + 4.500×1,00 | 43.868 |
| Diferencia de inventario | 43.868 − 33.000 | 10.868 |
| Producto Bruto | 6.732 − 1.800 + 10.868 + 0 + 400×4,00 + 500 | **17.900 = 179 US$/ha** |
| Costo de producción | 9.000 + 1.000 | **10.000 = 100 US$/ha** |
| Ingreso de Capital | 17.900 − 10.000 | **7.900 = 79 US$/ha** |
| Ingreso Neto | 7.900 − 0 − 800 | **7.100 = 71 US$/ha** |
| Relación I/P | 10.000 ÷ 17.900 | 0,56 |
| Precio logrado | 6.732 ÷ 3.060 | 2,20 US$/kg |

**Carga de un mes (noviembre)**, con 50 Vacas y 40 Terneros en el mismo potrero, 10 Vaquillonas 1-2 años, 100
Ovejas y 20 Novillos 2-3 años **ajenos** de pastoreo:

| Parte | Cálculo | UG |
|---|---|---|
| Vacas con ternero | 40 × 1,2 | 48 |
| Vacas sin ternero | 10 × 1,0 | 10 |
| Terneros (noviembre) | 40 × 0 | 0 |
| Vaquillonas | 10 × 0,6 | 6 |
| Ovejas | 100 × 0,15 | 15 |
| Novillos ajenos | 20 × 0,9 | 18 |
| **Total** | 97 UG ÷ 100 ha | **0,97 UG/ha** (0,18 ajena) |
