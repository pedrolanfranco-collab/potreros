/*
 * "⬇ PDF: Planilla sanitaria" (23/12/2026, PC de La Vuelta y María Laura): copia de Sanidad con las columnas de la Planilla de
 * Control Sanitario del MGAP. Con jsPDF y autotable de verdad y un Supabase falso (datos inventados).
 *
 * Controla:
 *   - Pone Chico no muestra el botón;
 *   - un renglón por fecha + producto, categorías sumadas, producto1 y producto2 separados, lo individual aparte del lote;
 *   - los días de espera y el "hasta"; ovinos aparte; producto en otra mayúscula; lo dudoso marcado y nunca completado solo;
 *   - 10 renglones por hoja y más de 1000 filas (paginación);
 *   - los avisos: fechas al revés, cargas sin enviar, error de lectura, lista vacía (clave del campo);
 *   - no escribe nada en Supabase.
 *
 * Uso: node tests/probar_planilla_sanitaria.js <index.html> [<index.html> ...]   (solo las variantes PC)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
const dormir = ms => new Promise(r => setTimeout(r, ms));
const rechazosNode = [];
process.on('unhandledRejection', e => rechazosNode.push(String((e && e.stack) || e)));

const MODS = path.join(__dirname, 'node_modules');
const PAQUETES = {
  jspdf: { archivo: path.join(MODS, 'jspdf', 'dist', 'jspdf.umd.min.js'), url: v => `https://cdn.jsdelivr.net/npm/jspdf@${v}/dist/jspdf.umd.min.js` },
  'jspdf-autotable': { archivo: path.join(MODS, 'jspdf-autotable', 'dist', 'jspdf.plugin.autotable.min.js'), url: v => `https://cdn.jsdelivr.net/npm/jspdf-autotable@${v}/dist/jspdf.plugin.autotable.min.js` },
};
const versiones = require('./package.json').devDependencies;
const sri = archivo => 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(archivo)).digest('base64');

function limites(){
  const b = { getCenter(){ return { lat: -31.98, lng: -56.34 }; }, extend(){ return b; },
    isValid(){ return true; }, pad(){ return b; }, getNorth(){ return -31.9; },
    getSouth(){ return -32.0; }, getEast(){ return -56.3; }, getWest(){ return -56.4; },
    contains(){ return true; } };
  return b;
}
function stubLeaflet(win){
  const conocidos = {
    getBounds: () => limites(), getLatLng: () => ({ lat: -31.98, lng: -56.34 }),
    getElement: () => win.document.createElement('div'),
    getTooltip: () => ({ setContent(){}, getElement(){ return win.document.createElement('div'); } }),
    getPopup: () => ({ setContent(){}, isOpen(){ return false; } }), isPopupOpen: () => false
  };
  const capa = () => {
    const o = new Proxy({ __capa: true }, {
      get(t, prop){
        if(prop in t) return t[prop];
        if(typeof prop !== 'string') return undefined;
        if(conocidos[prop]) return conocidos[prop];
        return () => o;
      }, has(){ return true; } });
    return o;
  };
  const mapa = { _capas: new Set(), setView(){ return mapa; }, fitBounds(){ return mapa; },
    on(){ return mapa; }, addLayer(l){ mapa._capas.add(l); return mapa; },
    removeLayer(l){ mapa._capas.delete(l); return mapa; }, hasLayer(l){ return mapa._capas.has(l); },
    getZoom(){ return 14; }, invalidateSize(){ return mapa; }, setMaxBounds(){ return mapa; } };
  win.L = { map(){ return mapa; }, tileLayer(){ const c = capa(); mapa._capas.add(c); return c; },
    polygon(){ return capa(); }, marker(){ return capa(); }, circleMarker(){ return capa(); },
    circle(){ return capa(); }, divIcon(){ return {}; }, latLng(a, b){ return { lat: a, lng: b }; },
    latLngBounds(){ return limites(); } };
  win.JSZip = function(){ return { file(){}, generateAsync(){ return Promise.resolve(new win.Blob([])); } }; };
}

async function levantarApp(archivo){
  const html = fs.readFileSync(archivo, 'utf-8');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  // las librerías reales, como las carga el navegador (UMD: quedan en window.jspdf y autotable se engancha sola)
  win.eval(fs.readFileSync(PAQUETES.jspdf.archivo, 'utf-8'));
  win.eval(fs.readFileSync(PAQUETES['jspdf-autotable'].archivo, 'utf-8'));
  const guardados = [];
  if(win.jspdf && win.jspdf.jsPDF){
    win.jspdf.jsPDF.API.save = function(nombre){
      const bytes = Buffer.from(this.output('arraybuffer'));
      guardados.push({ nombre, paginas: this.getNumberOfPages(), bytes });
      return this;
    };
  }
  win.consultas = []; win.SUPA = {};
  win.supabase = { createClient(){ return { from(tabla){
    const filtros = { tabla, gte: null, lte: null, desde: 0, hasta: 1e9 };
    const q = new Proxy({}, { get(t, prop){
      if(prop === 'then') return res => {
        const r = win.SUPA[tabla] || { data: [], error: null };
        if(r.error) return Promise.resolve({ data: null, error: r.error, status: 500 }).then(res);
        const data = r.data.filter(f => (!filtros.gte || f.fecha >= filtros.gte) && (!filtros.lte || f.fecha <= filtros.lte)).slice(filtros.desde, filtros.hasta + 1);
        return Promise.resolve({ data: JSON.parse(JSON.stringify(data)), error: null, status: 200 }).then(res);
      };
      return (...a) => {
        if(prop === 'gte' || prop === 'lte') filtros[prop] = a[1];
        if(prop === 'range'){ filtros.desde = a[0]; filtros.hasta = a[1]; }
        if(['insert', 'update', 'delete', 'upsert'].includes(prop)) win.consultas.push(prop + ' ' + tabla);
        return q;
      };
    } });
    return q;
  } }; } };
  Object.defineProperty(win.navigator, 'onLine', { value: false, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  const codigo = Array.from(win.document.querySelectorAll('script:not([src])')).map(s => s.textContent).join('\n') +
    '\n;window.__app = { SECCIONES_PC, TABLA_SANIDAD, CONFIG, estado, traerTodo };';   // los const no salen del eval
  try { win.eval(codigo); } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(80);
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  return { win, errores, guardados };
}


const CATALOGO = [
  { producto: 'EON', tipo: 'Inyectable', dias_retiro: 122 }, { producto: 'Vacuna X', tipo: 'Vacuna', dias_retiro: 0 },
  { producto: 'Ectima', tipo: 'Vacuna', dias_retiro: 0 }, { producto: 'Pour X', tipo: 'Pour on', dias_retiro: 104 },
  { producto: 'Baño X', tipo: 'Baño', dias_retiro: 10 }, { producto: 'Implante X', tipo: 'Externo', dias_retiro: 0 },
  { producto: 'Sin plazo', tipo: 'Oral', dias_retiro: null }
];
let n = 0;
const fila = (fecha, categoria, cantidad, producto1, producto2, caravana) => ({ id: 't' + (++n), fecha, categoria, cantidad, producto1, producto2: producto2 || null, caravana: caravana || null });

async function probarArchivo(archivo){
  console.log('\n=== ' + archivo + ' ===');
  const { win, errores, guardados } = await levantarApp(archivo);
  if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
  const doc = win.document, el = id => doc.getElementById(id);
  const boton = el('btn-planilla-sanitaria');
  if(/pone-chico/.test(archivo)){ chequear('Pone Chico no muestra el botón', !!boton && boton.style.display === 'none'); return; }
  chequear('el botón se ve', !!boton && boton.style.display !== 'none');
  chequear('está en Exportar del menú de la izquierda', win.__app.SECCIONES_PC.exportar.ids.includes('btn-planilla-sanitaria'));

  // función pura
  const armar = (filas, especie) => { win.__f = filas; win.__c = CATALOGO; return JSON.parse(win.eval(`JSON.stringify(armarPlanillaSanitaria(__f, __c, '${especie || 'bovino'}'))`)); };
  let r = armar([
    fila('2026-10-01', 'Vaca', 10, 'EON', 'Vacuna X'), fila('2026-10-01', 'Vacas', 5, 'eon '), fila('2026-10-01', 'Terneras', 20, 'EON'),
    fila('2026-10-01', 'Vacas', 1, 'EON', '', '11111111'), fila('2026-10-01', 'Ovejas', 30, 'Ectima')
  ]);
  chequear('un renglón por fecha y producto; el animal suelto va aparte', r.renglones.length === 3, JSON.stringify(r.renglones));
  const lote = r.renglones.find(g => g.producto === 'EON' && !g.caravanas.length);
  chequear('suma las categorías con el nombre de DICOSE, sin mirar mayúsculas del producto', !!lote && JSON.stringify(lote.categorias.map(c => [c.nombre, c.cantidad])) === '[["Terneros/as",20],["Vacas de cría",15]]', JSON.stringify(lote));
  chequear('espera 122 días hasta 31/01/2027', !!lote && lote.dias === 122 && lote.hasta === '2027-01-31', lote && lote.hasta);
  const solo = r.renglones.find(g => g.caravanas.length);
  chequear('el animal suelto lleva su caravana', !!solo && solo.caravanas[0] === '11111111' && solo.categorias[0].cantidad === 1);
  const vac = r.renglones.find(g => g.producto === 'Vacuna X');
  chequear('una vacuna sale como inyectable y con 0 días, sin "hasta"', !!vac && vac.forma === 'Inyectable' && vac.dias === 0 && vac.hasta === null);
  chequear('los ovinos quedan afuera de la de bovinos', r.otrasEspecies === 1 && !r.renglones.some(g => g.producto === 'Ectima'));
  chequear('nada para revisar cuando está todo claro', r.revisar.length === 0, r.revisar.join(' | '));
  r = armar([fila('2026-10-01', 'Ovejas', 30, 'Ectima'), fila('2026-10-01', 'Vacas', 3, 'EON')], 'ovino');
  chequear('la de ovinos trae solo ovinos, y Ectima queda para revisar', r.renglones.length === 1 && r.renglones[0].producto === 'Ectima' && r.renglones[0].formaDuda);
  r = armar([fila('2026-10-02', 'Sin categoría', 1, 'EON'), fila('2026-10-02', 'Vaquillona de invernada', 1, 'Pour X'), fila('2026-10-02', 'Toros', 4, 'Producto raro'),
    fila('2026-10-02', 'Toros', 4, 'Sin plazo'), fila('2026-10-02', 'Toros', 4, 'Implante X'), fila('2026-10-02', 'Toros', null, 'Baño X'), fila('2026-10-02', 'Toros', 2, '')]);
  const g = p => r.renglones.find(x => x.producto === p) || {};
  chequear('categorías que no son de DICOSE, marcadas', g('EON').categorias[0].duda && g('Pour X').categorias[0].duda);
  chequear('producto fuera del catálogo: sin inventar forma ni días', g('Producto raro').formaDuda && g('Producto raro').dias === null);
  chequear('sin días en el catálogo no pone 0', g('Sin plazo').dias === null && g('Sin plazo').forma === 'Oral');
  chequear('un implante queda marcado', g('Implante X').formaDuda);
  chequear('baño y pour-on se reconocen', g('Baño X').forma === 'Baño' && g('Pour X').forma === 'Pour-on');
  chequear('7 cosas para revisar', r.revisar.length === 7, r.revisar.join(' | '));
  const cats = { 'V. CUT': 'Vacas de cría', 'V. Inv.': 'Vacas de invernada', 'Vaq. 1 a 2': 'Vaq. 1-2', 'Vaquillonas 2-3 años': 'Vaq. +2', 'Vaq. +2': 'Vaq. +2', 'Teros/as': 'Terneros/as',
    'Nov. 1 a 2': 'Nov. 1-2', 'Novillitos 1-2 años': 'Nov. 1-2', 'Nov. 2 a 3': 'Nov. 2-3', 'Novillos +3 años': 'Nov. +3', 'Nov +3': 'Nov. +3', 'Toritos': 'Toritos' };
  const malas = Object.entries(cats).filter(([a, b]) => { const c = win.eval(`psCategoria(${JSON.stringify(a)})`); return c.nombre !== b || c.duda || c.especie !== 'bovino'; });
  chequear('todas las categorías bovinas que hay cargadas tienen su nombre de DICOSE', malas.length === 0, JSON.stringify(malas));
  chequear('las ovinas también', ['Corderos/as', 'Borregas DL', 'Bgos DL', 'Bgas DL', 'Carneros', 'Consumo'].every(c => win.eval(`psCategoria(${JSON.stringify(c)})`).especie === 'ovino'));

  // de punta a punta
  const tabla = win.__app.TABLA_SANIDAD;
  const bajar = async () => { const antes = guardados.length; el('ps-bajar').click(); await dormir(400); return guardados[antes]; };
  boton.click();
  chequear('abre la ventana con fechas puestas', el('modal-planilla-sanitaria').style.display === 'flex' && !!el('ps-desde').value && !!el('ps-hasta').value);
  el('ps-desde').value = '2026-10-31'; el('ps-hasta').value = '2026-10-01';
  chequear('fechas al revés: avisa y no baja', !(await bajar()) && /Revisá las fechas/.test(el('ps-mensaje').textContent));
  el('ps-desde').value = '2026-10-01'; el('ps-hasta').value = '2026-10-31';
  win.SUPA = { productos_catalogo: { data: CATALOGO }, [tabla]: { data: [] } };
  chequear('lista vacía: avisa por la clave del campo', !(await bajar()) && /Clave del campo/.test(el('ps-mensaje').textContent), el('ps-mensaje').textContent);
  win.SUPA[tabla] = { error: { message: 'x' } };
  chequear('error de lectura: no baja un PDF a medias', !(await bajar()) && /No se pudieron leer/.test(el('ps-mensaje').textContent), el('ps-mensaje').textContent);
  win.SUPA[tabla] = { data: [] };
  for(let d = 1; d <= 12; d++) win.SUPA[tabla].data.push(fila('2026-10-' + String(d).padStart(2, '0'), 'Vacas', 10, 'EON'));
  win.SUPA[tabla].data.push(fila('2026-11-15', 'Vacas', 10, 'EON'));
  win.__app.estado.colaSanidad = [{ id: 'x' }];
  chequear('con cargas sin enviar no sale incompleta', !(await bajar()) && /sin enviar/.test(el('ps-mensaje').textContent), el('ps-mensaje').textContent);
  win.__app.estado.colaSanidad = [];
  let pdf = await bajar();
  chequear('12 renglones: 2 hojas, sin la fecha de afuera', !!pdf && pdf.paginas === 2 && /12 renglones/.test(el('ps-mensaje').textContent), el('ps-mensaje').textContent);
  chequear('PDF válido y con nombre claro', !!pdf && pdf.bytes.toString('latin1').startsWith('%PDF-') && /_planilla_sanitaria_bovinos_2026-10-01_a_2026-10-31\.pdf$/.test(pdf.nombre), pdf && pdf.nombre);
  if(/la-vuelta|maria-laura/.test(archivo) && win.__app.CONFIG.colaOrdenada){
    win.SUPA[tabla] = { data: Array.from({ length: 1500 }, () => fila('2026-10-05', 'Vacas', 1, 'EON')) };
    await bajar();
    win.__f = null;
    const total = await win.eval(`(async()=>{ const r = await traerTodo(()=> clienteSupabase().from(__app.TABLA_SANIDAD).select('id').gte('fecha','2026-10-01').lte('fecha','2026-10-31')); return armarPlanillaSanitaria(r.data, __c, 'bovino').renglones[0].categorias[0].cantidad; })()`);
    chequear('más de 1000 filas: las suma todas', total === 1500, String(total));
  }
  chequear('no escribió nada en Supabase', !win.consultas.some(c => /sanidad|catalogo/.test(c)), win.consultas.join(', '));
  chequear('sin errores sin atrapar', rechazosNode.length === 0, rechazosNode.join(' | '));
}

(async () => {
  const archivos = process.argv.slice(2);
  if(!archivos.length){ console.log('Uso: node tests/probar_planilla_sanitaria.js <index.html> [...]'); process.exit(2); }
  for(const a of archivos) await probarArchivo(a);
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo OK');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('  MAL la prueba se cortó — ' + e.stack); process.exit(1); });
