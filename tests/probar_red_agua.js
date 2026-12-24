/*
 * Botón "🚰 Red" del mapa (23/12/2026): caños, llaves y tanques del Monitor Hidráulico, solo en la PC de La Vuelta.
 * Uso: node tests/probar_red_agua.js
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const { convertir } = require('../template/importar_red_agua.js');
const red = require('../template/configs/la-vuelta-red-agua.json');
let fallas = 0;
function chequear(nombre, ok, detalle){ console.log((ok ? '  OK  ' : '  MAL ') + nombre + (ok ? '' : ' — ' + detalle)); if(!ok) fallas++; }

function stubLeaflet(win){
  const b = new Proxy({}, {get:(t,p)=> p==='isValid'||p==='contains' ? ()=>true : p==='getCenter' ? ()=>({lat:-31.4,lng:-55.4}) : /^get/.test(String(p)) ? ()=>-31 : ()=>b});
  const enMapa = win.__enMapa = new Set();
  const capa = (tipo, en, op={}) => { const c = {tipo, en, op, setStyle(){ return p; }, bindPopup(h){ c.popup=h; return p; }, addTo(){ enMapa.add(c); return p; }, __c:()=>c,
    getBounds:()=>b, getLatLng:()=>({lat:-31.4,lng:-55.4}), getElement:()=>win.document.createElement('div'), isPopupOpen:()=>false};
    const p = new Proxy(c,{get:(t,k)=> k in t ? t[k] : ()=>p}); return p; };
  const panes = {};
  const mapa = new Proxy({getZoom:()=>14, hasLayer:()=>true, getPane:n=>panes[n], createPane:n=>panes[n]=win.document.createElement('div'),
    removeLayer(c){ enMapa.delete(c.__c()); return mapa; }, doubleClickZoom:{disable(){},enable(){}}}, {get:(t,k)=> k in t ? t[k] : ()=>mapa});
  win.L = {map:()=>mapa, divIcon:o=>o, latLng:(a,c)=>({lat:a,lng:c}), latLngBounds:()=>b, DomEvent:{stopPropagation(){}}};
  for(const t of ['tileLayer','layerGroup','polygon','marker','circleMarker','circle','polyline','imageOverlay']) win.L[t] = (en,op)=>capa(t,en,op);
}
function levantar(archivo, guardado={}){
  const html = fs.readFileSync(archivo,'utf8').replace(/<script src="https?:\/\/[^"]*"[^>]*><\/script>/g,'');
  const errores = [], vc = new VirtualConsole();
  vc.on('jsdomError',e=>errores.push(String(e.stack||e.message)));
  const win = new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'https://local.test/',virtualConsole:vc}).window;
  for(const [k,v] of Object.entries(guardado)) win.localStorage.setItem(k,v);
  stubLeaflet(win);
  win.supabase = {createClient:()=>null};
  win.alert=()=>{}; win.confirm=()=>true; win.HTMLElement.prototype.scrollIntoView=()=>{};
  const codigo = [...win.document.querySelectorAll('script')].map(s=>s.textContent).join('\n');
  try { win.eval(codigo+';window.__popup=popupRedAguaHTML;window.__estado=()=>JSON.stringify(estado);window.__config=CONFIG;window.__origen=()=>_redAguaDatos.origen;'); } catch(e){ errores.push(e.stack); }
  win.__escrituras = []; const poner = win.Storage.prototype.setItem;
  win.Storage.prototype.setItem = function(k,v){ win.__escrituras.push(k); return poner.call(this,k,v); };
  const enRed = () => [...win.__enMapa].filter(c => c.op && c.op.pane === 'red-agua');
  return {win, errores, enRed, btn: win.document.getElementById('btn-capa-red')};
}

console.log('\n=== la-vuelta-pc ===');
{
  const {win, errores, enRed, btn} = levantar('la-vuelta-pc/index.html');
  chequear('carga sin errores', !errores.length, errores.join('|'));
  chequear('lleva el dato del archivo', JSON.stringify(win.__config.redAgua) === JSON.stringify(red) && !('redAguaArchivo' in win.__config), 'CONFIG.redAgua');
  chequear('arranca apagada', enRed().length === 0 && btn.getAttribute('aria-pressed') === 'false' && btn.classList.contains('capa-off'), enRed().length);
  const antes = win.__estado();
  btn.click();
  const total = red.canios.length * 2 + red.piezas.length;
  chequear('prendida: todos los caños (borde y color) y piezas', enRed().length === total, enRed().length + ' de ' + total);
  chequear('el botón queda prendido y guardado', btn.getAttribute('aria-pressed') === 'true' && !btn.classList.contains('capa-off')
    && Object.keys(win.localStorage).some(k => /_capa_red_agua$/.test(k) && win.localStorage.getItem(k) === '1'), btn.title);
  chequear('los caños no atrapan el clic', enRed().filter(c=>c.tipo==='polyline').every(c=>c.op.interactive === false), 'interactive');
  const llave = enRed().find(c => c.popup && c.popup.includes('L2-03'));
  chequear('el cartelito lleva código, nombre, estado y fecha', llave && llave.popup.includes('Llave Corte 15') && llave.popup.includes('Abierta') && llave.popup.includes(red.fecha), llave && llave.popup);
  btn.click();
  chequear('apagada: no queda nada', enRed().length === 0, enRed().length);
  btn.click();
  chequear('prender de nuevo no duplica', enRed().length === total, enRed().length);
  chequear('no toca el estado de la app', win.__estado() === antes, 'cambió');
  const p = win.__popup({cod:'X', nombre:'<img src=x>', abierta:false, tipo:'llave'});
  chequear('cerrada en rojo y nombre escapado', p.includes('🔴 Cerrada') && !p.includes('<img'), p);
  chequear('salida cerrada avisa', win.__popup({cod:'X', nombre:'T', abierta:true, tipo:'llave', salidasCerradas:['Salida 1']}).includes('con cerrada: Salida 1'), '');
  const clave = Object.keys(win.localStorage).find(k => /_capa_red_agua$/.test(k));
  const otra = levantar('la-vuelta-pc/index.html', {[clave]:'1'});
  chequear('recuerda que estaba prendida', !otra.errores.length && otra.enRed().length === total, otra.errores.join('|') || otra.enRed().length);
}

console.log('\n=== datos vivos del Monitor (localStorage mhe_v1) ===');
{
  const pt = (id, type, lat, extra={}) => ({id, type, cod:id, name:'n'+id, on:true, geom:{type:'Point', lat, lng:-55.4}, ...extra});
  const monitor = (abierta, ts='2027-01-05T12:00:00.000Z', extra={}) => JSON.stringify({elems:{a:pt('A','tanque',-31.4), c:pt('LL','llave_agua',-31.41,{on:abierta, ...extra})},
    conns:[{id:1,from:'A',to:'LL',net:'agua'}], hist:[{ts:'2026-01-01T00:00:00.000Z'},{ts}]});
  const total = red.canios.length * 2 + red.piezas.length;
  const abrir = v => levantar('la-vuelta-pc/index.html', {la_vuelta_capa_red_agua:'1', ...(v == null ? {} : {mhe_v1:v})});
  const llave = a => a.enRed().find(c => c.popup && c.popup.includes('LL'));

  const a = abrir(monitor(true));
  chequear('usa el Monitor: 1 caño (2 trazos) y 2 piezas', !a.errores.length && a.enRed().length === 4, a.errores.join('|') || a.enRed().length);
  chequear('el cartelito dice que es del Monitor y cuándo', /Datos del Monitor de esta PC\. Último cambio: 05\/01\/2027/.test(llave(a).popup), llave(a).popup);
  const cambiar = v => { a.win.localStorage.setItem('mhe_v1', v); a.win.dispatchEvent(new a.win.StorageEvent('storage', {key:'mhe_v1', newValue:v})); };
  cambiar(monitor(false, '2027-01-06T12:00:00.000Z'));
  chequear('una llave que se cierra se ve sola, sin duplicar', a.enRed().length === 4 && llave(a).popup.includes('🔴 Cerrada') && llave(a).op.fillColor === '#dc2626', llave(a).popup);
  const mismo = llave(a); a.win.dispatchEvent(new a.win.Event('focus'));
  chequear('sin cambios no redibuja', llave(a) === mismo, 'redibujó');
  a.btn.click(); cambiar(monitor(true, '2027-01-07T12:00:00.000Z'));
  chequear('apagada: un cambio no dibuja nada', a.enRed().length === 0, a.enRed().length);
  a.btn.click();
  chequear('al prender toma lo último', llave(a).popup.includes('🟢 Abierta'), llave(a).popup);
  cambiar('{roto');
  chequear('si se rompe con el mapa abierto, vuelve a la foto', a.enRed().length === total && /No se pudieron leer/.test(a.win.__origen()), a.win.__origen());

  for(const [nombre, valor, motivo] of [['sin Monitor', null, 'no hay datos'], ['texto roto', '{x', 'No se pudieron leer'], ['null', 'null', 'No se pudieron leer'], ['vacío', '{"elems":{},"conns":[],"hist":[]}', 'No se pudieron leer'],
    ['una pieza sin lugar', monitor(true, undefined, {geom:{type:'Point', lat:null, lng:-55}}), 'No se pudieron leer'], ['más viejo que la foto', monitor(true, '2026-09-01T00:00:00.000Z'), 'más viejos']]){
    const b = abrir(valor);
    chequear(nombre + ': usa la foto y dice por qué', !b.errores.length && b.enRed().length === total && b.win.__origen().includes(motivo) && b.win.__origen().includes('Foto del ' + red.fecha), b.errores.join('|') || b.win.__origen());
  }
  const x = abrir(monitor(true, undefined, {name:'<img src=x>'}));
  chequear('nombre del Monitor escapado', !llave(x).popup.includes('<img'), llave(x).popup);
  const antes = monitor(true), w = abrir(antes); w.win.__escrituras.length = 0; w.btn.click(); w.btn.click();
  chequear('nunca escribe en los datos del Monitor', w.win.__escrituras.length === 2 && !w.win.__escrituras.includes('mhe_v1') && w.win.localStorage.getItem('mhe_v1') === antes, w.win.__escrituras.join());
  const html = fs.readFileSync('la-vuelta-pc/index.html','utf8');
  chequear('en el código tampoco hay una escritura', !/(setItem|removeItem)\((MONITOR_KEY|'mhe_)/.test(html) && !html.includes('__CONVERTIR_RED_AGUA__'), 'hay');
}

console.log('\n=== las otras apps no llevan nada ===');
for(const c of ['la-vuelta-movil','la-vuelta-movil-campo','maria-laura-pc','maria-laura-movil','maria-laura-movil-campo','pone-chico-pc','pone-chico-movil','pone-chico-movil-campo','la-vuelta-test'])
  chequear(c, !/redAgua|btn-capa-red|RED_AGUA/i.test(fs.readFileSync(c+'/index.html','utf8')), 'aparece la red');

console.log('\n=== importar_red_agua.js ===');
{
  const pt = (id, type, lat, extra={}) => ({id, type, cod:id, name:'n'+id, on:true, geom:{type:'Point', lat, lng:-55.4}, ...extra});
  const datos = {elems:{a:pt('a','tanque',-31.4), b:pt('b','tanque',-31.40001), c:pt('c','llave_t',-31.41,{outlets:[{name:'S1',open:false},{name:'S2',open:true}]}),
    d:pt('d','llave_agua',-31.42,{on:false}), e:pt('e','bebedero',-31.43)},
    conns:[{id:1,from:'a',to:'c',net:'agua'},{id:2,from:'c',to:'c',net:'agua'},{id:3,from:'c',to:'d',net:'elec'}]};
  const r = convertir(datos,'01/01/2027');
  chequear('deja afuera lo eléctrico y los caños a sí mismos', r.canios.length === 1, r.canios.length);
  chequear('junta los tanques pegados y saca los bebederos', r.piezas.length === 3 && r.piezas[0].cod === 'a · b', JSON.stringify(r.piezas));
  chequear('pasa cerradas', r.piezas[1].salidasCerradas[0] === 'S1' && r.piezas[2].abierta === false, JSON.stringify(r.piezas));
  chequear('guarda el último movimiento aunque no venga ordenado', convertir({...datos, hist:[{ts:'2026-01-01'},{ts:'2026-03-01'},{ts:'2026-02-01'}]},'x').ultimoCambio === '2026-03-01', '');
  let tiro = false; try{ convertir({elems:{},conns:[]},'x'); }catch(e){ tiro = true; }
  chequear('un archivo vacío da error', tiro, 'no avisó');
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK');
process.exit(fallas ? 1 : 0);
