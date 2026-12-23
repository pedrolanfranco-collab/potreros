/* Proyección de caja con datos inventados. Uso: node tests/probar_proyeccion.js */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const P = require('../gestion/proyeccion.js');

let fallos = 0;
let total = 0;
function prueba(nombre, verificar){
  total++;
  try {
    verificar();
    console.log('  OK  ' + nombre);
  } catch (error){
    fallos++;
    console.error('  MAL ' + nombre, error);
  }
}

const saldo = (fecha, saldo_usd, extra = {}) => ({fecha, saldo_usd, ...extra});
const gasto = (mes, grupo, monto_usd) => ({tipo: 'gasto', mes, grupo, monto_usd});
const cuota = (fecha, monto_usd) => ({tipo: 'cuota', fecha, monto_usd});
const linea = (clase, fecha, monto_usd, extra = {}) => ({clase, fecha, monto_usd, ...extra});
const venta = (fecha, cabezas, extra = {}) => ({clase: 'venta', fecha, categoria: 'Vacas', cabezas, usd_cabeza: '3', ...extra});
const proyectar = (hoy, datos = {}) => P.proyectar({hoy, base: [], lineas: [], saldos: [], meses: 1, ...datos});

prueba('exportación para navegador y Node', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../gestion/proyeccion.js'), 'utf8'), {window});
  assert.deepEqual(Object.keys(window.PROYECCION), Object.keys(P));
});

prueba('ventana de 19 meses, cambio de año y cambio de hoy', () => {
  assert.equal(P.ventana('2026-12-15').length, 19);
  assert.deepEqual(P.ventana('2026-12-15', 2), [
    {clave: '2026-12', anio: 2026, mes: 12}, {clave: '2027-01', anio: 2027, mes: 1}
  ]);
  assert.deepEqual(P.ventana('2027-01-01', 1), [{clave: '2027-01', anio: 2027, mes: 1}]);
});

prueba('cuenta de tres meses con renovación, prorrateo y textos numéricos', () => {
  // Dic: 10 + 2×3 (venta) + 2 (otro ingreso) - (31−15)/31 × (21+10) - 3 (cuota) = -1.
  // Ene: -1 + 8 (préstamo nuevo) - 8 (cuota anterior) - 1 (impuestos) = -2.
  // Feb: -2 - (-2) (gasto típico negativo) - 1 (familia) - 4 (salida futura) = -5.
  const resultado = proyectar('2026-12-16', {
    meses: 3, saldos: [saldo('2026-12-15', '10')],
    base: [gasto('12', 'campo', '21'), gasto(12, 'campo', '10'), gasto(1, 'impuestos', 1),
      gasto(2, 'campo', -2), gasto(2, 'familia', 1), cuota('2026-12-15', 9), cuota('2026-12-16', '3'),
      cuota('2027-01-10', 8), {tipo: 'aviso', rubro: 'Revisar cuota'}],
    lineas: [venta('2026-12-20', '2'), venta('2026-12-20', 9, {anulado: true}),
      linea('otro_ingreso', '2026-12-22', '2'), linea('prestamo_entra', '2027-01-10', 8),
      linea('salida', '2027-02-03', 4)]
  });
  const [dic, ene, feb] = resultado.meses;
  assert.deepEqual(dic, {clave: '2026-12', anio: 2026, mes: 12, ini: 10, venta: 6, otro_ingreso: 2,
    prestamo_entra: 0, campo: 16, impuestos: 0, familia: 0, cuotas: 3, salida: 0, fin: -1});
  assert.deepEqual([ene.ini, ene.prestamo_entra, ene.cuotas, ene.impuestos, ene.fin], [-1, 8, 8, 1, -2]);
  assert.deepEqual([feb.ini, feb.campo, feb.familia, feb.salida, feb.fin], [-2, -2, 1, 4, -5]);
  assert.equal(resultado.primerFalta, dic);
  assert.equal(resultado.peor, feb);
  assert.deepEqual(resultado.avisos, ['Revisar cuota']);
});

prueba('último saldo vigente, desempate por creación y 35 o 36 días', () => {
  const elegido = saldo('2026-12-31', 7, {creado_en: '2027-01-01T01:00:00.000002Z'});
  const saldos = [elegido, saldo('2026-12-31', 2, {creado_en: '2027-01-01T01:00:00.000001Z'}),
    saldo('2027-01-02', 100, {anulado: true}), saldo('2027-03-01', 200)];
  const dia35 = proyectar('2027-02-04', {saldos});
  assert.equal(dia35.saldo, elegido);
  assert.equal(dia35.faltaSaldo, false);
  assert.deepEqual([dia35.diasSaldo, dia35.saldoViejo], [35, false]);
  const dia36 = proyectar('2027-02-05', {saldos});
  assert.deepEqual([dia36.diasSaldo, dia36.saldoViejo], [36, true]);
});

prueba('último día y arrastre desde dos meses atrás', () => {
  const datos = {saldos: [saldo('2026-10-31', 10)],
    base: [gasto(10, 'campo', 30), gasto(11, 'campo', 2), gasto(12, 'campo', 1)],
    lineas: [linea('otro_ingreso', '2026-11-15', 3)]};
  assert.equal(proyectar('2026-10-31', datos).meses[0].campo, 0);
  const resultado = proyectar('2026-12-12', datos);
  assert.deepEqual(resultado.meses.map(m => [m.clave, m.ini, m.fin]), [['2026-12', 11, 10]]);
});

prueba('sin saldo se parte del cierre de hoy', () => {
  const r = proyectar('2026-12-15', {
    base: [gasto(12, 'campo', 31)],
    lineas: [linea('otro_ingreso', '2026-12-15', 100), linea('otro_ingreso', '2026-12-16', 2)]
  });
  assert.deepEqual([r.saldo, r.faltaSaldo, r.diasSaldo, r.saldoViejo], [null, true, null, false]);
  assert.deepEqual([r.meses[0].ini, r.meses[0].fin], [0, -14]);
});

prueba('mensual del día 31 ajusta a febrero bisiesto y recupera el día en marzo', () => {
  const lineas = [linea('otro_ingreso', '2028-01-31', 3, {mensual: true})];
  const feb = proyectar('2028-02-28', {meses: 2, saldos: [saldo('2028-02-28', 0)], lineas});
  assert.deepEqual(feb.meses.map(m => m.otro_ingreso), [3, 3]);
  const cierreFeb = proyectar('2028-02-29', {meses: 2, saldos: [saldo('2028-02-29', 0)], lineas});
  assert.deepEqual(cierreFeb.meses.map(m => m.otro_ingreso), [0, 3]);
  const antes = proyectar('2027-12-31', {meses: 2, lineas});
  assert.deepEqual(antes.meses.map(m => m.otro_ingreso), [0, 3]);
});

prueba('último ajuste vigente reemplaza por grupo y mes, incluso por cero', () => {
  const ajuste = (fecha, grupo, monto, creado_en, anulado = false) =>
    linea('gasto_ajuste', fecha, monto, {grupo, creado_en, anulado});
  const r = proyectar('2026-12-15', {
    meses: 13, base: [gasto(12, 'campo', 31), gasto(12, 'familia', 31)],
    lineas: [ajuste('2026-12-01', 'campo', '0', '2026-12-10T00:00:00Z'),
      ajuste('2026-12-20', 'campo', 8, '2026-12-09T00:00:00Z'),
      ajuste('2026-12-20', 'campo', 9, '2026-12-11T00:00:00Z', true),
      ajuste('2026-12-02', 'familia', 62, '2026-12-11T00:00:00Z')]
  });
  assert.deepEqual([r.meses[0].campo, r.meses[0].familia], [0, 32]);
  assert.deepEqual([r.meses[12].campo, r.meses[12].familia], [31, 31]);
});

prueba('umbral estricto de falta y montos sin redondear', () => {
  const r = proyectar('2026-12-31', {
    meses: 2, saldos: [saldo('2026-12-31', '-0.5')],
    lineas: [linea('salida', '2027-01-01', '0.0001')]
  });
  assert.equal(r.meses[0].fin, -0.5);
  assert.ok(Math.abs(r.meses[1].fin - (-0.5001)) < 1e-9);
  assert.equal(r.primerFalta, r.meses[1]);
});

prueba('valor inválido identifica la fila y el campo', () => {
  assert.throws(() => proyectar('2026-12-01', {
    lineas: [venta('2026-12-20', 2, {id: 'venta-invalida', usd_cabeza: 'no es un número'})]
  }), /usd_cabeza.*venta-invalida/);
  assert.throws(() => proyectar('2026-12-01', {
    saldos: [saldo('2026-12-01', ' ', {id: 'saldo-invalido'})]
  }), /saldo_usd.*saldo-invalido/);
});

prueba('stock por campo y ventas de más después del saldo', () => {
  const fila = (establecimiento, categoria, dueno, cantidad, especie) =>
    ({establecimiento, categoria, dueno, cantidad, especie});
  const stock = P.stockPropio([
    fila('campo_a', 'Vacas', null, '2', 'bovino'),
    fila('campo_b', 'Vacas', '', 20, 'bovino'),
    fila('campo_b', 'Vacas', 'firma_b', 1, 'bovino'),
    fila('campo_b', 'Ovejas', 'firma_b', 3, 'ovino'),
    fila('campo_a', 'Caballos', '', 30, 'equino')
  ], {campo_a: [''], campo_b: ['firma_b']});
  assert.deepEqual(stock, {Vacas: 3, Ovejas: 3});
  assert.deepEqual(P.ventasDeMas([
    venta('2026-12-01', 10), venta('2026-12-02', 10, {anulado: true}),
    venta('2026-12-02', '2'), venta('2027-01-02', 2),
    venta('2026-12-02', 3, {categoria: 'Ovejas'}), venta('2026-12-02', 1, {categoria: 'Terneros'})
  ], stock, '2026-12-01'), [
    {categoria: 'Vacas', pensadas: 4, hay: 3}, {categoria: 'Terneros', pensadas: 1, hay: 0}
  ]);
});

prueba('dos cuotas del mismo mes se suman', () => {
  const r = proyectar('2026-12-31', {meses: 2, base: [cuota('2027-01-05', 100), cuota('2027-01-20', 200)]});
  assert.equal(r.meses[1].cuotas, 300);
});

prueba('gana el creado último, esté en el orden que esté', () => {
  const s1 = saldo('2026-12-31', 1, {creado_en: '2027-01-01T01:00:00.000001Z'});
  const s2 = saldo('2026-12-31', 2, {creado_en: '2027-01-01T01:00:00.000002Z'});
  const s3 = saldo('2026-12-31', 3, {creado_en: '2027-01-01T01:00:05Z'});
  assert.equal(P.ultimoSaldo([s1, s2], '2027-01-01'), s2);
  assert.equal(P.ultimoSaldo([s2, s1], '2027-01-01'), s2);
  assert.equal(P.ultimoSaldo([s1, s2, s3], '2027-01-01'), s3);
  const ajustes = [5, 6].map(n => linea('gasto_ajuste', '2027-01-31', n, {grupo: 'campo', creado_en: '2026-12-0' + n + 'T00:00:00Z'}));
  for (const lineas of [ajustes, ajustes.slice().reverse()]){
    assert.equal(proyectar('2026-12-31', {meses: 2, lineas}).meses[1].campo, 6);
  }
});

prueba('arrastre que cruza de año: los meses ocultos no salen ni cuentan como falta', () => {
  // Dic (oculto): 1 - 5 + 10 = 6. Ene: 6 - 2 = 4.
  const r = proyectar('2027-01-10', {saldos: [saldo('2026-11-30', 1)], meses: 2,
    lineas: [linea('salida', '2026-12-01', 5), linea('otro_ingreso', '2026-12-20', 10), linea('salida', '2027-01-20', 2)]});
  assert.deepEqual(r.meses.map(m => [m.clave, m.ini, m.fin]), [['2027-01', 6, 4], ['2027-02', 4, 4]]);
  const oculto = proyectar('2027-01-10', {saldos: [saldo('2026-10-31', 1)],
    lineas: [linea('salida', '2026-11-05', 5), linea('otro_ingreso', '2026-12-20', 10)]});
  assert.equal(oculto.primerFalta, null);
  assert.equal(oculto.peor, oculto.meses[0]);
  assert.equal(oculto.peor.fin, 6);
});

prueba('mensual que empieza después del saldo no cuenta antes, y por defecto son 19 meses', () => {
  const r = P.proyectar({hoy: '2026-12-15', base: [], saldos: [saldo('2026-12-15', 0)],
    lineas: [linea('salida', '2027-02-20', 1, {mensual: true})]});
  assert.equal(r.meses.length, 19);
  assert.deepEqual(r.meses.slice(0, 4).map(m => m.salida), [0, 0, 1, 1]);
});

console.log(total - fallos + ' OK, ' + fallos + ' MAL (de ' + total + ')');
if (fallos) process.exitCode = 1;
