/*
 * "Pintar por: Verde (satélite)" en la PC (23/12/2026): La Vuelta y María Laura.
 * Uso: node tests/probar_verde_satelite.js
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
let fallas = 0;
function chequear(nombre, ok, detalle){ console.log((ok ? '  OK  ' : '  MAL ') + nombre + (ok ? '' : ' — ' + detalle)); if(!ok) fallas++; }
const esperar = ms => new Promise(r => setTimeout(r, ms));
const IMG = x => 'data:image/png;base64,' + Buffer.from('foto ' + x).toString('base64');
const LIM = [[-31.41,-55.48],[-31.38,-55.40]];

function stubLeaflet(win){
  const b = new Proxy({}, {get:(t,p)=> p==='isValid'||p==='contains' ? ()=>true : p==='getCenter' ? ()=>({lat:-31.4,lng:-55.4}) : /^get/.test(String(p)) ? ()=>-31 : ()=>b});
  const capa = (tipo, extra={}) => { const c = {tipo, estilo:{}, ...extra, setStyle(e){ Object.assign(c.estilo,e); return p; }, bindTooltip(t){ c.tooltip=t; return p; },
    getBounds:()=>b, getLatLng:()=>({lat:-31.4,lng:-55.4}), getElement:()=>win.document.createElement('div'), isPopupOpen:()=>false};
    const p = new Proxy(c,{get:(t,k)=> k in t ? t[k] : ()=>p}); return p; };
  const panes = {};
  win.__fotos = [];
  const mapa = new Proxy({getZoom:()=>14, hasLayer:()=>true, getPane:n=>panes[n], createPane:n=>panes[n]=win.document.createElement('div'),
    removeLayer(c){ win.__fotos = win.__fotos.filter(x=>x!==c); return mapa; }, doubleClickZoom:{disable(){},enable(){}}}, {get:(t,k)=> k in t ? t[k] : ()=>mapa});
  win.__panes = panes;
  win.L = {map:()=>mapa, imageOverlay(url,limites,op){ const c = capa('foto',{url,limites,op}); win.__fotos.push(c); return c; }, divIcon:()=>({}), latLng:(a,c)=>({lat:a,lng:c}),
    latLngBounds:()=>b, DomEvent:{stopPropagation(){}}};
  for(const t of ['tileLayer','layerGroup','polygon','marker','circleMarker','circle','polyline']) win.L[t] = ()=>capa(t);
}
function cliente(filas, opciones={}){
  const pedidos = [];
  return {pedidos, client:{from(tabla){ const q = {tabla, eq:{}}; pedidos.push(q);
    const c = {select(s){q.select=s; return c;}, eq(k,v){q.eq[k]=v; return c;}, order(){return c;},
      async limit(n){ q.limit=n; if(opciones.error) return {data:null,error:{message:'x'}};
        return {data: filas.filter(f=>!q.eq.fecha || f.fecha===q.eq.fecha).map(f=>Object.fromEntries(q.select.split(',').map(k=>[k,f[k]]))), error:null}; }};
    return c; }}};
}
async function levantar(archivo, guardado={}){
  const html = fs.readFileSync(archivo,'utf8').replace(/<script src="https?:\/\/[^"]*"[^>]*><\/script>/g,'');
  const errores = [], vc = new VirtualConsole();
  vc.on('jsdomError',e=>errores.push(String(e.stack||e.message)));
  const dom = new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'https://local.test/',virtualConsole:vc});
  const win = dom.window;
  for(const [k,v] of Object.entries(guardado)) win.localStorage.setItem(k,v);
  stubLeaflet(win);
  win.supabase = {createClient:()=>null};
  Object.defineProperty(win.navigator,'onLine',{get:()=>!!win.__enLinea,configurable:true});
  win.alert=()=>{}; win.confirm=()=>true; win.HTMLElement.prototype.scrollIntoView=()=>{};
  const codigo = [...win.document.querySelectorAll('script')].map(s=>s.textContent).join('\n');
  try { win.eval(codigo+';window.__p={poligonos,estado,refrescarColoresMapa};window.__verde=()=>_verde;window.__ponerCliente=c=>{clienteSupabase=()=>c;};'); } catch(e){ errores.push(e.stack); }
  await esperar(50);
  return {win,errores,doc:win.document,elegir:async(id,v)=>{ const s=win.document.getElementById(id); s.value=v; s.dispatchEvent(new win.Event('change')); await esperar(20); }};
}
const filasDe = (est, potrero) => [
  {establecimiento:est, fecha:'2026-12-12', limites:LIM, imagen:IMG('dic'), potreros:{[potrero]:{prom:.59,flojo:.54,mejor:.66}}},
  {establecimiento:est, fecha:'2026-11-30', limites:LIM, imagen:IMG('nov30'), potreros:{[potrero]:{prom:.61,flojo:.5,mejor:.7}}},
  {establecimiento:est, fecha:'2026-11-10', limites:LIM, imagen:IMG('nov10'), potreros:{[potrero]:{prom:.57,flojo:.5,mejor:.7}}}];

async function campo(carpeta, est, potrero){
  console.log('\n=== ' + carpeta + ' ===');
  const {win,errores,doc,elegir} = await levantar(carpeta+'/index.html');
  chequear('carga sin errores', !errores.length, errores.join('|')); if(errores.length) return;
  const sel = doc.getElementById('mapa-verde-fecha'), ley = () => doc.getElementById('mapa-leyenda').textContent;
  chequear('tiene la opción y la fecha está escondida', !!doc.querySelector('option[value="verde"]') && sel.style.display==='none');
  await elegir('mapa-pintar-por','verde');
  chequear('sin fotos: lo dice y no rompe', /Todavía no hay fotos/.test(ley()) && !win.__fotos.length, ley());
  const c = cliente(filasDe(est, potrero));
  win.__ponerCliente(c.client); win.__enLinea = true;
  await win.eval('verdeAlSincronizar')(c.client); await esperar(20);
  const [lista, foto] = c.pedidos;
  chequear('la lista no pide la imagen y filtra por campo', lista.tabla==='verde_satelite' && lista.select==='fecha,limites,potreros' && lista.eq.establecimiento===est, JSON.stringify(lista));
  chequear('pide la imagen de una sola fecha, del campo', c.pedidos.length===2 && foto.eq.fecha==='2026-12-12' && foto.eq.establecimiento===est, JSON.stringify(c.pedidos));
  chequear('pone una foto, la más nueva, abajo de los potreros', win.__fotos.length===1 && win.__fotos[0].url===IMG('dic') && win.__fotos[0].op.pane==='verde' && +win.__panes.verde.style.zIndex===350);
  chequear('muestra 3 fechas', sel.style.display==='' && [...sel.options].map(o=>o.text).join()==='12/12/2026,30/11/2026,10/11/2026', sel.innerHTML);
  const capa = win.__p.poligonos[potrero].layer;
  chequear('el potrero queda transparente con borde blanco', capa.estilo.fillOpacity===0 && capa.estilo.color==='#ffffff', JSON.stringify(capa.estilo));
  const t = capa.tooltip();
  chequear('cartelito: verde, floja, mejor y la foto de 25 días antes o más', /Verde 0,59<\/b> \(12\/12\/2026\)/.test(t) && /floja 0,54 · mejor 0,66/.test(t) && /El 10\/11\/2026 era 0,57/.test(t), t);
  await elegir('mapa-verde-fecha','2026-11-10');
  chequear('cambiar la fecha cambia la foto y la leyenda', win.__fotos.length===1 && win.__fotos[0].url===IMG('nov10') && /10\/11\/2026/.test(ley()), ley());
  win.__enLinea = false;
  await elegir('mapa-verde-fecha','2026-11-30');
  chequear('sin señal y sin copia: lo dice y no deja la foto de otra fecha', !win.__fotos.length && /Sin conexión/.test(ley()), ley());
  await elegir('mapa-verde-fecha','2026-11-10');
  chequear('sin señal: la última vista sigue andando', win.__fotos.length===1 && !/Sin conexión/.test(ley()), ley());
  await elegir('mapa-pintar-por','dotacion');
  chequear('al volver a Dotación saca la foto, la fecha y el renglón', !win.__fotos.length && sel.style.display==='none' && capa.estilo.color==='#5c7a4a' && !/Verde/.test(capa.tooltip()), JSON.stringify(capa.estilo));
  const n = c.pedidos.length; await win.eval('verdeAlSincronizar')(c.client);
  chequear('no vuelve a pedir la lista antes de 6 horas', c.pedidos.length===n);
  const guardado = win.localStorage.getItem(est+'_verde_satelite'); win.close();
  const otra = await levantar(carpeta+'/index.html', {[est+'_verde_satelite']:guardado, [est+'_pintar_por']:'verde'});
  chequear('abre sin señal en Verde (sin errores, avisa si no tiene esa foto)', !otra.errores.length && /Sin conexión/.test(otra.doc.getElementById('mapa-leyenda').textContent), otra.errores.join('|'));
  await otra.elegir('mapa-verde-fecha','2026-11-10');
  chequear('y muestra la foto guardada', otra.win.__fotos.length===1); otra.win.close();
}
(async()=>{
  await campo('la-vuelta-pc','la_vuelta','12');
  await campo('maria-laura-pc','maria_laura','Uno');
  console.log('\n=== Respuestas raras ===');
  const r = await levantar('la-vuelta-pc/index.html'); r.win.__enLinea = true;
  const mala = filasDe('la_vuelta','12'); mala[0].imagen = 'https://otro.sitio/x.png'; mala[1].fecha = '"><img>'; mala[2].limites = null;
  const c = cliente(mala); r.win.__ponerCliente(c.client);
  await r.win.eval('verdeAlSincronizar')(c.client); await r.elegir('mapa-pintar-por','verde');
  chequear('descarta fecha y límites raros, y una imagen que no es PNG propio', r.doc.getElementById('mapa-verde-fecha').options.length===1 && !r.win.__fotos.length && /No se pudo traer/.test(r.doc.getElementById('mapa-leyenda').textContent));
  r.win.__verde().leidoEn = 0;
  await r.win.eval('verdeAlSincronizar')(cliente([], {error:true}).client);
  chequear('un error de Supabase deja la lista de antes', r.win.__verde().fotos.length===1); r.win.close();
  const pc = await levantar('pone-chico-pc/index.html', {pone_chico_pintar_por:'verde'});
  chequear('Pone Chico: sin la opción y cae a Dotación', !pc.errores.length && !pc.doc.querySelector('option[value="verde"]') && pc.doc.getElementById('mapa-pintar-por').value==='dotacion', pc.errores.join('|')); pc.win.close();
  for(const m of ['la-vuelta-movil','la-vuelta-movil-campo','maria-laura-movil']) chequear(m+': no lleva el código', !/verde_satelite/.test(fs.readFileSync(m+'/index.html','utf8')));
  console.log('\n'+(fallas ? fallas+' fallaron' : 'Todo OK')); process.exit(fallas ? 1 : 0);
})();
