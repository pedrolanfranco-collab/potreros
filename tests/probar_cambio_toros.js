/*
 * Cambio de toros (30/12/2026): tipo de "Eventos de manejo" que anota el cambio y mueve los toros con movimiento_multi.
 * Uso: node tests/probar_cambio_toros.js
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
  try{win.eval(codigo+`;window.__t={estado:()=>estado,geo:POTREROS_GEO.map(p=>p.nombre),aplicarEventoRemoto,claveAnimal,ACT:actualizarTodo,borrarEv:typeof borrarEventoManejo==='function'?borrarEventoManejo:null,editarEv:typeof editarEventoManejo==='function'?editarEventoManejo:null,borrarHist:typeof borrarHistorial==='function'?borrarHistorial:null,calendario:typeof calendarioEntradas==='function'?calendarioEntradas:null};`);}
  catch(e){errores.push('ERROR AL CARGAR: '+e.stack);}
  await esperar(60);
  // La app deja timers de sincronización/avisos. El proceso termina explícitamente
  // al final del test; cerrar cada ventana antes dispara callbacks contra el DOM destruido.
  return {win,errores,cerrar(){cerrado=true;}};
}
const TIPO='Cambio de toros';
function toros(x,p,dueno){return x.estado().potreros[p].animales[x.claveAnimal('Toros',dueno||'')]||0;}
function poner(x,p,dueno,n){x.estado().potreros[p].animales[x.claveAnimal('Toros',dueno||'')]=n;}
function vaciar(x){x.geo.forEach(p=>{x.estado().potreros[p].animales={};});}
function abrir(win){
  const doc=win.document; doc.getElementById('btn-eventos-manejo').click();
  poner2(win,'em-tipo',TIPO);
}
function poner2(win,id,v){const el=win.document.getElementById(id);el.value=v;el.dispatchEvent(new win.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));}
function cola(x){return x.estado().colaSync.filter(e=>['movimiento_multi','evento_manejo','evento_manejo_eliminado','correccion'].includes(e.tipo));}
function filas(x,desde){return cola(x).slice(desde).map((e,i)=>({event_id:e.event_id||e.eventId,tipo:e.tipo,potrero:e.potrero,dispositivo:'otro',fecha_cliente:e.fecha_cliente||e.fecha,creado_en:new Date(Date.now()+i).toISOString(),detalle:JSON.parse(JSON.stringify(e.detalle))}));}
async function campo(nombre,pc,movil){
  console.log('\n=== '+nombre+' ===');
  const P=await levantar(pc),M=await levantar(movil);
  chequear('cargan sin errores',!P.errores.length&&!M.errores.length,P.errores.concat(M.errores).join(' | '));
  if(P.errores.length||M.errores.length) return;
  const p=P.win.__t,m=M.win.__t,doc=P.win.document,g=id=>doc.getElementById(id);
  const [A,B,C]=p.geo, D=nombre==='María Laura'?'Perico':'';
  for(const x of [p,m]){vaciar(x);poner(x,A,D,2);poner(x,B,D,7);}
  const stock=x=>JSON.stringify(p.geo.map(n=>[toros(x,n,D),toros(x,n,'Otro')]));
  const inicial=stock(p), n0=cola(p).length, ev0=p.estado().eventosManejo.length;
  let aviso=''; const verAviso=()=>{const t=g('toast');return t?t.textContent:'';};

  abrir(P.win);
  chequear('el formulario cambia: toros sí, categoría y cantidad no',g('em-toros-wrap').style.display===''&&g('em-categoria-wrap').style.display==='none'&&g('em-cantidad-wrap').style.display==='none');
  poner2(P.win,'em-tipo','Destete');
  chequear('con otro tipo vuelve el formulario de siempre',g('em-toros-wrap').style.display==='none'&&g('em-categoria-wrap').style.display===''&&g('em-guardar').textContent==='Registrar evento');
  poner2(P.win,'em-tipo',TIPO); g('em-guardar').click();
  chequear('sin datos no guarda',cola(p).length===n0&&stock(p)===inicial);
  poner2(P.win,'em-potrero',A);
  chequear('"Vienen de" solo ofrece potreros con toros, sin el del rodeo',Array.from(g('ct-entran-potrero').options).map(o=>o.value).join('|')==='|'+B);
  poner2(P.win,'ct-salen-cant','3');poner2(P.win,'ct-salen-potrero',B);g('em-guardar').click();
  chequear('más toros de los que hay: avisa y no guarda',/hay 2 toros/.test(g('ct-previa').textContent)&&cola(p).length===n0&&stock(p)===inicial,g('ct-previa').textContent);
  poner2(P.win,'ct-salen-cant','1.5');g('em-guardar').click();
  chequear('cantidad con decimales: no guarda',cola(p).length===n0);
  poner2(P.win,'ct-salen-cant','2');poner2(P.win,'ct-entran-cant','3');poner2(P.win,'ct-entran-potrero',B);
  const previa=g('ct-previa').textContent.replace(/\s+/g,'');
  chequear('la vista previa muestra antes y después',previa.includes(A.replace(/\s+/g,'')+'23')&&previa.includes(B.replace(/\s+/g,'')+'76')&&previa.includes('Totaldelcampo99'),previa);
  poner2(P.win,'em-fecha','2099-01-01');g('em-guardar').click();
  chequear('fecha futura: no guarda',cola(p).length===n0);
  poner2(P.win,'em-fecha','2026-11-05');
  g('em-caravanas').value='11111111 22222222 33333333 44444444';g('em-guardar').click();
  chequear('más caravanas que toros que entran: no guarda',cola(p).length===n0);
  g('em-caravanas').value='11111111 22222222';g('em-obs').value='rotación';g('em-guardar').click();
  chequear('mueve los toros',toros(p,A,D)===3&&toros(p,B,D)===6,stock(p));
  const nuevos=cola(p).slice(n0);
  chequear('manda dos movimientos y un evento, en ese orden',nuevos.map(e=>e.tipo).join()==='movimiento_multi,movimiento_multi,evento_manejo',nuevos.map(e=>e.tipo).join());
  const ev=p.estado().eventosManejo.filter(e=>!e.eliminado).slice(-1)[0];
  chequear('un solo evento anotado, con sus partes',p.estado().eventosManejo.length===ev0+1&&ev.tipo===TIPO&&ev.potrero===A&&ev.toros.salen.cantidad===2&&ev.toros.entran.cantidad===3&&ev.toros.salen.dueno===D&&ev.caravanas.length===2);
  const ids=filas(p,n0).map(f=>f.event_id);
  chequear('el evento guarda el id de cada movimiento',ids.length===3&&ids[0]===ev.toros.salen.eventId&&ids[1]===ev.toros.entran.eventId,JSON.stringify([ids,ev.toros]));
  chequear('la fecha elegida va en el historial del potrero',p.estado().potreros[A].historial.slice(0,2).every(h=>h.fecha==='05/11/2026'));
  const lista=g('eventos-manejo-lista').textContent;
  chequear('la lista dice qué salió y qué entró',lista.includes('Salieron 2 → '+B)&&lista.includes('Entraron 3 ← '+B),lista);
  chequear('en la lista se borra pero no se edita',!!doc.querySelector('[data-evento-borrar="'+ev.id+'"]')&&!doc.querySelector('[data-evento-editar="'+ev.id+'"]'));
  chequear('el calendario lo muestra',p.calendario().some(e=>e.id===ev.id&&e.subtitulo.includes('Salieron 2')));

  // otro equipo: el evento llega antes que los movimientos, y repetido
  const alta=filas(p,n0),vistos=new Set();
  [alta[2],alta[0],alta[1]].forEach(f=>m.aplicarEventoRemoto(f,vistos));
  m.aplicarEventoRemoto(alta[2],vistos);
  chequear('el otro equipo queda igual',stock(m)===stock(p)&&m.estado().eventosManejo.filter(e=>e.id===ev.id).length===1,stock(m));
  // edición de una versión vieja, sin la clave toros: no pierde el enlace
  p.aplicarEventoRemoto({event_id:'vieja-1',tipo:'evento_manejo_editado',potrero:'x',dispositivo:'otro',fecha_cliente:'05/11/2026',creado_en:'2099-01-01T00:00:00Z',detalle:{id:ev.id,fecha:'05/11/2026',tipo:TIPO,potrero:A,obs:'x',ts:new Date(Date.now()+1).toISOString()}},new Set());
  chequear('una edición de versión vieja conserva los toros',!!p.estado().eventosManejo.find(e=>e.id===ev.id).toros);

  // borrar
  poner(p,A,D,1);p.borrarEv(ev.id);
  chequear('si los toros ya no están, no borra nada',!p.estado().eventosManejo.find(e=>e.id===ev.id).eliminado&&toros(p,A,D)===1&&toros(p,B,D)===6);
  poner(p,A,D,3);P.win.confirm=()=>false;p.borrarEv(ev.id);
  chequear('si se cancela, no borra nada',!p.estado().eventosManejo.find(e=>e.id===ev.id).eliminado&&toros(p,A,D)===3);
  let preguntas=0;P.win.confirm=()=>{preguntas++;return true;};
  const n1=cola(p).length;await esperar(5);p.borrarEv(ev.id);
  chequear('borrar devuelve los toros y pregunta una sola vez',stock(p)===inicial&&preguntas===1&&p.estado().eventosManejo.find(e=>e.id===ev.id).eliminado===true,stock(p)+' '+preguntas);
  filas(p,n1).forEach(f=>m.aplicarEventoRemoto(f,vistos));
  chequear('el otro equipo también los devuelve',stock(m)===inicial&&m.estado().eventosManejo.find(e=>e.id===ev.id).eliminado===true,stock(m));

  // solo salen, y un movimiento ya borrado a mano
  abrir(P.win);
  chequear('al reabrir, el formulario está vacío',g('ct-salen-cant').value===''&&g('ct-entran-cant').value==='');
  poner2(P.win,'em-potrero',A);poner2(P.win,'ct-salen-cant','1');poner2(P.win,'ct-salen-potrero',C);g('em-guardar').click();
  const solo=p.estado().eventosManejo.filter(e=>!e.eliminado).slice(-1)[0];
  chequear('se puede cargar solo una parte',toros(p,A,D)===1&&toros(p,C,D)===1&&solo.toros.entran===null);
  p.borrarHist(p.estado().potreros[A].historial.find(h=>h.eventId===solo.toros.salen.eventId).id);
  p.borrarEv(solo.id);
  chequear('un movimiento ya borrado no se devuelve dos veces',stock(p)===inicial&&p.estado().eventosManejo.find(e=>e.id===solo.id).eliminado===true,stock(p));

  // dos dueños: hay que elegir
  poner(p,A,'Otro',1);abrir(P.win);poner2(P.win,'em-potrero',A);poner2(P.win,'ct-salen-cant','1');poner2(P.win,'ct-salen-potrero',C);
  const n2=cola(p).length;g('em-guardar').click();
  chequear('con dos dueños pide elegir',cola(p).length===n2&&g('ct-salen-dueno-wrap').style.display===''&&/de quién/.test(g('ct-previa').textContent));
  poner2(P.win,'ct-salen-dueno','Otro');g('em-guardar').click();
  chequear('mueve los del dueño elegido',toros(p,C,'Otro')===1&&toros(p,A,'Otro')===0&&toros(p,A,D)===2,stock(p));

  // la móvil completa también lo carga
  const nm=cola(m).length;abrir(M.win);poner2(M.win,'em-potrero',A);poner2(M.win,'ct-entran-cant','1');poner2(M.win,'ct-entran-potrero',B);M.win.document.getElementById('em-guardar').click();
  chequear('la móvil completa mueve y anota',toros(m,A,D)===3&&toros(m,B,D)===6&&cola(m).length===nm+2);
  chequear('sin errores al final',!P.errores.length&&!M.errores.length,P.errores.concat(M.errores).join(' | '));
}
(async()=>{
  for(const r of RUTAS.slice(0,2)) await campo(r[0],r[1],r[2]);
  console.log('\n'+(fallas?`${fallas} verificacion(es) fallaron`:'Todo OK'));
  process.exit(fallas?1:0);
})();
