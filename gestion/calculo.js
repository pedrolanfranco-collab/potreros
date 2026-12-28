/* Gestión del ejercicio: motor de cálculo (Fase 1). Funciones puras: sin DOM, sin Supabase, sin Date.now().
   Especificación: docs/carpeta-verde/motor.md. Fórmulas: formulas.md. Efectos por tipo: efectos.md.
   Los montos y kilos se redondean solo al mostrarlos, no acá. */
(function(raiz){
'use strict';

// Copiado de template/potreros.template.html (ESPECIES, UG_MESES_SIN, vaca con ternero 1,2).
const ESPECIES = {
  bovino: {
    "Terneros": 0.5, "Terneras": 0.5, "Novillitos 1-2 años": 0.7, "Novillos 2-3 años": 0.9,
    "Novillos +3 años": 1.1, "Vaquillonas 1-2 años": 0.6, "Vaquillonas 2-3 años": 0.8,
    "Vaquillona de invernada": 0.8, "Vacas": 1.0, "Vacas de invernada": 1.0, "Toros": 1.5,
    "Bueyes": 1.3, "Otros bovinos": 0.7
  },
  ovino: {
    "Corderos/as": 0.10, "Ovejas": 0.15, "Capones": 0.15, "Carneros": 0.20,
    "Borregos DL": 0.12, "Borregas DL": 0.12, "Otros ovinos": 0.15
  },
  equino: {
    "Potros/as": 0.70, "Yeguas": 1.00, "Caballos": 1.00, "Otros equinos": 1.00
  }
};
const UG_DEFAULT = Object.assign({}, ESPECIES.bovino, ESPECIES.ovino, ESPECIES.equino);
const UG_MESES_SIN = {
  'Terneros': [10, 11, 12, 1, 2, 3],
  'Terneras': [10, 11, 12, 1, 2, 3],
  'Corderos/as': [9, 10, 11, 12]
};
const UG_VACA_CON_TERNERO = 1.2;
const FACTOR_LANA_DEFAULT = 2.48;

// Tipos sin efecto en animales (efectos.md §2 y tipos de potreros/puntos/reportes).
// Tipos que una corrección puede anular por parecido (sin eventIdOriginal): se quitan kilos, importe y muerte.
const TIPOS_ANULABLES = ['compra', 'venta', 'muerte', 'vecino_muerte', 'muerte_desaparecido'];
// Cierres de un desaparecido: la corrección real trae casoId y cantidad, sin categoría ni reversar (datosCorreccionDeCaso).
const TIPOS_CIERRE_CASO = ['perdida', 'muerte_desaparecido'];
// Tipos de evento que el motor aplica al stock (los casos de procesarEvento). Una corrección de otro tipo y sin
// eventIdOriginal en el registro no revierte nada (queda como correccion_sin_original).
const TIPOS_STOCK = ['nacimiento', 'ingreso', 'encontrado', 'compra', 'venta', 'muerte', 'consumo', 'desaparecido',
  'perdida', 'muerte_desaparecido', 'traslado_entrada', 'traslado_salida', 'movimiento', 'movimiento_todo',
  'movimiento_multi', 'movimiento_guia', 'envio_campo_ajeno', 'retorno_campo_ajeno', 'vecino_paso', 'vecino_retorno',
  'vecino_aparecido', 'vecino_perdida', 'vecino_muerte'];
const SIN_EFECTO = /^(lluvia|evento_clima|evento_manejo|entore|tarea_|reporte_programado|limpieza_punto|aborto|senalada|esquila|punto_|reporte_|muerte_foto|proximo_confirmado|potrero_creado|potrero_limite)/;

// ---------- utilidades ----------
function num(x){
  if (x === '' || x === null || x === undefined) return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}
function primerNum(){
  for (let i = 0; i < arguments.length; i++){ const n = num(arguments[i]); if (n !== null) return n; }
  return null;
}
function cantidadEntera(x){
  const n = num(x);
  return (n !== null && Number.isInteger(n) && n >= 0) ? n : null;
}
function dueDe(x){ return (x === null || x === undefined) ? '' : String(x); }
// Mismo criterio que claveVecino() de la app (template 2809-2820): limpieza de normalizarVecino, minúsculas,
// sin tildes pero conservando la ñ ("Peña" no es "Pena").
function normVecino(s){
  const n = String(s == null ? '' : s).replace(/[<>]/g, '').replace(/["`]/g, "'")
    .normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return n.toLowerCase().replace(/ñ/g, '\u0001')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\u0001/g, 'ñ');
}
function partesClave(k){
  const i = String(k).indexOf('||');
  return i < 0 ? {cat: String(k), dueno: ''} : {cat: String(k).slice(0, i), dueno: String(k).slice(i + 2)};
}
function claveCelda(cat, dueno){ return cat + '||' + (dueno || ''); }
function esPropio(dueno, propios){ return !propios || propios.indexOf(dueno) >= 0; }
function diasEnMes(y, m){ return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function ordenar(filas){
  return filas.slice().sort(function(a, b){
    const ca = a.creado_en || '', cb = b.creado_en || '';
    if (ca !== cb) return ca < cb ? -1 : 1;
    const ia = Number(a.id), ib = Number(b.id);
    if (Number.isFinite(ia) && Number.isFinite(ib)) return ia - ib;
    return String(a.id).localeCompare(String(b.id));
  });
}

// ---------- fechas ----------
// Acepta dd/mm/aaaa, d/m/aaaa y ISO (con o sin hora, con o sin offset: Z, +00, +00:00, -03, -03:00, +0000).
// Se toma la fecha tal como viene escrita: el offset no la mueve.
function parsearFecha(texto){
  if (texto === null || texto === undefined) return null;
  const s = String(texto).trim();
  let y, m, d, r;
  if ((r = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][0-9:.]+(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/.exec(s))) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { d = +r[1]; m = +r[2]; y = +r[3]; }
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > diasEnMes(y, m)) return null;
  return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}
// Año en que empieza el ejercicio (1/jul a 30/jun).
function ejercicioDe(fecha){
  const iso = parsearFecha(fecha);
  if (!iso) return null;
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7);
  return m >= 7 ? y : y - 1;
}
function diaAntes(iso){
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// ---------- hechos ----------
function especieDe(cat){
  if (ESPECIES.bovino[cat] !== undefined) return 'bovino';
  if (ESPECIES.ovino[cat] !== undefined) return 'ovino';
  if (ESPECIES.equino[cat] !== undefined) return 'equino';
  return null;
}
// Kilos e importe de una compra/venta, desde detalle.fin (igual que calcVenta, template 9106).
// Venta: kilos en pie = fin.kilosPie. Si falta y es una venta de res (2ª: trae kilosRes y rendimiento),
// kilosPie = kilosRes / rendimiento (rendimiento = kilos res / kilos neto en pie). fin.kilos de una venta de
// res son kg de res, nunca en pie: no se usan. fin.kilos solo sirve como en pie si no hay nada de res.
function extraerFin(fin, tipo){
  const q = (fin && typeof fin === 'object') ? fin : {};
  if (tipo === 'venta') {
    const kres = num(q.kilosRes), rend = num(q.rendimiento);
    const esRes = kres !== null || rend !== null || q.precioTipo === '2ª';
    let kilos = num(q.kilosPie);
    if (kilos === null && kres !== null && rend !== null && rend > 0) kilos = kres / rend;
    if (kilos === null && !esRes) kilos = num(q.kilos);
    return {kilos: kilos, importe: num(q.importe)};
  }
  return {kilos: primerNum(q.kilosNeto, q.kilosBrutos), importe: num(q.importe)};
}

// Convierte eventos en hechos (deltas por lugar, categoría y dueño). Ver motor.md §3.
// Traduce los nombres de potrero viejos (opciones.nombresViejos, ej. {Cerro: 'Rincon'}) en los mismos campos que la app
// traduce en aplicarEventoRemoto(): row.potrero, detalle.destino y detalle.reversar.{origen,destino,potrero}. Devuelve
// copias: las filas originales no se tocan.
function traducirNombresViejos(f, nombresViejos){
  const ren = function(n){ return (typeof n === 'string' && Object.prototype.hasOwnProperty.call(nombresViejos, n)) ? nombresViejos[n] : n; };
  const out = Object.assign({}, f, {potrero: ren(f.potrero)});
  if (f.detalle && typeof f.detalle === 'object') {
    const d = Object.assign({}, f.detalle);
    if (d.destino) d.destino = ren(d.destino);
    if (d.reversar && typeof d.reversar === 'object') {
      const r = Object.assign({}, d.reversar);
      if (r.origen) r.origen = ren(r.origen);
      if (r.destino) r.destino = ren(r.destino);
      if (r.potrero) r.potrero = ren(r.potrero);
      d.reversar = r;
    }
    out.detalle = d;
  }
  return out;
}

function armarHechos(filas, opciones){
  const op = opciones || {};
  const propios = op.duenosPropios || null;
  const cargaHasta = op.cargaHasta || null;
  const nv = op.nombresViejos && Object.keys(op.nombresViejos).length ? op.nombresViejos : null;
  // Filas que la app descartó y que se cargaron de nuevo después (generar.js): contarlas sería contar dos veces.
  const descartados = op.eventosDescartados || [];
  const ord = ordenar((filas || []).filter(function(f){ return descartados.indexOf(f.id) < 0; }).map(function(f){ return nv ? traducirNombresViejos(f, nv) : f; }));
  const hechos = [];
  const pend = [];
  const anulados = new Set();
  const porEvento = new Map();
  const existe = new Set(ord.map(function(f){ return f.event_id; }));
  const originales = [];
  const eliminados = new Set();

  function pendiente(f, motivo, extra){
    pend.push(Object.assign({motivo: motivo, tipo: f.tipo, eventId: f.event_id, id: f.id, potrero: f.potrero}, extra || {}));
  }
  function emitir(ctx, c){
    const dueno = dueDe(c.dueno);
    const h = {
      fecha: ctx.fecha, ejercicio: ejercicioDe(ctx.fecha), eventId: ctx.eventId, tipo: ctx.tipo,
      clase: c.clase, lugar: c.lugar, categoria: c.categoria || '', dueno: dueno,
      delta: c.delta || 0, n: c.n || 0, propio: esPropio(dueno, propios),
      kilos: null, importe: null, kilosEstimado: false, principal: false,
      esMuerte: !!c.esMuerte, grupoTernero: c.grupoTernero || null,
      trasladoId: c.trasladoId || null, casoId: c.casoId || null,
      // anulado: el original fue anulado por parecido (o por eventIdOriginal). Su delta queda neteado por la
      // reversión; no cuenta en kilos, muertes ni Pendientes.
      anulado: false,
      // parejaAnulada: el original y su reversión (par de una corrección por parecido) no cuentan en las columnas.
      parejaAnulada: false
    };
    hechos.push(h);
    if (!porEvento.has(ctx.eventId)) porEvento.set(ctx.eventId, []);
    porEvento.get(ctx.eventId).push(h);
    return h;
  }
  // Un original y su reversión forman un par si, sumados por lugar, categoría y dueño, dan cero en todo.
  function netoCero(hs, lista){
    const neto = new Map();
    const sumar = function(lugar, cat, dueno, d){
      if (!d) return;
      const k = [lugar, cat, dueno].join('\u0001');
      neto.set(k, (neto.get(k) || 0) + d);
    };
    hs.forEach(function(h){ sumar(h.lugar, h.categoria, h.dueno, h.delta); });
    lista.forEach(function(c){ sumar(c.lugar, c.categoria, dueDe(c.dueno), c.delta); });
    return Array.from(neto.values()).every(function(v){ return v === 0; });
  }
  // Clase de un cambio de dueño o de categoría. Es cambio_dueno solo si cambia propio <-> ajeno;
  // un cambio entre dos propios no toca la existencia propia.
  function clasePorCambio(fecha, catCambia, dueno, duenoD){
    if (dueno !== duenoD && esPropio(dueno, propios) !== esPropio(duenoD, propios)) {
      return (cargaHasta && fecha <= cargaHasta) ? 'cambio_dueno_carga' : 'cambio_dueno';
    }
    return catCambia ? 'cambio_categoria' : 'movimiento';
  }
  // Un renglón de movimiento: −en origen, +en destino (con categoriaDestino / duenoDestino si vienen).
  function movimientoPar(f, ctx, origen, destino, it){
    const n = cantidadEntera(it.cantidad);
    if (n === null) return pendiente(f, 'cantidad_invalida');
    const cat = String(it.categoria || '');
    const dueno = dueDe(it.dueno);
    const catD = it.categoriaDestino || cat;
    const duenoD = (it.duenoDestino === undefined || it.duenoDestino === null) ? dueno : dueDe(it.duenoDestino);
    const clase = clasePorCambio(ctx.fecha, catD !== cat, dueno, duenoD);
    emitir(ctx, {clase: clase, lugar: origen, categoria: cat, dueno: dueno, delta: -n, n: n});
    emitir(ctx, {clase: clase, lugar: destino, categoria: catD, dueno: duenoD, delta: n, n: n});
  }

  // Deltas de un reversar (lo que la app aplica al deshacer). Devuelve null si el tipo no se conoce.
  function hechosReversar(rev){
    const out = [];
    const its = Array.isArray(rev.items) ? rev.items : [rev];
    const add = function(lugar, cat, dueno, delta){
      if (lugar && delta) out.push({lugar: String(lugar), categoria: String(cat || ''), dueno: dueDe(dueno), delta: delta, n: Math.abs(delta)});
    };
    const each = function(fn){
      its.forEach(function(it){ const n = cantidadEntera(it.cantidad); if (n !== null) fn(it, n); });
    };
    switch (rev.tipo) {
      case 'restar': each(function(it, n){ add(rev.potrero, it.categoria, it.dueno, -n); }); return out;
      // El motor registra consumo, muerte, venta y desaparecido por la cantidad entera (sin restar faltante),
      // así que la reversión suma la cantidad entera. El faltante no se usa acá.
      case 'sumar': each(function(it, n){ add(rev.potrero, it.categoria, it.dueno, n); }); return out;
      case 'mover': case 'mover_todo': case 'mover_multi':
        // Clave actual (donde están ahora) se resta del origen; la original se suma al destino.
        if (Array.isArray(rev.items)) {
          each(function(it, n){
            const cat = String(it.categoria || ''), dueno = dueDe(it.dueno);
            const catAct = it.categoriaDestino || cat;
            const duenoAct = (it.duenoDestino === undefined || it.duenoDestino === null) ? dueno : dueDe(it.duenoDestino);
            add(rev.origen, catAct, duenoAct, -n);
            add(rev.destino, cat, dueno, n);
          });
        } else {
          // Forma de un "mover" suelto: categoria = actual, categoriaDestino = original.
          each(function(it, n){
            const dueno = dueDe(it.dueno);
            add(rev.origen, it.categoria, dueno, -n);
            add(rev.destino, it.categoriaDestino || it.categoria, dueno, n);
          });
        }
        return out;
      case 'traslado_salida_ajuste': each(function(it, n){ add(rev.potrero, it.categoria, it.dueno, n); }); return out;
      // Espejo de aplicarAjusteReversion (template 5962): envio_..._ajuste resta del potrero y suma a campoAjeno;
      // retorno_..._ajuste suma al potrero y resta de campoAjeno.
      case 'envio_campo_ajeno_ajuste': each(function(it, n){
        add(rev.potrero, it.categoria, it.dueno, -n); add('campoAjeno', it.categoria, it.dueno, n);
      }); return out;
      case 'retorno_campo_ajeno_ajuste': each(function(it, n){
        add(rev.potrero, it.categoria, it.dueno, n); add('campoAjeno', it.categoria, it.dueno, -n);
      }); return out;
      case 'movimiento_guia_ajuste': each(function(it, n){
        // desde/hacia del reversar son los del evento original: el ajuste los invierte.
        add(rev.potrero, it.categoria, rev.hacia, -n); add(rev.potrero, it.categoria, rev.desde, n);
      }); return out;
      case 'vecino_ajuste': {
        const v = normVecino(rev.vecino);
        const cat = String(rev.categoria || ''), dueno = dueDe(rev.dueno);
        const pd = num(rev.potreroDelta) || 0, vd = num(rev.vecinoDelta) || 0;
        if (rev.potrero) add(rev.potrero, cat, dueno, pd);
        if (v) add('vecino:' + v, cat, dueno, vd);
        return out;
      }
      default: return null;
    }
  }

  // Clave (categoría, cantidad, dueño) con la que buscar el original por parecido. La corrección real trae
  // estos datos dentro de det.reversar (sumar/restar: arriba; ajustes con items: items[0]), no arriba.
  function claveDeCorreccion(det){
    const r = (det.reversar && typeof det.reversar === 'object') ? det.reversar : {};
    const it = (Array.isArray(r.items) && r.items[0]) ? r.items[0] : r;
    return {
      categoria: String(det.categoria !== undefined ? det.categoria : (it.categoria || '')),
      cantidad: cantidadEntera(det.cantidad !== undefined ? det.cantidad : it.cantidad),
      dueno: dueDe(det.dueno !== undefined ? det.dueno : it.dueno)
    };
  }
  // Busca el original de una corrección: por eventIdOriginal, o por parecido (tipo, categoría, cantidad, dueño,
  // potrero y fecha). `uso` separa las banderas: 'anular' (eliminar/editar), 'completar', 'reclasificar'. Así
  // completar_datos sobre un gemelo no le quita a eliminar el gemelo que le toca.
  function buscarOriginal(f, det, ctx, tipoOrig, uso){
    if (det.eventIdOriginal) {
      const hs = porEvento.get(det.eventIdOriginal);
      return hs ? {eventId: det.eventIdOriginal, hechos: hs} : null;
    }
    const flag = 'usado_' + uso;
    const fechaOrig = parsearFecha(det.fechaOriginal) || ctx.fecha;
    const clave = claveDeCorreccion(det);
    let mejor = null;
    originales.forEach(function(r){
      if (r[flag] || anulados.has(r.eventId) || r.tipo !== tipoOrig || r.categoria !== clave.categoria ||
          r.cantidad !== clave.cantidad || r.dueno !== clave.dueno || r.potrero !== f.potrero ||
          r.fecha !== fechaOrig || !(r.creado < ctx.creado)) return;
      mejor = r;   // el último que cumple es el más reciente
    });
    if (!mejor) return null;
    mejor[flag] = true;
    return {eventId: mejor.eventId, hechos: porEvento.get(mejor.eventId) || []};
  }

  // Cierre de un desaparecido sin eventIdOriginal: el cierre más reciente de ese casoId, del mismo establecimiento,
  // todavía no anulado y creado antes que la corrección.
  function buscarCierreDeCaso(f, det, ctx){
    let mejor = null;
    originales.forEach(function(r){
      if (r.usado_anular || anulados.has(r.eventId) || r.tipo !== det.tipoOriginal || String(r.casoId) !== String(det.casoId) ||
          r.establecimiento !== f.establecimiento || !(r.creado < ctx.creado)) return;
      mejor = r;   // el último que cumple es el más reciente
    });
    if (!mejor) return null;
    mejor.usado_anular = true;
    return {eventId: mejor.eventId, hechos: porEvento.get(mejor.eventId) || []};
  }

  function correccion(f, det, ctx){
    const acc = det.accion;
    if (acc === 'anular_traslado') {
      const tid = String(det.trasladoId || '');
      if (tid) hechos.forEach(function(h){ if (h.clase === 'traslado_entrada' && h.trasladoId === tid) anulados.add(h.eventId); });
      return;
    }
    if (acc === 'agregar_guia' || acc === 'agregar_caravana') return;
    if (acc === 'reclasificar') {
      const o = buscarOriginal(f, det, ctx, det.tipoOriginal || 'muerte', 'reclasificar');
      if (o) o.hechos.forEach(function(h){ h.esMuerte = false; });
      return pendiente(f, 'baja_sin_causa', {eventIdOriginal: o ? o.eventId : null});
    }
    if (acc === 'completar_datos') {
      const o = buscarOriginal(f, det, ctx, det.tipoOriginal, 'completar');
      if (!o) return pendiente(f, 'correccion_sin_datos');
      // Los kilos e importe del evento van solo en su hecho principal (el primer renglón), no en cada item.
      const principal = o.hechos.filter(function(h){ return h.principal; })[0];
      const fin = extraerFin(det.fin, det.tipoOriginal);
      if (principal) {
        if (fin.kilos !== null) principal.kilos = fin.kilos;
        if (fin.importe !== null) principal.importe = fin.importe;
      }
      return;
    }
    if (acc && acc !== 'eliminar' && acc !== 'editar' && acc !== 'vecino_eliminar') {
      return pendiente(f, 'accion_desconocida', {accion: acc});
    }
    // eliminar, editar, vecino_eliminar y las correcciones sin accion
    if (det.eventIdOriginal && existe.has(det.eventIdOriginal)) { anulados.add(det.eventIdOriginal); return; }
    // Tipo que el motor no aplica al stock y sin eventIdOriginal en el registro: el original nunca llegó a
    // eventos_sync, así que revertirlo restaría animales que nunca se sumaron. Queda pendiente, sin reversar.
    if (TIPOS_STOCK.indexOf(det.tipoOriginal) < 0) {
      const clave = claveDeCorreccion(det);
      return pendiente(f, 'correccion_sin_original', {
        fecha: parsearFecha(det.fechaOriginal) || ctx.fecha, categoria: clave.categoria,
        cantidad: clave.cantidad, tipoOriginal: String(det.tipoOriginal || '')
      });
    }
    let hizo = false;
    let lista = null;
    if (det.reversar && typeof det.reversar === 'object') {
      lista = hechosReversar(det.reversar);
      if (lista === null) return pendiente(f, 'reversar_desconocido', {reversarTipo: det.reversar.tipo});
    }
    // Cierre de desaparecido (perdida / muerte_desaparecido) sin eventIdOriginal: por casoId. Se saca la muerte.
    let porCaso = false;
    if (!det.eventIdOriginal && det.casoId && TIPOS_CIERRE_CASO.indexOf(det.tipoOriginal) >= 0) {
      const c = buscarCierreDeCaso(f, det, ctx);
      porCaso = true;
      if (c) { c.hechos.forEach(function(h){ h.esMuerte = false; h.anulado = true; }); hizo = true; }
    }
    // Sin eventIdOriginal, el original se busca por parecido. Anular: se sacan kilos, importe y la muerte; el
    // delta queda neteado por la reversión (ver motor.md).
    let orig = null;
    if (!porCaso && !det.eventIdOriginal && TIPOS_ANULABLES.indexOf(det.tipoOriginal) >= 0) {
      orig = buscarOriginal(f, det, ctx, det.tipoOriginal, 'anular');
      if (orig) {
        orig.hechos.forEach(function(h){ h.kilos = null; h.importe = null; h.esMuerte = false; h.anulado = true; });
        hizo = true;
      }
    }
    // Original y reversión forman un par si al sumarse dan cero: ambos salen de las columnas del balance (su
    // neto ya es cero en las existencias). Una reversión sin original emparejado sigue en la columna reversiones.
    const pareja = !!(orig && lista && netoCero(orig.hechos, lista));
    if (lista) {
      const cctx = Object.assign({}, ctx, {fecha: parsearFecha(det.fechaOriginal) || ctx.fecha});
      lista.forEach(function(c){
        const h = emitir(cctx, Object.assign({clase: 'reversion'}, c));
        if (pareja) h.parejaAnulada = true;
      });
      hizo = true;
    }
    if (pareja) orig.hechos.forEach(function(h){ h.parejaAnulada = true; });
    if (!hizo) pendiente(f, 'correccion_sin_datos');
  }

  function procesarEvento(f, det, ctx){
    const lugar = String(f.potrero || '');
    const items = Array.isArray(det.items) ? det.items : [det];
    // fn(it, n, i) por cada renglón con cantidad válida.
    const porItem = function(fn){
      items.forEach(function(it, i){
        const n = cantidadEntera(it.cantidad);
        if (n === null) return pendiente(f, 'cantidad_invalida');
        fn(it, n, i);
      });
    };
    const cat = function(it){ return String(it.categoria || ''); };
    const dueno = function(it){ return dueDe(it.dueno); };
    const tipo = f.tipo;
    switch (tipo) {
      case 'nacimiento':
        return porItem(function(it, n){ emitir(ctx, {clase: 'nacimiento', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: n, n: n}); });
      case 'ingreso':
        return porItem(function(it, n){
          const clase = (cargaHasta && ctx.fecha <= cargaHasta) ? 'carga' : 'ingreso';
          emitir(ctx, {clase: clase, lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: n, n: n});
        });
      case 'encontrado':
        return porItem(function(it, n){ emitir(ctx, {clase: 'encontrado', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: n, n: n, casoId: det.casoId || null}); });
      case 'compra': case 'venta': {
        // Kilos e importe son del evento entero: van al primer hecho (principal). Los demás items quedan en 0
        // para no duplicar kilos ni pedir datos que completar_datos nunca podría cargar.
        const fin = extraerFin(det.fin, tipo);
        let hubo = false;
        return porItem(function(it, n){
          const h = emitir(ctx, {clase: tipo, lugar: lugar, categoria: cat(it), dueno: dueno(it),
            delta: tipo === 'compra' ? n : -n, n: n});
          if (!hubo) { hubo = true; h.principal = true; h.kilos = fin.kilos; h.importe = fin.importe; }
          else { h.kilos = 0; h.importe = 0; }
        });
      }
      case 'muerte':
        return porItem(function(it, n){
          emitir(ctx, {clase: 'muerte', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: -n, n: n,
            esMuerte: true, grupoTernero: det.grupoTernero || null});
        });
      case 'consumo':
        return porItem(function(it, n){ emitir(ctx, {clase: 'consumo', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: -n, n: n}); });
      case 'desaparecido':
        return porItem(function(it, n){ emitir(ctx, {clase: 'desaparecido', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: -n, n: n, casoId: det.casoId || null}); });
      case 'perdida':
        return porItem(function(it, n){ emitir(ctx, {clase: 'cierre_caso', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: 0, n: n, casoId: det.casoId || null}); });
      case 'muerte_desaparecido':
        return porItem(function(it, n){ emitir(ctx, {clase: 'cierre_caso', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: 0, n: n, esMuerte: true, casoId: det.casoId || null}); });
      case 'traslado_entrada':
        return porItem(function(it, n){ emitir(ctx, {clase: 'traslado_entrada', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: n, n: n, trasladoId: det.trasladoId || null}); });
      case 'traslado_salida':
        return porItem(function(it, n){ emitir(ctx, {clase: 'traslado_salida', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: -n, n: n, trasladoId: det.trasladoId || null}); });
      case 'movimiento': case 'movimiento_todo': case 'movimiento_multi': {
        const destino = det.destino ? String(det.destino) : '';
        if (!destino) return pendiente(f, 'movimiento_sin_destino');
        items.forEach(function(it){ movimientoPar(f, ctx, lugar, destino, it); });
        return;
      }
      case 'movimiento_guia': {
        const desde = dueDe(det.desde), hacia = dueDe(det.hacia);
        const clase = clasePorCambio(ctx.fecha, false, desde, hacia);
        return porItem(function(it, n){
          emitir(ctx, {clase: clase, lugar: lugar, categoria: cat(it), dueno: desde, delta: -n, n: n});
          emitir(ctx, {clase: clase, lugar: lugar, categoria: cat(it), dueno: hacia, delta: n, n: n});
        });
      }
      case 'envio_campo_ajeno':
        return porItem(function(it, n){
          emitir(ctx, {clase: 'envio_campo_ajeno', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: -n, n: n});
          emitir(ctx, {clase: 'envio_campo_ajeno', lugar: 'campoAjeno', categoria: cat(it), dueno: dueno(it), delta: n, n: n});
        });
      case 'retorno_campo_ajeno':
        return porItem(function(it, n){
          emitir(ctx, {clase: 'retorno_campo_ajeno', lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: n, n: n});
          emitir(ctx, {clase: 'retorno_campo_ajeno', lugar: 'campoAjeno', categoria: cat(it), dueno: dueno(it), delta: -n, n: n});
        });
      case 'vecino_paso': case 'vecino_retorno': {
        const v = normVecino(det.vecino);
        if (!v) return pendiente(f, 'vecino_sin_nombre');
        const lug = 'vecino:' + v;
        const sale = tipo === 'vecino_paso';
        return porItem(function(it, n){
          emitir(ctx, {clase: tipo, lugar: lugar, categoria: cat(it), dueno: dueno(it), delta: sale ? -n : n, n: n});
          emitir(ctx, {clase: tipo, lugar: lug, categoria: cat(it), dueno: dueno(it), delta: sale ? n : -n, n: n});
        });
      }
      case 'vecino_aparecido': case 'vecino_perdida': case 'vecino_muerte': {
        const v = normVecino(det.vecino);
        if (!v) return pendiente(f, 'vecino_sin_nombre');
        const sumaVecino = tipo === 'vecino_aparecido';
        return porItem(function(it, n){
          emitir(ctx, {clase: tipo, lugar: 'vecino:' + v, categoria: cat(it), dueno: dueno(it),
            delta: sumaVecino ? n : -n, n: n, esMuerte: tipo === 'vecino_muerte',
            grupoTernero: tipo === 'vecino_muerte' ? (det.grupoTernero || null) : null, casoId: det.casoId || null});
        });
      }
      case 'potrero_eliminado': {
        const nom = String(lugar || det.potrero);   // la app usa row.potrero (ya traducido), no detalle.potrero
        eliminados.add(nom);
        return emitir(ctx, {clase: 'potrero_eliminado', lugar: nom, categoria: '', dueno: '', delta: 0, n: 0});
      }
      default:
        if (SIN_EFECTO.test(tipo)) return;
        return pendiente(f, 'tipo_desconocido');
    }
  }

  for (let idx = 0; idx < ord.length; idx++) {
    const f = ord[idx];
    const fecha = parsearFecha(f.fecha_cliente);
    if (!fecha) { pendiente(f, 'fecha_invalida'); continue; }
    const det = (f.detalle && typeof f.detalle === 'object') ? f.detalle : {};
    const ctx = {fecha: fecha, eventId: f.event_id, tipo: f.tipo, creado: f.creado_en || '', orden: idx};
    if (f.tipo === 'correccion') { correccion(f, det, ctx); continue; }
    if (f.tipo !== 'potrero_eliminado' && eliminados.has(String(f.potrero))) { pendiente(f, 'potrero_eliminado_descartado'); continue; }
    procesarEvento(f, det, ctx);
    const primero = Array.isArray(det.items) && det.items[0] ? det.items[0] : {};
    originales.push({
      eventId: f.event_id, tipo: f.tipo, fecha: fecha, creado: f.creado_en || '', potrero: f.potrero,
      categoria: String(det.categoria || primero.categoria || ''),
      cantidad: cantidadEntera(det.cantidad !== undefined ? det.cantidad : primero.cantidad),
      dueno: dueDe(det.dueno !== undefined ? det.dueno : primero.dueno),
      establecimiento: f.establecimiento, casoId: det.casoId || null,
      usado_anular: false, usado_completar: false, usado_reclasificar: false
    });
  }

  const finales = hechos.filter(function(h){ return !anulados.has(h.eventId); });
  finales.forEach(function(h){
    if (h.clase !== 'compra' && h.clase !== 'venta') return;
    if (h.anulado) return;
    if (h.kilos === null) pend.push({motivo: 'sin_kilos', tipo: h.tipo, eventId: h.eventId, categoria: h.categoria});
    if (h.importe === null) pend.push({motivo: 'sin_importe', tipo: h.tipo, eventId: h.eventId, categoria: h.categoria});
  });
  return {hechos: finales, pendientes: pend.filter(function(p){ return !anulados.has(p.eventId); })};
}

// Existencias sin tener en cuenta los potreros eliminados (ver perdidasPorPotrero).
// El seed se aplica siempre, sin mirar fechaSeed: igual que estadoInicial() en la app. fechaSeed es solo informativo.
function existenciasBrutas(hechos, seed, hastaISO, filtro){
  const out = {};
  const lugarDe = function(l){ return out[l] || (out[l] = {}); };
  Object.keys(seed || {}).forEach(function(p){
    const an = (seed[p] && seed[p].animales) || {};
    Object.keys(an).forEach(function(k){
      const pc = partesClave(k);
      const lug = lugarDe(p);
      const key = claveCelda(pc.cat, pc.dueno);
      lug[key] = (lug[key] || 0) + Number(an[k] || 0);
    });
  });
  (hechos || []).forEach(function(h){
    if (!h.delta || h.fecha > hastaISO) return;
    if (filtro && !filtro(h)) return;
    const lug = lugarDe(h.lugar);
    const key = claveCelda(h.categoria, h.dueno);
    lug[key] = (lug[key] || 0) + h.delta;
  });
  return out;
}

// Un potrero eliminado (potrero_eliminado) borra en la app todo lo que tenía, sin evento de baja. Para cada
// eliminación: las celdas del potrero justo antes de su fecha (animales = las positivas).
function perdidasPorPotrero(hechos, seed){
  return (hechos || []).filter(function(h){ return h.clase === 'potrero_eliminado'; }).map(function(h){
    const celdas = (existenciasBrutas(hechos, seed, diaAntes(h.fecha)))[h.lugar] || {};
    let animales = 0;
    Object.keys(celdas).forEach(function(k){ if (celdas[k] > 0) animales += celdas[k]; });
    return {lugar: h.lugar, fecha: h.fecha, animales: animales, celdas: celdas};
  });
}

// Existencias por lugar y celda: el seed más los deltas de los hechos con fecha <= hastaISO.
// Las celdas negativas son faltantes (animales que faltaban en la app). Un potrero eliminado en o antes de
// hastaISO ya no tiene animales: se descartan (la app los pierde).
function existencias(hechos, seed, hastaISO, filtro){
  const out = existenciasBrutas(hechos, seed, hastaISO, filtro);
  perdidasPorPotrero(hechos, seed).forEach(function(p){ if (p.fecha <= hastaISO) delete out[p.lugar]; });
  return out;
}

// Suma de existencias por categoría, solo de dueños propios.
function propiosPorCategoria(exist, propios){
  const m = {};
  Object.keys(exist || {}).forEach(function(lug){
    Object.keys(exist[lug]).forEach(function(k){
      const pc = partesClave(k);
      if (!esPropio(pc.dueno, propios)) return;
      m[pc.cat] = (m[pc.cat] || 0) + exist[lug][k];
    });
  });
  return m;
}

// Mismas existencias propias que propiosPorCategoria, separadas por lugar: potreros de la app (los que cuenta
// stock_potreros), vecinos (vecino:<nombre>) y campo ajeno. Sirve para explicar por qué el total no coincide con la app.
function propiosPorLugar(exist, propios){
  const m = {potreros: 0, vecinos: 0, campoAjeno: 0};
  Object.keys(exist || {}).forEach(function(lug){
    const parte = lug === 'campoAjeno' ? 'campoAjeno' : (lug.indexOf('vecino:') === 0 ? 'vecinos' : 'potreros');
    Object.keys(exist[lug]).forEach(function(k){
      if (!esPropio(partesClave(k).dueno, propios)) return;
      m[parte] += exist[lug][k];
    });
  });
  return m;
}

// potreroEliminado: animales propios que se pierden cuando la app borra un potrero (sin evento de baja).
const COLS_BALANCE = ['nacimientos', 'compras', 'entradas', 'ventas', 'muertes', 'consumo', 'salidas',
  'carga', 'cambioCategoria', 'pasaDeAjeno', 'pasaAAjeno', 'reversiones', 'potreroEliminado'];
const COL_DE_CLASE = {
  nacimiento: 'nacimientos', compra: 'compras', ingreso: 'entradas', traslado_entrada: 'entradas',
  encontrado: 'entradas', vecino_aparecido: 'entradas', venta: 'ventas', muerte: 'muertes',
  vecino_muerte: 'muertes', consumo: 'consumo', traslado_salida: 'salidas', desaparecido: 'salidas',
  vecino_perdida: 'salidas', carga: 'carga', cambio_dueno_carga: 'carga', cambio_categoria: 'cambioCategoria',
  reversion: 'reversiones'
};

// Clases de la carga inicial (ingreso y cambio de dueño hasta cargaHasta). Forman parte del arranque.
const CLASES_CARGA = ['carga', 'cambio_dueno_carga'];

// Existencias de arranque (la foto que deja la carga inicial en la app, cargaHasta). Es el seed más los hechos de
// carga hasta cargaHasta, y todo lo anterior a desdeISO (de cualquier clase: ya estaba en el campo al 1/7). Lo que
// pasó en la ventana y no es carga (nacimientos, ventas, muertes...) no va acá: son movimientos del balance.
// Los potreros eliminados antes de desdeISO se descartan; los eliminados dentro de la ventana van en la columna
// potreroEliminado del balance, así que sus animales sí cuentan acá.
function existenciasArranque(hechos, seed, desdeISO, cargaHasta){
  // Se filtran los hechos antes de llamar a existencias(): así una baja de potrero dentro de la ventana no se descarta
  // acá (su efecto ya va en la columna potreroEliminado del balance).
  const arranque = (hechos || []).filter(function(h){
    return h.fecha < desdeISO || (CLASES_CARGA.indexOf(h.clase) >= 0 && h.fecha <= cargaHasta);
  });
  return existencias(arranque, seed, cargaHasta);
}

// Filas por categoría (solo propios). final = inicial + Σ columnas.
// opciones.cargaEnInicial: la carga (carga / cambio_dueno_carga) ya está dentro de `inicial` (ver
// existenciasArranque), así que no se suma otra vez en la columna carga.
function balance(hechos, opciones, desdeISO, hastaISO, inicial){
  const op = opciones || {};
  const propios = op.duenosPropios || null;
  let ini = inicial;
  if (!ini) ini = propiosPorCategoria(existencias(hechos, op.seed, diaAntes(desdeISO)), propios);
  const filas = {};
  const fila = function(cat){
    if (!filas[cat]) {
      filas[cat] = {categoria: cat, inicial: 0, nacimientos: 0, compras: 0, entradas: 0, ventas: 0, muertes: 0,
        consumo: 0, salidas: 0, carga: 0, cambioCategoria: 0, pasaDeAjeno: 0, pasaAAjeno: 0, reversiones: 0,
        potreroEliminado: 0, final: 0};
    }
    return filas[cat];
  };
  Object.keys(ini).forEach(function(c){ fila(c).inicial = ini[c]; });
  (hechos || []).forEach(function(h){
    if (h.propio === false || !h.delta || h.parejaAnulada) return;
    if (h.fecha < desdeISO || h.fecha > hastaISO) return;
    if (op.cargaEnInicial && CLASES_CARGA.indexOf(h.clase) >= 0) return;
    let col = COL_DE_CLASE[h.clase];
    if (h.clase === 'cambio_dueno') col = h.delta > 0 ? 'pasaDeAjeno' : 'pasaAAjeno';
    if (!col) return;   // movimientos entre lugares propios y el resto: no son columnas
    fila(h.categoria)[col] += h.delta;
  });
  // Animales propios de un potrero eliminado dentro del período: lo que había ahí justo antes se pierde.
  perdidasPorPotrero(hechos, op.seed).forEach(function(p){
    if (p.fecha < desdeISO || p.fecha > hastaISO) return;
    const prop = propiosPorCategoria({x: p.celdas}, propios);
    Object.keys(prop).forEach(function(c){ fila(c).potreroEliminado -= prop[c]; });
  });
  return Object.keys(filas).sort().map(function(c){
    const r = filas[c];
    r.final = r.inicial + COLS_BALANCE.reduce(function(s, k){ return s + r[k]; }, 0);
    return r;
  });
}

// Pendientes que dependen del período del balance (no de un evento solo):
//  - carga_en_periodo: cargas iniciales (carga / cambio_dueno_carga) que caen dentro de [desdeISO, hastaISO].
//  - potrero_eliminado_con_animales: potreros eliminados en el período con animales justo antes (cuenta incluida).
// Devuelve la lista; cada evento se reporta una sola vez.
function pendientesDelPeriodo(hechos, opciones, desdeISO, hastaISO){
  const op = opciones || {};
  const out = [];
  const vistos = new Set();
  (hechos || []).forEach(function(h){
    if (h.fecha < desdeISO || h.fecha > hastaISO) return;
    if (h.clase !== 'carga' && h.clase !== 'cambio_dueno_carga') return;
    const k = h.eventId + '|' + h.clase;
    if (vistos.has(k)) return;
    vistos.add(k);
    out.push({motivo: 'carga_en_periodo', tipo: h.tipo, eventId: h.eventId, categoria: h.categoria, fecha: h.fecha});
  });
  // Propios y ajenos por separado: los propios son pérdida de stock propio; los ajenos, de terceros.
  perdidasPorPotrero(hechos, op.seed).forEach(function(p){
    if (p.fecha < desdeISO || p.fecha > hastaISO) return;
    let propios = 0, ajenos = 0;
    Object.keys(p.celdas).forEach(function(k){
      const n = p.celdas[k];
      if (!(n > 0)) return;
      if (esPropio(partesClave(k).dueno, op.duenosPropios || null)) propios += n; else ajenos += n;
    });
    if (!(propios + ajenos > 0)) return;
    out.push({motivo: 'potrero_eliminado_con_animales', potrero: p.lugar, fecha: p.fecha, propios: propios, ajenos: ajenos});
  });
  return out;
}

// Kilos producidos por especie (formulas.md §2). pesos = {cat: {ini, fin}}.
function kilosProducidos(p){
  const especie = p.especie || null;
  const pesos = p.pesos || {};
  const enEsp = function(cat){ return !especie || especieDe(cat) === especie; };
  const pmed = function(cat){ const q = pesos[cat]; return q ? (q.ini + q.fin) / 2 : 0; };
  const estimados = [];
  let kgIni = 0, kgFin = 0, kgPotEl = 0;
  (p.balance || []).forEach(function(r){
    if (!enEsp(r.categoria)) return;
    const q = pesos[r.categoria] || {ini: 0, fin: 0};
    kgIni += r.inicial * q.ini;
    kgFin += r.final * q.fin;
    // Propios que la app perdió al borrar un potrero (sin evento de baja): son un dato de error, no producción.
    // Se suman de vuelta al peso final de la categoría, como si siguieran en el campo: así la producción queda igual
    // que si el potrero no se hubiera borrado. Quedan marcados en estimados.
    const perdidos = -(r.potreroEliminado || 0);
    if (perdidos > 0) {
      const kg = perdidos * q.fin;
      kgPotEl += kg;
      estimados.push({categoria: r.categoria, motivo: 'potrero_eliminado', n: perdidos, kg: kg});
    }
  });
  let kgVendidos = 0, kgComprados = 0, kgTrSal = 0, kgTrEnt = 0, kgConsumo = 0;
  (p.hechos || []).forEach(function(h){
    if (!h.propio || h.anulado || !enEsp(h.categoria)) return;
    const kgMed = h.n * pmed(h.categoria);
    if (h.clase === 'venta' || h.clase === 'compra') {
      if (h.kilos !== null) {
        if (h.clase === 'venta') kgVendidos += h.kilos; else kgComprados += h.kilos;
      } else {
        if (h.clase === 'venta') kgVendidos += kgMed; else kgComprados += kgMed;
        estimados.push({eventId: h.eventId, categoria: h.categoria, motivo: 'sin_kilos', kg: kgMed});
      }
    } else if (h.clase === 'traslado_salida') { kgTrSal += kgMed; }
    else if (h.clase === 'traslado_entrada') { kgTrEnt += kgMed; }
    else if (h.clase === 'consumo') { kgConsumo += kgMed; }
  });
  const produccion = kgVendidos - kgComprados + kgTrSal - kgTrEnt + (kgFin - kgIni) + kgConsumo + kgPotEl;
  return {
    kgVendidos: kgVendidos, kgComprados: kgComprados, kgTrasladoSalida: kgTrSal, kgTrasladoEntrada: kgTrEnt,
    kgIni: kgIni, kgFin: kgFin, kgConsumo: kgConsumo, kgPotreroEliminado: kgPotEl, produccion: produccion,
    estimados: estimados
  };
}

// Carne equivalente (formulas.md §3): kg bovinos + kg ovinos + factor × lana.
function carneEquivalente(kgBovinos, kgOvinos, lanaKg, factor){
  return kgBovinos + kgOvinos + (factor === undefined ? FACTOR_LANA_DEFAULT : factor) * lanaKg;
}

// Valor del inventario al inicio y al cierre (formulas.md §6). precios = {cat: {ini, fin}} en US$/kg.
function valorInventario(rows, pesos, precios){
  let ini = 0, fin = 0;
  (rows || []).forEach(function(r){
    const p = pesos[r.categoria] || {ini: 0, fin: 0};
    const pr = precios[r.categoria] || {ini: 0, fin: 0};
    ini += r.inicial * p.ini * pr.ini;
    fin += r.final * p.fin * pr.fin;
  });
  return {ini: ini, fin: fin, diferencia: fin - ini};
}

// Vigentes por id de un tipo base (esquila, senalada...) con sus ediciones y bajas.
function vigentesPorId(filas, base, editada, eliminada){
  const mapa = new Map();
  ordenar(filas || []).forEach(function(f){
    const d = (f.detalle && typeof f.detalle === 'object') ? f.detalle : {};
    if (f.tipo === base) {
      mapa.set(d.id, {det: d, fecha: parsearFecha(f.fecha_cliente)});
    } else if (f.tipo === editada && mapa.has(d.id)) {
      const prev = mapa.get(d.id);
      mapa.set(d.id, {det: Object.assign({}, prev.det, d), fecha: parsearFecha(d.fecha) || prev.fecha});
    } else if (f.tipo === eliminada) {
      mapa.delete(d.id);
    }
  });
  return Array.from(mapa.values());
}

// Lana del ejercicio: kg = suma de lana[].kg de las esquilas vigentes. esquilas = esquilas del ejercicio;
// esquilasSinKg = las que no traen ningún kg (lana vacía o sin kg). La página muestra "falta kg de lana" si
// todas las esquilas del ejercicio están sin kg, en vez de 0.
function lanaDelEjercicio(filas, ejercicio){
  let kg = 0, esquilas = 0, esquilasSinKg = 0;
  vigentesPorId(filas, 'esquila', 'esquila_editada', 'esquila_eliminada').forEach(function(v){
    if (!v.fecha || ejercicioDe(v.fecha) !== ejercicio) return;
    esquilas++;
    let hayKg = false;
    (Array.isArray(v.det.lana) ? v.det.lana : []).forEach(function(l){
      const k = num(l.kg);
      if (k !== null) { kg += k; hayKg = true; }
    });
    if (!hayKg) esquilasSinKg++;
  });
  return {kg: kg, esquilas: esquilas, esquilasSinKg: esquilasSinKg};
}

// Resultado económico (formulas.md §6). lana = {kg, precio}; el resto son US$.
function resultado(p){
  const q = Object.assign({ventas: 0, compras: 0, trasladosSalida: 0, trasladosEntrada: 0, valorIni: 0, valorFin: 0,
    consumo: 0, lana: {kg: 0, precio: 0}, otrosIngresos: 0, costoProduccion: 0, renta: 0, intereses: 0, superficie: 0}, p || {});
  const lana = (q.lana && typeof q.lana === 'object') ? q.lana.kg * q.lana.precio : 0;
  const diferencia = q.valorFin - q.valorIni;
  const pb = q.ventas - q.compras + q.trasladosSalida - q.trasladosEntrada + diferencia + q.consumo + lana + q.otrosIngresos;
  const ik = pb - q.costoProduccion;
  const inNeto = ik - q.renta - q.intereses;
  const ha = q.superficie > 0 ? q.superficie : null;
  const porHa = function(v){ return ha ? v / ha : null; };
  return {
    pb: pb, costo: q.costoProduccion, ingresoCapital: ik, ingresoNeto: inNeto,
    ip: pb ? q.costoProduccion / pb : null, diferenciaInventario: diferencia, lana: lana,
    porHa: {pb: porHa(pb), costo: porHa(q.costoProduccion), ingresoCapital: porHa(ik), ingresoNeto: porHa(inNeto)}
  };
}

// UG de un mes (formulas.md §4). existenciasMes = {lugar: {"cat||dueño": n}}; se saltean vecinos y campo ajeno.
function coefDe(cat, mes, coef){
  const meses = UG_MESES_SIN[cat];
  if (meses && meses.indexOf(mes) >= 0) return 0;
  if (coef && coef[cat] !== undefined) return Number(coef[cat]);
  return UG_DEFAULT[cat] !== undefined ? UG_DEFAULT[cat] : 1;
}
function vacaConTernero(mes){ return mes >= 10 || mes <= 3; }
function ugDelMes(exist, finMesISO, coef, duenosPropios){
  const f = parsearFecha(finMesISO);
  if (!f) return null;
  const mes = Number(f.slice(5, 7));
  const ajeno = function(d){ return !!duenosPropios && d !== '' && duenosPropios.indexOf(d) < 0; };
  let total = 0, ajena = 0;
  const porEspecie = {bovino: 0, ovino: 0, equino: 0};
  const porDueno = Object.create(null);
  const sumar = function(u, sp, d){
    const dueno = porDueno[d] || (porDueno[d] = {total: 0, porEspecie: {bovino: 0, ovino: 0, equino: 0}});
    total += u;
    dueno.total += u;
    if (sp) {
      porEspecie[sp] += u;
      dueno.porEspecie[sp] += u;
    }
    if (ajeno(d)) ajena += u;
  };
  Object.keys(exist || {}).forEach(function(lugar){
    if (lugar === 'campoAjeno' || lugar.indexOf('vecino:') === 0) return;
    const cel = exist[lugar] || {};
    let vacasPos = 0, ternerosPos = 0;
    const vacasPorDueno = Object.create(null);
    Object.keys(cel).forEach(function(k){
      const n = cel[k];
      if (!(n > 0)) return;
      const pc = partesClave(k);
      if (pc.cat === 'Vacas') { vacasPos += n; vacasPorDueno[pc.dueno] = (vacasPorDueno[pc.dueno] || 0) + n; }
      if (pc.cat === 'Terneros') ternerosPos += n;
      sumar(n * coefDe(pc.cat, mes, coef), especieDe(pc.cat), pc.dueno);
    });
    // Vaca con ternero al pie: 1,2 de octubre a marzo, por potrero, hasta el total de Vacas.
    if (vacaConTernero(mes)) {
      const nCon = Math.min(vacasPos, ternerosPos);
      const extra = Math.max(0, UG_VACA_CON_TERNERO - coefDe('Vacas', mes, coef));
      if (nCon > 0 && extra > 0) {
        Object.keys(vacasPorDueno).forEach(function(d){
          sumar(nCon * extra * vacasPorDueno[d] / vacasPos, 'bovino', d);
        });
      }
    }
  });
  return {total: total, ajena: ajena, porEspecie: porEspecie, porDueno: porDueno};
}

// Copia de los hechos con las correcciones de dueño indicadas llevadas a la fecha `desde` (nunca más tarde). Solo para la
// dotación por dueño: el resto de los cálculos usa los hechos con su fecha real (formulas.md §4).
function conDuenosCorregidos(hechos, corregidos){
  if (!corregidos) return hechos;
  return hechos.map(function(h){
    if (corregidos.eventos.indexOf(h.eventId) < 0 || h.fecha <= corregidos.desde) return h;
    return Object.assign({}, h, {fecha: corregidos.desde});
  });
}

// Dotación por dueño sobre su parte de la superficie de pastoreo (formulas.md §4).
function dotacionPorDueno(ug, ha, reparto){
  if (!reparto || !reparto.length) return null;
  ha = Number.isFinite(ha) && ha > 0 ? ha : null;
  const partes = reparto.reduce(function(s, r){ return s + r.partes; }, 0);
  const asignados = Object.create(null);
  const filas = reparto.map(function(r){
    const superficie = ha === null ? null : ha * r.partes / partes;
    let total = 0;
    const porEspecie = {bovino: 0, ovino: 0, equino: 0};
    r.duenos.forEach(function(d){
      asignados[d] = true;
      const u = ug.porDueno[d];
      if (!u) return;
      total += u.total;
      porEspecie.bovino += u.porEspecie.bovino;
      porEspecie.ovino += u.porEspecie.ovino;
      porEspecie.equino += u.porEspecie.equino;
    });
    return {nombre: r.nombre, ha: superficie, total: total, porEspecie: porEspecie,
      ugHa: superficie > 0 ? total / superficie : null};
  });
  const aparte = Object.keys(ug.porDueno).filter(function(d){
    return !asignados[d] && ug.porDueno[d].total !== 0;
  }).map(function(d){
    return {nombre: d || 'Sin asignar', total: ug.porDueno[d].total, porEspecie: ug.porDueno[d].porEspecie};
  }).sort(function(a, b){ return a.nombre.localeCompare(b.nombre, 'es-UY'); });
  return {filas: filas, aparte: aparte, total: {ha: ha, total: ug.total, porEspecie: ug.porEspecie,
    ugHa: ha === null ? null : ug.total / ha}};
}

// Indicadores reproductivos (formulas.md §5). Solo cuentan animales de dueños propios (h.propio, que armarHechos
// calcula con duenosPropios) y los hechos no anulados.
function marcacion(hechos, ejercicio, vacasEntoradas){
  let nacidos = 0, muertos = 0;
  (hechos || []).forEach(function(h){
    if (h.ejercicio !== ejercicio || h.propio === false || h.anulado) return;
    if (h.clase === 'nacimiento' && (h.categoria === 'Terneros' || h.categoria === 'Terneras')) nacidos += h.n;
    if ((h.clase === 'muerte' || h.clase === 'vecino_muerte') && h.esMuerte && h.grupoTernero === 'temporada') muertos += h.n;
  });
  const marcados = nacidos - muertos;
  return {
    nacidos: nacidos, muertosTemporada: muertos, marcados: marcados,
    porcentaje: vacasEntoradas > 0 ? marcados / vacasEntoradas * 100 : null
  };
}
// Existencia propia promedio (formulas.md §5): promedio de las existencias propias al cierre de cada mes con datos.
// finesMes = fechas ISO de fin de mes de esos meses. Null si no hay ninguno.
function existenciaPropiaPromedio(hechos, seed, finesMes, duenosPropios){
  const fines = finesMes || [];
  if (!fines.length) return null;
  let suma = 0;
  fines.forEach(function(fm){
    const m = propiosPorCategoria(existencias(hechos, seed, fm), duenosPropios);
    suma += Object.keys(m).reduce(function(s, k){ return s + m[k]; }, 0);
  });
  return suma / fines.length;
}
// Mortandad % (formulas.md §5): muertes propias del ejercicio ÷ existencia propia promedio. Null si falta cualquiera.
function mortandad(muertes, promedio){
  return (promedio > 0 && muertes !== null && muertes !== undefined) ? muertes / promedio * 100 : null;
}

function senalada(filas, ejercicio, ovejasEncarneradas){
  let machos = 0, hembras = 0;
  vigentesPorId(filas, 'senalada', 'senalada_editada', 'senalada_eliminada').forEach(function(v){
    if (!v.fecha || ejercicioDe(v.fecha) !== ejercicio) return;
    machos += num(v.det.machos) || 0;
    hembras += num(v.det.hembras) || 0;
  });
  const total = machos + hembras;
  return {
    machos: machos, hembras: hembras, total: total,
    porcentaje: ovejasEncarneradas > 0 ? total / ovejasEncarneradas * 100 : null
  };
}

// Lluvia del ejercicio (mm): suma de mm de las lluvias vigentes. Aplica lluvia_editada / lluvia_eliminada por id
// (ver vigentesPorId). La fecha de una lluvia es la de su evento, o la editada si la trae.
function lluviaDelEjercicio(filas, ejercicio){
  let mm = 0;
  vigentesPorId(filas, 'lluvia', 'lluvia_editada', 'lluvia_eliminada').forEach(function(v){
    if (!v.fecha || ejercicioDe(v.fecha) !== ejercicio) return;
    const n = num(v.det.mm);
    if (n !== null) mm += n;
  });
  return mm;
}

// Inicial del 1/7 de un ejercicio, por categoría (solo dueños propios). esArranque = el primer ejercicio de la app
// (2026): es la foto de la carga inicial (existenciasArranque, cargaHasta) menos el tramo manual del 1/7 al arranque
// (tramoCat, con su signo). Los ejercicios siguientes no tienen carga ni tramo: su inicial es la existencia del día
// antes del 1/7 (el 30/6 del año), calculada con los hechos. No usar existenciasArranque para ellos: cortaría en cargaHasta.
function inicialPropios(hechos, seed, duenosPropios, ejercicio, cargaHasta, tramoCat, esArranque){
  const desde = ejercicio + '-07-01';
  const m = {};
  if (esArranque) {
    const arr = propiosPorCategoria(existenciasArranque(hechos, seed, desde, cargaHasta), duenosPropios);
    Object.keys(arr).forEach(c => { m[c] = arr[c] - ((tramoCat || {})[c] || 0); });
    Object.keys(tramoCat || {}).forEach(c => { if (!(c in m)) m[c] = -tramoCat[c]; });
    return m;
  }
  return propiosPorCategoria(existencias(hechos, seed, diaAntes(desde)), duenosPropios);
}

function haConSigno(r){
  if (r.forma === 'pastoreo_da') return 0;
  return Number(r.ha) * (r.forma === 'arrendamiento_da' ? -1 : 1);
}

function haVigentes(renglones, fecha){
  var ha = renglones.reduce(function(total, r){
    return total + (!r.anulado && r.desde <= fecha && (!r.hasta || r.hasta >= fecha) ? haConSigno(r) : 0);
  }, 0);
  // Sin el resto de los decimales binarios: 0,1 + 0,2 - 0,3 tiene que dar 0 (si no, hay UG/ha disparatada o aviso falso).
  return Math.round(ha * 1e6) / 1e6 || 0;
}

function diasInclusivos(desde, hasta){
  if (hasta < desde) return 0;
  return (Date.parse(hasta + 'T00:00:00Z') - Date.parse(desde + 'T00:00:00Z')) / 86400000 + 1;
}

function diasDeUso(renglon, desde, hasta){
  return diasInclusivos(renglon.desde > desde ? renglon.desde : desde,
    renglon.hasta && renglon.hasta < hasta ? renglon.hasta : hasta);
}

function haEfectivas(renglones, desde, hasta){
  var dias = diasInclusivos(desde, hasta);
  var filas = renglones.filter(function(r){ return !r.anulado; }).map(function(r){
    var uso = diasDeUso(r, desde, hasta);
    var fraccion = dias > 0 ? uso / dias : 0;
    return {renglon: r, dias: uso, fraccion: fraccion, ha: fraccion ? haConSigno(r) * fraccion : 0};
  });
  return {total: filas.reduce(function(total, f){ return total + f.ha; }, 0), dias: dias, filas: filas};
}

function rentaPactada(renglon, fraccion){
  if (renglon.forma === 'propio' || renglon.precio == null) return null;
  var anual = Number(renglon.precio);
  if (renglon.precio_unidad === 'usd_ha_mes') anual *= Number(renglon.ha) * 12;
  else if (renglon.precio_unidad === 'usd_ha_anio') anual *= Number(renglon.ha);
  else if (renglon.precio_unidad === 'usd_mes') anual *= 12;
  else if (renglon.precio_unidad !== 'usd_anio') return null;
  return anual * fraccion;
}

const API = {
  haVigentes: haVigentes, diasDeUso: diasDeUso, haEfectivas: haEfectivas, rentaPactada: rentaPactada,
  ESPECIES: ESPECIES, UG_MESES_SIN: UG_MESES_SIN, UG_DEFAULT: UG_DEFAULT, UG_VACA_CON_TERNERO: UG_VACA_CON_TERNERO,
  FACTOR_LANA_DEFAULT: FACTOR_LANA_DEFAULT,
  parsearFecha: parsearFecha, ejercicioDe: ejercicioDe, armarHechos: armarHechos, existencias: existencias,
  balance: balance, existenciasArranque: existenciasArranque, existenciaPropiaPromedio: existenciaPropiaPromedio,
  mortandad: mortandad, kilosProducidos: kilosProducidos, carneEquivalente: carneEquivalente,
  valorInventario: valorInventario, lanaDelEjercicio: lanaDelEjercicio, resultado: resultado,
  ugDelMes: ugDelMes, dotacionPorDueno: dotacionPorDueno, conDuenosCorregidos: conDuenosCorregidos, marcacion: marcacion, senalada: senalada, especieDe: especieDe,
  propiosPorCategoria: propiosPorCategoria, propiosPorLugar: propiosPorLugar, inicialPropios: inicialPropios, pendientesDelPeriodo: pendientesDelPeriodo,
  perdidasPorPotrero: perdidasPorPotrero, lluviaDelEjercicio: lluviaDelEjercicio
};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else raiz.Gestion = API;
})(typeof window !== 'undefined' ? window : this);
