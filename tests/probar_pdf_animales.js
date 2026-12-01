/*
 * Fase 5 de la auditoría (10/10/2026): el botón "⬇ PDF: Animales por potrero" de las apps de PC.
 *
 * Desde el 12/9/2026 (commit e4d8f2f) los nacimientos se calculan por especie
 * ({bovino, ovino, filasPorCategoria}) y el PDF siguió leyendo los campos viejos
 * (nacimientosTemporada, vacas, pct, filasPorMes): al apretar el botón tiraba
 * "Cannot read properties of undefined (reading 'length')" y no bajaba nada. Lo encontró el
 * informe semanal de nacimientos (Playwright), que aprieta ese botón solo. Ninguna prueba
 * apretaba el botón porque jsPDF es una librería externa que no se carga en jsdom.
 *
 * Cubre: con eventos de nacimiento de la temporada el PDF se guarda con los números
 * correctos (terneros nacidos y tabla por categoría); sin conexión y sin datos guardados el
 * PDF se guarda igual con "N/D" y sin la tabla mensual.
 *
 * Uso: node tests/probar_pdf_animales.js <index.html> [<index.html> ...]
 * (el botón solo existe en las variantes PC; en las demás se omite)
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
const dormir = ms => new Promise(r => setTimeout(r, ms));
// El manejador del botón es async: si tira un error, jsdom lo deja como promesa rechazada de Node.
const rechazosNode = [];
process.on('unhandledRejection', e => rechazosNode.push(String((e && e.message) || e)));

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

// jsPDF falso: guarda cada autoTable (cabecera, cuerpo, pie y tamaño de letra) y el nombre con que se hizo save().
// `registro.hojas(n)` dice cuántas hojas tiene el documento número n (1, 2, ...); por defecto, 1.
function stubJsPDF(win){
  const registro = { tablas: [], guardados: [], textos: [], opciones: null, docs: 0, letras: [], hojas: () => 1 };
  win.jspdf = { jsPDF: function(opts){
    registro.opciones = opts || null;
    const numero = ++registro.docs;
    const doc = {
      setFontSize(){}, setTextColor(){}, setFont(){},
      text(t){ registro.textos.push(String(t)); },
      autoTable(o){
        registro.tablas.push({ head: o.head, body: o.body, foot: o.foot });
        registro.letras.push({ doc: numero, letra: o.styles && o.styles.fontSize });
        doc.lastAutoTable = { finalY: 40 + registro.tablas.length * 20 };
      },
      getNumberOfPages(){ return registro.hojas(numero); },
      save(nombre){ registro.guardados.push(nombre); registro.docGuardado = numero; },
      lastAutoTable: { finalY: 0 }
    };
    return doc;
  } };
  return registro;
}

// `eventos`: filas que devuelve eventos_sync para las consultas del informe (null = la consulta falla)
async function levantarApp(archivo, { eventos, enLinea }){
  const html = fs.readFileSync(archivo, 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  const pdf = stubJsPDF(win);
  win.supabase = { createClient(){ return { from(tabla){
    const q = new Proxy({}, { get(t, prop){
      if(prop === 'then'){
        return res => Promise.resolve({ data: tabla === 'eventos_sync' ? (eventos || []) : [], error: null }).then(res);
      }
      return () => q;
    } });
    return q;
  } }; } };
  Object.defineProperty(win.navigator, 'onLine', { value: !!enLinea, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  // CATEGORIA_ESPECIE es const del script: un win.eval posterior no la ve, así que se expone aparte
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n')
    + '\nwindow.__CATEGORIA_ESPECIE = CATEGORIA_ESPECIE;\nwindow.__estado = () => estado; window.__geo = POTREROS_GEO;';
  try { win.eval(codigo); } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(80);
  return { win, errores, pdf };
}

async function probarArchivo(archivo){
  console.log('\n=== ' + archivo + ' ===');
  const hoy = new Date();
  const anio = (hoy.getMonth() + 1) >= 8 ? hoy.getFullYear() : hoy.getFullYear() - 1;   // misma regla que la app

  // ---- 1) con conexión y nacimientos en la temporada
  {
    const eventos = [
      { tipo: 'nacimiento', potrero: 'X', fecha_cliente: `15/09/${anio}`, detalle: { categoria: 'Terneros', cantidad: 3 }, creado_en: '2026-09-15T12:00:00Z' },
      { tipo: 'nacimiento', potrero: 'X', fecha_cliente: `20/10/${anio}`, detalle: { categoria: 'Corderos/as', cantidad: 2 }, creado_en: '2026-10-20T12:00:00Z' }
    ];
    const { win, errores, pdf } = await levantarApp(archivo, { eventos, enLinea: true });
    if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
    const boton = win.document.getElementById('btn-exportar-pdf-animales');
    if(!boton){ console.log('  --  esta variante no tiene el botón de PDF (se omite)'); return; }

    rechazosNode.length = 0;
    boton.click();
    await dormir(150);
    const rechazos = rechazosNode.slice();

    chequear('el PDF se guarda con el nombre esperado',
      pdf.guardados.length === 1 && /_animales_por_potrero_\d{4}-\d{2}-\d{2}\.pdf$/.test(pdf.guardados[0]),
      JSON.stringify(pdf.guardados) + ' ' + rechazos.join(' | '));
    chequear('no hubo errores sin atrapar', rechazos.length === 0, rechazos.join(' | '));
    const resumen = pdf.tablas[0];
    chequear('primera tabla: resumen con la columna de terneros nacidos',
      !!resumen && /Terneros nacidos temp\./.test(String(resumen.head[0][5])), JSON.stringify(resumen && resumen.head));
    chequear('terneros nacidos de la temporada = 3', !!resumen && resumen.body[0][5] === 3, JSON.stringify(resumen && resumen.body[0]));
    const pct = resumen && resumen.body[0][6];
    chequear('porcentaje s/ vacas es un % o "—"', typeof pct === 'string' && (/^\d+(\.\d)?%$/.test(pct) || pct === '—'), String(pct));
    const mensual = pdf.tablas.find(t => t.head[0][0] === 'Categoría' && t.head[0][1] === 'Ago');
    chequear('tabla mes a mes por categoría (Terneros y Corderos/as)',
      !!mensual && mensual.body.length === 2 && mensual.body[0][0] === 'Terneros' && mensual.body[1][0] === 'Corderos/as',
      JSON.stringify(mensual));
    chequear('terneros: 3 en septiembre', !!mensual && mensual.body[0][2] === 3 && mensual.body[0][6] === 3, JSON.stringify(mensual && mensual.body[0]));
    chequear('corderos/as: 2 en octubre', !!mensual && mensual.body[1][3] === 2 && mensual.body[1][6] === 2, JSON.stringify(mensual && mensual.body[1]));
  }

  // ---- 3) tabla principal por potrero y categoría, elección de especies (tildes)
  {
    const texto = c => (c && typeof c === 'object') ? String(c.content) : String(c);
    const esPrincipal = t => !!t.head && t.head.length === 2 && t.head[1] && texto(t.head[1][0]) === 'Potrero';

    // a) con las tres especies
    const { win, errores, pdf } = await levantarApp(archivo, { eventos: [], enLinea: true });
    if(errores.length){ chequear('(3 especies) carga sin errores', false, errores[0]); return; }
    rechazosNode.length = 0;
    win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    chequear('(3 especies) no hubo errores sin atrapar', rechazosNode.length === 0, rechazosNode.join(' | '));
    chequear('(3 especies) hoja acostada', !!pdf.opciones && pdf.opciones.orientation === 'landscape', JSON.stringify(pdf.opciones));
    const principal = pdf.tablas.find(esPrincipal);
    chequear('(3 especies) hay tabla con cabecera Potrero / ha', !!principal, JSON.stringify(pdf.tablas.map(t => t.head)));
    chequear('(3 especies) ninguna cabecera tiene Alertas',
      !pdf.tablas.some(t => (t.head || []).some(f => (Array.isArray(f) ? f : [f]).some(c => texto(c).includes('Alertas')))));
    if(principal){
      const iT = principal.head[1].map(texto).indexOf('Total');
      chequear('(3 especies) la columna Total existe', iT > 0, JSON.stringify(principal.head[1]));
      if(principal.body.length === 0) console.log('  --  esta variante no tiene animales en el stock de prueba: no hay filas por potrero');
      else chequear('(3 especies) ninguna fila del cuerpo tiene Total 0',
        principal.body.every(f => f[iT] !== 0), JSON.stringify(principal.body));
      const pie = principal.foot && principal.foot[0];
      chequear('(3 especies) el pie tiene TOTAL', !!pie && pie[0] === 'TOTAL', JSON.stringify(pie));
      if(pie){
        const sumaCats = pie.slice(2, iT).reduce((s, n) => s + Number(n || 0), 0);
        chequear('(3 especies) suma de categorías del pie = Total del pie', sumaCats === pie[iT], sumaCats + ' vs ' + pie[iT]);
        const sumaTotalCuerpo = principal.body.reduce((s, f) => s + Number(f[iT] || 0), 0);
        chequear('(3 especies) Total del pie = suma de la columna Total', pie[iT] === sumaTotalCuerpo, pie[iT] + ' vs ' + sumaTotalCuerpo);
      }
    }
    const duenos = pdf.tablas.find(t => t.head && t.head[0] && texto(t.head[0][0]) === 'Dueño');
    if(duenos) chequear('(3 especies) tabla por dueño sin "undefined"', !duenos.body.some(f => texto(f[0]).includes('undefined')), JSON.stringify(duenos.body));
    else console.log('  --  esta variante tiene un solo dueño con animales: no hay tabla por dueño');

    // b) solo bovinos: el archivo se llama _bovinos_ y las categorías son bovinas
    const b = await levantarApp(archivo, { eventos: [], enLinea: true });
    b.win.document.querySelectorAll('#pdf-animales-especies input').forEach(i => {
      i.checked = i.dataset.especie === 'bovino';
      i.dispatchEvent(new b.win.Event('change'));
    });
    b.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    const nombreB = b.pdf.guardados[0] || '';
    chequear('(solo bovinos) el archivo termina en _bovinos_AAAA-MM-DD.pdf', /_bovinos_\d{4}-\d{2}-\d{2}\.pdf$/.test(nombreB), JSON.stringify(b.pdf.guardados));
    const pB = b.pdf.tablas.find(esPrincipal);
    if(pB){
      const cats = pB.head[1].map(texto).slice(2, pB.head[1].map(texto).indexOf('Total'));
      const especieDe = b.win.__CATEGORIA_ESPECIE;
      if(cats.length === 0) console.log('  --  sin animales bovinos en el stock de prueba: no hay columnas que revisar');
      else chequear('(solo bovinos) todas las categorías de la tabla son bovinas', cats.every(c => especieDe[c] === 'bovino'), JSON.stringify(cats));
    } else chequear('(solo bovinos) hay tabla por potrero', false, JSON.stringify(b.pdf.tablas.map(t => t.head)));

    // c) ninguna especie: no se guarda nada
    const c = await levantarApp(archivo, { eventos: [], enLinea: true });
    c.win.document.querySelectorAll('#pdf-animales-especies input').forEach(i => {
      i.checked = false;
      i.dispatchEvent(new c.win.Event('change'));
    });
    c.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    chequear('(ninguna especie) no se guarda ningún PDF', c.pdf.guardados.length === 0, JSON.stringify(c.pdf.guardados));

    // d) armado conocido: dos dueños (A y B), total 24 con las tres especies; solo ovinos, total 7
    // (la clave de dueño va como 'categoria||dueno', separador de partesClave)
    const armar = (win, especies) => {
      const e = win.__estado();
      // Pone Chico no tiene potreros en su config: se agregan dos de prueba (geometría y estado)
      const geo = win.__geo;
      ['PRUEBA 1', 'PRUEBA 2'].forEach((nombre, i) => {
        if(geo.length < i + 1) geo.push({ nombre, area: '20', coords: [] });
        if(!e.potreros[geo[i].nombre]) e.potreros[geo[i].nombre] = { animales: {}, historial: [] };
      });
      const [p1, p2] = geo;
      Object.keys(e.potreros).forEach(n => { e.potreros[n].animales = {}; });
      e.potreros[p1.nombre].animales = { 'Vacas||A': 10, 'Terneros||A': 4, 'Ovejas||B': 7 };
      e.potreros[p2.nombre].animales = { 'Vacas||B': 3 };
      win.document.querySelectorAll('#pdf-animales-especies input').forEach(i => {
        i.checked = especies.includes(i.dataset.especie);
        i.dispatchEvent(new win.Event('change'));
      });
    };
    const totalPie = p => p.foot[0][p.head[1].map(texto).indexOf('Total')];

    const d3 = await levantarApp(archivo, { eventos: [], enLinea: true });
    armar(d3.win, ['bovino', 'ovino', 'equino']);
    d3.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    const pTodas = d3.pdf.tablas.find(esPrincipal);
    const tabDueno = d3.pdf.tablas.find(t => t.head && t.head[0] && texto(t.head[0][0]) === 'Dueño');
    chequear('(d) hay tabla con cabecera Dueño', !!tabDueno, JSON.stringify(d3.pdf.tablas.map(t => t.head)));
    chequear('(d) ninguna celda de la tabla por dueño dice undefined',
      !!tabDueno && !tabDueno.body.some(f => f.some(c => texto(c).includes('undefined'))), JSON.stringify(tabDueno && tabDueno.body));
    chequear('(d) Total del pie de la tabla principal = 24', !!pTodas && !!pTodas.foot && totalPie(pTodas) === 24,
      pTodas && pTodas.foot ? JSON.stringify(pTodas.foot) : 'sin pie');
    chequear('(d) la tabla principal tiene 2 filas', !!pTodas && pTodas.body.length === 2, JSON.stringify(pTodas && pTodas.body));

    const d1 = await levantarApp(archivo, { eventos: [], enLinea: true });
    armar(d1.win, ['ovino']);
    d1.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    const pOvino = d1.pdf.tablas.find(esPrincipal);
    chequear('(d, solo ovino) Total del pie = 7', !!pOvino && !!pOvino.foot && totalPie(pOvino) === 7,
      pOvino && pOvino.foot ? JSON.stringify(pOvino.foot) : 'sin pie');
    chequear('(d, solo ovino) 1 fila de potrero', !!pOvino && pOvino.body.length === 1, JSON.stringify(pOvino && pOvino.body));
  }

  // ---- 4) una sola hoja A4 (1/12/2026): si no entra, se redibuja con letra más chica, hasta 5
  {
    const letrasDe = (pdf, n) => [...new Set(pdf.letras.filter(l => l.doc === n).map(l => l.letra))];

    const a = await levantarApp(archivo, { eventos: [], enLinea: true });
    a.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    chequear('(A4) hoja A4', !!a.pdf.opciones && a.pdf.opciones.format === 'a4', JSON.stringify(a.pdf.opciones));
    chequear('(A4) si entra en una hoja, se dibuja una sola vez con letra 7',
      a.pdf.docs === 1 && JSON.stringify(letrasDe(a.pdf, 1)) === '[7]', a.pdf.docs + ' ' + JSON.stringify(letrasDe(a.pdf, 1)));

    const b = await levantarApp(archivo, { eventos: [], enLinea: true });
    b.pdf.hojas = n => (n <= 2 ? 2 : 1);   // con letra 7 y 6,5 no entra; con 6 sí
    b.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    chequear('(A4) si no entra, se redibuja y se guarda el de letra 6',
      b.pdf.docs === 3 && b.pdf.guardados.length === 1 && b.pdf.docGuardado === 3 && JSON.stringify(letrasDe(b.pdf, 3)) === '[6]',
      b.pdf.docs + ' docs, guardado ' + b.pdf.docGuardado + ' ' + JSON.stringify(letrasDe(b.pdf, 3)));

    const c = await levantarApp(archivo, { eventos: [], enLinea: true });
    c.pdf.hojas = () => 2;   // nunca entra: se para en letra 5 y se guarda igual
    c.win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    chequear('(A4) si nunca entra, para en letra 5 y guarda igual',
      c.pdf.docs === 5 && c.pdf.guardados.length === 1 && JSON.stringify(letrasDe(c.pdf, 5)) === '[5]',
      c.pdf.docs + ' docs ' + JSON.stringify(c.pdf.guardados) + ' ' + JSON.stringify(letrasDe(c.pdf, 5)));
  }

  // ---- 2) sin conexión y sin datos guardados: igual se guarda, con N/D y sin la tabla mensual
  {
    const { win, errores, pdf } = await levantarApp(archivo, { eventos: [], enLinea: false });
    if(errores.length){ chequear('(sin conexión) carga sin errores', false, errores[0]); return; }
    rechazosNode.length = 0;
    win.document.getElementById('btn-exportar-pdf-animales').click();
    await dormir(150);
    const rechazos = rechazosNode.slice();
    chequear('(sin conexión) el PDF se guarda igual', pdf.guardados.length === 1 && rechazos.length === 0, JSON.stringify(pdf.guardados) + ' ' + rechazos.join(' | '));
    const resumen = pdf.tablas[0];
    chequear('(sin conexión) nacimientos y % figuran como N/D', !!resumen && resumen.body[0][5] === 'N/D' && resumen.body[0][6] === 'N/D', JSON.stringify(resumen && resumen.body[0]));
    chequear('(sin conexión) no se dibuja la tabla mensual vacía', !pdf.tablas.some(t => t.head[0][0] === 'Categoría' && t.head[0][1] === 'Ago'));
  }
}

(async () => {
  const archivos = process.argv.slice(2);
  if(!archivos.length){ console.log('Uso: node tests/probar_pdf_animales.js <index.html> [...]'); process.exit(2); }
  for(const a of archivos){
    try { await probarArchivo(a); }
    catch(e){ chequear('el caso ' + a + ' termina sin excepciones', false, e.stack || String(e)); }
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo OK');
  process.exit(fallas ? 1 : 0);
})();
