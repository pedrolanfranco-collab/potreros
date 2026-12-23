/* Proyección de caja. El día de corte se recibe como argumento y se trabaja en UTC. */
(function(raiz){
'use strict';

const GRUPOS = ['campo', 'impuestos', 'familia'];
const DIA_MS = 86400000;

function ventana(hoyISO, n = 19){
  const inicio = new Date(hoyISO.slice(0, 7) + '-01T00:00:00Z');
  return Array.from({length: n}, function(){
    const mes = {clave: inicio.toISOString().slice(0, 7), anio: inicio.getUTCFullYear(), mes: inicio.getUTCMonth() + 1};
    inicio.setUTCMonth(inicio.getUTCMonth() + 1);
    return mes;
  });
}

function creadoDespues(fila, anterior){
  const nueva = fila.creado_en || '';
  const vieja = anterior.creado_en || '';
  const diferencia = Date.parse(nueva) - Date.parse(vieja);
  if (diferencia) return diferencia > 0;
  // Postgres puede devolver microsegundos, por debajo de la precisión de Date.
  if (!Number.isNaN(diferencia)){
    const fraccion = fecha => Number((fecha.match(/\.\d+/) || ['0'])[0]);
    return fraccion(nueva) > fraccion(vieja);
  }
  return nueva > vieja;
}

function ultimoSaldo(saldos, hoyISO){
  let saldo = null;
  for (const fila of saldos){
    if (fila.anulado || fila.fecha > hoyISO) continue;
    if (!saldo || fila.fecha > saldo.fecha || (fila.fecha === saldo.fecha && creadoDespues(fila, saldo))){
      saldo = fila;
    }
  }
  return saldo;
}

function numero(fila, campo){
  const valor = fila[campo];
  const n = typeof valor === 'number' || (typeof valor === 'string' && valor.trim()) ? Number(valor) : NaN;
  if (!Number.isFinite(n)){
    const referencia = fila.id ?? fila.rubro ?? fila.categoria ?? fila.fecha;
    throw new Error('Valor inválido en ' + campo + ' de la fila ' + referencia);
  }
  return n;
}

function proyectar({hoy, base, lineas, saldos, meses = 19}){
  const saldo = ultimoSaldo(saldos, hoy);
  const fechaSaldo = saldo ? saldo.fecha : hoy;
  const diasSaldo = saldo ? (Date.parse(hoy) - Date.parse(fechaSaldo)) / DIA_MS : null;
  const mesSaldo = fechaSaldo.slice(0, 7);
  const mesActual = hoy.slice(0, 7);
  const mesesPrevios = (Number(hoy.slice(0, 4)) - Number(fechaSaldo.slice(0, 4))) * 12
    + Number(hoy.slice(5, 7)) - Number(fechaSaldo.slice(5, 7));
  const gastos = new Map();
  const cuotas = new Map();
  const ajustes = new Map();
  const movimientos = [];
  const avisos = [];
  for (const fila of base){
    if (fila.tipo === 'gasto'){
      const clave = numero(fila, 'mes') + '-' + fila.grupo;
      gastos.set(clave, (gastos.get(clave) ?? 0) + numero(fila, 'monto_usd'));
    } else if (fila.tipo === 'cuota' && fila.fecha > fechaSaldo){
      const clave = fila.fecha.slice(0, 7);
      cuotas.set(clave, (cuotas.get(clave) ?? 0) + numero(fila, 'monto_usd'));
    } else if (fila.tipo === 'aviso'){
      avisos.push(fila.rubro);
    }
  }
  for (const fila of lineas){
    if (fila.anulado) continue;
    const clave = fila.fecha.slice(0, 7);
    if (fila.clase === 'gasto_ajuste'){
      const claveGrupo = clave + '-' + fila.grupo;
      const anterior = ajustes.get(claveGrupo);
      const monto = numero(fila, 'monto_usd');
      if (!anterior || creadoDespues(fila, anterior.fila)) ajustes.set(claveGrupo, {fila, monto});
    } else if (fila.mensual || fila.fecha > fechaSaldo){
      const monto = fila.clase === 'venta' ? numero(fila, 'cabezas') * numero(fila, 'usd_cabeza') : numero(fila, 'monto_usd');
      movimientos.push({fila, clave, monto, dia: Number(fila.fecha.slice(8, 10))});
    }
  }

  let ini = saldo ? numero(saldo, 'saldo_usd') : 0;
  let primerFalta = null;
  let peor = null;
  const visibles = [];
  for (const periodo of ventana(fechaSaldo, mesesPrevios + meses)){
    const {clave, anio, mes} = periodo;
    const dias = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const proporcion = clave === mesSaldo ? (dias - Number(fechaSaldo.slice(8, 10))) / dias : 1;
    const filaMes = {...periodo, ini, venta: 0, otro_ingreso: 0, prestamo_entra: 0,
      campo: 0, impuestos: 0, familia: 0, cuotas: cuotas.get(clave) ?? 0, salida: 0};
    for (const grupo of GRUPOS){
      const ajuste = ajustes.get(clave + '-' + grupo);
      filaMes[grupo] = (ajuste?.monto ?? gastos.get(mes + '-' + grupo) ?? 0) * proporcion;
    }
    for (const movimiento of movimientos){
      const {fila, clave: inicio, monto, dia} = movimiento;
      if (fila.mensual ? clave < inicio : clave !== inicio) continue;
      const fecha = clave + '-' + String(Math.min(dia, dias)).padStart(2, '0');
      if (fecha > fechaSaldo) filaMes[fila.clase] += monto;
    }
    const {venta, otro_ingreso, prestamo_entra, campo, impuestos, familia, cuotas: pagos, salida} = filaMes;
    filaMes.fin = ini + venta + otro_ingreso + prestamo_entra - campo - impuestos - familia - pagos - salida;
    ini = filaMes.fin;
    if (clave < mesActual) continue;
    visibles.push(filaMes);
    if (!primerFalta && filaMes.fin < -0.5) primerFalta = filaMes;
    if (!peor || filaMes.fin < peor.fin) peor = filaMes;
  }
  return {saldo, faltaSaldo: !saldo, diasSaldo, saldoViejo: diasSaldo !== null && diasSaldo > 35,
    meses: visibles, primerFalta, peor, avisos};
}

function stockPropio(filasStock, duenosPropiosPorCampo){
  const stock = new Map();
  for (const fila of filasStock){
    if (fila.especie !== 'bovino' && fila.especie !== 'ovino') continue;
    const propios = duenosPropiosPorCampo[fila.establecimiento];
    if (!propios?.includes(fila.dueno ?? '')) continue;
    stock.set(fila.categoria, (stock.get(fila.categoria) ?? 0) + numero(fila, 'cantidad'));
  }
  return Object.fromEntries(stock);
}

function ventasDeMas(lineas, stock, fechaSaldo){
  const ventas = new Map();
  for (const fila of lineas){
    if (fila.clase !== 'venta' || fila.anulado || fila.fecha <= fechaSaldo) continue;
    ventas.set(fila.categoria, (ventas.get(fila.categoria) ?? 0) + numero(fila, 'cabezas'));
  }
  const excesos = [];
  for (const [categoria, pensadas] of ventas){
    const hay = Object.hasOwn(stock, categoria) ? numero({categoria, cantidad: stock[categoria]}, 'cantidad') : 0;
    if (pensadas > hay) excesos.push({categoria, pensadas, hay});
  }
  return excesos;
}

const API = {ventana, ultimoSaldo, proyectar, stockPropio, ventasDeMas};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else raiz.PROYECCION = API;
})(typeof window !== 'undefined' ? window : this);
