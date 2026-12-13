/*
 * Entore de bovinos (29/11/2026): estado, eventos remotos (alta / _editado / _eliminado con el reloj de eventos de manejo),
 * cuentas puras (resumenEntore) y avisos. Sin pantalla todavía: la prueba llama a las funciones directamente.
 * Uso: node tests/probar_entore.js
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, ok, detalle){
  console.log((ok ? '  OK  ' : '  MAL ') + nombre + (ok ? '' : ' — ' + (detalle || '')));
  if(!ok) fallas++;
}
const esperar = ms => new Promise(r => setTimeout(r, ms));
const RUTAS = [
  ['La Vuelta', 'la-vuelta-pc/index.html', 'la-vuelta-movil/index.html', 'la-vuelta-movil-campo/index.html'],
  ['María Laura', 'maria-laura-pc/index.html', 'maria-laura-movil/index.html', 'maria-laura-movil-campo/index.html'],
  ['Pone Chico', 'pone-chico-pc/index.html', 'pone-chico-movil/index.html', 'pone-chico-movil-campo/index.html']
];
function limites(){
  const b = { getCenter(){return {lat:-31.98,lng:-56.34};}, extend(){return b;}, isValid(){return true;}, pad(){return b;},
    getNorth(){return -31.9;}, getSouth(){return -32;}, getEast(){return -56.3;}, getWest(){return -56.4;}, contains(){return true;} };
  return b;
}
function stubLeaflet(win){
  const capas=[];
  function capa(){
    const c={estilo:{},tooltip:null,handlers:{},addTo(){return c;},on(ev,fn){c.handlers[ev]=fn;return c;},
      bindTooltip(t){c.tooltip=t;return c;},setStyle(s){c.estilo={...c.estilo,...s};return c;},bindPopup(){return c;},
      setPopupContent(){return c;},openPopup(){return c;},getBounds(){return limites();},getLatLng(){return {lat:-31.98,lng:-56.34};},
      getElement(){return win.document.createElement('div');},getTooltip(){return {setContent(){},getElement(){return win.document.createElement('div');}};},
      getPopup(){return {setContent(){},isOpen(){return false;}};},isPopupOpen(){return false;},clearLayers(){return c;},addLayer(){return c;}};
    capas.push(c); return new Proxy(c,{get(t,p){if(p in t)return t[p];return ()=>c;}});
  }
  const mapa={setView(){return mapa;},fitBounds(){return mapa;},on(){return mapa;},addLayer(){return mapa;},removeLayer(){return mapa;},hasLayer(){return true;},
    getZoom(){return 14;},invalidateSize(){return mapa;},setMaxBounds(){return mapa;},doubleClickZoom:{disable(){},enable(){}}};
  win.__capas=capas;
  win.L={map(){return mapa;},tileLayer(){return capa();},layerGroup(){return capa();},polygon(){return capa();},marker(){return capa();},circleMarker(){return capa();},
    circle(){return capa();},divIcon(){return {};},latLng(a,b){return {lat:a,lng:b};},latLngBounds(){return limites();},DomEvent:{stopPropagation(){}}};
  win.JSZip=function(){return {file(){},generateAsync(){return Promise.resolve(new win.Blob([]));}};};
}
async function levantar(archivo){
  const html=fs.readFileSync(archivo,'utf8').replace(/<script src="https?:\/\/[^\"]*"><\/script>/g,'');
  const errores=[],vc=new VirtualConsole(); let cerrado=false;
  vc.on('jsdomError',e=>errores.push(String(e.stack||e.message)));
  vc.on('error',(...a)=>errores.push(a.map(String).join(' ')));
  const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'https://local.test/',virtualConsole:vc});
  const win=dom.window;
  win.addEventListener('error',e=>{if(!cerrado) errores.push(String(e.error&&e.error.stack||e.message));e.preventDefault();});
  stubLeaflet(win);
  win.supabase={createClient(){return null;}};
  Object.defineProperty(win.navigator,'onLine',{value:false,configurable:true});
  Object.defineProperty(win.navigator,'webdriver',{value:true,configurable:true});
  win.TextDecoder=TextDecoder; win.TextEncoder=TextEncoder;
  win.alert=()=>{}; win.confirm=()=>true; win.prompt=()=>null;
  win.URL.createObjectURL=()=> 'blob:x'; win.URL.revokeObjectURL=()=>{};
  win.HTMLElement.prototype.scrollIntoView=function(){};
  win.HTMLAnchorElement.prototype.click=function(){};
  const codigo=Array.from(win.document.querySelectorAll('script')).map(s=>s.textContent).filter(Boolean).join('\n');
  try{win.eval(codigo+`;window.__entore={estado:()=>estado,resumenEntore,contarVacasEntore,fechaFinEntore,entoreCerrado,entoreISO,entoreSumarDias,tareaFinDeEntore,geo:POTREROS_GEO,poligonos,config:CONFIG,aplicarEventoRemoto,normalizarCaravana,leerCaravanasDeCsv:typeof leerCaravanasDeCsv==='function'?leerCaravanasDeCsv:null,decodificarCsvDatamars:typeof decodificarCsvDatamars==='function'?decodificarCsvDatamars:null,renderEventosManejo:typeof renderEventosManejo==='function'?renderEventosManejo:null,accionesPC:typeof accionesEventoManejoPC!=='undefined'&&accionesEventoManejoPC,editar:typeof editarEventoManejo==='function'?editarEventoManejo:null,borrar:typeof borrarEventoManejo==='function'?borrarEventoManejo:null,tooltipPotreroPC:typeof tooltipPotreroPC==='function'?tooltipPotreroPC:null,colorEventosMapa:typeof colorEventosMapa==='function'?colorEventosMapa:null,refrescarColoresMapa,estadoInicial};`);}
  catch(e){errores.push('ERROR AL CARGAR: '+e.stack);}
  await esperar(60);
  // La app deja timers de sincronización/avisos. El proceso termina explícitamente
  // al final del test; cerrar cada ventana antes dispara callbacks contra el DOM destruido.
  return {win,errores,cerrar(){cerrado=true;}};
}

// ---------------------------------------------------------------------------------------------
//  Casos del entore (sin pantalla todavía: se llama a las funciones directamente)
// ---------------------------------------------------------------------------------------------
const TS = {
  viejo: '2026-10-01T00:00:00.000Z', a: '2026-11-01T10:00:00.000Z', b: '2026-11-12T10:00:00.000Z',
  c: '2026-11-20T12:00:00.000Z', nuevo: '2026-11-25T10:00:00.000Z'
};
let secuencia = 0;
// Fila como la entrega eventos_sync: el reloj lógico es detalle.ts; event_id desempata.
function fila(tipo, detalle, ts){
  secuencia++;
  return {event_id: 'entore-' + secuencia, tipo, creado_en: ts, fecha_cliente: '05/11/2026', detalle: {...detalle, ts}};
}
const RUTA_LV = 'la-vuelta-pc/index.html';

async function probarEntore(){
  console.log('\n=== Entore de bovinos: estado, eventos remotos, cuentas y avisos ===');
  const p = await levantar(RUTA_LV);
  const E = p.win.__entore;
  const aplicar = row => E.aplicarEventoRemoto(row, new Set());
  const est = () => E.estado();

  // 1. Estado inicial
  chequear('la app carga sin errores', p.errores.length === 0, p.errores.join(' | ').slice(0, 300));
  chequear('1. estado.entores, entoreIngresos y entoreTactos son listas vacías al arrancar',
    Array.isArray(est().entores) && Array.isArray(est().entoreIngresos) && Array.isArray(est().entoreTactos)
    && est().entores.length === 0 && est().entoreIngresos.length === 0 && est().entoreTactos.length === 0);

  // 2. Alta de entore
  aplicar(fila('entore', {id:'en1', nombre:'Entore 2027', fechaInicio:'01/11/2026', tareaFinId:'t1'}, TS.a));
  const en1 = est().entores.find(x=>x.id==='en1');
  chequear('2. entore remoto llega a estado.entores con nombre y fecha de inicio',
    !!en1 && en1.nombre === 'Entore 2027' && en1.fechaInicio === '01/11/2026', JSON.stringify(en1));

  // 3. Cuentas de vacas
  aplicar(fila('entore_ingreso', {id:'ia', entoreId:'en1', fecha:'05/11/2026', via:'IATF', caravanas:['11111111','22222222','33333333']}, TS.b));
  aplicar(fila('entore_ingreso', {id:'ib', entoreId:'en1', fecha:'12/11/2026', via:'Monta natural', caravanas:['33333333','44444444']}, TS.b));
  aplicar(fila('entore_ingreso', {id:'ic', entoreId:'en1', fecha:'12/11/2026', via:'Monta natural', cantidad:10}, TS.b));
  const r3 = E.resumenEntore('en1', null);
  chequear('3. 14 entoradas, 3 inseminadas, 12 monta natural, 1 repasada, 1 repetida',
    !!r3 && r3.entoradas.total === 14 && r3.inseminadas.total === 3 && r3.natural.total === 12
    && r3.repasadas === 1 && r3.entoradas.repetidas === 1,
    JSON.stringify(r3 && {e:r3.entoradas, i:r3.inseminadas, n:r3.natural, rep:r3.repasadas}));

  // 4. Toro y costo de la dosis
  aplicar(fila('entore', {id:'en2', nombre:'Entore toros', fechaInicio:'01/11/2026', tareaFinId:'t2'}, TS.a));
  aplicar(fila('entore_ingreso', {id:'ib2', entoreId:'en2', fecha:'05/11/2026', via:'IATF', caravanas:['51111111','52222222','53333333'],
    toro:{nombre:'Bravo', edad:'4 años', raza:'Angus', precioDosisUSD:12.5}}, TS.b));
  aplicar(fila('entore_ingreso', {id:'ic2', entoreId:'en2', fecha:'06/11/2026', via:'Monta natural', caravanas:['54444444'],
    toro:{nombre:'Bravo', precioDosisUSD:9}}, TS.b));
  const r4 = E.resumenEntore('en2', null);
  chequear('4. toro Bravo con 3 dosis a 12,5 USD = 37,5; el ingreso de monta natural no guarda toro',
    !!r4 && r4.toros.length === 1 && r4.toros[0].costoUSD === 37.5 && r4.costoSemenUSD === 37.5
    && est().entoreIngresos.find(x=>x.id==='ic2').toro === null,
    JSON.stringify(r4 && r4.toros));

  // 5. Fin del entore: sale de la tarea enlazada
  aplicar(fila('entore', {id:'en5', nombre:'Entore fin', fechaInicio:'01/11/2026', tareaFinId:'t5'}, TS.a));
  const sinTarea = E.fechaFinEntore(est().entores.find(x=>x.id==='en5'));
  est().tareas.push({id:'t5', fechaPrevista:'15/01/2027', hecha:false, eliminada:false});
  const e5 = est().entores.find(x=>x.id==='en5');
  const fin1 = E.fechaFinEntore(e5), cerrado1 = E.entoreCerrado(e5);
  const t5 = est().tareas.find(x=>x.id==='t5');
  t5.hecha = true; t5.fechaHecha = '20/01/2027';
  const fin2 = E.fechaFinEntore(e5), cerrado2 = E.entoreCerrado(e5);
  chequear('5. fin: sin tarea es null; pendiente 15/01/2027 sin cerrar; hecha el 20/01/2027 cierra el entore',
    sinTarea === null && fin1 === '15/01/2027' && cerrado1 === false && fin2 === '20/01/2027' && cerrado2 === true,
    JSON.stringify({sinTarea, fin1, cerrado1, fin2, cerrado2}));

  // 6. Diagnóstico con el bastón: el diagnóstico no suma en el final
  aplicar(fila('entore', {id:'en6', nombre:'Entore bastón', fechaInicio:'01/11/2026', tareaFinId:'t6'}, TS.a));
  est().tareas.push({id:'t6', fechaPrevista:'15/01/2027', hecha:false, eliminada:false});
  aplicar(fila('entore_ingreso', {id:'i6a', entoreId:'en6', fecha:'05/11/2026', via:'IATF', caravanas:['61111111','62222222']}, TS.b));
  aplicar(fila('entore_ingreso', {id:'i6b', entoreId:'en6', fecha:'06/11/2026', via:'IATF', caravanas:['63333333']}, TS.b));
  aplicar(fila('entore_ingreso', {id:'i6c', entoreId:'en6', fecha:'07/11/2026', via:'Monta natural',
    caravanas:['64444444','64444445','64444446','64444447']}, TS.b));
  const tactos6 = [
    {id8:'61111111', f:'20/11/2026', r:'PRENEZ_CHICA', s:'S1'},
    {id8:'62222222', f:'20/11/2026', r:'PRENEZ_CHICA', s:'S1'},
    {id8:'63333333', f:'20/11/2026', r:'VACIA', s:'S1'},
    {id8:'64444444', f:'20/01/2027', r:'PRENEZ_GRANDE', s:'S2'},
    {id8:'64444445', f:'20/01/2027', r:'PRENEZ_GRANDE', s:'S2'},
    {id8:'64444446', f:'20/01/2027', r:'PRENEZ_GRANDE', s:'S2'},
    {id8:'64444447', f:'20/01/2027', r:'PRENEZ_GRANDE', s:'S2'}
  ];
  const r6 = E.resumenEntore('en6', tactos6);
  chequear('6a. diagnóstico IATF: 2 preñadas, 1 vacía, 66,7 %; sesiones antes y después del fin',
    !!r6 && r6.diagnostico.prenadas === 2 && r6.diagnostico.vacias === 1 && Math.abs(r6.diagnostico.pct - 66.67) < 0.1
    && r6.sesiones.map(s=>s.clase).join(',') === 'diagnostico_iatf,final',
    JSON.stringify(r6 && {d:r6.diagnostico, s:r6.sesiones}));
  chequear('6b. final: 4 preñadas; el diagnóstico IATF no suma en el final',
    !!r6 && r6.final.prenadas === 4 && r6.final.vacias === 0, JSON.stringify(r6 && r6.final));

  // 7. Sesión marcada como ignorar: se lista pero no cuenta
  aplicar(fila('entore', {id:'en7', nombre:'Entore ignorar', fechaInicio:'01/11/2026', tareaFinId:'t7',
    sesionesBaston:{'20/11/2026|S1':'ignorar'}}, TS.a));
  est().tareas.push({id:'t7', fechaPrevista:'15/01/2027', hecha:false, eliminada:false});
  aplicar(fila('entore_ingreso', {id:'i7a', entoreId:'en7', fecha:'05/11/2026', via:'IATF', caravanas:['71111111','72222222']}, TS.b));
  const r7 = E.resumenEntore('en7', [
    {id8:'71111111', f:'20/11/2026', r:'PRENEZ_CHICA', s:'S1'},
    {id8:'72222222', f:'20/11/2026', r:'PRENEZ_CHICA', s:'S1'}
  ]);
  chequear('7. sesión marcada ignorar se lista y no cuenta en el diagnóstico',
    !!r7 && r7.diagnostico.prenadas === 0 && r7.diagnostico.vacias === 0 && r7.sesiones.length === 1 && r7.sesiones[0].clase === 'ignorar',
    JSON.stringify(r7 && {d:r7.diagnostico, s:r7.sesiones}));

  // 8. Tacto a mano clase final: se suma al bastón del final
  aplicar(fila('entore_tacto', {id:'tm1', entoreId:'en6', fecha:'20/01/2027', clase:'final', prenadas:8, vacias:2}, TS.b));
  const r8 = E.resumenEntore('en6', tactos6);
  chequear('8. tacto a mano final 8/2 se suma al bastón: final preñadas 12 (4 + 8) y diagnóstico sin cambios',
    !!r8 && r8.final.prenadas === 12 && r8.final.vacias === 2 && r8.final.prenadasMano === 8
    && r8.diagnostico.prenadas === 2 && r8.diagnostico.vacias === 1,
    JSON.stringify(r8 && {f:r8.final, d:r8.diagnostico}));

  // 9. Borrado de ingreso y alta vieja que llega después
  aplicar(fila('entore_ingreso_eliminado', {id:'ic'}, TS.c));
  const r9 = E.resumenEntore('en1', null);
  chequear('9a. el ingreso borrado deja de contar (entoradas 4)', !!r9 && r9.entoradas.total === 4, JSON.stringify(r9 && r9.entoradas));
  aplicar(fila('entore_ingreso', {id:'ic', entoreId:'en1', fecha:'12/11/2026', via:'Monta natural', cantidad:10}, TS.b));
  const r9b = E.resumenEntore('en1', null);
  chequear('9b. un alta más vieja que el borrado no lo revive',
    !!r9b && r9b.entoradas.total === 4 && est().entoreIngresos.find(x=>x.id==='ic').eliminado === true,
    JSON.stringify(r9b && r9b.entoradas));

  // 10. Edición con reloj: la más nueva gana
  aplicar(fila('entore_editado', {id:'en1', nombre:'Entore nuevo', fechaInicio:'01/11/2026'}, TS.nuevo));
  aplicar(fila('entore_editado', {id:'en1', nombre:'Viejo', fechaInicio:'01/11/2026'}, TS.viejo));
  chequear('10. entore_editado más nuevo cambia el nombre; uno más viejo no',
    est().entores.find(x=>x.id==='en1').nombre === 'Entore nuevo', est().entores.find(x=>x.id==='en1').nombre);

  // 11. Tacto con clase inválida se descarta
  aplicar(fila('entore_tacto', {id:'tb', entoreId:'en1', fecha:'20/11/2026', clase:'otra', prenadas:1, vacias:0}, TS.b));
  chequear('11. tacto con clase inválida se descarta', !est().entoreTactos.some(x=>x.id==='tb'));

  // 12. Tipo entore_tacto conocido: se aplica y no cae en eventosDesconocidos
  aplicar(fila('entore_tacto', {id:'tc', entoreId:'en1', fecha:'20/11/2026', clase:'diagnostico_iatf', prenadas:1, vacias:0}, TS.b));
  chequear('12. entore_tacto se aplica y no queda en eventosDesconocidos',
    est().entoreTactos.some(x=>x.id==='tc') && !(est().eventosDesconocidos||[]).some(x=>x && x.tipo==='entore_tacto'),
    JSON.stringify(est().eventosDesconocidos));

  p.cerrar();
}

// ---------------------------------------------------------------------------------------------
//  Pantalla del entore (tramo B): botón, ventana, alta, vacas, toro, tactos, bastón, cierre e historial
// ---------------------------------------------------------------------------------------------
const $w = (w, id) => w.document.getElementById(id);
const clic = (w, id) => $w(w, id).click();
const poner = (w, id, valor) => { const el = $w(w, id); el.value = valor; el.dispatchEvent(new w.Event('change', {bubbles:true})); };
const texto = (w, id) => ($w(w, id) ? $w(w, id).textContent : '');
const ultimoEvento = E => { const c = E.estado().colaSync || []; return c[c.length - 1]; };
function clienteFalso(filas, errorMsg){
  const q = {select(){return q;}, eq(){return q;}, not(){return q;}, order(){return q;},
    range(){ return Promise.resolve(errorMsg ? {data: null, error: {message: errorMsg}} : {data: filas, error: null}); }};
  return {from(){ return q; }};
}

async function probarPantalla(){
  console.log('\n=== Entore: pantalla (botón, ventana, alta, vacas, toro, tactos, cierre, historial, bastón) ===');

  // 1. Botón según la variante
  const botones = [
    ['la-vuelta-pc/index.html', 'visible'], ['la-vuelta-movil/index.html', 'visible'],
    ['maria-laura-pc/index.html', 'visible'], ['maria-laura-movil/index.html', 'visible'],
    ['la-vuelta-movil-campo/index.html', 'no existe'], ['maria-laura-movil-campo/index.html', 'no existe'],
    ['pone-chico-pc/index.html', 'oculto']
  ];
  for(const [ruta, esperado] of botones){
    const q = await levantar(ruta);
    const b = q.win.document.getElementById('btn-entore');
    const ok = esperado === 'no existe' ? !b : esperado === 'visible' ? (!!b && b.style.display !== 'none') : (!!b && b.style.display === 'none');
    chequear('1. botón Entore en ' + ruta + ' (' + esperado + ')', ok, b ? 'display=' + b.style.display : 'sin botón');
    q.cerrar();
  }

  // 2. Alta de entore: el fin es del entore y la tarea "Fin de entore" es un recordatorio (decisión 6A, 13/12/2026)
  const p = await levantar('la-vuelta-pc/index.html');
  const w = p.win, E = w.__entore;
  clic(w, 'btn-entore'); await esperar(20);
  clic(w, 'en-nuevo');
  chequear('2a. el formulario nuevo trae la fecha de fin vacía y el recordatorio tildado', $w(w,'en-fin-nueva').value === '' && $w(w,'en-fin-recordatorio').checked === true);
  $w(w,'en-nombre').value = 'Entore A'; $w(w,'en-inicio').value = '2026-11-01';
  const tareasAntes = E.estado().tareas.length;
  clic(w, 'en-guardar-entore'); await esperar(5);
  const entA = E.estado().entores.find(e=>e.nombre === 'Entore A');
  chequear('2b. sin fecha de fin: el entore queda sin fin, abierto y sin tarea',
    !!entA && entA.fechaFin === null && entA.cerrado === false && entA.tareaFinId === null && E.estado().tareas.length === tareasAntes, JSON.stringify(entA));

  clic(w, 'en-nuevo');
  $w(w,'en-nombre').value = 'Entore B'; $w(w,'en-inicio').value = '2026-11-01';
  $w(w,'en-fin-nueva').value = '2027-02-10';
  clic(w, 'en-guardar-entore'); await esperar(5);
  const entB = E.estado().entores.find(e=>e.nombre === 'Entore B');
  const tareaNueva = E.estado().tareas.find(t=>t.tipo === 'Fin de entore' && t.fechaPrevista === '10/02/2027' && !t.eliminada);
  chequear('2c. con fecha y recordatorio: fin 10/02/2027 en el entore y una tarea Fin de entore enlazada', !!entB && entB.fechaFin === '10/02/2027' && !!tareaNueva && entB.tareaFinId === tareaNueva.id,
    JSON.stringify({entB, tareaNueva}));

  clic(w, 'en-nuevo');
  $w(w,'en-nombre').value = 'Entore C'; $w(w,'en-inicio').value = '2026-11-01';
  $w(w,'en-fin-nueva').value = '2027-03-01'; $w(w,'en-fin-recordatorio').checked = false;
  const tareasC = E.estado().tareas.length;
  clic(w, 'en-guardar-entore'); await esperar(5);
  const entC = E.estado().entores.find(e=>e.nombre === 'Entore C');
  chequear('2d. sin recordatorio: fin 01/03/2027 en el entore y ninguna tarea nueva', !!entC && entC.fechaFin === '01/03/2027' && entC.tareaFinId === null && E.estado().tareas.length === tareasC,
    JSON.stringify(entC));
  clic(w, 'en-nuevo');
  $w(w,'en-nombre').value = 'Entore mal'; $w(w,'en-inicio').value = '2026-11-01'; $w(w,'en-fin-nueva').value = '2026-10-01';
  clic(w, 'en-guardar-entore'); await esperar(5);
  chequear('2e. un fin antes del inicio no se guarda', !E.estado().entores.some(e=>e.nombre === 'Entore mal'));
  clic(w, 'en-cancelar-entore');

  // 3. Sumar vacas por IATF con toro, precio con coma y tres caravanas
  poner(w, 'en-lista', entA.id);
  clic(w, 'en-btn-sumar');
  $w(w,'en-ing-fecha').value = '2026-11-05';
  $w(w,'en-ing-caravanas').value = '11111111 22222222\n33333333';
  $w(w,'en-ing-caravanas').dispatchEvent(new w.Event('input', {bubbles:true}));
  $w(w,'en-toro-nombre').value = 'Bravo'; $w(w,'en-toro-edad').value = '4 años'; $w(w,'en-toro-raza').value = 'Angus';
  $w(w,'en-toro-precio').value = '12,5';
  clic(w, 'en-ing-guardar');
  let ev = ultimoEvento(E);
  chequear('3a. IATF con toro y 3 caravanas sale como entore_ingreso (precio 12,5)',
    !!ev && ev.tipo === 'entore_ingreso' && ev.detalle.toro && ev.detalle.toro.nombre === 'Bravo' && ev.detalle.toro.precioDosisUSD === 12.5 && ev.detalle.caravanas.length === 3,
    JSON.stringify(ev));
  const antes = E.estado().entoreIngresos.length;
  clic(w, 'en-btn-sumar');
  $w(w,'en-ing-fecha').value = '2026-11-06'; $w(w,'en-ing-caravanas').value = '55555555';
  $w(w,'en-toro-nombre').value = 'Bravo'; $w(w,'en-toro-precio').value = 'abc';
  clic(w, 'en-ing-guardar');
  chequear('3b. precio "abc" no guarda el ingreso', E.estado().entoreIngresos.length === antes, 'antes=' + antes + ' ahora=' + E.estado().entoreIngresos.length);
  clic(w, 'en-ing-cancelar');

  // 4. Toro ya cargado: escribir "Bravo" llena edad, raza y precio
  clic(w, 'en-btn-sumar');
  $w(w,'en-toro-nombre').value = 'Bravo';
  $w(w,'en-toro-nombre').dispatchEvent(new w.Event('input', {bubbles:true}));
  chequear('4. toro conocido llena edad, raza y precio del último ingreso',
    $w(w,'en-toro-edad').value === '4 años' && $w(w,'en-toro-raza').value === 'Angus' && $w(w,'en-toro-precio').value === '12,5',
    [$w(w,'en-toro-edad').value, $w(w,'en-toro-raza').value, $w(w,'en-toro-precio').value].join(' | '));
  clic(w, 'en-ing-cancelar');

  // 5. Monta natural: sin toro
  clic(w, 'en-btn-sumar');
  poner(w, 'en-ing-via', 'Monta natural');
  chequear('5a. monta natural oculta el bloque del toro', $w(w,'en-toro-wrap').style.display === 'none', $w(w,'en-toro-wrap').style.display);
  $w(w,'en-ing-fecha').value = '2026-11-07'; $w(w,'en-ing-caravanas').value = '44444444';
  clic(w, 'en-ing-guardar');
  ev = ultimoEvento(E);
  chequear('5b. el ingreso de monta natural sale con toro null', !!ev && ev.detalle.toro === null && ev.detalle.via === 'Monta natural', JSON.stringify(ev && ev.detalle));

  // 6. Tacto a mano final: 3 preñadas y 1 vacía sobre 4 entoradas = 75,0 %
  clic(w, 'en-btn-tacto');
  poner(w, 'en-tac-clase', 'final');
  $w(w,'en-tac-fecha').value = '2026-12-01'; $w(w,'en-tac-prenadas').value = '3'; $w(w,'en-tac-vacias').value = '1';
  clic(w, 'en-tac-guardar');
  const tx6 = texto(w, 'en-resumen');
  chequear('6. tacto final 3/1 sobre 4 entoradas: la tarjeta dice "% procreo 75,0 %"', tx6.includes('% procreo') && tx6.includes('75,0 %'), tx6.slice(0, 400));

  // 7. Cerrar entore: la tarea queda hecha y la tarjeta dice Cerrado
  poner(w, 'en-lista', entB.id);
  chequear('7a. con tarea y sin cerrar, el botón Cerrar entore se ve', $w(w,'en-btn-cerrar').style.display !== 'none');
  clic(w, 'en-btn-cerrar');
  const tB = E.estado().tareas.find(t=>t.id === entB.tareaFinId);
  const entB2 = E.estado().entores.find(e=>e.id === entB.id);
  chequear('7b. cerrar entore lo deja cerrado con su fin, marca la tarea hecha y la tarjeta dice Cerrado',
    !!tB && tB.hecha === true && entB2.cerrado === true && entB2.fechaFin === '10/02/2027' && texto(w,'en-resumen').includes('Cerrado')
    && $w(w,'en-btn-cerrar').style.display === 'none' && $w(w,'en-btn-fin').style.display === 'none', JSON.stringify(entB2));

  // 8. Historial en PC: ✏️ corrige un ingreso
  poner(w, 'en-lista', entA.id);
  const btnEd = w.document.querySelector('[data-en-ing-editar]');
  chequear('8a. PC: el historial trae ✏️ y 🗑 (ingreso y tacto)',
    !!btnEd && !!w.document.querySelector('[data-en-ing-borrar]') && !!w.document.querySelector('[data-en-tac-borrar]'));
  btnEd.click();
  chequear('8b. ✏️ abre el ingreso para corregir', $w(w,'en-ing-guardar').textContent === 'Guardar corrección');
  $w(w,'en-ing-obs').value = 'corregido';
  clic(w, 'en-ing-guardar');
  ev = ultimoEvento(E);
  chequear('8c. la corrección sale como entore_ingreso_editado con el mismo id', !!ev && ev.tipo === 'entore_ingreso_editado' && ev.detalle.obs === 'corregido' && ev.detalle.id === btnEd.dataset.enIngEditar,
    JSON.stringify(ev && ev.detalle));

  // 9. 🗑 de un tacto a mano, y borrar un entore
  w.document.querySelector('[data-en-tac-borrar]').click();
  ev = ultimoEvento(E);
  chequear('9a. 🗑 del tacto sale como entore_tacto_eliminado y deja de contar',
    !!ev && ev.tipo === 'entore_tacto_eliminado' && E.estado().entoreTactos.some(t=>t.id === ev.detalle.id && t.eliminado === true));
  clic(w, 'en-nuevo');
  $w(w,'en-nombre').value = 'Entore Borrar'; $w(w,'en-inicio').value = '2026-11-01';
  clic(w, 'en-guardar-entore'); await esperar(5);
  const entBorrar = E.estado().entores.find(e=>e.nombre === 'Entore Borrar');
  poner(w, 'en-lista', entBorrar.id);
  clic(w, 'en-btn-borrar');
  ev = ultimoEvento(E);
  chequear('9b. borrar entore sale como entore_eliminado y deja de verse', !!ev && ev.tipo === 'entore_eliminado' && E.estado().entores.some(e=>e.id === entBorrar.id && e.eliminado === true));

  chequear('10. la pantalla de PC se usa sin errores de consola', p.errores.length === 0, p.errores.join(' | ').slice(0, 400));
  p.cerrar();

  // 11. Móvil: el historial no trae ✏️ ni 🗑
  const m = await levantar('la-vuelta-movil/index.html');
  const wm = m.win, Em = wm.__entore;
  Em.aplicarEventoRemoto(fila('entore', {id:'mE', nombre:'Entore M', fechaInicio:'01/11/2026', tareaFinId:null}, TS.a), new Set());
  Em.aplicarEventoRemoto(fila('entore_ingreso', {id:'mi1', entoreId:'mE', fecha:'05/11/2026', via:'IATF', caravanas:['71111111'], toro:{nombre:'Toro M'}}, TS.b), new Set());
  clic(wm, 'btn-entore'); await esperar(20);
  chequear('11a. móvil: el historial muestra el ingreso pero sin ✏️ ni 🗑',
    texto(wm, 'en-historial-lista').includes('Ingreso') && wm.document.querySelectorAll('[data-en-ing-editar],[data-en-ing-borrar],[data-en-tac-editar],[data-en-tac-borrar]').length === 0,
    texto(wm, 'en-historial-lista').slice(0, 200));
  chequear('11b. móvil: no aparece el botón de borrar entore', $w(wm,'en-btn-borrar').style.display === 'none');
  chequear('11c. móvil: sin errores de consola', m.errores.length === 0, m.errores.join(' | ').slice(0, 400));
  m.cerrar();

  // 12. Bastón con un cliente falso que responde como PostgREST
  const b = await levantar('la-vuelta-pc/index.html');
  const wb = b.win, Eb = wb.__entore;
  Eb.aplicarEventoRemoto(fila('entore', {id:'eb', nombre:'Bastón', fechaInicio:'01/11/2026', tareaFinId:null}, TS.a), new Set());
  Eb.aplicarEventoRemoto(fila('entore_ingreso', {id:'ib', entoreId:'eb', fecha:'05/11/2026', via:'IATF', caravanas:['61111111','62222222','63333333'], toro:{nombre:'Bravo'}}, TS.b), new Set());
  const filasBaston = [
    {id8:'61111111', repro:[{t:'TACTO', f:'20/11/2026', r:'PRENEZ_CHICA', s:'S1'}]},
    {id8:'62222222', repro:[{t:'TACTO', f:'20/11/2026', r:'PRENEZ_CHICA', s:'S1'}]},
    {id8:'63333333', repro:[{t:'TACTO', f:'20/11/2026', r:'VACIA', s:'S1'}]}
  ];
  wb.eval('clienteSupabase = function(){ return window.__cli; }');
  wb.__cli = clienteFalso(filasBaston);
  Object.defineProperty(wb.navigator, 'onLine', {value: true, configurable: true});
  clic(wb, 'btn-entore'); await esperar(30);
  const txB = texto(wb, 'en-resumen');
  chequear('12a. bastón: la tarjeta muestra las preñadas del bastón (2 y 1)', txB.includes('Preñadas 2 · Vacías 1'), txB.slice(0, 300));
  const sel = wb.document.querySelector('select[data-en-sesion]');
  chequear('12b. bastón: aparece el select de sesión', !!sel);
  sel.value = 'ignorar';
  sel.dispatchEvent(new wb.Event('change', {bubbles:true}));
  const evB = ultimoEvento(Eb);
  chequear('12c. la sesión pasa a Ignorar: entore_editado con sesionesBaston', !!evB && evB.tipo === 'entore_editado' && evB.detalle.sesionesBaston['20/11/2026|S1'] === 'ignorar', JSON.stringify(evB && evB.detalle));
  chequear('12d. con la sesión ignorada, el diagnóstico queda en 0 y 0', texto(wb,'en-resumen').includes('Preñadas 0 · Vacías 0'), texto(wb,'en-resumen').slice(0, 300));
  // Error de consulta: se avisa en la tarjeta
  wb.__cli = clienteFalso(null, 'boom');
  clic(wb, 'btn-entore'); await esperar(30);
  chequear('12e. error de consulta: la tarjeta dice que no se pudieron leer los tactos', texto(wb,'en-resumen').includes('No se pudieron leer los tactos del bastón (boom)'), texto(wb,'en-resumen').slice(0, 300));
  // 12f. Con señal mala la consulta al bastón tarda: la tarjeta tiene que verse YA, no quedar vacía esperando.
  wb.document.getElementById('en-resumen').innerHTML = '';
  wb.__cli = {from(){ const q = {select(){return q;}, eq(){return q;}, not(){return q;}, order(){return q;}, range(){ return new Promise(()=>{}); }}; return q; }};
  clic(wb, 'btn-entore'); await esperar(20);
  const txLento = texto(wb, 'en-resumen');
  chequear('12f. bastón lento: la tarjeta ya muestra el entore y avisa que está leyendo el bastón',
    txLento.includes('Bastón') && txLento.includes('Inseminadas 3') && txLento.includes('Leyendo los tactos del bastón'), txLento.slice(0, 300));
  chequear('12g. sin tactos todavía: no muestra 0,0 % sino que falta el tacto',
    txLento.includes('falta el diagnóstico') && txLento.includes('falta el tacto final'), txLento.slice(0, 300));
  b.cerrar();

  // 13. Sin señal: lo cargado a mano sigue visible
  const s = await levantar('la-vuelta-pc/index.html');
  const ws = s.win, Es = ws.__entore;
  Es.aplicarEventoRemoto(fila('entore', {id:'es', nombre:'Sin señal', fechaInicio:'01/11/2026', tareaFinId:null}, TS.a), new Set());
  Es.aplicarEventoRemoto(fila('entore_ingreso', {id:'is', entoreId:'es', fecha:'05/11/2026', via:'IATF', caravanas:['81111111'], toro:{nombre:'Bravo'}}, TS.b), new Set());
  clic(ws, 'btn-entore'); await esperar(20);
  chequear('13. sin señal: la tarjeta lo dice y muestra lo cargado (inseminadas 1)', texto(ws,'en-resumen').includes('Sin señal') && texto(ws,'en-resumen').includes('Inseminadas 1'), texto(ws,'en-resumen').slice(0, 300));
  s.cerrar();
}

// ---------------------------------------------------------------------------------------------
//  Casos de cuentas que faltaron en el tramo A (resumenEntore)
// ---------------------------------------------------------------------------------------------
async function probarCuentasFaltantes(){
  console.log('\n=== Entore: casos de cuentas que faltaban (resumenEntore) ===');
  const p = await levantar('la-vuelta-pc/index.html');
  const E = p.win.__entore;
  const aplicar = row => E.aplicarEventoRemoto(row, new Set());
  aplicar(fila('entore', {id:'cf', nombre:'Cuentas', fechaInicio:'01/11/2026', tareaFinId:null}, TS.a));
  aplicar(fila('entore_ingreso', {id:'cf1', entoreId:'cf', fecha:'05/11/2026', via:'IATF', caravanas:['81111111','82222222'], toro:{nombre:'Bravo'}}, TS.b));
  aplicar(fila('entore_ingreso', {id:'cf2', entoreId:'cf', fecha:'05/11/2026', via:'IATF', caravanas:['83333333']}, TS.b));

  // a. Dos sesiones de diagnóstico para la misma vaca: vale la última (VACIA y después PRENEZ = preñada)
  const dosSesiones = [
    {id8:'81111111', f:'20/11/2026', r:'VACIA', s:'S1'},
    {id8:'81111111', f:'25/11/2026', r:'PRENEZ_CHICA', s:'S2'}
  ];
  const ra = E.resumenEntore('cf', dosSesiones);
  chequear('a. dos diagnósticos de la misma vaca: vale el último (preñada)', !!ra && ra.diagnostico.prenadas === 1 && ra.diagnostico.vacias === 0,
    JSON.stringify(ra && ra.diagnostico));

  // b. Fechas 'aaaa-mm-dd' y 'dd/mm/aaaa' dan lo mismo
  const iso = dosSesiones.map(t=>({...t, f: t.f.split('/').reverse().join('-')}));
  const rb = E.resumenEntore('cf', iso);
  chequear('b. tactos con fecha aaaa-mm-dd y dd/mm/aaaa dan el mismo diagnóstico',
    !!ra && !!rb && rb.diagnostico.prenadas === ra.diagnostico.prenadas && rb.diagnostico.vacias === ra.diagnostico.vacias && rb.diagnostico.pct === ra.diagnostico.pct,
    JSON.stringify(rb && rb.diagnostico));

  // c. Ingreso con fecha posterior al fin: aviso
  aplicar(fila('entore', {id:'cfin', nombre:'Con fin', fechaInicio:'01/11/2026', tareaFinId:'tfin'}, TS.a));
  E.estado().tareas.push({id:'tfin', fechaPrevista:'15/01/2027', hecha:false, eliminada:false});
  aplicar(fila('entore_ingreso', {id:'cfin1', entoreId:'cfin', fecha:'20/01/2027', via:'Monta natural', caravanas:['84444444']}, TS.b));
  const rc = E.resumenEntore('cfin', null);
  chequear('c. ingreso con fecha posterior al fin genera aviso', !!rc && rc.avisos.some(a=>/posterior al fin/.test(a)), JSON.stringify(rc && rc.avisos));

  // d. Ingreso IATF sin toro: toro "Sin nombre"
  const rd = E.resumenEntore('cf', null);
  chequear('d. ingreso IATF sin toro figura como toro "Sin nombre"', !!rd && rd.toros.some(t=>t.nombre === 'Sin nombre'), JSON.stringify(rd && rd.toros));

  // e. sesionesBaston con un valor inválido se descarta al normalizar
  aplicar(fila('entore', {id:'ces', nombre:'Sesiones', fechaInicio:'01/11/2026', tareaFinId:null,
    sesionesBaston:{'x|S1':'valor-raro', '20/11/2026|S2':'final'}}, TS.a));
  const ses = E.estado().entores.find(x=>x.id === 'ces').sesionesBaston;
  chequear('e. sesionesBaston: el valor inválido se descarta y el válido queda', !('x|S1' in ses) && ses['20/11/2026|S2'] === 'final', JSON.stringify(ses));

  chequear('f. cuentas sin errores de consola', p.errores.length === 0, p.errores.join(' | ').slice(0, 300));
  p.cerrar();
}

// ---------------------------------------------------------------------------------------------
//  Golden Master y casos dudosos de resumenEntore (13/12/2026, Fase 2a del diagnóstico)
//  - Golden Master: un entore completo y sin ambigüedades (todas las vacas del bastón con caravana, un lote
//    aparte sin caravana tactado a mano). El resultado entero queda fijo: si una corrección lo cambia, es un
//    cambio no pedido.
//  - D1..D8: casos que dependían de decisiones de Pedro (sección 7 del diagnóstico). Pedro eligió 1A 2A 3A 4A 5A
//    6A 7B el 13/12/2026; los esperados se cambiaron en el PR de la corrección. Lo que llega de otro equipo o de una
//    versión vieja (sin los campos nuevos) sigue la regla anterior, y eso también queda fijado.
//    Único cambio del Golden Master en esa corrección: cada toro trae `dosis` (4A).
// ---------------------------------------------------------------------------------------------
const car = (prefijo, n) => Array.from({length:n}, (_, i) => prefijo + String(i + 1).padStart(2, '0'));
const tactos = (caravanas, f, r, s) => caravanas.map(id8 => ({id8, f, r, s}));
function proyectarResumen(r){
  if(!r) return null;
  return {fin: r.fin, cerrado: r.cerrado, entoradas: r.entoradas, inseminadas: r.inseminadas, natural: r.natural,
    repasadas: r.repasadas, porCategoria: r.porCategoria, sesiones: r.sesiones, diagnostico: r.diagnostico, final: r.final,
    toros: r.toros, costoSemenUSD: r.costoSemenUSD, avisos: r.avisos, sinBaston: r.sinBaston,
    ingresos: r.ingresos.map(i => i.id), tactosMano: r.tactosMano.map(t => t.id)};
}
async function probarGoldenYDudosos(){
  console.log('\n=== Entore: Golden Master y casos D (decisiones del 13/12/2026) ===');
  const p = await levantar('la-vuelta-pc/index.html');
  const E = p.win.__entore;
  const aplicar = row => E.aplicarEventoRemoto(row, new Set());
  const tareas = () => E.estado().tareas;

  // ---- Golden Master ----
  tareas().push({id:'tgm', tipo:'Fin de entore', fechaPrevista:'31/01/2027', hecha:true, fechaHecha:'31/01/2027', eliminada:false});
  aplicar(fila('entore', {id:'gm', nombre:'Golden', fechaInicio:'01/11/2026', tareaFinId:'tgm'}, TS.a));
  aplicar(fila('entore_ingreso', {id:'gm1', entoreId:'gm', fecha:'05/11/2026', via:'IATF', categoria:'Vacas',
    caravanas:['71000001','71000002','71000003','71000004'], toro:{nombre:'Bravo', precioDosisUSD:15}}, TS.b));
  aplicar(fila('entore_ingreso', {id:'gm2', entoreId:'gm', fecha:'06/11/2026', via:'IATF', categoria:'Vaquillonas 2-3 años',
    caravanas:['71000005','71000006'], toro:{nombre:'Pampa', edad:'3 años', raza:'Angus', precioDosisUSD:20}}, TS.b));
  aplicar(fila('entore_ingreso', {id:'gm3', entoreId:'gm', fecha:'20/11/2026', via:'Monta natural', categoria:'Vacas',
    caravanas:['71000003','71000004','71000007']}, TS.b));
  aplicar(fila('entore_ingreso', {id:'gm4', entoreId:'gm', fecha:'20/11/2026', via:'Monta natural', categoria:'Vacas', cantidad:5}, TS.b));
  aplicar(fila('entore_tacto', {id:'gmt1', entoreId:'gm', fecha:'15/03/2027', clase:'final', categoria:'Vacas', prenadas:4, vacias:1}, TS.c));
  const bastonGM = [
    {id8:'71000001', f:'15/10/2026', r:'VACIA', s:'S0'},      // antes del inicio: no cuenta
    {id8:'79999999', f:'10/12/2026', r:'PRENEZ', s:'S1'},     // no está en el entore: no cuenta
    {id8:'71000001', f:'10/12/2026', r:'PRENEZ', s:'S1'},
    {id8:'71000002', f:'10/12/2026', r:'VACIA', s:'S1'},
    {id8:'71000003', f:'10/12/2026', r:'VACIA', s:'S1'},
    {id8:'71000005', f:'10/12/2026', r:'PRENEZ_CHICA', s:'S1'},
    {id8:'71000006', f:'10/12/2026', r:'PRENEZ', s:'S1'},
    ...tactos(['71000001','71000003','71000004','71000005','71000006'], '15/03/2027', 'PRENEZ', 'S5'),
    ...tactos(['71000002','71000007'], '15/03/2027', 'VACIA', 'S5')
  ];
  const ESPERADO_GM = {
    fin: '31/01/2027', cerrado: true,
    entoradas: {total: 12, repetidas: 2}, inseminadas: {total: 6}, natural: {total: 8}, repasadas: 2,
    porCategoria: {'Vacas': 10, 'Vaquillonas 2-3 años': 2},
    sesiones: [
      {clave: '10/12/2026|S1', f: '10/12/2026', s: 'S1', clase: 'diagnostico_iatf', n: 5},
      {clave: '15/03/2027|S5', f: '15/03/2027', s: 'S5', clase: 'final', n: 7}
    ],
    diagnostico: {base: 6, prenadasBaston: 3, vaciasBaston: 2, prenadasMano: 0, vaciasMano: 0, prenadas: 3, vacias: 2, sinTactar: 1, pct: 50},
    final: {base: 12, prenadasBaston: 5, vaciasBaston: 2, prenadasMano: 4, vaciasMano: 1, prenadas: 9, vacias: 3, sinTactar: 0, pct: 75},
    toros: [
      {nombre: 'Bravo', edad: null, raza: null, precioDosisUSD: 15, inseminadas: 4, dosis: 4, costoUSD: 60, prenadas: 1, conCaravana: true},
      {nombre: 'Pampa', edad: '3 años', raza: 'Angus', precioDosisUSD: 20, inseminadas: 2, dosis: 2, costoUSD: 40, prenadas: 2, conCaravana: true}
    ],
    costoSemenUSD: 100,
    avisos: ['2 caravanas repetidas: se cuentan una sola vez.'],
    sinBaston: false,
    ingresos: ['gm1', 'gm2', 'gm3', 'gm4'], tactosMano: ['gmt1']
  };
  const gm = JSON.stringify(proyectarResumen(E.resumenEntore('gm', bastonGM)));
  chequear('GM. resumen completo del entore de referencia sin cambios', gm === JSON.stringify(ESPERADO_GM), gm);
  const gmSin = proyectarResumen(E.resumenEntore('gm', null));
  chequear('GM2. sin bastón: solo lo cargado a mano y sinBaston', !!gmSin && gmSin.sinBaston === true
    && gmSin.sesiones.length === 0 && gmSin.final.prenadas === 4 && gmSin.final.vacias === 1 && gmSin.diagnostico.prenadas === 0,
    JSON.stringify(gmSin && {f: gmSin.final, d: gmSin.diagnostico, s: gmSin.sesiones}));

  // ---- Casos D: decisiones de Pedro del 13/12/2026 (1A 2A 3A 4A 5A 6A 7B) ----
  function entoreNuevo(id, tareaFin, extra){
    if(tareaFin) tareas().push({eliminada:false, ...tareaFin});
    aplicar(fila('entore', {id, nombre:id, fechaInicio:'01/11/2026', tareaFinId: tareaFin ? tareaFin.id : null, ...(extra || {})}, TS.a));
  }
  const ingreso = (entoreId, id, extra) => aplicar(fila('entore_ingreso', {id, entoreId, ...extra}, TS.b));

  // D1 (1A): el mismo lote de 50 sin caravana, IATF y después al toro. Sin marcar el repaso son vacas nuevas.
  entoreNuevo('d1');
  ingreso('d1', 'd1a', {fecha:'02/11/2026', via:'IATF', cantidad:50, toro:{nombre:'Bravo'}});
  ingreso('d1', 'd1b', {fecha:'15/11/2026', via:'Monta natural', cantidad:50});
  const r1 = E.resumenEntore('d1', []);
  chequear('D1a. monta natural sin marcar repaso: son vacas nuevas (100 entoradas, 0 repasadas)',
    !!r1 && r1.entoradas.total === 100 && r1.repasadas === 0, JSON.stringify(r1 && {e: r1.entoradas, rep: r1.repasadas}));
  entoreNuevo('d1b');
  ingreso('d1b', 'd1ba', {fecha:'02/11/2026', via:'IATF', cantidad:50, categoria:'Vacas', toro:{nombre:'Bravo'}});
  ingreso('d1b', 'd1bb', {fecha:'15/11/2026', via:'Monta natural', cantidad:50, categoria:'Vacas', repasoDe:'d1ba'});
  const r1b = E.resumenEntore('d1b', []);
  chequear('D1b. 1A: marcado como repaso del IATF son 50 entoradas, 50 repasadas, 50 en monta natural y Vacas 50',
    !!r1b && r1b.entoradas.total === 50 && r1b.repasadas === 50 && r1b.natural.total === 50 && r1b.inseminadas.total === 50
    && JSON.stringify(r1b.porCategoria) === '{"Vacas":50}',
    JSON.stringify(r1b && {e: r1b.entoradas, rep: r1b.repasadas, n: r1b.natural, c: r1b.porCategoria}));
  entoreNuevo('d1c');
  ingreso('d1c', 'd1ca', {fecha:'02/11/2026', via:'IATF', cantidad:30, toro:{nombre:'Bravo'}});
  ingreso('d1c', 'd1cb', {fecha:'15/11/2026', via:'Monta natural', cantidad:45, repasoDe:'d1ca'});
  const r1c = E.resumenEntore('d1c', []);
  chequear('D1c. un repaso de 45 sobre un ingreso de 30: 30 ya estaban y 15 son nuevas (45 entoradas)',
    !!r1c && r1c.entoradas.total === 45 && r1c.repasadas === 30, JSON.stringify(r1c && {e: r1c.entoradas, rep: r1c.repasadas}));
  entoreNuevo('d1g');
  ingreso('d1g', 'd1ga', {fecha:'02/11/2026', via:'IATF', cantidad:50, categoria:'Vacas', toro:{nombre:'Bravo'}});
  ingreso('d1g', 'd1gb', {fecha:'15/11/2026', via:'Monta natural', cantidad:30, categoria:'Vacas', repasoDe:'d1ga'});
  ingreso('d1g', 'd1gc', {fecha:'20/11/2026', via:'Monta natural', cantidad:30, categoria:'Vacas', repasoDe:'d1ga'});
  const r1g = E.resumenEntore('d1g', []);
  chequear('D1g. dos repasos de 30 sobre un IATF de 50: repasan 50 entre los dos y 10 son nuevas (60 entoradas, Vacas 60)',
    !!r1g && r1g.entoradas.total === 60 && r1g.repasadas === 50 && JSON.stringify(r1g.porCategoria) === '{"Vacas":60}',
    JSON.stringify(r1g && {e: r1g.entoradas, rep: r1g.repasadas, c: r1g.porCategoria}));
  chequear('D1d. un ingreso IATF sin repasoDe no queda como repaso', E.estado().entoreIngresos.find(i => i.id === 'd1ba').repasoDe === undefined);
  aplicar(fila('entore_ingreso', {id:'d1bx', entoreId:'d1b', fecha:'16/11/2026', via:'IATF', cantidad:5, repasoDe:'d1ba'}, TS.b));
  chequear('D1e. repasoDe en un ingreso IATF se descarta', E.estado().entoreIngresos.find(i => i.id === 'd1bx').repasoDe === null);
  // Un equipo con la versión vieja corrige el repaso: su snapshot no trae repasoDe y el repaso se conserva.
  aplicar(fila('entore_ingreso_editado', {id:'d1bb', entoreId:'d1b', fecha:'15/11/2026', via:'Monta natural', cantidad:50, categoria:'Vacas', obs:'corregido'}, TS.c));
  const ing1 = E.estado().entoreIngresos.find(i => i.id === 'd1bb');
  chequear('D1f. una corrección de una versión vieja (sin repasoDe) conserva el repaso', !!ing1 && ing1.repasoDe === 'd1ba' && ing1.obs === 'corregido',
    JSON.stringify(ing1));

  // D2 (2A): ingreso de 30 vacas con solo 10 caravanas anotadas: manda la cantidad.
  entoreNuevo('d2');
  ingreso('d2', 'd2a', {fecha:'02/11/2026', via:'Monta natural', cantidad:30, caravanas: car('720000', 10)});
  ingreso('d2', 'd2b', {fecha:'05/11/2026', via:'Monta natural', cantidad:5, caravanas: car('720000', 3)});
  const r2 = E.resumenEntore('d2', []);
  chequear('D2. 2A: cantidad 30 con 10 caravanas cuenta 30; otro de 5 con 3 caravanas ya vistas suma 2 (32 entoradas, 3 repetidas)',
    !!r2 && r2.entoradas.total === 32 && r2.entoradas.repetidas === 3, JSON.stringify(r2 && r2.entoradas));

  // D3 (3A): el tacto a mano es de las vacas que el bastón no leyó. La pantalla no deja pasarse (ver probarCorreccion);
  // si igual llega de otro equipo, las cuentas lo suman y avisan cuando pasa del total.
  entoreNuevo('d3');
  const v3 = car('730000', 10);
  ingreso('d3', 'd3a', {fecha:'02/11/2026', via:'IATF', caravanas: v3, toro:{nombre:'Bravo'}});
  aplicar(fila('entore_tacto', {id:'d3t', entoreId:'d3', fecha:'05/12/2026', clase:'diagnostico_iatf', prenadas:10, vacias:0}, TS.c));
  const r3 = E.resumenEntore('d3', tactos(v3, '05/12/2026', 'PRENEZ', 'S1'));
  chequear('D3a. llega de otro equipo: bastón 10 + a mano 10 = 20 preñadas de 10, con aviso',
    !!r3 && r3.diagnostico.prenadas === 20 && r3.diagnostico.base === 10 && r3.avisos.some(a => /más resultados que vacas inseminadas/.test(a)),
    JSON.stringify(r3 && {d: r3.diagnostico, a: r3.avisos}));
  entoreNuevo('d3b');
  ingreso('d3b', 'd3ba', {fecha:'02/11/2026', via:'IATF', caravanas: v3, toro:{nombre:'Bravo'}});
  aplicar(fila('entore_tacto', {id:'d3bt', entoreId:'d3b', fecha:'05/12/2026', clase:'diagnostico_iatf', prenadas:4, vacias:0}, TS.c));
  const r3b = E.resumenEntore('d3b', tactos(v3.slice(0, 4), '05/12/2026', 'PRENEZ', 'S1'));
  chequear('D3b. 3A: el bastón leyó 4 y a mano hay 4 más (las que no leyó): 8 preñadas, sin aviso',
    !!r3b && r3b.diagnostico.prenadas === 8 && r3b.avisos.length === 0, JSON.stringify(r3b && {d: r3b.diagnostico, a: r3b.avisos}));

  // D4 (4A): la misma vaca inseminada dos veces con el mismo toro: 20 dosis, cada una a su precio.
  entoreNuevo('d4');
  const v4 = car('740000', 10);
  ingreso('d4', 'd4a', {fecha:'02/11/2026', via:'IATF', caravanas: v4, toro:{nombre:'Bravo', precioDosisUSD:10}});
  ingreso('d4', 'd4b', {fecha:'25/11/2026', via:'IATF', caravanas: v4, toro:{nombre:'bravo ', precioDosisUSD:12}});
  ingreso('d4', 'd4c', {fecha:'26/11/2026', via:'IATF', cantidad:5, toro:{nombre:'Bravo'}});
  const r4 = E.resumenEntore('d4', []);
  const t4 = r4 && r4.toros;
  chequear('D4. 4A: 10 vacas con 2 IA + 5 sin precio = 15 vacas, 25 dosis, costo 10×10 + 10×12 + 5×12 = 280',
    !!t4 && t4.length === 1 && t4[0].inseminadas === 15 && t4[0].dosis === 25 && t4[0].precioDosisUSD === 12 && t4[0].costoUSD === 280
    && r4.costoSemenUSD === 280, JSON.stringify(t4));

  // D5 (5A): la misma vaca con IA de toro A y después de toro B: la preñez va a la última IA antes del tacto.
  entoreNuevo('d5');
  const v5 = car('750000', 10);
  ingreso('d5', 'd5a', {fecha:'02/11/2026', via:'IATF', caravanas: v5, toro:{nombre:'Bravo', precioDosisUSD:10}});
  ingreso('d5', 'd5b', {fecha:'25/11/2026', via:'IATF', caravanas: v5, toro:{nombre:'Pampa', precioDosisUSD:20}});
  const r5 = E.resumenEntore('d5', tactos(v5, '20/12/2026', 'PRENEZ', 'S1'));
  const pren5 = r5 ? r5.toros.map(t => t.nombre + ':' + t.prenadas).join(',') : '';
  chequear('D5a. 5A: tacto después de las dos IA: las 10 preñeces son de Pampa (Bravo:0, Pampa:10)',
    !!r5 && pren5 === 'Bravo:0,Pampa:10' && r5.inseminadas.total === 10 && r5.diagnostico.prenadas === 10 && r5.prenadasSinToro === 0,
    JSON.stringify(r5 && r5.toros));
  const r5b = E.resumenEntore('d5', tactos(v5, '20/11/2026', 'PRENEZ', 'S1'));
  const pren5b = r5b ? r5b.toros.map(t => t.nombre + ':' + t.prenadas).join(',') : '';
  chequear('D5b. tacto entre las dos IA: las preñeces son de Bravo (Bravo:10, Pampa:0)', pren5b === 'Bravo:10,Pampa:0', pren5b);
  const r5c = E.resumenEntore('d5', tactos(v5.slice(0, 3), '01/11/2026', 'PRENEZ', 'S0'));
  chequear('D5c. tacto anterior a toda IA: 3 preñadas sin toro y aviso',
    !!r5c && r5c.prenadasSinToro === 3 && r5c.toros.every(t => t.prenadas === 0) && r5c.avisos.some(a => /3 preñadas del diagnóstico sin toro/.test(a)),
    JSON.stringify(r5c && {s: r5c.prenadasSinToro, a: r5c.avisos}));

  // D6 y D7 (6A): el fin es del entore. Un entore viejo, sin fechaFin, lo sigue sacando de la tarea.
  const v6 = car('760000', 10);
  const finalesD6 = tactos(v6, '10/03/2027', 'VACIA', 'S9');
  entoreNuevo('d6', {id:'td6', fechaPrevista:'31/01/2027', hecha:true, fechaHecha:'31/01/2027'});
  ingreso('d6', 'd6a', {fecha:'02/11/2026', via:'IATF', caravanas: v6, toro:{nombre:'Bravo'}});
  const r6a = E.resumenEntore('d6', finalesD6);
  chequear('D6a. entore viejo con la tarea de fin: cerrado y la sesión del 10/03 es tacto final',
    !!r6a && r6a.cerrado === true && r6a.sesiones[0].clase === 'final' && r6a.final.vacias === 10,
    JSON.stringify(r6a && {c: r6a.cerrado, s: r6a.sesiones, f: r6a.final}));
  tareas().find(t => t.id === 'td6').eliminada = true;
  const r6b = E.resumenEntore('d6', finalesD6);
  chequear('D6b. entore viejo (sin fechaFin): si se borra la tarea, se reabre como antes',
    !!r6b && r6b.cerrado === false && r6b.fin === null && r6b.sesiones[0].clase === 'diagnostico_iatf',
    JSON.stringify(r6b && {c: r6b.cerrado, fin: r6b.fin, s: r6b.sesiones}));
  entoreNuevo('d6n', {id:'td6n', fechaPrevista:'31/01/2027', hecha:true, fechaHecha:'31/01/2027'}, {fechaFin:'31/01/2027', cerrado:true});
  ingreso('d6n', 'd6na', {fecha:'02/11/2026', via:'IATF', caravanas: v6, toro:{nombre:'Bravo'}});
  tareas().find(t => t.id === 'td6n').eliminada = true;
  const r6c = E.resumenEntore('d6n', finalesD6);
  chequear('D6c. 6A: con fin propio, borrar la tarea no cambia nada (cerrado, fin 31/01/2027, tacto final)',
    !!r6c && r6c.cerrado === true && r6c.fin === '31/01/2027' && r6c.sesiones[0].clase === 'final' && r6c.final.vacias === 10,
    JSON.stringify(r6c && {c: r6c.cerrado, fin: r6c.fin, s: r6c.sesiones}));
  entoreNuevo('d7', {id:'td7', fechaPrevista:'31/01/2027', hecha:false});
  ingreso('d7', 'd7a', {fecha:'02/11/2026', via:'IATF', caravanas: v6, toro:{nombre:'Bravo'}});
  const antes7 = E.resumenEntore('d7', finalesD6).sesiones[0].clase;
  tareas().find(t => t.id === 'td7').fechaPrevista = '31/03/2027';
  const despues7 = E.resumenEntore('d7', finalesD6).sesiones[0].clase;
  chequear('D7a. entore viejo: mover la fecha de la tarea reclasifica la sesión no marcada, como antes',
    antes7 === 'final' && despues7 === 'diagnostico_iatf', antes7 + ' → ' + despues7);
  entoreNuevo('d7n', {id:'td7n', fechaPrevista:'31/01/2027', hecha:false}, {fechaFin:'31/01/2027', cerrado:false});
  ingreso('d7n', 'd7na', {fecha:'02/11/2026', via:'IATF', caravanas: v6, toro:{nombre:'Bravo'}});
  tareas().find(t => t.id === 'td7n').fechaPrevista = '31/03/2027';
  const r7n = E.resumenEntore('d7n', finalesD6);
  chequear('D7b. 6A: con fin propio, mover la tarea no cambia el fin ni la sesión', !!r7n && r7n.fin === '31/01/2027' && r7n.sesiones[0].clase === 'final' && r7n.cerrado === false,
    JSON.stringify(r7n && {fin: r7n.fin, s: r7n.sesiones}));
  // Un equipo con la versión vieja edita el entore (por ejemplo, la clase de una sesión): no borra el fin propio.
  aplicar(fila('entore_editado', {id:'d7n', nombre:'d7n', fechaInicio:'01/11/2026', tareaFinId:'td7n', sesionesBaston:{'10/03/2027|S9':'final'}}, TS.c));
  const e7n = E.estado().entores.find(x => x.id === 'd7n');
  chequear('D7c. un entore_editado de una versión vieja (sin fechaFin ni cerrado) conserva el fin propio',
    !!e7n && e7n.fechaFin === '31/01/2027' && e7n.cerrado === false && e7n.sesionesBaston['10/03/2027|S9'] === 'final', JSON.stringify(e7n));
  aplicar(fila('entore_editado', {id:'d7n', nombre:'d7n', fechaInicio:'01/11/2026', tareaFinId:'td7n', fechaFin:null, cerrado:false}, TS.nuevo));
  chequear('D7d. un entore_editado nuevo con fechaFin null deja el entore sin fin (no vuelve a la tarea)',
    E.resumenEntore('d7n', []).fin === null, String(E.resumenEntore('d7n', []).fin));

  // D8 (7B): monta natural no guarda toro aunque venga en el evento.
  entoreNuevo('d8');
  ingreso('d8', 'd8a', {fecha:'02/11/2026', via:'Monta natural', cantidad:20, toro:{nombre:'Toro de repaso'}});
  const ing8 = E.estado().entoreIngresos.find(i => i.id === 'd8a');
  const r8 = E.resumenEntore('d8', []);
  chequear('D8. 7B: el toro de monta natural se descarta y no aparece en la lista de toros',
    !!ing8 && ing8.toro === null && !!r8 && r8.toros.length === 0, JSON.stringify({toro: ing8 && ing8.toro, toros: r8 && r8.toros}));

  chequear('GM/D. sin errores de consola', p.errores.length === 0, p.errores.join(' | ').slice(0, 300));
  p.cerrar();
}

// ---------------------------------------------------------------------------------------------
//  Pantalla de la corrección del 13/12/2026: repaso (1A), cantidad (2A), tope del tacto a mano (3A), dosis (4A),
//  fin propio y cierre (6A)
// ---------------------------------------------------------------------------------------------
async function probarCorreccion(){
  console.log('\n=== Entore: pantalla de la corrección (repaso, cantidad, tope del tacto, dosis, fin propio) ===');
  const p = await levantar('la-vuelta-pc/index.html');
  const w = p.win, E = w.__entore;
  const ev = () => ultimoEvento(E);
  clic(w, 'btn-entore'); await esperar(20);
  clic(w, 'en-nuevo');
  $w(w,'en-nombre').value = 'Corrección'; $w(w,'en-inicio').value = '2026-11-01'; $w(w,'en-fin-recordatorio').checked = false;
  clic(w, 'en-guardar-entore'); await esperar(5);
  const ent = E.estado().entores.find(e=>e.nombre === 'Corrección');

  // a. IATF de un lote de 40 sin caravanas
  clic(w, 'en-btn-sumar');
  chequear('a1. con IATF el selector de repaso no se ve', $w(w,'en-ing-repaso-wrap').style.display === 'none');
  $w(w,'en-ing-fecha').value = '2026-11-02'; $w(w,'en-ing-cantidad').value = '40'; $w(w,'en-toro-nombre').value = 'Poker'; $w(w,'en-toro-precio').value = '10';
  clic(w, 'en-ing-guardar');
  const iatf = E.estado().entoreIngresos.find(i=>i.entoreId === ent.id && i.via === 'IATF');
  chequear('a2. el IATF sale con repasoDe null', !!iatf && ev().detalle.repasoDe === null, JSON.stringify(ev() && ev().detalle));

  // b. Monta natural: el selector aparece y ofrece el IATF
  clic(w, 'en-btn-sumar');
  poner(w, 'en-ing-via', 'Monta natural');
  const opciones = [...$w(w,'en-ing-repaso').options].map(o=>o.textContent);
  chequear('b1. con monta natural se ve "¿Es repaso…?" y ofrece el IATF del 02/11/2026',
    $w(w,'en-ing-repaso-wrap').style.display !== 'none' && opciones[0] === 'No: son vacas nuevas' && opciones.some(t=>t === 'Sí: IATF 02/11/2026 · Poker · 40 vacas'),
    JSON.stringify(opciones));
  // b2. Un repaso con más vacas sin caravana que el ingreso no se guarda
  $w(w,'en-ing-fecha').value = '2026-11-20'; $w(w,'en-ing-cantidad').value = '41'; poner(w, 'en-ing-repaso', iatf.id);
  const n0 = E.estado().entoreIngresos.length;
  clic(w, 'en-ing-guardar');
  chequear('b2. repaso de 41 sobre un ingreso de 40 no se guarda', E.estado().entoreIngresos.length === n0);
  $w(w,'en-ing-cantidad').value = '40';
  clic(w, 'en-ing-guardar');
  chequear('b3. el repaso de 40 sale con repasoDe del IATF', ev().tipo === 'entore_ingreso' && ev().detalle.repasoDe === iatf.id, JSON.stringify(ev().detalle));
  let txt = texto(w, 'en-resumen');
  chequear('b4. la tarjeta dice Entoradas 40 (IATF 40 · Monta natural 40 · repasadas 40)', txt.includes('Entoradas 40 (IATF 40 · Monta natural 40 · repasadas 40)'), txt.slice(0, 500));
  chequear('b5. el historial muestra "repaso de IATF 02/11/2026"', texto(w, 'en-historial-lista').includes('40 vacas · repaso de IATF 02/11/2026'), texto(w, 'en-historial-lista').slice(0, 300));
  chequear('b6. el toro muestra las dosis', txt.includes('inseminadas 40 · dosis 40'), txt.slice(0, 500));

  // c. Cantidad y caravanas (2A)
  clic(w, 'en-btn-sumar');
  poner(w, 'en-ing-via', 'Monta natural');
  $w(w,'en-ing-cantidad').value = '30';
  $w(w,'en-ing-caravanas').value = '91000001 91000002';
  $w(w,'en-ing-caravanas').dispatchEvent(new w.Event('input', {bubbles:true}));
  chequear('c1. cargar 2 caravanas no baja la cantidad de 30', $w(w,'en-ing-cantidad').value === '30', $w(w,'en-ing-cantidad').value);
  $w(w,'en-ing-cantidad').value = '1';
  const n1 = E.estado().entoreIngresos.length;
  clic(w, 'en-ing-guardar');
  chequear('c2. cantidad 1 con 2 caravanas no se guarda', E.estado().entoreIngresos.length === n1);
  $w(w,'en-ing-cantidad').value = '30'; $w(w,'en-ing-fecha').value = '2026-11-21';
  clic(w, 'en-ing-guardar');
  txt = texto(w, 'en-resumen');
  chequear('c3. 30 vacas con 2 caravanas suman 30: Entoradas 70', txt.includes('Entoradas 70'), txt.slice(0, 500));

  // d. Tope del tacto a mano (3A): sin señal el bastón no cuenta; 40 inseminadas
  clic(w, 'en-btn-tacto');
  chequear('d1. el texto dice cuántas vacas hay en la clase', texto(w, 'en-tac-info').includes('Hay 40 vacas en esta clase'), texto(w, 'en-tac-info'));
  $w(w,'en-tac-fecha').value = '2026-12-05'; $w(w,'en-tac-prenadas').value = '30'; $w(w,'en-tac-vacias').value = '5';
  clic(w, 'en-tac-guardar');
  chequear('d2. 35 de 40 se guarda', E.estado().entoreTactos.some(t=>t.entoreId === ent.id && t.prenadas === 30));
  clic(w, 'en-btn-tacto');
  $w(w,'en-tac-fecha').value = '2026-12-06'; $w(w,'en-tac-prenadas').value = '6'; $w(w,'en-tac-vacias').value = '0';
  const t0 = E.estado().entoreTactos.length;
  clic(w, 'en-tac-guardar');
  chequear('d3. 6 más cuando quedan 5 no se guarda', E.estado().entoreTactos.length === t0);
  chequear('d4. el texto dice que a mano ya hay 35 y quedan 5', texto(w, 'en-tac-info').includes('a mano ya hay 35'), texto(w, 'en-tac-info'));
  $w(w,'en-tac-prenadas').value = '5';
  clic(w, 'en-tac-guardar');
  chequear('d5. 5 más sí se guardan', E.estado().entoreTactos.length === t0 + 1);
  // Corregir el primero a 35/0 sigue dentro del tope (se descuenta a sí mismo)
  const primero = E.estado().entoreTactos.find(t=>t.entoreId === ent.id && t.prenadas === 30);
  w.document.querySelector('[data-en-tac-editar="' + primero.id + '"]').click();
  $w(w,'en-tac-prenadas').value = '35'; $w(w,'en-tac-vacias').value = '0';
  clic(w, 'en-tac-guardar');
  chequear('d6. corregir un tacto a mano se descuenta a sí mismo del tope', ev().tipo === 'entore_tacto_editado' && ev().detalle.prenadas === 35, JSON.stringify(ev().detalle));

  // e. Fin propio y cierre sin tarea (6A)
  chequear('e1. sin fin, el botón 📅 Elegir fin se ve', $w(w,'en-btn-fin').style.display !== 'none');
  clic(w, 'en-btn-fin');
  $w(w,'en-fin-fecha2').value = '2027-01-31'; $w(w,'en-fin-recordatorio2').checked = false;
  clic(w, 'en-fin-guardar');
  let e = E.estado().entores.find(x=>x.id === ent.id);
  chequear('e2. elegir fin sin recordatorio: entore_editado con fechaFin 31/01/2027 y sin tarea', ev().tipo === 'entore_editado' && e.fechaFin === '31/01/2027' && e.tareaFinId === null,
    JSON.stringify(e));
  const cal = entradasEntore(w);
  chequear('e3. sin tarea, el calendario muestra "🐂 Fin de entore" el 31/01/2027', cal.some(x=>x.titulo === '🐂 Fin de entore' && x.fecha === '2027-01-31'), JSON.stringify(cal.map(x=>x.titulo + ' ' + x.fecha)));
  clic(w, 'en-btn-fin');
  chequear('e4. el formulario trae el fin cargado', $w(w,'en-fin-fecha2').value === '2027-01-31', $w(w,'en-fin-fecha2').value);
  $w(w,'en-fin-fecha2').value = '2027-02-15';
  clic(w, 'en-fin-guardar');
  e = E.estado().entores.find(x=>x.id === ent.id);
  const tareaE = E.estado().tareas.find(t=>t.id === e.tareaFinId);
  chequear('e5. cambiar el fin con recordatorio: fin 15/02/2027 y tarea Fin de entore nueva con esa fecha', e.fechaFin === '15/02/2027' && !!tareaE && tareaE.fechaPrevista === '15/02/2027',
    JSON.stringify({e, tareaE}));
  chequear('e6. con tarea, el calendario no repite el fin del entore', !entradasEntore(w).some(x=>x.titulo === '🐂 Fin de entore'));
  clic(w, 'en-btn-cerrar');
  e = E.estado().entores.find(x=>x.id === ent.id);
  chequear('e7. cerrar: el entore queda cerrado con fin 15/02/2027 y la tarea hecha', e.cerrado === true && e.fechaFin === '15/02/2027' && E.estado().tareas.find(t=>t.id === e.tareaFinId).hecha === true,
    JSON.stringify(e));
  E.estado().tareas.find(t=>t.id === e.tareaFinId).eliminada = true;
  w.eval('renderEntore()');
  chequear('e8. borrar la tarea después no reabre el entore', texto(w, 'en-resumen').includes('Cerrado') && texto(w, 'en-resumen').includes('Fin 15/02/2027'), texto(w, 'en-resumen').slice(0, 200));

  // f. Entore viejo (fin por tarea): al editarlo pasa a tener su fin y su cierre propios
  E.estado().tareas.push({id:'tviejo', tipo:'Fin de entore', fechaPrevista:'20/01/2027', hecha:false, eliminada:false});
  E.aplicarEventoRemoto(fila('entore', {id:'viejo', nombre:'Viejo', fechaInicio:'01/11/2026', tareaFinId:'tviejo'}, TS.a), new Set());
  await w.eval("abrirEntore('viejo')"); await esperar(10);
  chequear('f0. el entore viejo muestra el fin de su tarea', texto(w, 'en-resumen').includes('Fin 20/01/2027'), texto(w, 'en-resumen').slice(0, 200));
  clic(w, 'en-btn-cerrar');
  const viejo = E.estado().entores.find(x=>x.id === 'viejo');
  chequear('f. cerrar un entore viejo: queda cerrado con fin 20/01/2027 propio y la tarea hecha',
    viejo.cerrado === true && viejo.fechaFin === '20/01/2027' && E.estado().tareas.find(t=>t.id === 'tviejo').hecha === true, JSON.stringify(viejo));

  chequear('g. la pantalla de la corrección se usa sin errores de consola', p.errores.length === 0, p.errores.join(' | ').slice(0, 400));
  p.cerrar();
}

// ---------------------------------------------------------------------------------------------
//  Calendario del entore y botón "Usar como vacas preñadas de la próxima temporada" (30/11/2026)
// ---------------------------------------------------------------------------------------------
function entradasEntore(w){ return w.eval('calendarioEntradas()').filter(e=>e.tema === 'Entore'); }
function entradaPorTitulo(lista, titulo){ return lista.find(e=>e.titulo === titulo) || null; }
const aplicarEn = (q, row) => q.win.__entore.aplicarEventoRemoto(row, new Set());
// Entore de La Vuelta con inicio 30/11/2026, fin 15/01/2027, un IATF (3 vacas, toro Bravo) y una monta natural (1 vaca).
function sembrarEntoreCalendario(q){
  q.win.__entore.estado().tareas.push({id:'tcal', tipo:'Fin de entore', temaGrupo:'Ganado', tema:'Fin de entore', fechaPrevista:'15/01/2027', hecha:false, eliminada:false});
  aplicarEn(q, fila('entore', {id:'cal', nombre:'Entore Cal', fechaInicio:'30/11/2026', tareaFinId:'tcal'}, TS.a));
  aplicarEn(q, fila('entore_ingreso', {id:'cal1', entoreId:'cal', fecha:'30/11/2026', via:'IATF', caravanas:['91000001','91000002','91000003'], toro:{nombre:'Bravo'}}, TS.b));
  aplicarEn(q, fila('entore_ingreso', {id:'cal2', entoreId:'cal', fecha:'05/12/2026', via:'Monta natural', caravanas:['91000004']}, TS.b));
}
async function probarCalendarioYPrenadas(){
  console.log('\n=== Entore: calendario y vacas preñadas de la temporada ===');

  // 1. Entradas del entore en el calendario
  const p = await levantar('la-vuelta-pc/index.html');
  sembrarEntoreCalendario(p);
  const ent = entradasEntore(p.win);
  const inicio = entradaPorTitulo(ent, '🐂 Inicio de entore');
  chequear('1a. aparece el inicio del entore (clase evento, clave entore:cal|inicio)', !!inicio && inicio.clase === 'evento' && inicio.clave === 'entore:cal|inicio' && inicio.fecha === '2026-11-30', JSON.stringify(inicio));
  chequear('1b. aparecen los dos ingresos (IATF con toro y monta natural)', !!entradaPorTitulo(ent, '🐂 IATF · Bravo · 3 vacas') && !!entradaPorTitulo(ent, '🐂 Monta natural · 1 vaca'),
    JSON.stringify(ent.map(e=>e.titulo)));
  const dxp = entradaPorTitulo(ent, '🐂 Diagnóstico IATF previsto');
  chequear('1c. diagnóstico IATF previsto el 2026-12-30 (30 días después de la IATF), clase entore_previsto', !!dxp && dxp.fecha === '2026-12-30' && dxp.clase === 'entore_previsto', JSON.stringify(dxp));
  const tfp = entradaPorTitulo(ent, '🐂 Tacto final previsto');
  chequear('1d. tacto final previsto el 2027-02-14 (fin 15/01/2027 + 30), clase entore_previsto', !!tfp && tfp.fecha === '2027-02-14' && tfp.clase === 'entore_previsto', JSON.stringify(tfp));
  chequear('1e. no hay entrada "Fin de entore" del entore (sale de la tarea)', !ent.some(e=>/Fin de entore/.test(e.titulo)), JSON.stringify(ent.map(e=>e.titulo)));
  chequear('1f. todas las entradas del entore tienen tema Entore', ent.length === 5 && ent.every(e=>e.tema === 'Entore'), String(ent.length));

  // 2. Un diagnóstico a mano el 02/01/2027 saca el previsto; un tacto final saca el tacto final previsto
  aplicarEn(p, fila('entore_tacto', {id:'ct1', entoreId:'cal', fecha:'02/01/2027', clase:'diagnostico_iatf', prenadas:2, vacias:1, categoria:null, obs:null, usuario:null}, TS.c));
  chequear('2a. con diagnóstico a mano posterior a la IATF, desaparece el diagnóstico previsto', !entradaPorTitulo(entradasEntore(p.win), '🐂 Diagnóstico IATF previsto'));
  chequear('2b. el tacto final previsto sigue mientras no haya tacto final', !!entradaPorTitulo(entradasEntore(p.win), '🐂 Tacto final previsto'));
  aplicarEn(p, fila('entore_tacto', {id:'ct2', entoreId:'cal', fecha:'14/02/2027', clase:'final', prenadas:40, vacias:5, categoria:null, obs:null, usuario:null}, TS.c));
  const tras = entradasEntore(p.win);
  chequear('2c. con tacto final a mano, desaparece el tacto final previsto', !entradaPorTitulo(tras, '🐂 Tacto final previsto'));
  chequear('2d. el tacto final a mano aparece como evento', !!tras.find(e=>/Tacto final · 40 preñadas/.test(e.titulo) && e.clase === 'evento'), JSON.stringify(tras.map(e=>e.titulo)));

  // 3. El filtro Eventos muestra las entradas de clase evento y no los previstos
  p.win.eval('abrirCalendario(); calendarioMostrarMes(2026, 12);');
  const dp = p.win.document;
  dp.getElementById('cal-filtro-tipo').value = 'eventos';
  dp.getElementById('cal-filtro-tipo').dispatchEvent(new p.win.Event('change'));
  const enEventos = Array.from(dp.querySelectorAll('[data-cal-tipo="evento"]')).map(x=>x.textContent).join(' | ');
  chequear('3a. el filtro Eventos incluye inicio, IATF y monta natural del entore', enEventos.includes('Inicio de entore') && enEventos.includes('IATF · Bravo') && enEventos.includes('Monta natural'), enEventos);
  chequear('3b. el filtro Eventos no incluye los previstos', !dp.querySelector('[data-cal-tipo="entore_previsto"]'));
  dp.getElementById('cal-filtro-tipo').value = 'todo';
  dp.getElementById('cal-filtro-tipo').dispatchEvent(new p.win.Event('change'));

  // 4. calendarioAbrirItem abre el entore elegido
  p.win.eval("calendarioAbrirItem('entore:cal|inicio')");
  await esperar(20);
  chequear('4. el calendario abre #modal-entore con el entore elegido', $w(p.win,'modal-entore').style.display === 'flex' && $w(p.win,'en-lista').value === 'cal',
    $w(p.win,'modal-entore').style.display + ' / ' + $w(p.win,'en-lista').value);
  p.cerrar();

  // 5. Botón de vacas preñadas de la próxima temporada
  const prepararPrenadas = async (extra) => {
    const q = await levantar('la-vuelta-pc/index.html');
    aplicarEn(q, fila('entore', {id:'bp', nombre:'Entore Botón', fechaInicio:'01/11/2026', tareaFinId:null}, TS.a));
    aplicarEn(q, fila('entore_ingreso', {id:'bp1', entoreId:'bp', fecha:'05/11/2026', via:'IATF', caravanas:['92000001','92000002','92000003'], toro:{nombre:'Bravo'}}, TS.b));
    if(extra) extra(q);
    clic(q.win, 'btn-entore'); await esperar(20);
    return q;
  };
  const sinFinal = await prepararPrenadas(null);
  const b0 = $w(sinFinal.win, 'en-btn-usar-prenadas');
  chequear('5a. sin tacto final el botón está deshabilitado y dice cuándo se habilita', !!b0 && b0.disabled && $w(sinFinal.win,'en-resumen').textContent.includes('Se habilita con el tacto final.'),
    b0 ? 'disabled=' + b0.disabled : 'sin botón');
  sinFinal.cerrar();

  const conDiag = await prepararPrenadas(q=>aplicarEn(q, fila('entore_tacto', {id:'bpd', entoreId:'bp', fecha:'20/11/2026', clase:'diagnostico_iatf', prenadas:50, vacias:0, categoria:null, obs:null, usuario:null}, TS.c)));
  const b1 = $w(conDiag.win, 'en-btn-usar-prenadas');
  chequear('5b. con diagnóstico IATF de 50 y sin tacto final sigue deshabilitado', !!b1 && b1.disabled, b1 ? 'disabled=' + b1.disabled : 'sin botón');
  conDiag.cerrar();

  const conFinal = await prepararPrenadas(q=>aplicarEn(q, fila('entore_tacto', {id:'bpf', entoreId:'bp', fecha:'20/12/2026', clase:'final', prenadas:40, vacias:0, categoria:null, obs:null, usuario:null}, TS.c)));
  const b2 = $w(conFinal.win, 'en-btn-usar-prenadas');
  chequear('5c. con tacto final de 40 el botón está habilitado', !!b2 && !b2.disabled, b2 ? 'disabled=' + b2.disabled : 'sin botón');
  conFinal.win.__entore.estado().vacasPrenadasTemporada = 7;
  let preguntado = null;
  conFinal.win.confirm = m => { preguntado = String(m); return true; };
  clic(conFinal.win, 'en-btn-usar-prenadas');
  chequear('5d. el confirm muestra el cambio 7 → 40', !!preguntado && preguntado.includes('7 → 40'), preguntado);
  chequear('5e. vacas preñadas de la temporada queda en 40', conFinal.win.__entore.estado().vacasPrenadasTemporada === 40,
    String(conFinal.win.__entore.estado().vacasPrenadasTemporada));
  chequear('5f. sin errores de consola en el botón', conFinal.errores.length === 0, conFinal.errores.join(' | ').slice(0, 300));
  conFinal.cerrar();

  // 6. Pone Chico (entore: false): el calendario no tiene entradas del entore
  const pc = await levantar('pone-chico-pc/index.html');
  chequear('6a. Pone Chico tiene CONFIG.entore en false', pc.win.__entore.config.entore === false, String(pc.win.__entore.config.entore));
  sembrarEntoreCalendario(pc);
  chequear('6b. Pone Chico: calendarioEntradas() no tiene entradas con tema Entore', entradasEntore(pc.win).length === 0,
    JSON.stringify(entradasEntore(pc.win).map(e=>e.titulo)));
  pc.cerrar();
}

(async()=>{
  await probarEntore();
  await probarCuentasFaltantes();
  await probarGoldenYDudosos();
  await probarCalendarioYPrenadas();
  await probarPantalla();
  await probarCorreccion();
  const errs = fallas ? `${fallas} verificacion(es) fallaron` : 'Todo OK';
  console.log('\n' + errs);
  process.exit(fallas ? 1 : 0);
})();
