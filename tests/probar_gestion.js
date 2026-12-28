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
  'carga', 'cambioCategoria', 'pasaDeAjeno', 'pasaAAjeno', 'reversiones', 'potreroEliminado'];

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
  const lana = G.lanaDelEjercicio(filas, 2026).kg;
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

const ESTAB = 'Campo de Prueba';
const seedVacas = function(n){ return {[POT]: {animales: {['Vacas||' + PROPIO]: n}}}; };

console.log('Prueba 11: envío y retorno de campo ajeno: la reversión va en la dirección de aplicarAjusteReversion');
{
  secuencia = 0;
  const esc = correr('envio eliminado', [
    ev('envio_campo_ajeno', POT, '01/04/2027', {items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 3}]}),
    ev('correccion', POT, '02/04/2027', {accion: 'eliminar', tipoOriginal: 'envio_campo_ajeno', reversar:
      {tipo: 'retorno_campo_ajeno_ajuste', potrero: POT, items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 3}]}})
  ], seedVacas(10), {});
  chequear('envío eliminado: el potrero vuelve a 10', celda(esc.exist, POT, 'Vacas', PROPIO) === 10,
    String(celda(esc.exist, POT, 'Vacas', PROPIO)));
  chequear('envío eliminado: campoAjeno queda en 0', celda(esc.exist, 'campoAjeno', 'Vacas', PROPIO) === 0,
    String(celda(esc.exist, 'campoAjeno', 'Vacas', PROPIO)));

  secuencia = 0;
  const esc2 = correr('retorno eliminado', [
    ev('envio_campo_ajeno', POT, '01/04/2027', {items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 3}]}),
    ev('retorno_campo_ajeno', POT, '02/04/2027', {items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 3}]}),
    ev('correccion', POT, '03/04/2027', {accion: 'eliminar', tipoOriginal: 'retorno_campo_ajeno', reversar:
      {tipo: 'envio_campo_ajeno_ajuste', potrero: POT, items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 3}]}})
  ], seedVacas(10), {});
  chequear('retorno eliminado: el potrero queda en 7 (el envío sigue)', celda(esc2.exist, POT, 'Vacas', PROPIO) === 7,
    String(celda(esc2.exist, POT, 'Vacas', PROPIO)));
  chequear('retorno eliminado: campoAjeno queda en 3', celda(esc2.exist, 'campoAjeno', 'Vacas', PROPIO) === 3,
    String(celda(esc2.exist, 'campoAjeno', 'Vacas', PROPIO)));
}

console.log('Prueba 12: eliminar con la forma real de la corrección (categoría y cantidad dentro de reversar)');
{
  secuencia = 0;
  const esc = correr('venta eliminada sin categoria arriba', [
    ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2, fin: {kilosPie: 900, importe: 1000}}),
    ev('correccion', POT, '02/10/2026', {tipoOriginal: 'venta', accion: 'eliminar', fechaOriginal: '01/10/2026',
      reversar: {tipo: 'sumar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 2}})
  ], seedVacas(10), {});
  const v = esc.hechos.find(function(h){ return h.clase === 'venta'; });
  chequear('venta sin categoría arriba: kilos e importe se quitan', !!v && v.kilos === null && v.importe === null, JSON.stringify(v));
  const kp = G.kilosProducidos({balance: esc.rows, hechos: esc.hechos, pesos: {Vacas: {ini: 400, fin: 400}}, especie: 'bovino'});
  chequear('venta sin categoría arriba: kgVendidos no la cuenta', cerca(kp.kgVendidos, 0), String(kp.kgVendidos));
  chequear('venta sin categoría arriba: existencia vuelve a 10', celda(esc.exist, POT, 'Vacas', PROPIO) === 10);

  secuencia = 0;
  const esc2 = correr('muerte temporada eliminada sin grupo arriba', [
    ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 5}),
    ev('muerte', POT, '01/10/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 2, grupoTernero: 'temporada'}),
    ev('correccion', POT, '02/10/2026', {tipoOriginal: 'muerte', accion: 'eliminar', fechaOriginal: '01/10/2026',
      reversar: {tipo: 'sumar', potrero: POT, categoria: 'Terneros', dueno: PROPIO, cantidad: 2, grupoTernero: 'temporada'}})
  ], {}, {});
  chequear('muerte sin grupo arriba: sin corrección la muerte cuenta (2)', G.marcacion(
    correr('sin corregir', [
      ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 5}),
      ev('muerte', POT, '01/10/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 2, grupoTernero: 'temporada'})
    ], {}, {}).hechos, 2026, 10).muertosTemporada === 2);
  const m = G.marcacion(esc2.hechos, 2026, 10);
  chequear('muerte sin grupo arriba: marcación no cuenta la muerte eliminada', m.muertosTemporada === 0 && m.marcados === 5,
    JSON.stringify(m));
}

console.log('Prueba 13: dos ventas iguales: al borrar la 2da queda anulada por parecido, sin kilos ni pendientes');
{
  secuencia = 0;
  const esc = correr('dos ventas iguales', [
    ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2, fin: {kilosPie: 900, importe: 1000}}, 'V1'),
    ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2, fin: {kilosPie: 900, importe: 1000}}, 'V2'),
    ev('correccion', POT, '02/10/2026', {tipoOriginal: 'venta', accion: 'eliminar', fechaOriginal: '01/10/2026',
      categoria: 'Vacas', cantidad: 2, dueno: PROPIO, reversar: {tipo: 'sumar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 2}})
  ], seedVacas(10), {});
  const v1 = esc.hechos.find(function(h){ return h.eventId === 'V1'; });
  const v2 = esc.hechos.find(function(h){ return h.eventId === 'V2'; });
  chequear('dos ventas: la 2da queda marcada anulada y la 1ra no', !!v2 && v2.anulado === true && !!v1 && v1.anulado === false);
  const kp = G.kilosProducidos({balance: esc.rows, hechos: esc.hechos, pesos: {Vacas: {ini: 400, fin: 400}}, especie: 'bovino'});
  chequear('dos ventas: kgVendidos cuenta una sola (900)', cerca(kp.kgVendidos, 900), String(kp.kgVendidos));
  chequear('dos ventas: no hay pendientes de la 2da', !esc.pendientes.some(function(p){ return p.eventId === 'V2'; }),
    JSON.stringify(esc.pendientes));
  chequear('dos ventas: 10 - 2 (V1) - 2 (V2) + 2 (reversión de V2) = 8', celda(esc.exist, POT, 'Vacas', PROPIO) === 8,
    String(celda(esc.exist, POT, 'Vacas', PROPIO)));
}

console.log('Prueba 14: consumo con faltante: la reversión suma la cantidad entera (neto 0)');
{
  secuencia = 0;
  const esc = correr('consumo con faltante eliminado', [
    ev('consumo', POT, '10/08/2026', {categoria: 'Ovejas', dueno: '', cantidad: 3, faltante: 2}),
    ev('correccion', POT, '11/08/2026', {accion: 'eliminar', tipoOriginal: 'consumo', fechaOriginal: '10/08/2026',
      reversar: {tipo: 'sumar', potrero: POT, categoria: 'Ovejas', dueno: '', cantidad: 3, faltante: 2}})
  ], {[POT]: {animales: {'Ovejas': 10}}}, {});
  chequear('consumo eliminado: existencia vuelve a 10 (neto 0)', celda(esc.exist, POT, 'Ovejas', '') === 10,
    String(celda(esc.exist, POT, 'Ovejas', '')));
  const r = filaDe(esc.rows, 'Ovejas');
  chequear('consumo eliminado: consumo -3 y reversiones +3', r.consumo === -3 && r.reversiones === 3, JSON.stringify(r));
}

console.log('Prueba 15: vecino_muerte y muerte_desaparecido dejan de contar al borrarse');
{
  const muertesVecino = [
    ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 5}),
    ev('vecino_muerte', ESTAB, '01/10/2026', {vecino: 'Juan', categoria: 'Terneros', dueno: PROPIO, cantidad: 2, grupoTernero: 'temporada'}, 'VM')
  ];
  secuencia = 0;
  const sin = correr('vecino_muerte sin borrar', muertesVecino.slice(), {}, {});
  chequear('vecino_muerte sin borrar: cuenta 2 muertes de temporada', G.marcacion(sin.hechos, 2026, 10).muertosTemporada === 2);

  secuencia = 0;
  const corr = correr('vecino_muerte borrada por parecido', [
    ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 5}),
    ev('vecino_muerte', ESTAB, '01/10/2026', {vecino: 'Juan', categoria: 'Terneros', dueno: PROPIO, cantidad: 2, grupoTernero: 'temporada'}),
    ev('correccion', ESTAB, '02/10/2026', {accion: 'vecino_eliminar', tipoOriginal: 'vecino_muerte', fechaOriginal: '01/10/2026',
      reversar: {tipo: 'vecino_ajuste', vecino: 'Juan', categoria: 'Terneros', dueno: PROPIO, cantidad: 2, potrero: null,
        potreroDelta: 0, vecinoDelta: 2, grupoTernero: 'temporada'}})
  ], {}, {});
  const mc = G.marcacion(corr.hechos, 2026, 10);
  chequear('vecino_muerte por parecido: muertosTemporada 0 y marcados 5', mc.muertosTemporada === 0 && mc.marcados === 5, JSON.stringify(mc));
  chequear('vecino_muerte por parecido: el vecino queda en 0', celda(corr.exist, 'vecino:juan', 'Terneros', PROPIO) === 0);

  secuencia = 0;
  const conId = correr('vecino_muerte borrada con eventIdOriginal', [
    ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 5}),
    ev('vecino_muerte', ESTAB, '01/10/2026', {vecino: 'Juan', categoria: 'Terneros', dueno: PROPIO, cantidad: 2, grupoTernero: 'temporada'}, 'VM'),
    ev('correccion', ESTAB, '02/10/2026', {accion: 'vecino_eliminar', tipoOriginal: 'vecino_muerte', eventIdOriginal: 'VM',
      reversar: {tipo: 'vecino_ajuste', vecino: 'Juan', categoria: 'Terneros', dueno: PROPIO, cantidad: 2, potrero: null,
        potreroDelta: 0, vecinoDelta: 2, grupoTernero: 'temporada'}})
  ], {}, {});
  chequear('vecino_muerte con id: muertosTemporada 0', G.marcacion(conId.hechos, 2026, 10).muertosTemporada === 0);

  // Forma real de la corrección de un cierre de caso (datosCorreccionDeCaso): reversar null, casoId y cantidad,
  // sin categoría arriba y sin eventIdOriginal. El original se busca por casoId.
  secuencia = 0;
  const desap = correr('muerte_desaparecido borrada por casoId', [
    ev('desaparecido', POT, '05/04/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, casoId: 'C-2'}),
    ev('muerte_desaparecido', POT, '06/04/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, casoId: 'C-2'}, 'MD'),
    ev('correccion', POT, '07/04/2027', {accion: 'eliminar', tipoOriginal: 'muerte_desaparecido', fechaOriginal: '06/04/2027',
      reversar: null, casoId: 'C-2', cantidad: 1})
  ], seedVacas(10), {});
  const md = desap.hechos.find(function(h){ return h.eventId === 'MD'; });
  chequear('muerte_desaparecido borrada por casoId: deja de ser muerte y queda anulada', !!md && md.esMuerte === false && md.anulado === true, JSON.stringify(md));
  chequear('muerte_desaparecido borrada por casoId: sin pendientes', desap.pendientes.length === 0, JSON.stringify(desap.pendientes));
  chequear('muerte_desaparecido borrada por casoId: el desaparecido sigue (existencia 9) y no hay muerte', celda(desap.exist, POT, 'Vacas', PROPIO) === 9 &&
    G.marcacion(desap.hechos, 2026, 10).muertosTemporada === 0, String(celda(desap.exist, POT, 'Vacas', PROPIO)));

  // Segundo caso: con eventIdOriginal la anulación va por id, sin buscar.
  secuencia = 0;
  const desapId = correr('muerte_desaparecido borrada con eventIdOriginal', [
    ev('desaparecido', POT, '05/04/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, casoId: 'C-3'}),
    ev('muerte_desaparecido', POT, '06/04/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, casoId: 'C-3'}, 'MD3'),
    ev('correccion', POT, '07/04/2027', {accion: 'eliminar', tipoOriginal: 'muerte_desaparecido', eventIdOriginal: 'MD3',
      fechaOriginal: '06/04/2027', reversar: null, casoId: 'C-3', cantidad: 1})
  ], seedVacas(10), {});
  chequear('muerte_desaparecido con eventIdOriginal: no queda muerte ni pendientes',
    !desapId.hechos.some(function(h){ return h.esMuerte; }) && desapId.pendientes.length === 0, JSON.stringify(desapId.pendientes));
}

console.log('Prueba 16: completar_datos y eliminar usan banderas separadas; el dato va solo al hecho principal');
{
  secuencia = 0;
  const esc = correr('completar la 2da y borrar la 2da', [
    ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2}, 'G1'),
    ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2}, 'G2'),
    ev('correccion', POT, '02/10/2026', {accion: 'completar_datos', tipoOriginal: 'venta', categoria: 'Vacas', cantidad: 2,
      dueno: PROPIO, fechaOriginal: '01/10/2026', fin: {kilosPie: 900, importe: 1000}}),
    ev('correccion', POT, '03/10/2026', {tipoOriginal: 'venta', accion: 'eliminar', fechaOriginal: '01/10/2026',
      categoria: 'Vacas', cantidad: 2, dueno: PROPIO, reversar: {tipo: 'sumar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 2}})
  ], seedVacas(10), {});
  const g1 = esc.hechos.find(function(h){ return h.eventId === 'G1'; });
  const g2 = esc.hechos.find(function(h){ return h.eventId === 'G2'; });
  chequear('completar 2da y borrar 2da: queda la 1ra y la 2da anulada', !!g1 && g1.anulado === false && !!g2 && g2.anulado === true);
  chequear('completar 2da y borrar 2da: la 1ra no tiene los datos completados', !!g1 && g1.kilos === null && g1.importe === null,
    JSON.stringify(g1));
  const kp = G.kilosProducidos({balance: esc.rows, hechos: esc.hechos, pesos: {Vacas: {ini: 400, fin: 400}}, especie: 'bovino'});
  chequear('completar 2da y borrar 2da: kgVendidos no toma los 900 de la 2da (solo estimado 800)', cerca(kp.kgVendidos, 800),
    String(kp.kgVendidos));

  secuencia = 0;
  const multi = correr('venta de 2 items completada', [
    ev('venta', POT, '01/10/2026', {items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 2},
      {categoria: 'Vaquillonas 1-2 años', dueno: PROPIO, cantidad: 1}]}, 'MI'),
    ev('correccion', POT, '02/10/2026', {accion: 'completar_datos', tipoOriginal: 'venta', eventIdOriginal: 'MI',
      fin: {kilosPie: 900, importe: 1000}})
  ], {[POT]: {animales: {['Vacas||' + PROPIO]: 10, ['Vaquillonas 1-2 años||' + PROPIO]: 10}}}, {});
  const hs = multi.hechos.filter(function(h){ return h.eventId === 'MI' && h.clase === 'venta'; });
  chequear('venta de 2 items: los kilos del evento suman 900 (no 1800)',
    hs.reduce(function(s, h){ return s + (h.kilos || 0); }, 0) === 900, JSON.stringify(hs));
  chequear('venta de 2 items: sin pendiente sin_kilos del segundo item',
    !multi.pendientes.some(function(p){ return p.eventId === 'MI' && p.motivo === 'sin_kilos'; }), JSON.stringify(multi.pendientes));
}

console.log('Prueba 17: parsearFecha acepta offsets (+00, +00:00, -03, -03:00, +0000) y la fecha va como viene escrita');
{
  chequear('offset +00 con espacio', G.parsearFecha('2026-07-01 10:00:00+00') === '2026-07-01');
  chequear('offset +00:00 con T', G.parsearFecha('2026-07-01T10:00:00+00:00') === '2026-07-01');
  chequear('offset -03', G.parsearFecha('2026-06-30 23:30:00-03') === '2026-06-30');
  chequear('offset -03:00 no mueve la fecha', G.parsearFecha('2026-06-30T23:30:00-03:00') === '2026-06-30');
  chequear('offset +0000 y fracción de segundo', G.parsearFecha('2026-07-01T00:30:00.123+0000') === '2026-07-01');
  chequear('offset -03:00 cruza el ejercicio (2025)', G.ejercicioDe('2026-06-30T23:30:00-03:00') === 2025);
  chequear('offset sin dos dígitos no pasa', G.parsearFecha('2026-07-01 10:00:00+0') === null);

  secuencia = 0;
  const esc = correr('seed aplicado aunque el evento sea anterior a fechaSeed', [
    ev('venta', POT, '01/06/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, fin: {kilosPie: 400, importe: 500}})
  ], seedVacas(10), {fechaSeed: '2026-08-20'});
  chequear('fechaSeed es informativo: el seed cuenta siempre (10 - 1 = 9)', celda(esc.exist, POT, 'Vacas', PROPIO) === 9,
    String(celda(esc.exist, POT, 'Vacas', PROPIO)));
}

console.log('Prueba 18: normVecino conserva la ñ: "Peña" y "Pena" son vecinos distintos');
{
  secuencia = 0;
  const esc = correr('vecinos con ñ', [
    ev('vecino_paso', POT, '01/08/2026', {vecino: 'Peña', categoria: 'Vacas', dueno: PROPIO, cantidad: 2}),
    ev('vecino_paso', POT, '02/08/2026', {vecino: 'Pena', categoria: 'Vacas', dueno: PROPIO, cantidad: 3}),
    ev('vecino_paso', POT, '03/08/2026', {vecino: 'PEÑA ', categoria: 'Vacas', dueno: PROPIO, cantidad: 1})
  ], seedVacas(10), {});
  chequear('Peña y Pena separados; PEÑA con espacio se une a Peña',
    celda(esc.exist, 'vecino:peña', 'Vacas', PROPIO) === 3 && celda(esc.exist, 'vecino:pena', 'Vacas', PROPIO) === 3,
    JSON.stringify(esc.exist));
}

console.log('Prueba 19: marcación cuenta solo animales de dueños propios');
{
  secuencia = 0;
  const esc = correr('marcacion propios', [
    ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 6}),
    ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: AJENO, cantidad: 4}),
    ev('muerte', POT, '01/10/2026', {categoria: 'Terneros', dueno: AJENO, cantidad: 1, grupoTernero: 'temporada'})
  ], {}, {});
  const m = G.marcacion(esc.hechos, 2026, 10);
  chequear('marcación: 6 nacidos propios, 0 muertos propios', m.nacidos === 6 && m.muertosTemporada === 0 && m.marcados === 6,
    JSON.stringify(m));
}

console.log('Prueba 20: pendientes del período: carga_en_periodo y potrero_eliminado_con_animales');
{
  secuencia = 0;
  const esc = correr('cargas en el periodo', [
    ev('ingreso', POT, '10/07/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 3}),
    ev('movimiento_multi', POT, '15/07/2026', {destino: POT, items: [{categoria: 'Vacas', dueno: PROPIO, duenoDestino: AJENO, cantidad: 1}]}),
    ev('ingreso', POT, '01/06/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2})
  ], {}, {cargaHasta: '2026-08-20'});
  const cp = G.pendientesDelPeriodo(esc.hechos, esc.opts, DESDE, HASTA).filter(function(p){ return p.motivo === 'carga_en_periodo'; });
  chequear('carga en período: 2 pendientes (ingreso y cambio de dueño de carga), no la de antes del período',
    cp.length === 2 && cp.some(function(p){ return p.tipo === 'ingreso'; }) && cp.some(function(p){ return p.tipo === 'movimiento_multi'; }),
    JSON.stringify(cp));

  const POT2 = 'Potrero Dos';
  secuencia = 0;
  const pe = correr('potrero eliminado con animales', [
    ev('potrero_eliminado', POT2, '15/03/2027', {potrero: POT2}),
    ev('potrero_eliminado', 'Vacio', '16/03/2027', {potrero: 'Vacio'}),
    ev('ingreso', POT2, '20/03/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 4})
  ], {[POT2]: {animales: {['Vacas||' + PROPIO]: 10, 'Ovejas': 5, ['Novillos 2-3 años||' + AJENO]: 3}}, 'Vacio': {animales: {}}}, {});
  const pp = G.pendientesDelPeriodo(pe.hechos, pe.opts, DESDE, HASTA).filter(function(p){ return p.motivo === 'potrero_eliminado_con_animales'; });
  chequear('potrero eliminado con animales: 1 pendiente, 15 propios y 3 ajenos por separado (el vacío no cuenta)',
    pp.length === 1 && pp[0].potrero === POT2 && pp[0].propios === 15 && pp[0].ajenos === 3 && pp[0].animales === undefined,
    JSON.stringify(pp));
  chequear('potrero eliminado: sus animales salen de existencias', pe.exist[POT2] === undefined, JSON.stringify(pe.exist[POT2]));
  const bal = G.balance(pe.hechos, pe.opts, DESDE, HASTA, null);
  chequear('potrero eliminado: columna potreroEliminado -10 en Vacas y balance cierra en 0',
    filaDe(bal, 'Vacas').potreroEliminado === -10 && filaDe(bal, 'Vacas').final === 0, JSON.stringify(filaDe(bal, 'Vacas')));
  chequear('potrero eliminado: Ovejas cierra en 0 (perdidas -5)', filaDe(bal, 'Ovejas').final === 0 && filaDe(bal, 'Ovejas').potreroEliminado === -5);
  ESCENARIOS.push(pe);
}

console.log('Prueba 21: venta de res (2ª) no usa fin.kilos como kilos en pie');
{
  secuencia = 0;
  const esc = correr('kilos de venta', [
    ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2, fin: {kilosRes: 500, rendimiento: 0.5, kilos: 500, importe: 1000}}, 'K1'),
    ev('venta', POT, '02/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, fin: {kilosRes: 300, kilos: 300, importe: 600}}, 'K2'),
    ev('venta', POT, '03/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1, fin: {kilos: 700, importe: 1400}}, 'K3')
  ], seedVacas(10), {});
  const k1 = esc.hechos.find(function(h){ return h.eventId === 'K1'; });
  const k2 = esc.hechos.find(function(h){ return h.eventId === 'K2'; });
  const k3 = esc.hechos.find(function(h){ return h.eventId === 'K3'; });
  chequear('2ª con rendimiento: kilos en pie = kilosRes / rendimiento = 1000', !!k1 && k1.kilos === 1000, String(k1 && k1.kilos));
  chequear('2ª sin rendimiento: no usa kilos de res (queda null y pendiente)', !!k2 && k2.kilos === null &&
    esc.pendientes.some(function(p){ return p.eventId === 'K2' && p.motivo === 'sin_kilos'; }), String(k2 && k2.kilos));
  chequear('1ª sin kilosPie: fin.kilos sí es en pie (700)', !!k3 && k3.kilos === 700, String(k3 && k3.kilos));
}

console.log('Prueba 22: ugDelMes sale de existencias() armadas desde eventos');
{
  const seed = {[POT]: {animales: {['Vacas||' + PROPIO]: 50, ['Vaquillonas 1-2 años||' + PROPIO]: 10,
    'Ovejas': 100, ['Novillos 2-3 años||' + AJENO]: 20}}};
  secuencia = 0;
  const esc = correr('ug desde eventos', [
    ev('nacimiento', POT, '15/10/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 40})
  ], seed, {});
  const ex = G.existencias(esc.hechos, seed, '2026-11-30');
  const ug = G.ugDelMes(ex, '2026-11-30', {}, PROPIOS);
  chequear('ugDelMes desde eventos: 97 UG totales y 18 ajenas', cerca(ug.total, 97) && cerca(ug.ajena, 18),
    JSON.stringify(ug));
}

console.log('Prueba 23: el módulo carga como UMD en un contexto sin module/exports');
{
  const vm = require('vm'), fs = require('fs');
  const fuente = fs.readFileSync(require.resolve('../gestion/calculo.js'), 'utf8');
  const ctxGlobal = {};
  vm.createContext(ctxGlobal);
  vm.runInContext(fuente, ctxGlobal);
  chequear('sin window ni module: expone Gestion en el global del contexto',
    !!ctxGlobal.Gestion && typeof ctxGlobal.Gestion.armarHechos === 'function' && typeof ctxGlobal.Gestion.ugDelMes === 'function');
  chequear('Gestion del contexto parsea fechas', !!ctxGlobal.Gestion && ctxGlobal.Gestion.parsearFecha('1/7/2026') === '2026-07-01');
  const ctxWindow = {};
  ctxWindow.window = ctxWindow;
  vm.createContext(ctxWindow);
  vm.runInContext(fuente, ctxWindow);
  chequear('con window: expone Gestion en window', !!ctxWindow.Gestion && typeof ctxWindow.Gestion.balance === 'function');
}

console.log('Prueba 24: identidad final = inicial + Σ columnas = existencias propias, también en los escenarios nuevos');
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
      if (r.final !== suma || (r.final || 0) !== (prop[c] || 0)) { todosOk = false; detalle += esc.nombre + ':' + c + ' '; }
    });
  });
  chequear('identidad en ' + ESCENARIOS.length + ' escenarios (incluidos los nuevos)', todosOk, detalle);
}

console.log('Prueba 25: animales propios perdidos con un potrero eliminado no bajan la producción (kgPotreroEliminado)');
{
  const pesos = {Vacas: {ini: 400, fin: 400}, Terneros: {ini: 170, fin: 170}};
  const POT2 = 'Potrero Dos';
  const venta = function(){ return ev('venta', POT, '01/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2, fin: {kilosPie: 800, importe: 1600}}); };
  const nacer = function(){ return ev('nacimiento', POT, '01/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 2}); };
  secuencia = 0;
  const sin = correr('produccion sin potrero eliminado', [nacer(), venta()], {[POT]: {animales: {['Vacas||' + PROPIO]: 10}}}, {});
  secuencia = 0;
  const con = correr('produccion con potrero eliminado', [nacer(), venta(),
    ev('potrero_eliminado', POT2, '15/03/2027', {potrero: POT2})],
    {[POT]: {animales: {['Vacas||' + PROPIO]: 10}}, [POT2]: {animales: {['Vacas||' + PROPIO]: 10}}}, {});
  const kpSin = G.kilosProducidos({balance: sin.rows, hechos: sin.hechos, pesos: pesos, especie: 'bovino'});
  const kpCon = G.kilosProducidos({balance: con.rows, hechos: con.hechos, pesos: pesos, especie: 'bovino'});
  // 800 kg vendidos + (8 vacas x 400 + 2 terneros x 170 - 10 vacas x 400) = 800 - 460 = 340 kg, con y sin el potrero.
  chequear('potrero eliminado: la producción es la misma con y sin el potrero (340 kg)',
    cerca(kpSin.produccion, 340) && cerca(kpCon.produccion, kpSin.produccion), kpSin.produccion + ' / ' + kpCon.produccion);
  chequear('potrero eliminado: kgPotreroEliminado = 10 animales x 400 kg = 4.000 kg (0 sin el potrero)',
    cerca(kpCon.kgPotreroEliminado, 4000) && cerca(kpSin.kgPotreroEliminado, 0), kpCon.kgPotreroEliminado + ' / ' + kpSin.kgPotreroEliminado);
  chequear('potrero eliminado: queda marcado en estimados (motivo potrero_eliminado, n 10)',
    kpCon.estimados.some(function(e){ return e.motivo === 'potrero_eliminado' && e.n === 10 && e.categoria === 'Vacas'; }),
    JSON.stringify(kpCon.estimados));
  // Con pesos distintos (Vacas 380 -> 420): la producción con el potrero borrado tiene que ser la misma que si sus 10
  // vacas siguieran en el campo (no se borra el potrero).
  const pesos2 = {Vacas: {ini: 380, fin: 420}, Terneros: {ini: 170, fin: 170}};
  secuencia = 0;
  const siguen = correr('produccion con el potrero sin borrar', [nacer(), venta()],
    {[POT]: {animales: {['Vacas||' + PROPIO]: 10}}, [POT2]: {animales: {['Vacas||' + PROPIO]: 10}}}, {});
  const kpSiguen = G.kilosProducidos({balance: siguen.rows, hechos: siguen.hechos, pesos: pesos2, especie: 'bovino'});
  const kpCon2 = G.kilosProducidos({balance: con.rows, hechos: con.hechos, pesos: pesos2, especie: 'bovino'});
  chequear('potrero eliminado con pesos distintos: misma producción que si los animales siguieran (peso final)',
    cerca(kpCon2.produccion, kpSiguen.produccion) && cerca(kpCon2.kgPotreroEliminado, 4200),
    kpCon2.produccion + ' / ' + kpSiguen.produccion + ' / ' + kpCon2.kgPotreroEliminado);
  chequear('potrero eliminado: el pendiente lo reporta con propios 10 y ajenos 0',
    G.pendientesDelPeriodo(con.hechos, con.opts, DESDE, HASTA).some(function(p){
      return p.motivo === 'potrero_eliminado_con_animales' && p.propios === 10 && p.ajenos === 0; }));
}

// Lluvia del ejercicio (lluviaDelEjercicio): alta, edición de mm y de fecha, baja, y el corte del ejercicio.
{
  const L = function(id, fecha, mm){ return {id: 0, event_id: 'l' + id, tipo: 'lluvia', potrero: ESTAB, detalle: {id: id, mm: mm}, fecha_cliente: fecha, creado_en: '2026-' + String(id).padStart(2, '0')}; };
  const LE = function(id, det){ return {id: 0, event_id: 'le' + id, tipo: 'lluvia_editada', potrero: ESTAB, detalle: Object.assign({id: id}, det), fecha_cliente: null, creado_en: '2027-01-' + String(id).padStart(2, '0')}; };
  const LD = function(id){ return {id: 0, event_id: 'ld' + id, tipo: 'lluvia_eliminada', potrero: ESTAB, detalle: {id: id}, fecha_cliente: null, creado_en: '2027-02-' + String(id).padStart(2, '0')}; };
  const filas = [L(1, '2026-08-10', 12), L(2, '2026-12-01', 30.5), L(3, '2027-07-02', 99), L(4, '2026-06-30', 50)];
  chequear('lluvia: suma de los mm del ejercicio 2026-27 (el 30/6 y el 2/7/2027 quedan afuera)',
    cerca(G.lluviaDelEjercicio(filas, 2026), 42.5), G.lluviaDelEjercicio(filas, 2026));
  const editada = filas.concat([LE(2, {mm: 10})]);
  chequear('lluvia: editar los mm pisa el valor original',
    cerca(G.lluviaDelEjercicio(editada, 2026), 22), G.lluviaDelEjercicio(editada, 2026));
  const movida = filas.concat([LE(2, {fecha: '2027-08-01'})]);
  chequear('lluvia: editar la fecha la saca del ejercicio 2026-27 y la pasa al 2027-28 (fecha nueva)',
    cerca(G.lluviaDelEjercicio(movida, 2026), 12) && cerca(G.lluviaDelEjercicio(movida, 2027), 99 + 30.5), G.lluviaDelEjercicio(movida, 2026));
  const borrada = filas.concat([LD(1)]);
  chequear('lluvia: eliminar la quita del total',
    cerca(G.lluviaDelEjercicio(borrada, 2026), 30.5), G.lluviaDelEjercicio(borrada, 2026));
  chequear('lluvia: sin filas da 0',
    G.lluviaDelEjercicio([], 2026) === 0);
}

console.log('Prueba 26: arranque (seed + carga hasta cargaHasta, sin lo que no es carga) y balance con la carga en el inicial');
{
  const seed22 = {[POT]: {animales: {['Vacas||' + PROPIO]: 50}}};
  const filas22 = [
    ev('venta', POT, '10/06/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 2, fin: {kilosPie: 800, importe: 1600}}),
    ev('ingreso', POT, '11/09/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 5}),
    ev('nacimiento', POT, '15/09/2026', {categoria: 'Terneros', dueno: PROPIO, cantidad: 3})
  ];
  const o22 = Object.assign({}, OPC, {seed: seed22, cargaHasta: '2026-09-30'});
  const arm22 = G.armarHechos(filas22, o22);
  const arr22 = G.propiosPorCategoria(G.existenciasArranque(arm22.hechos, seed22, DESDE, '2026-09-30'), PROPIOS);
  chequear('arranque: seed + ingreso de la carga, y la venta anterior al 1/7 cuenta (53 vacas)', arr22.Vacas === 53, JSON.stringify(arr22));
  chequear('arranque: el nacimiento de la ventana no entra (no es carga)', arr22.Terneros === undefined, JSON.stringify(arr22));
  const bal22 = G.balance(arm22.hechos, Object.assign({cargaEnInicial: true}, o22), DESDE, HASTA, arr22);
  chequear('balance 2026-27: la columna carga queda en 0 (la carga ya está en el inicial)', filaDe(bal22, 'Vacas').carga === 0, String(filaDe(bal22, 'Vacas').carga));
  chequear('balance: el nacimiento de la ventana va a nacimientos (3)', filaDe(bal22, 'Terneros').nacimientos === 3, String(filaDe(bal22, 'Terneros').nacimientos));
  chequear('balance: inicial de vacas = 53 (arranque)', filaDe(bal22, 'Vacas').inicial === 53, String(filaDe(bal22, 'Vacas').inicial));
  const prop22 = G.propiosPorCategoria(G.existencias(arm22.hechos, seed22, HASTA), PROPIOS);
  chequear('balance: identidad, final = existencias propias al cierre por categoría',
    bal22.every(function(r){ return r.final === (prop22[r.categoria] || 0); }), JSON.stringify(bal22.map(function(r){ return [r.categoria, r.final]; })));
  const sinCarga = G.balance(arm22.hechos, Object.assign({}, o22), DESDE, HASTA, null);
  chequear('sin la opción cargaEnInicial la carga se cuenta en su columna (5), como antes', filaDe(sinCarga, 'Vacas').carga === 5, String(filaDe(sinCarga, 'Vacas').carga));
}

console.log('Prueba 27: mortandad = muertes propias ÷ existencia propia promedio de los meses cerrados (formulas.md §5)');
{
  const seed23 = {[POT]: {animales: {['Vacas||' + PROPIO]: 100}}};
  const hs23 = G.armarHechos([ev('muerte', POT, '15/10/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 10})],
    Object.assign({}, OPC, {seed: seed23})).hechos;
  const prom23 = G.existenciaPropiaPromedio(hs23, seed23, ['2026-09-30', '2026-10-31'], PROPIOS);
  chequear('existencia promedio: (100 al 30/9 + 90 al 31/10) ÷ 2 = 95', cerca(prom23, 95), String(prom23));
  chequear('mortandad: 10 muertes ÷ 95 de promedio = 10,53 %', cerca(G.mortandad(10, prom23), 10 / 95 * 100), String(G.mortandad(10, prom23)));
  chequear('mortandad no se calcula sobre la existencia inicial (100): eso daría 10 %', Math.abs(G.mortandad(10, prom23) - 10) > 0.5);
  chequear('sin meses cerrados la existencia promedio es null', G.existenciaPropiaPromedio(hs23, seed23, [], PROPIOS) === null);
  chequear('sin existencia promedio la mortandad es null (falta, no 0)', G.mortandad(10, null) === null);
  chequear('sin muertes la mortandad es 0', G.mortandad(0, 95) === 0);
}

console.log('Prueba 28: inicial de un ejercicio que no es el arranque (2027) = existencia del 30/6 del año, no el corte de carga');
{
  const seed27 = {[POT]: {animales: {['Vacas||' + PROPIO]: 100}}};
  const h = (fecha, delta, clase) => ({fecha, ejercicio: G.ejercicioDe(fecha), eventId: 'p28-' + fecha + clase, tipo: 'x',
    clase, lugar: POT, categoria: 'Vacas', dueno: PROPIO, delta, n: Math.abs(delta), propio: true, anulado: false, esMuerte: false});
  const hs27 = [h('2026-10-05', 5, 'nacimiento'), h('2027-02-01', -7, 'venta'), h('2027-07-02', -3, 'muerte')];
  const i27 = G.inicialPropios(hs27, seed27, PROPIOS, 2027, '2026-09-30', {Vacas: 2}, false);
  chequear('2027: inicial = existencia del 30/6/2027 (100 + 5 - 7 = 98)', i27.Vacas === 98, JSON.stringify(i27));
  chequear('2027: no resta el tramo manual del arranque (solo 2026 lo resta)', i27.Vacas === 98 && G.inicialPropios(hs27, seed27, PROPIOS, 2027, '2026-09-30', {}, false).Vacas === 98);
  chequear('2027: no usa el corte de carga (105 = existencia al 30/9/2026)', i27.Vacas !== 105);
  const i26 = G.inicialPropios(hs27, seed27, PROPIOS, 2026, '2026-09-30', {Vacas: 2}, true);
  chequear('2026 (arranque): foto de la carga (100) menos el tramo manual (2) = 98', i26.Vacas === 98, JSON.stringify(i26));
  const i26sin = G.inicialPropios(hs27, seed27, PROPIOS, 2026, '2026-09-30', {}, true);
  chequear('2026 sin tramo: inicial = foto de la carga (100)', i26sin.Vacas === 100, JSON.stringify(i26sin));
  const i27ej = G.inicialPropios([], seed27, PROPIOS, 2027, '2026-09-30', {}, false);
  chequear('2027 sin hechos: inicial = seed (100)', i27ej.Vacas === 100, JSON.stringify(i27ej));
}

console.log('Prueba 29: corrección de un tipo que el motor no conoce, sin original en el registro, no revierte: queda pendiente (correccion_sin_original)');
{
  secuencia = 0;
  const seedV = seedVacas(20);
  const aj = correr('ajuste sin original', [
    ev('correccion', POT, '02/04/2027', {accion: 'eliminar', tipoOriginal: 'ajuste_manual', fechaOriginal: '01/04/2027',
      categoria: 'Vacas', cantidad: 35, dueno: PROPIO,
      reversar: {tipo: 'restar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 35}})
  ], seedV, {});
  chequear('sin original: no aplica la reversión (existencia queda en 20, no en -15)', celda(aj.exist, POT, 'Vacas', PROPIO) === 20,
    String(celda(aj.exist, POT, 'Vacas', PROPIO)));
  chequear('sin original: no hay hechos de reversión', aj.hechos.filter(function(h){ return h.clase === 'reversion'; }).length === 0);
  const p = aj.pendientes.filter(function(x){ return x.motivo === 'correccion_sin_original'; });
  chequear('sin original: un pendiente correccion_sin_original', p.length === 1, JSON.stringify(aj.pendientes));
  chequear('sin original: el pendiente trae fecha, potrero, categoria, cantidad y tipoOriginal',
    !!p[0] && p[0].fecha === '2027-04-01' && p[0].potrero === POT && p[0].categoria === 'Vacas' && p[0].cantidad === 35 &&
    p[0].tipoOriginal === 'ajuste_manual', JSON.stringify(p[0]));
  chequear('sin original: no cae en correccion_sin_datos', !aj.pendientes.some(function(x){ return x.motivo === 'correccion_sin_datos'; }));
}
{
  // El mismo ajuste con su original en el registro (eventIdOriginal presente): se anula por id, sin pendiente.
  secuencia = 0;
  const aj2 = correr('ajuste con original', [
    ev('ajuste_manual', POT, '01/04/2027', {categoria: 'Vacas', cantidad: 5, dueno: PROPIO}, 'AJ-1'),
    ev('correccion', POT, '02/04/2027', {accion: 'eliminar', tipoOriginal: 'ajuste_manual', eventIdOriginal: 'AJ-1',
      fechaOriginal: '01/04/2027', categoria: 'Vacas', cantidad: 5, dueno: PROPIO,
      reversar: {tipo: 'restar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 5}})
  ], seedVacas(20), {});
  chequear('ajuste con original en el registro: no queda correccion_sin_original',
    !aj2.pendientes.some(function(x){ return x.motivo === 'correccion_sin_original'; }), JSON.stringify(aj2.pendientes));
  chequear('ajuste con original en el registro: el original no queda pendiente como tipo desconocido',
    !aj2.pendientes.some(function(x){ return x.motivo === 'tipo_desconocido'; }), JSON.stringify(aj2.pendientes));
}

console.log('Prueba 30: original y reversión anulados por parecido salen de las columnas; una reversión sin par sigue en reversiones');
{
  secuencia = 0;
  const seedC = seedVacas(20);
  const par = correr('compra de prueba borrada', [
    ev('compra', POT, '01/03/2027', {categoria: 'Vacas', dueno: PROPIO, cantidad: 211, fin: {kilosPie: 40000, importe: 90000}}, 'C-T'),
    ev('correccion', POT, '02/03/2027', {accion: 'eliminar', tipoOriginal: 'compra', fechaOriginal: '01/03/2027',
      categoria: 'Vacas', cantidad: 211, dueno: PROPIO,
      reversar: {tipo: 'restar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 211}})
  ], seedC, {});
  const fp = filaDe(par.rows, 'Vacas');
  chequear('par: compras en 0 (no +211)', fp.compras === 0, String(fp.compras));
  chequear('par: reversiones en 0 (no -211)', fp.reversiones === 0, String(fp.reversiones));
  chequear('par: existencia final sigue igual al seed (20)', fp.final === 20 && celda(par.exist, POT, 'Vacas', PROPIO) === 20, String(fp.final));
  chequear('par: identidad final = inicial + Σ columnas', fp.final === COLS.reduce(function(s, k){ return s + fp[k]; }, fp.inicial));

  secuencia = 0;
  const suelta = correr('reversión sin par', [
    ev('correccion', POT, '02/03/2027', {accion: 'eliminar', tipoOriginal: 'venta', fechaOriginal: '01/03/2027',
      categoria: 'Vacas', cantidad: 5, dueno: PROPIO,
      reversar: {tipo: 'sumar', potrero: POT, categoria: 'Vacas', dueno: PROPIO, cantidad: 5}})
  ], seedC, {});
  const fs = filaDe(suelta.rows, 'Vacas');
  chequear('sin par: la reversión queda en reversiones (+5)', fs.reversiones === 5, String(fs.reversiones));
  chequear('sin par: final = 25 (identidad con existencias)', fs.final === 25 && celda(suelta.exist, POT, 'Vacas', PROPIO) === 25, String(fs.final));
}

console.log('Prueba 31: lana: esquilas sin kg se cuentan aparte (no suman 0 como si hubiera lana)');
{
  const esq = function(id, fecha, lana){ secuencia++; return {id: secuencia, event_id: 'E' + id, establecimiento: 'campo_prueba',
    tipo: 'esquila', potrero: POT, detalle: {id: id, lana: lana}, fecha_cliente: fecha,
    creado_en: new Date(Date.UTC(2026, 8, 1) + secuencia * 1000).toISOString()}; };
  const sol = G.lanaDelEjercicio([esq('e1', '15/11/2026', [{tipo: 'vellon', bultos: 10, kg: 400}])], 2026);
  chequear('lana: una esquila con kg → kg 400, esquilas 1, sin kg 0', sol.kg === 400 && sol.esquilas === 1 && sol.esquilasSinKg === 0, JSON.stringify(sol));
  const vacia = G.lanaDelEjercicio([esq('e2', '15/11/2026', [])], 2026);
  chequear('lana: esquila con lana vacía → sin kg 1, kg 0', vacia.esquilas === 1 && vacia.esquilasSinKg === 1 && vacia.kg === 0, JSON.stringify(vacia));
  const nula = G.lanaDelEjercicio([esq('e3', '15/11/2026', [{tipo: 'vellon', bultos: 3, kg: null}])], 2026);
  chequear('lana: kg null → sin kg 1', nula.esquilas === 1 && nula.esquilasSinKg === 1 && nula.kg === 0, JSON.stringify(nula));
  const mix = G.lanaDelEjercicio([esq('e4', '15/11/2026', [{tipo: 'vellon', bultos: 2, kg: 100}]), esq('e5', '20/11/2026', [])], 2026);
  chequear('lana: mezcla → kg 100, esquilas 2, sin kg 1', mix.kg === 100 && mix.esquilas === 2 && mix.esquilasSinKg === 1, JSON.stringify(mix));
  const otro = G.lanaDelEjercicio([esq('e6', '01/11/2025', [{kg: 50}])], 2026);
  chequear('lana: esquila de otro ejercicio no cuenta', otro.esquilas === 0 && otro.kg === 0, JSON.stringify(otro));
  const sinEsq = G.lanaDelEjercicio([], 2026);
  chequear('lana: sin esquilas → 0 y no falta nada', sinEsq.esquilas === 0 && sinEsq.esquilasSinKg === 0 && sinEsq.kg === 0, JSON.stringify(sinEsq));
}

// Potreros renombrados (config nombresViejosPotrero de María Laura: 'Cerro' -> 'Rincon'). La app traduce el nombre
// viejo en row.potrero y detalle.destino; el motor tiene que hacer lo mismo si recibe opciones.nombresViejos.
{
  const seedRincon = {Rincon: {animales: {['Vacas||' + PROPIO]: 5}}};
  const muerteCerro = [ev('muerte', 'Cerro', '10/09/2026', {categoria: 'Vacas', dueno: PROPIO, cantidad: 1}, 'muerte-cerro')];
  const conAlias = correr('alias: muerte en Cerro con nombresViejos', muerteCerro, seedRincon, {nombresViejos: {Cerro: 'Rincon'}});
  const sinAlias = correr('alias: muerte en Cerro sin nombresViejos', muerteCerro, seedRincon, {});
  chequear('alias: con nombresViejos la muerte resta de Rincon (5 -> 4)', celda(conAlias.exist, 'Rincon', 'Vacas', PROPIO) === 4, JSON.stringify(conAlias.exist));
  chequear('alias: con nombresViejos no queda nada en Cerro', !celda(conAlias.exist, 'Cerro', 'Vacas', PROPIO), JSON.stringify(conAlias.exist));
  chequear('alias: sin nombresViejos la muerte queda en Cerro (-1)', celda(sinAlias.exist, 'Cerro', 'Vacas', PROPIO) === -1, JSON.stringify(sinAlias.exist));
  chequear('alias: sin nombresViejos Rincon sigue en 5', celda(sinAlias.exist, 'Rincon', 'Vacas', PROPIO) === 5, JSON.stringify(sinAlias.exist));
  const destino = [ev('movimiento_multi', 'Rincon', '10/09/2026', {destino: 'Cerro', items: [{categoria: 'Vacas', dueno: PROPIO, cantidad: 2}]}, 'mov-destino')];
  const movAlias = correr('alias: movimiento con destino Cerro', destino, {Rincon: {animales: {['Vacas||' + PROPIO]: 5}}}, {nombresViejos: {Cerro: 'Rincon'}});
  chequear('alias: detalle.destino Cerro se traduce a Rincon (sin potrero Cerro)', !movAlias.exist.Cerro && celda(movAlias.exist, 'Rincon', 'Vacas', PROPIO) === 5, JSON.stringify(movAlias.exist));
  const original = muerteCerro[0];
  G.armarHechos(muerteCerro, {nombresViejos: {Cerro: 'Rincon'}, duenosPropios: PROPIOS});
  chequear('alias: no modifica las filas de entrada', original.potrero === 'Cerro', original.potrero);
}

// Existencias propias por lugar (propiosPorLugar): suma lo mismo que propiosPorCategoria, separado en potreros,
// vecinos y campo ajeno. Los no propios no cuentan.
{
  const exist = {Rincon: {['Vacas||' + PROPIO]: 10, ['Vacas||' + AJENO]: 3}, 'vecino:Juan': {['Vacas||' + PROPIO]: 4},
    campoAjeno: {['Terneros||' + PROPIO2]: 2, ['Terneros||' + AJENO]: 7}};
  const lug = G.propiosPorLugar(exist, PROPIOS);
  chequear('propiosPorLugar: potreros 10, vecinos 4, campo ajeno 2 (sin los no propios)',
    lug.potreros === 10 && lug.vecinos === 4 && lug.campoAjeno === 2, JSON.stringify(lug));
  const cat = G.propiosPorCategoria(exist, PROPIOS);
  chequear('propiosPorLugar: la suma es igual a propiosPorCategoria', lug.potreros + lug.vecinos + lug.campoAjeno === Object.values(cat).reduce((a, b) => a + b, 0));
}

console.log('');
console.log('Dotación por dueño');
{
  const ug = G.ugDelMes({
    A: {'Vacas||__proto__': 2, 'Vacas||constructor': 6, 'Terneros||Dalia': 2,
      'Ovejas||Dalia': 20, 'Caballos||': 4, 'Toros||Alba': 2}
  }, '2026-10-31');
  // Dos terneros dan 0,4 UG extra, repartidas entre 2 y 6 vacas. Los terneros valen 0 en octubre.
  chequear('extra de vaca con ternero repartido entre dos dueños', cerca(ug.porDueno.__proto__.total, 2.1) &&
    cerca(ug.porDueno.constructor.total, 6.3));
  const duenos = Object.values(ug.porDueno);
  chequear('las UG por dueño suman el total', cerca(ug.total, 18.4) &&
    cerca(duenos.reduce((s, d) => s + d.total, 0), ug.total));
  const especies = {bovino: 11.4, ovino: 3, equino: 4};
  Object.keys(especies).forEach(sp => {
    chequear('las UG por dueño suman el total de ' + sp, cerca(ug.porEspecie[sp], especies[sp]) &&
      cerca(duenos.reduce((s, d) => s + d.porEspecie[sp], 0), ug.porEspecie[sp]));
  });

  const reparto = [
    {nombre: 'Primera', duenos: ['__proto__', 'constructor'], partes: 1},
    {nombre: 'Dalia', duenos: ['Dalia'], partes: 1},
    {nombre: 'Tercera', duenos: ['Tercera'], partes: 1}
  ];
  const d = G.dotacionPorDueno(ug, 300, reparto);
  chequear('300 ha en tres partes de 100 ha, con las dos firmas de la primera sumadas',
    d.filas.length === 3 && d.filas.every(f => f.ha === 100) &&
    cerca(d.filas[0].total, 8.4) && cerca(d.filas[0].porEspecie.bovino, 8.4) && cerca(d.filas[0].ugHa, 0.084) &&
    cerca(d.filas[1].porEspecie.ovino, 3) && cerca(d.filas[1].ugHa, 0.03));
  chequear('el dueño del reparto sin animales tiene 0 UG y 0 UG/ha', d.filas[2].total === 0 && d.filas[2].ugHa === 0);
  chequear('los demás dueños van aparte, en orden alfabético y sin superficie',
    d.aparte.map(f => f.nombre).join(', ') === 'Alba, Sin asignar' &&
    d.aparte.every(f => !('ha' in f) && !('ugHa' in f)) &&
    d.aparte[0].porEspecie.bovino === 3 && d.aparte[1].porEspecie.equino === 4);
  chequear('el total del campo incluye las UG de aparte',
    d.total.ha === 300 && cerca(d.total.total, 18.4) && cerca(d.total.ugHa, 18.4 / 300) &&
    Object.keys(especies).every(sp => cerca(d.total.porEspecie[sp], especies[sp])));
  const desigual = G.dotacionPorDueno(ug, 300, [
    {...reparto[0], partes: 2}, reparto[1], reparto[2]
  ]);
  chequear('las partes desiguales reciben 150, 75 y 75 ha',
    desigual.filas.map(f => f.ha).join(',') === '150,75,75' &&
    cerca(desigual.filas[0].ugHa, 0.056) && cerca(desigual.filas[1].ugHa, 0.04));
  [0, null].forEach(ha => {
    const sinHa = G.dotacionPorDueno(ug, ha, reparto);
    chequear('hectáreas y UG/ha nulas con superficie ' + ha,
      sinHa.filas.concat(sinHa.total).every(f => f.ha === null && f.ugHa === null));
  });
  chequear('sin reparto devuelve null', G.dotacionPorDueno(ug, 300, null) === null);

  // 10 vacas entran como Alba el 5/9 y el 9/11 se corrige el dueño a Dalia: para la dotación son de Dalia desde el 5/9.
  const hs = [
    {eventId: 'e1', fecha: '2026-09-05', lugar: 'A', categoria: 'Vacas', dueno: 'Alba', delta: 10},
    {eventId: 'e2', fecha: '2026-11-09', lugar: 'A', categoria: 'Vacas', dueno: 'Alba', delta: -10},
    {eventId: 'e2', fecha: '2026-11-09', lugar: 'A', categoria: 'Vacas', dueno: 'Dalia', delta: 10},
    {eventId: 'e3', fecha: '2026-11-09', lugar: 'A', categoria: 'Vacas', dueno: 'Dalia', delta: 1}
  ];
  const ugSep = l => G.ugDelMes(G.existencias(l, {}, '2026-09-30'), '2026-09-30');
  const corr = G.conDuenosCorregidos(hs, {desde: '2026-09-05', eventos: ['e2']});
  chequear('dueño corregido: las 10 UG de setiembre pasan de Alba a Dalia y el total no cambia',
    cerca(ugSep(hs).porDueno.Alba.total, 10) && !ugSep(corr).porDueno.Alba &&
    cerca(ugSep(corr).porDueno.Dalia.total, 10) && cerca(ugSep(corr).total, 10));
  chequear('dueño corregido: no toca los hechos originales ni los otros eventos',
    hs[1].fecha === '2026-11-09' && corr[3].fecha === '2026-11-09');
  chequear('dueño corregido: nunca lleva un evento a una fecha posterior y sin lista devuelve los mismos hechos',
    G.conDuenosCorregidos(hs, {desde: '2026-12-01', eventos: ['e1']})[0].fecha === '2026-09-05' &&
    G.conDuenosCorregidos(hs, null) === hs);
}

{
  const base = {forma: 'propio', ha: '100', desde: DESDE, hasta: null};
  const ejemplos = [
    [base, 365],
    [{...base, desde: '2027-01-01'}, 181],
    [{...base, desde: '2026-10-01', hasta: '2026-12-31'}, 92],
    [{...base, desde: '2025-07-01', hasta: '2026-12-31'}, 184]
  ];
  for (const [r, dias] of ejemplos) {
    const e = G.haEfectivas([r], DESDE, HASTA);
    chequear('Tenencia de 100 ha por ' + dias + ' días de 365',
      G.diasDeUso(r, DESDE, HASTA) === dias && e.dias === 365 && e.filas[0].renglon === r &&
      e.filas[0].dias === dias && cerca(e.filas[0].fraccion, dias / 365) && cerca(e.total, 100 * dias / 365));
  }
  const cruza = {...base, desde: HASTA, hasta: '2028-02-29'};
  const segundo = G.haEfectivas([cruza], '2027-07-01', '2028-06-30');
  chequear('Tenencia cruza ejercicios y el segundo tiene 366 días',
    cerca(G.haEfectivas([cruza], DESDE, HASTA).total, 100 / 365) &&
    segundo.dias === 366 && segundo.filas[0].dias === 244 && cerca(segundo.total, 100 * 244 / 366));
  const dado = {...base, forma: 'arrendamiento_da', ha: 10, desde: DESDE, hasta: DESDE};
  const pastoreo = {...base, forma: 'pastoreo_da'};
  const anulado = {...base, anulado: true};
  const lista = [base, dado, pastoreo, anulado];
  const e = G.haEfectivas(lista, DESDE, HASTA);
  chequear('Tenencia incluye ambos extremos; anulado no cuenta y pastoreo dado vale cero',
    G.haVigentes(lista, DESDE) === 90 && G.haVigentes(lista, HASTA) === 100 &&
    G.haVigentes(lista, '2026-06-30') === 0 && G.diasDeUso(dado, '2026-07-02', HASTA) === 0 &&
    e.filas.length === 3 && e.filas[1].dias === 1 && cerca(e.filas[1].ha, -10 / 365) &&
    e.filas[2].ha === 0 && cerca(e.total, 100 - 10 / 365));
  chequear('Tenencia: lo que suma y se da entero queda en cero exacto, sin restos de decimales',
    G.haVigentes([{...base, ha: '0.1'}, {...base, ha: '0.2'}, {...base, forma: 'arrendamiento_da', ha: '0.3'}], DESDE) === 0 &&
    G.haVigentes([{...base, ha: '0.3'}, {...base, forma: 'arrendamiento_da', ha: '0.1'}, {...base, forma: 'arrendamiento_da', ha: '0.2'}], DESDE) === 0);
  const toma = {...base, forma: 'arrendamiento_toma', precio: '20'};
  chequear('Precio pactado en US$/ha/mes por ejercicio completo o medio ejercicio',
    G.rentaPactada({...toma, precio: 2, precio_unidad: 'usd_ha_mes'}, 1) === 2400 &&
    G.rentaPactada({...toma, precio: 2, precio_unidad: 'usd_ha_mes'}, 0.5) === 1200);
  chequear('Precio pactado en las otras unidades, cobrando o pagando con importe positivo',
    G.rentaPactada({...toma, precio_unidad: 'usd_ha_anio'}, 0.5) === 1000 &&
    G.rentaPactada({...toma, precio_unidad: 'usd_mes'}, 0.5) === 120 &&
    G.rentaPactada({...dado, precio: 20, precio_unidad: 'usd_anio'}, 0.5) === 10 &&
    G.rentaPactada({...base, precio: 20, precio_unidad: 'usd_anio'}, 1) === null &&
    G.rentaPactada(dado, 1) === null);
}

// Filas que la app descartó por potrero desconocido y que se cargaron de nuevo: no se cuentan dos veces.
{
  const mov = (id, fecha) => ({...ev('movimiento_multi', 'Viejo', fecha, {destino: 'Nuevo',
    items: [{categoria: 'Yeguas', dueno: PROPIO, cantidad: 5}]}), id: id});
  const filas = [mov('fila-descartada', '13/09/2026'), mov('fila-buena', '14/09/2026')];
  const semilla = {Viejo: {animales: {['Yeguas||' + PROPIO]: 5}}};
  const exist = descartados => G.existencias(G.armarHechos(filas, {seed: semilla, duenosPropios: PROPIOS,
    eventosDescartados: descartados}).hechos, semilla, '2026-10-01');
  const con = exist(['fila-descartada']), sin = exist(undefined);
  chequear('Un evento descartado por la app no se cuenta dos veces',
    celda(con, 'Viejo', 'Yeguas', PROPIO) === 0 && celda(con, 'Nuevo', 'Yeguas', PROPIO) === 5, JSON.stringify(con));
  chequear('Sin la lista de descartados el motor cuenta todas las filas',
    celda(sin, 'Viejo', 'Yeguas', PROPIO) === -5 && celda(sin, 'Nuevo', 'Yeguas', PROPIO) === 10, JSON.stringify(sin));
}

// Corrección de un nacimiento que nunca llegó a la base, y nacimientos cargados dos veces (La Vuelta, potrero 11).
{
  const fila = (id, tipo, fecha, creado, detalle) => ({id: id, event_id: 'ev-' + id, establecimiento: 'x', tipo: tipo,
    potrero: 'P', fecha_cliente: fecha, creado_en: creado, detalle: detalle});
  const nace = (id, n, fecha, creado) => fila(id, 'nacimiento', fecha, creado, {categoria: 'Terneros', cantidad: n, dueno: ''});
  const filas = [
    nace('n5', 5, '11/09/2026', '2026-09-11T10:00:00+00:00'),
    fila('huerfana', 'correccion', '12/09/2026', '2026-09-12T14:30:00+00:00', {accion: 'eliminar', tipoOriginal: 'nacimiento',
      fechaOriginal: '12/09/2026', reversar: {tipo: 'restar', potrero: 'P', categoria: 'Terneros', cantidad: 7, dueno: ''}}),
    nace('n7', 7, '12/09/2026', '2026-09-12T14:31:00+00:00'),
    nace('repetida', 5, '11/09/2026', '2026-09-12T14:38:00+00:00'),
  ];
  const terneros = descartados => celda(G.existencias(G.armarHechos(filas, {seed: {}, duenosPropios: [''],
    eventosDescartados: descartados}).hechos, {}, '2026-10-01'), 'P', 'Terneros', '');
  chequear('Corrección sin original y nacimiento repetido, descartados: quedan los 12 terneros reales',
    terneros(['huerfana', 'repetida']) === 12, String(terneros(['huerfana', 'repetida'])));
  chequear('Sin descartarlos faltan 2 terneros', terneros([]) === 10, String(terneros([])));
}

console.log(total - fallos + ' OK, ' + fallos + ' MAL (de ' + total + ')');
if (fallos) { console.log('Gestión: hay fallas.'); process.exit(1); }
console.log('Gestión: todo OK.');
