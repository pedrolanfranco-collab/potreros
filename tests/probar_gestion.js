/*
 * Gestión del ejercicio: motor de cálculo (gestion/calculo.js). Node puro, sin jsdom.
 * Cubre las 10 pruebas obligatorias de docs/carpeta-verde/motor.md. La primera reproduce
 * el ejemplo hecho a mano de docs/carpeta-verde/formulas.md §7.
 *
 * Uso (desde la raíz del repo): node tests/probar_gestion.js
 * Imprime OK / MAL por verificación y sale con código 1 si alguna falla.
 */
const G = require('../gestion/calculo.js');

let fallos = 0, total = 0;
function chequear(nombre, condicion, detalle){
  total++;
  if (condicion) console.log('  OK  ' + nombre);
  else { fallos++; console.log('  MAL ' + nombre + (detalle !== undefined ? ' -- ' + detalle : '')); }
}
function cerca(a, b){ return a !== null && a !== undefined && Math.abs(a - b) < 1e-6; }

// Nombres ficticios.
const PROPIO = 'Dueño Propio Uno';
const PROPIO2 = 'Dueño Propio Dos';
const AJENO = 'Tercero Ajeno';
const PROPIOS = [PROPIO, PROPIO2, ''];
const POT = 'Potrero Uno';
const DESDE = '2026-07-01', HASTA = '2027-06-30';
const COLS = ['nacimientos', 'compras', 'entradas', 'ventas', 'muertes', 'consumo', 'salidas',
  'carga', 'cambioCategoria', 'pasaDeAjeno', 'pasaAAjeno', 'reversiones'];

// Fila de eventos_sync sintética. Orden de creado_en = orden de llamada.
let secuencia = 0;
function ev(tipo, potrero, fecha, detalle, eventId){
  secuencia++;
  const id = secuencia;
  return {
    id: id, event_id: eventId || ('ev-' + id), establecimiento: 'campo_prueba', tipo: tipo, potrero: potrero,
    detalle: detalle || {}, fecha_cliente: fecha,
    creado_en: new Date(Date.UTC(2026, 8, 1) + id * 1000).toISOString()
  };
}

const OPC = {
  establecimiento: 'campo_prueba', nombreEstablecimiento: 'Campo de Prueba', duenosPropios: PROPIOS,
  cargaHasta: '2026-06-30', fechaSeed: '2026-07-01'
};

const ESCENARIOS = [];
// Arma hechos, existencias y balance de un escenario y lo guarda para la prueba de identidad.
function correr(nombre, filas, seed, opts){
  const o = Object.assign({}, OPC, opts || {}, {seed: seed || {}});
  const arm = G.armarHechos(filas, o);
  const exist = G.existencias(arm.hechos, o.seed, HASTA);
  const rows = G.balance(arm.hechos, o, DESDE, HASTA, null);
  const esc = {nombre: nombre, hechos: arm.hechos, pendientes: arm.pendientes, exist: exist, rows: rows, opts: o};
  ESCENARIOS.push(esc);
  return esc;
}
function filaDe(rows, cat){ return rows.find(function(r){ return r.categoria === cat; }) || {}; }
function celda(exist, lugar, cat, dueno){ return (exist[lugar] || {})[cat + '||' + (dueno || '')]; }

console.log('Prueba 1: ejemplo de formulas.md §7 (acepta 6.800 kg, 7.792 kg, PB 17.900, costo 10.000, IK 7.900, IN 7.100, I/P 0,56, 97 UG con 18 ajena)');
{
  secuencia = 0;
  const seed = {[POT]: {animales: {['Vacas||' + PROPIO]: 50, ['Vaquillonas 1-2 años||' + PROPIO]: 10, 'Ovejas': 100}}};
  const filas = [
    ev('nacimiento', POT, '15/10/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 40}),
    ev('compra', POT, '01/11/2026', {categoria: 'Toros', dueno: PROPIO, cantidad: 1, precio: 1800, contraparte: 'Vendedor ficticio',
      fin: {kilosNeto: 600, kilosBrutos: 620, importe: 1800}}),
    ev('venta', POT, '10/03/2027', {categoria: 'Terneros', dueno: PROPIO, cantidad: 18, fin: {kilosPie: 3060, importe: 6732}}),
    ev('muerte', POT, '20/01/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2}),
    ev('movimiento_multi', POT, '05/02/2027', {destino: POT, items: [
      {categoria: 'Vaquillonas 1-2 años', categoriaDestino: 'Vaquillonas 2-3 años', dueno: PROPIO, cantidad: 10}]}),
    ev('esquila', 'Campo de Prueba', '15/09/2026', {id: 'E1', trabajo: 'esquila', items: [{categoria: 'Ovejas', cantidad: 100}],
      lana: [{tipo: 'vellon', bultos: 10, kg: 400}]}),
    ev('senalada', 'Campo de Prueba', '01/11/2026', {id: 'S1', machos: 10, hembras: 20}),
    ev('senalada_editada', 'Campo de Prueba', '01/11/2026', {id: 'S1', machos: 12, hembras: 20}),
    ev('senalada', 'Campo de Prueba', '01/11/2026', {id: 'S2', machos: 5, hembras: 5}),
    ev('senalada_eliminada', 'Campo de Prueba', '01/11/2026', {id: 'S2'})
  ];
  const esc = correr('ejemplo 7', filas, seed, {});
  const pesos = {
    'Vacas': {ini: 400, fin: 400}, 'Vaquillonas 1-2 años': {ini: 250, fin: 250},
    'Vaquillonas 2-3 años': {ini: 330, fin: 330}, 'Terneros': {ini: 170, fin: 170},
    'Toros': {ini: 600, fin: 600}, 'Ovejas': {ini: 45, fin: 45}
  };
  const precios = {
    'Vacas': {ini: 1.2, fin: 1.3}, 'Vaquillonas 1-2 años': {ini: 1.8, fin: 1.8}, 'Vaquillonas 2-3 años': {ini: 1.6, fin: 1.6},
    'Terneros': {ini: 2.2, fin: 2.2}, 'Toros': {ini: 1.5, fin: 1.5}, 'Ovejas': {ini: 1, fin: 1}
  };
  const f = filaDe;
  chequear('ejemplo 7: pendientes vacíos', esc.pendientes.length === 0, JSON.stringify(esc.pendientes));
  chequear('ejemplo 7: cuadre final vacuno Vacas 48, Toros 1, Terneros 22, Vaq 2-3 10',
    f(esc.rows, 'Vacas').final === 48 && f(esc.rows, 'Toros').final === 1 && f(esc.rows, 'Terneros').final === 22 &&
    f(esc.rows, 'Vaquillonas 2-3 años').final === 10 && f(esc.rows, 'Vaquillonas 1-2 años').final === 0 &&
    f(esc.rows, 'Ovejas').final === 100, JSON.stringify(esc.rows.map(function(r){ return [r.categoria, r.final]; })));
  chequear('ejemplo 7: balance Terneros nacimientos 40 y ventas -18',
    f(esc.rows, 'Terneros').nacimientos === 40 && f(esc.rows, 'Terneros').ventas === -18);
  chequear('ejemplo 7: cambio de categoría Vaq 1-2 -10 y Vaq 2-3 +10',
    f(esc.rows, 'Vaquillonas 1-2 años').cambioCategoria === -10 && f(esc.rows, 'Vaquillonas 2-3 años').cambioCategoria === 10);

  const bov = G.kilosProducidos({balance: esc.rows, hechos: esc.hechos, pesos: pesos, especie: 'bovino'});
  const ovi = G.kilosProducidos({balance: esc.rows, hechos: esc.hechos, pesos: pesos, especie: 'ovino'});
  chequear('ejemplo 7: kg inicial vacuno 22.500 y final 26.840', cerca(bov.kgIni, 22500) && cerca(bov.kgFin, 26840),
    bov.kgIni + ' / ' + bov.kgFin);
  chequear('ejemplo 7: producción vacuna 6.800 kg', cerca(bov.produccion, 6800), String(bov.produccion));
  chequear('ejemplo 7: producción ovina 0 kg', cerca(ovi.produccion, 0), String(ovi.produccion));
  const lana = G.lanaDelEjercicio(filas, 2026);
  chequear('ejemplo 7: lana 400 kg', lana === 400, String(lana));
  chequear('ejemplo 7: carne equivalente 7.792 kg', cerca(G.carneEquivalente(bov.produccion, ovi.produccion, lana), 7792));

  const val = G.valorInventario(esc.rows, pesos, precios);
  chequear('ejemplo 7: valor inicial 33.000 y final 43.868 US$', cerca(val.ini, 33000) && cerca(val.fin, 43868),
    val.ini + ' / ' + val.fin);

  const ventas = esc.hechos.filter(function(h){ return h.clase === 'venta'; }).reduce(function(s, h){ return s + (h.importe || 0); }, 0);
  const compras = esc.hechos.filter(function(h){ return h.clase === 'compra'; }).reduce(function(s, h){ return s + (h.importe || 0); }, 0);
  chequear('ejemplo 7: ventas 6.732 US$ y compras 1.800 US$ salen de los hechos', ventas === 6732 && compras === 1800,
    ventas + ' / ' + compras);

  const r = G.resultado({ventas: ventas, compras: compras, valorIni: val.ini, valorFin: val.fin, consumo: 0,
    lana: {kg: lana, precio: 4}, otrosIngresos: 500, costoProduccion: 9000 + 1000, renta: 0, intereses: 800, superficie: 100});
  chequear('ejemplo 7: PB 17.900 US$', cerca(r.pb, 17900), String(r.pb));
  chequear('ejemplo 7: costo 10.000 US$', cerca(r.costo, 10000));
  chequear('ejemplo 7: ingreso de capital 7.900 y neto 7.100 US$', cerca(r.ingresoCapital, 7900) && cerca(r.ingresoNeto, 7100),
    r.ingresoCapital + ' / ' + r.ingresoNeto);
  chequear('ejemplo 7: I/P 0,56', (Math.round(r.ip * 100) / 100) === 0.56, String(r.ip));
  chequear('ejemplo 7: por ha PB 179 US$ y producción 68 kg/ha',
    cerca(r.porHa.pb, 179) && cerca(bov.produccion / 100, 68));

  const marc = G.marcacion(esc.hechos, 2026, 40);
  chequear('ejemplo 7: marcación 40 nacidos sin temporada = 100 %', marc.nacidos === 40 && marc.marcados === 40 && cerca(marc.porcentaje, 100), JSON.stringify(marc));
  const sen = G.senalada(filas, 2026, 100);
  chequear('ejemplo 7: señalada editada 12+20 = 32 y eliminada fuera', sen.total === 32, JSON.stringify(sen));

  // Carga de noviembre: 50 Vacas y 40 Terneros con 10 Vaquillonas 1-2, 100 Ovejas y 20 Novillos ajenos.
  const exMes = {[POT]: {
    ['Vacas||' + PROPIO]: 50, ['Terneros||' + PROPIO]: 40, ['Vaquillonas 1-2 años||' + PROPIO]: 10,
    'Ovejas||': 100, ['Novillos 2-3 años||' + AJENO]: 20
  }};
  const ug = G.ugDelMes(exMes, '2026-11-30', {}, PROPIOS);
  chequear('ejemplo 7: 97 UG totales', cerca(ug.total, 97), String(ug.total));
  chequear('ejemplo 7: 18 UG ajenas', cerca(ug.ajena, 18), String(ug.ajena));
}

console.log('Prueba 2: parsearFecha y ejercicioDe en los bordes');
{
  chequear('parsear 30/06/2026', G.parsearFecha('30/06/2026') === '2026-06-30');
  chequear('parsear 1/7/2026 (sin cero)', G.parsearFecha('1/7/2026') === '2026-07-01');
  chequear('parsear ISO sin hora', G.parsearFecha('2026-07-01') === '2026-07-01');
  chequear('parsear ISO con hora UTC', G.parsearFecha('2026-06-30T23:59:59.000Z') === '2026-06-30');
  chequear('parsear ISO con hora y espacio', G.parsearFecha('2026-07-01 08:00') === '2026-07-01');
  chequear('31/02 no es fecha', G.parsearFecha('31/02/2026') === null);
  chequear('texto y vacío dan null', G.parsearFecha('abc') === null && G.parsearFecha('') === null && G.parsearFecha(null) === null);
  chequear('mes 13 no es fecha', G.parsearFecha('2026-13-01') === null);
  chequear('ejercicio de 2026-07-01 es 2026', G.ejercicioDe('2026-07-01') === 2026);
  chequear('ejercicio de 2027-06-30 es 2026', G.ejercicioDe('2027-06-30') === 2026);
  chequear('ejercicio de 2026-06-30 es 2025', G.ejercicioDe('2026-06-30') === 2025);
  chequear('ejercicio de ISO 2026-06-30T23:00 es 2025', G.ejercicioDe('2026-06-30T23:00:00Z') === 2025);
  chequear('ejercicio de ISO 2026-07-01T00:00 es 2026', G.ejercicioDe('2026-07-01T00:00:00Z') === 2026);
  chequear('ejercicio de dd/mm 30/06/2026 es 2025', G.ejercicioDe('30/06/2026') === 2025);
}

console.log('Prueba 3: venta de 5 cuando la app tenía 0 queda en -5');
{
  secuencia = 0;
  const esc = correr('venta sin stock', [
    ev('venta', POT, '01/08/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 5, fin: {kilosPie: 500, importe: 1000}})
  ], {}, {});
  chequear('venta sin stock: existencia -5 (faltante visible)', celda(esc.exist, POT, 'Vacas', PROPIO) === -5,
    String(celda(esc.exist, POT, 'Vacas', PROPIO)));
  chequear('venta sin stock: balance ventas -5 y final -5', filaDe(esc.rows, 'Vacas').ventas === -5 && filaDe(esc.rows, 'Vacas').final === -5);
}

console.log('Prueba 4: consumo con faltante 2 baja la cantidad entera');
{
  secuencia = 0;
  const esc = correr('consumo faltante', [
    ev('consumo', POT, '10/08/2026', {categoria: 'Ovejas', dueno: '', cantidad: 5, faltante: 2, sin_stock: true})
  ], {[POT]: {animales: {'Ovejas': 10}}}, {});
  chequear('consumo con faltante: existencia 10 - 5 = 5', celda(esc.exist, POT, 'Ovejas', '') === 5, String(celda(esc.exist, POT, 'Ovejas', '')));
  chequear('consumo con faltante: hecho consumo -5', esc.hechos.some(function(h){ return h.clase === 'consumo' && h.delta === -5; }));
}

console.log('Prueba 5: eliminar con y sin eventIdOriginal');
{
  // 5a: con eventIdOriginal. Se descarta el hecho y sus kilos.
  secuencia = 0;
  const seedA = {[POT]: {animales: {['Vacas||' + PROPIO]: 20}}};
  const esc5a = correr('eliminar con id', [
    ev('venta', POT, '01/03/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 10, fin: {kilosPie: 1000, importe: 2000}}, 'V-A'),
    ev('correccion', POT, '02/03/2027', {accion: 'eliminar', tipoOriginal: 'venta', fechaOriginal: '01/03/2027', eventIdOriginal: 'V-A',
      cantidad: 10, reversar: {tipo: 'sumar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 10}})
  ], seedA, {});
  chequear('eliminar con id: existencia igual al seed (20)', celda(esc5a.exist, POT, 'Vacas', PROPIO) === 20);
  chequear('eliminar con id: no queda hecho de venta (ni kilos ni importe)', esc5a.hechos.filter(function(h){ return h.clase === 'venta'; }).length === 0);

  // 5b: sin eventIdOriginal. La reversión deja el neto en 0 y la venta pierde el importe por parecido.
  secuencia = 0;
  const esc5b = correr('eliminar por parecido', [
    ev('venta', POT, '01/03/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 10, fin: {kilosPie: 1000, importe: 2000}}, 'V-B'),
    ev('correccion', POT, '02/03/2027', {accion: 'eliminar', tipoOriginal: 'venta', fechaOriginal: '01/03/2027',
      categoria: 'Vacas', cantidad: 10, reversar: {tipo: 'sumar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 10}})
  ], seedA, {});
  chequear('eliminar por parecido: neto 0 (existencia 20)', celda(esc5b.exist, POT, 'Vacas', PROPIO) === 20,
    String(celda(esc5b.exist, POT, 'Vacas', PROPIO)));
  const v = esc5b.hechos.find(function(h){ return h.clase === 'venta'; });
  chequear('eliminar por parecido: la venta queda sin importe ni kilos', !!v && v.importe === null && v.kilos === null,
    JSON.stringify(v));
}

console.log('Prueba 6: desaparecido y muerte_desaparecido cuentan una sola muerte y un solo -1');
{
  secuencia = 0;
  const esc = correr('desaparecido', [
    ev('desaparecido', POT, '05/04/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, casoId: 'C-1', obs: ''}),
    ev('muerte_desaparecido', POT, '06/04/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, casoId: 'C-1', caravana: ''})
  ], {[POT]: {animales: {['Vacas||' + PROPIO]: 10}}}, {});
  chequear('desaparecido: existencia 9', celda(esc.exist, POT, 'Vacas', PROPIO) === 9, String(celda(esc.exist, POT, 'Vacas', PROPIO)));
  const muertes = esc.hechos.filter(function(h){ return h.esMuerte; });
  chequear('desaparecido: una sola muerte', muertes.length === 1 && muertes[0].n === 1, JSON.stringify(muertes));
  const menos = esc.hechos.filter(function(h){ return h.casoId === 'C-1' && h.delta < 0; }).reduce(function(s, h){ return s + h.delta; }, 0);
  chequear('desaparecido: un solo -1 en el caso', menos === -1, String(menos));
}

console.log('Prueba 7: vecino_paso y envio_campo_ajeno no cambian la existencia propia, pero no cuentan en la UG');
{
  secuencia = 0;
  const esc = correr('vecino y campo ajeno', [
    ev('vecino_paso', POT, '02/04/2027', {vecino: 'Fulano Vecino', categoria: 'Vacas', dueno: PROPIO, cantidad: 3}),
    ev('envio_campo_ajeno', POT, '03/04/2027', {items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 2}], guia: '', obs: ''})
  ], {[POT]: {animales: {['Vacas||' + PROPIO]: 10}}}, {});
  const propioTotal = G.propiosPorCategoria(esc.exist, PROPIOS)['Vacas'];
  chequear('vecino y campo ajeno: propio total sigue en 10', propioTotal === 10, String(propioTotal));
  chequear('vecino y campo ajeno: 5 en el potrero, 3 en el vecino, 2 en campo ajeno',
    celda(esc.exist, POT, 'Vacas', PROPIO) === 5 && celda(esc.exist, 'vecino:fulano vecino', 'Vacas', PROPIO) === 3 &&
    celda(esc.exist, 'campoAjeno', 'Vacas', PROPIO) === 2);
  const ug = G.ugDelMes(esc.exist, '2027-04-30', {}, PROPIOS);
  chequear('vecino y campo ajeno: UG solo cuenta el potrero (5)', cerca(ug.total, 5), String(ug.total));
}

console.log('Prueba 8: movimiento_multi propio a ajeno, antes y despues de cargaHasta');
{
  secuencia = 0;
  const esc = correr('cambio de dueño', [
    ev('movimiento_multi', POT, '10/07/2026', {destino: POT, items: [
      {categoria: 'Vacas', dueno: PROPIO, duenoDestino: AJENO, cantidad: 5}]}),
    ev('movimiento_multi', POT, '10/09/2026', {destino: POT, items: [
      {categoria: 'Ovejas', dueno: PROPIO, duenoDestino: AJENO, cantidad: 4}]})
  ], {[POT]: {animales: {['Vacas||' + PROPIO]: 50, ['Ovejas||' + PROPIO]: 100}}}, {cargaHasta: '2026-08-20'});
  const vacas = filaDe(esc.rows, 'Vacas'), ovejas = filaDe(esc.rows, 'Ovejas');
  chequear('cambio de dueño: antes de cargaHasta es cambio_dueno_carga y no entra en pasaAAjeno',
    esc.hechos.some(function(h){ return h.clase === 'cambio_dueno_carga' && h.categoria === 'Vacas'; }) && vacas.pasaAAjeno === 0,
    JSON.stringify(vacas));
  chequear('cambio de dueño: antes de cargaHasta va a la columna carga (-5)', vacas.carga === -5, String(vacas.carga));
  chequear('cambio de dueño: después de cargaHasta aparece en pasaAAjeno (-4)', ovejas.pasaAAjeno === -4, String(ovejas.pasaAAjeno));
  chequear('cambio de dueño: finales 45 vacas y 96 ovejas propias', vacas.final === 45 && ovejas.final === 96,
    vacas.final + ' / ' + ovejas.final);
}

console.log('Prueba 9: anular_traslado saca la traslado_entrada del campo destino');
{
  secuencia = 0;
  const esc = correr('anular traslado', [
    ev('traslado_entrada', POT, '12/05/2027', {items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 10}],
      trasladoId: 'T-1', origen: {establecimiento: 'otro', nombre: 'Otro campo', potrero: 'X'}}, 'TE-1'),
    ev('correccion', POT, '12/05/2027', {accion: 'anular_traslado', tipoOriginal: 'traslado_entrada', trasladoId: 'T-1',
      fechaOriginal: '12/05/2027', origenEstablecimiento: 'otro'})
  ], {[POT]: {animales: {['Vacas||' + PROPIO]: 50}}}, {});
  chequear('anular traslado: existencia igual al seed (50)', celda(esc.exist, POT, 'Vacas', PROPIO) === 50);
  chequear('anular traslado: sin columna de entradas', filaDe(esc.rows, 'Vacas').entradas === 0 &&
    !esc.hechos.some(function(h){ return h.clase === 'traslado_entrada'; }));
}

console.log('Prueba 10: final = inicial + Σ columnas, y coincide con existencias propias, en todos los escenarios');
{
  let todosOk = true, detalle = '';
  ESCENARIOS.forEach(function(esc){
    const prop = G.propiosPorCategoria(esc.exist, PROPIOS);
    const cats = {};
    esc.rows.forEach(function(r){ cats[r.categoria] = true; });
    Object.keys(prop).forEach(function(c){ cats[c] = true; });
    Object.keys(cats).forEach(function(c){
      const r = filaDe(esc.rows, c);
      const suma = r.inicial + COLS.reduce(function(s, k){ return s + (r[k] || 0); }, 0);
      const finalOk = r.final === suma;
      const existeOk = (r.final || 0) === (prop[c] || 0);
      if (!finalOk || !existeOk){ todosOk = false; detalle += esc.nombre + ':' + c + ' '; }
    });
  });
  chequear('identidad en ' + ESCENARIOS.length + ' escenarios', todosOk, detalle);
}

console.log('');
console.log(total - fallos + ' OK, ' + fallos + ' MAL (de ' + total + ')');
if (fallos) { console.log('Gestión: hay fallas.'); process.exit(1); }
console.log('Gestión: todo OK.');
