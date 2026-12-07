/*
 * Botón "📈 Gestión del ejercicio" de la app de potreros PC (v4.19 La Vuelta, v4.17 María Laura, v3.18 Pone Chico).
 * Solo La Vuelta y María Laura lo tienen (CONFIG.gestion). Hace dos cosas, las dos con addEventListener (CSP):
 *   - en 🛠 Herramientas › Consultar, el botón #btn-gestion;
 *   - en la barra izquierda (#pc-rail), la entrada data-pc-seccion="gestion" (abre el botón directo).
 * El clic abre window.open('../gestion/?campo=<establecimiento>', '_blank'), con el id del campo (la_vuelta /
 * maria_laura, no el nombre que se muestra).
 * Verifica:
 *   1. la-vuelta-pc y maria-laura-pc: el botón y la entrada de la barra se ven; la entrada está en la barra antes de
 *      "Este dispositivo"; el clic en la entrada abre ../gestion/?campo=la_vuelta (o maria_laura) en _blank, una sola vez;
 *      el botón del menú hace lo mismo;
 *   2. pone-chico-pc: el botón y la entrada están ocultos (display:none), y no se abre nada;
 *   3. movil y Campo (las 6 variantes): no hay #btn-gestion ni entrada en la barra.
 * Usa un window.open falso: nunca abre una página ni toca la red (regla 17 de CLAUDE.md).
 * Uso: node tests/probar_boton_gestion.js la-vuelta-pc/index.html maria-laura-pc/index.html pone-chico-pc/index.html \
 *        la-vuelta-movil/index.html la-vuelta-movil-campo/index.html maria-laura-movil/index.html \
 *        maria-laura-movil-campo/index.html pone-chico-movil/index.html pone-chico-movil-campo/index.html
 */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
const dormir = ms => new Promise(r => setTimeout(r, ms));
const raiz = path.join(__dirname, '..');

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
    getZoom(){ return 14; }, invalidateSize(){ return mapa; }, setMaxBounds(){ return mapa; },
    doubleClickZoom: { disable(){}, enable(){} } };
  win.L = { map(){ return mapa; }, tileLayer(){ const c = capa(); mapa._capas.add(c); return c; },
    polygon(){ return capa(); }, marker(){ return capa(); }, circleMarker(){ return capa(); },
    circle(){ return capa(); }, divIcon(){ return {}; }, latLng(a, b){ return { lat: a, lng: b }; },
    latLngBounds(){ return limites(); }, DomEvent: { stopPropagation(){} } };
  win.JSZip = function(){ return { file(){}, generateAsync(){ return Promise.resolve(new win.Blob([])); } }; };
}

async function levantar(archivo){
  const html = fs.readFileSync(path.join(raiz, archivo), 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const abiertas = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  vc.on('error', (...a) => errores.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  win.supabase = { createClient(){ return null; } };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  win.HTMLElement.prototype.scrollIntoView = function(){};
  win.HTMLAnchorElement.prototype.click = function(){};
  win.open = (...a) => { abiertas.push(a); return null; };
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try { win.eval(codigo); } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(60);
  return { win, doc: win.document, errores, abiertas };
}

const click = (win, el) => el.dispatchEvent(new win.Event('click', { bubbles: true }));
// Visible = el propio botón no está escondido (el menú de Herramientas está cerrado a propósito al cargar).
const mostrado = el => !!el && el.style.display !== 'none';

// Campo de cada app: su id de establecimiento (el que usan los eventos), no el nombre que se muestra.
const CAMPO_DE = { 'la-vuelta': 'la_vuelta', 'maria-laura': 'maria_laura' };

(async () => {
  const archivos = process.argv.slice(2);
  if(!archivos.length){
    console.error('Uso: node tests/probar_boton_gestion.js <9 index.html>');
    process.exit(2);
  }
  for(const archivo of archivos){
    const carpeta = path.basename(path.dirname(archivo));
    const campo = carpeta.replace(/-(pc|movil-campo|movil)$/, '');
    const esPc = /-pc$/.test(carpeta);
    const r = await levantar(archivo);
    console.log('\n== ' + archivo);
    chequear(`${archivo}: carga sin errores de JavaScript`, r.errores.length === 0, r.errores.slice(0, 2).join(' | '));
    if(r.errores.length) continue;

    const boton = r.doc.getElementById('btn-gestion');
    const entrada = r.doc.querySelector('#pc-rail [data-pc-seccion="gestion"]');

    if(!esPc){
      chequear(`${carpeta}: no tiene el botón 📈 Gestión (solo PC)`, !boton);
      chequear(`${carpeta}: no tiene la entrada de la barra (solo PC)`, !entrada);
      continue;
    }

    if(campo === 'pone-chico'){
      chequear(`${carpeta}: el botón 📈 Gestión está oculto (Pone Chico no la tiene)`, !!boton && boton.style.display === 'none', boton && boton.style.display);
      chequear(`${carpeta}: la entrada de la barra está oculta`, !!entrada && entrada.style.display === 'none', entrada && entrada.style.display);
      r.abiertas.length = 0;
      if(entrada) click(r.win, entrada);
      if(boton) click(r.win, boton);
      await dormir(20);
      chequear(`${carpeta}: los clics no abren nada`, r.abiertas.length === 0, JSON.stringify(r.abiertas));
      continue;
    }

    // La Vuelta y María Laura
    const esperado = '../gestion/?campo=' + CAMPO_DE[campo];
    chequear(`${carpeta}: el botón 📈 Gestión se ve`, mostrado(boton), boton && boton.style.display);
    chequear(`${carpeta}: el botón está en Herramientas › Consultar`,
      !!boton && !!boton.closest('.hg') && boton.closest('.hg').querySelector('.hg-titulo').textContent.trim() === 'Consultar');
    chequear(`${carpeta}: la entrada de la barra se ve con su texto`, mostrado(entrada) && /Gestión del ejercicio/.test(entrada.textContent), entrada && entrada.textContent);
    const barra = [...r.doc.querySelectorAll('#pc-rail [data-pc-seccion]')].map(b => b.getAttribute('data-pc-seccion'));
    chequear(`${carpeta}: la entrada va antes de "Este dispositivo" en la barra`,
      barra.indexOf('gestion') >= 0 && barra.indexOf('gestion') === barra.indexOf('dispositivo') - 1, barra.join(','));

    // clic en la entrada de la barra: abre la página del campo, en otra pestaña, una sola vez
    r.abiertas.length = 0;
    click(r.win, entrada);
    await dormir(20);
    chequear(`${carpeta}: la barra abre ${esperado} en _blank (una sola vez)`,
      r.abiertas.length === 1 && r.abiertas[0][0] === esperado && r.abiertas[0][1] === '_blank', JSON.stringify(r.abiertas));

    // clic en el botón de Herramientas: lo mismo
    r.abiertas.length = 0;
    click(r.win, boton);
    await dormir(20);
    chequear(`${carpeta}: el botón de Herramientas abre ${esperado} en _blank (una sola vez)`,
      r.abiertas.length === 1 && r.abiertas[0][0] === esperado && r.abiertas[0][1] === '_blank', JSON.stringify(r.abiertas));
  }

  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo OK');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('Error inesperado:', e); process.exit(1); });
