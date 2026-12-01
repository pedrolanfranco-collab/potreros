/*
 * Gestión del ejercicio: abre gestion/index.html en jsdom con un fetch falso que imita Supabase (login, lecturas
 * paginadas de a 1000, escrituras con Prefer). calculo.js y datos-campos.js se meten en la página en línea, así jsdom
 * no toca la red. NUNCA se abre contra el Supabase real (regla 17 de CLAUDE.md).
 * Verifica (docs/carpeta-verde/pagina.md, "Pruebas"): login y sesión en sessionStorage (nada en localStorage), error
 * de login, cabeceras apikey/Bearer, paginación con Range, select de eventos_sync con potrero, balance y celda negativa,
 * "falta" en la marcación sin vacas, POST merge-duplicates de un parámetro, aviso si la respuesta vuelve vacía, PATCH
 * anulado=true en el tramo, 401 vuelve al login, sesión guardada, salir, y que no haya onclick= en el HTML.
 * Uso: node tests/probar_gestion_pagina.js gestion/index.html
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0, total = 0;
const chequear = (n, c, d) => { total++; console.log((c ? '  OK  ' : '  MAL ') + n + (c ? '' : ' -- ' + (d || ''))); if (!c) fallas++; };
const dormir = ms => new Promise(r => setTimeout(r, ms));
async function esperar(fn, ms = 4000){
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (fn()) return true; } catch (e) { /* aún no */ } await dormir(15); }
  return false;
}

const raiz = path.join(__dirname, '..');
const archivo = process.argv[2] || 'gestion/index.html';
const htmlOriginal = fs.readFileSync(path.join(raiz, archivo), 'utf8');
const calculoSrc = fs.readFileSync(path.join(raiz, 'gestion', 'calculo.js'), 'utf8');
const datosSrc = fs.readFileSync(path.join(raiz, 'gestion', 'datos-campos.js'), 'utf8');
const SB = 'https://skkknfjpwcstefcroqjt.supabase.co';
const USUARIO = 'pedro@ejemplo.test', CLAVE = 'clave-de-prueba-1';

// Los datos del campo salen de datos-campos.js (los mismos que ve la página), sin ejecutar la página.
const ctxDatos = { window: {} };
vm.runInNewContext(datosSrc, ctxDatos);
const CAMPOS = ctxDatos.window.GESTION_CAMPOS;
const seedVaq = Object.keys(CAMPOS.la_vuelta.seed).reduce((s, p) => s + ((CAMPOS.la_vuelta.seed[p].animales || {})['Vaquillonas 1-2 años'] || 0), 0);

// Fila de eventos_sync. Orden de creado_en = orden de creación.
let secuencia = 0;
function ev(tipo, potrero, fecha, detalle){
  secuencia++;
  return { id: secuencia, event_id: 'ev-' + secuencia, establecimiento: 'la_vuelta', tipo, potrero, detalle: detalle || {},
    fecha_cliente: fecha, creado_en: new Date(Date.UTC(2026, 9, 1) + secuencia * 1000).toISOString() };
}
// 1005 lluvias de 1 mm (cruza el corte de 1000 filas), y una venta que deja la categoría en -8.
function eventosLaVuelta(){
  const out = [];
  for (let i = 0; i < 1005; i++) out.push(ev('lluvia', 'La Vuelta', '15/10/2026', { id: 'll' + i, mm: 1 }));
  out.push(ev('venta', '14', '15/10/2026', { categoria: 'Vaquillonas 1-2 años', dueno: '', cantidad: seedVaq + 8,
    fin: { kilosPie: 20000, importe: 40000 } }));
  return out;
}
const EV_LV = eventosLaVuelta();
const EV_ML = [ev('lluvia', 'María Laura', '15/10/2026', { id: 'ml1', mm: 7 })];
const TRAMO_LV = [{ id: 7, clase: 'entrada', categoria: 'Vacas', cantidad: 3, kilos: null, importe: null, fecha: '2026-09-01', obs: 'prueba', anulado: false }];

/* Fetch falso. o.caido401: las lecturas dan 401. o.vacioUpsert: el POST de parámetros vuelve []. */
function abrir(o = {}){
  const llamadas = [], errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push(String((e && e.message) || e)));
  const quitar = h => h.replace(/<script src="(calculo|datos-campos)\.js"><\/script>/g, (m, n) => '<script>' +
    (n === 'calculo' ? calculoSrc : datosSrc) + '</script>');
  const html = quitar(o.html || htmlOriginal);
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://x.github.io/potreros/gestion/', virtualConsole: vc,
    beforeParse(win){
      win.addEventListener('error', e => errores.push('window.error: ' + e.message));
      if (o.sesion) win.sessionStorage.setItem('gestion_sesion', JSON.stringify(o.sesion));
      win.fetch = async (url, opt = {}) => {
        const metodo = opt.method || 'GET', h = opt.headers || {};
        llamadas.push({ url, metodo, headers: h, body: opt.body !== undefined ? JSON.parse(opt.body) : undefined });
        const res = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(cuerpo === undefined ? null : cuerpo)) });
        if (url.startsWith(SB + '/auth/v1/token?grant_type=password')) {
          const b = JSON.parse(opt.body);
          if (b.email === USUARIO && b.password === CLAVE) return res(200, { access_token: 'tok-1', refresh_token: 'ref-1', expires_in: 3600, user: { email: USUARIO } });
          return res(400, { error: 'invalid_grant' });
        }
        if (url.startsWith(SB + '/auth/v1/token?grant_type=refresh_token')) return res(200, { access_token: 'tok-2', refresh_token: 'ref-2', expires_in: 3600, user: { email: USUARIO } });
        if (url.startsWith(SB + '/auth/v1/logout')) return res(204, {});
        if (!url.startsWith(SB + '/rest/v1/')) throw new Error('red no esperada: ' + url);
        if (o.caido401) return res(401, { message: 'JWT expired' });
        const tabla = url.slice((SB + '/rest/v1/').length).split('?')[0];
        if (metodo === 'GET') {
          let datos = { eventos_sync: o.eventos || EV_LV, stock_potreros: o.stock || [], gestion_parametros: o.params || [], gestion_tramo_manual: o.tramo || [] }[tabla] || [];
          const rango = /^(\d+)-(\d+)$/.exec(h.Range || '');
          if (rango) datos = datos.slice(Number(rango[1]), Number(rango[2]) + 1);
          return res(200, datos);
        }
        if (metodo === 'POST' && tabla === 'gestion_parametros') return res(201, o.vacioUpsert ? [] : [Object.assign({}, JSON.parse(opt.body))]);
        if (metodo === 'POST' && tabla === 'gestion_tramo_manual') return res(201, [Object.assign({ id: 99 }, JSON.parse(opt.body))]);
        if (metodo === 'PATCH' && tabla === 'gestion_tramo_manual') return res(200, [{ id: 7, anulado: true }]);
        return res(404, {});
      };
    } });
  return { win: dom.window, doc: dom.window.document, llamadas, errores, html };
}
const $ = (a, id) => a.doc.getElementById(id);
const enviar = (a, form) => form.dispatchEvent(new a.win.Event('submit', { bubbles: true, cancelable: true }));
const texto = (a, id) => ($(a, id) ? $(a, id).textContent : '');
function entrar(a, email, clave){
  $(a, 'login-email').value = email;
  $(a, 'login-pass').value = clave;
  enviar(a, $(a, 'form-login'));
}
const visible = (a, id) => $(a, id) && !$(a, id).hidden;

(async () => {
  const abiertas = [];

  // 1. Sin sesión: se ve el login.
  const a1 = abrir(); abiertas.push(a1);
  await dormir(60);
  chequear('sin sesión se ve el login y no la app', visible(a1, 'login') && !visible(a1, 'app'));
  chequear('la página no tiene onclick= (CSP: usar addEventListener)', !/onclick=/i.test(htmlOriginal));
  chequear('la página trae la CSP', /http-equiv="Content-Security-Policy"/.test(htmlOriginal));

  // 2. Login incorrecto: error y nada guardado.
  entrar(a1, USUARIO, 'otra-clave');
  await esperar(() => texto(a1, 'login-error').length > 0);
  chequear('login incorrecto muestra el error', texto(a1, 'login-error') === 'Email o contraseña incorrectos.', texto(a1, 'login-error'));
  chequear('login incorrecto no guarda sesión (ni sessionStorage ni localStorage)',
    a1.win.sessionStorage.getItem('gestion_sesion') === null && a1.win.localStorage.length === 0);
  chequear('la contraseña no queda en el formulario', $(a1, 'login-pass').value === '');

  // 3. Login correcto.
  const a = abrir(); abiertas.push(a);
  await dormir(40);
  entrar(a, USUARIO, CLAVE);
  const okApp = await esperar(() => visible(a, 'app') && a.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  chequear('login correcto muestra la app con las tarjetas del resumen', okApp);
  const sesion = JSON.parse(a.win.sessionStorage.getItem('gestion_sesion') || 'null');
  chequear('la sesión queda en sessionStorage', !!(sesion && sesion.access_token === 'tok-1'));
  chequear('nada en localStorage', a.win.localStorage.length === 0);
  chequear('el mail del usuario aparece arriba', texto(a, 'usuario') === USUARIO);

  // 4. Lecturas: cabeceras, select, orden y paginación.
  const ev1 = a.llamadas.filter(l => l.url.includes('/rest/v1/eventos_sync'));
  chequear('eventos_sync se pide en 2 páginas (0-999 y 1000-1999)',
    ev1.length === 2 && ev1[0].headers.Range === '0-999' && ev1[1].headers.Range === '1000-1999', JSON.stringify(ev1.map(l => l.headers.Range)));
  chequear('las lecturas llevan apikey y Authorization: Bearer del usuario',
    a.llamadas.filter(l => l.url.includes('/rest/v1/')).every(l => l.headers.apikey && l.headers.Authorization === 'Bearer tok-1'));
  chequear('ninguna lectura usa la clave del campo (x-clave-campo)',
    a.llamadas.every(l => !('x-clave-campo' in l.headers)));
  chequear('el select de eventos_sync incluye potrero', ev1.length > 0 && /select=[^&]*\bpotrero\b/.test(ev1[0].url), ev1[0] && ev1[0].url);
  chequear('eventos_sync se ordena por creado_en,id', ev1.length > 0 && ev1[0].url.includes('order=creado_en.asc,id.asc'));
  chequear('todas las llamadas van a Supabase (ninguna a otro host)', a.llamadas.every(l => l.url.startsWith(SB)));

  // 5. Resumen: lluvia de 1005 mm (llegó la 2ª página), y la marcación con vacas de la configuración.
  const tarjetas = [...a.doc.querySelectorAll('#tab-resumen .tarjeta')];
  const lluvia = tarjetas.find(t => /Lluvia/.test(t.textContent));
  chequear('la lluvia suma las 1005 filas (con la 2ª página)', lluvia && /1\.005,0/.test(lluvia.textContent), lluvia && lluvia.textContent);

  // 6. Balance: la categoría con la venta da -8 en rojo, y el balance cierra.
  const negativas = [...a.doc.querySelectorAll('#tab-existencias td.neg')].map(td => td.textContent.trim());
  chequear('la celda negativa (-8) se ve en rojo en el balance', negativas.includes('-8'), negativas.join(' | '));
  chequear('el balance cierra con las existencias', /El balance cierra/.test(texto(a, 'tab-existencias')), texto(a, 'tab-existencias').slice(0, 200));
  chequear('la Carga por mes tiene 12 filas', a.doc.querySelectorAll('#tab-carga tbody tr').length === 12);

  // 7. Escritura de un parámetro: POST con merge-duplicates, fila de vuelta.
  $(a, 'p-superficie').value = '500';
  enviar(a, $(a, 'form-params'));
  await esperar(() => a.llamadas.some(l => l.metodo === 'POST' && l.url.includes('gestion_parametros')));
  const post = a.llamadas.find(l => l.metodo === 'POST' && l.url.includes('gestion_parametros'));
  chequear('guardar un parámetro hace POST con merge-duplicates y return=representation',
    !!post && /merge-duplicates/.test(post.headers.Prefer) && /return=representation/.test(post.headers.Prefer), post && post.headers.Prefer);
  chequear('el POST lleva clave superficie y valor 500, con el establecimiento y el ejercicio',
    !!post && post.body.clave === 'superficie' && post.body.valor === 500 && post.body.establecimiento === 'la_vuelta' && post.body.ejercicio === 2026,
    post && JSON.stringify(post.body));
  await esperar(() => /Parámetros guardados/.test(texto(a, 'aviso')));
  chequear('con la fila de vuelta avisa que se guardó', /Parámetros guardados/.test(texto(a, 'aviso')), texto(a, 'aviso'));

  // 8. Respuesta vacía: avisa que NO se guardó.
  const b = abrir({ vacioUpsert: true, sesion: { access_token: 'tok-1', refresh_token: 'ref-1', expires_at: Date.now() / 1000 + 3600, email: USUARIO } });
  abiertas.push(b);
  await esperar(() => visible(b, 'app') && b.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  $(b, 'p-superficie').value = '321';
  enviar(b, $(b, 'form-params'));
  await esperar(() => /NO se guardó/.test(texto(b, 'aviso')));
  chequear('si la respuesta vuelve vacía avisa que NO se guardó', /NO se guardó/.test(texto(b, 'aviso')), texto(b, 'aviso'));

  // 9. Sesión guardada: entra directo, sin login.
  chequear('con sesión guardada en sessionStorage entra directo a la app', visible(b, 'app') && !visible(b, 'login'));

  // 10. Tramo: anular un renglón hace PATCH con anulado=true.
  const c = abrir({ tramo: TRAMO_LV, sesion: { access_token: 'tok-1', refresh_token: 'ref-1', expires_at: Date.now() / 1000 + 3600, email: USUARIO } });
  abiertas.push(c);
  await esperar(() => c.doc.querySelector('[data-anular="7"]'));
  const btn = c.doc.querySelector('[data-anular="7"]');
  btn.dispatchEvent(new c.win.MouseEvent('click', { bubbles: true, cancelable: true }));
  await esperar(() => c.llamadas.some(l => l.metodo === 'PATCH'));
  const patch = c.llamadas.find(l => l.metodo === 'PATCH');
  chequear('anular un renglón del tramo hace PATCH con anulado=true',
    !!patch && patch.url.includes('gestion_tramo_manual') && patch.url.includes('id=eq.7') && patch.body.anulado === true, patch && patch.url);

  // 11. Marcación sin vacas (María Laura): dice "falta", no un 0.
  const m = abrir({ eventos: EV_ML, sesion: { access_token: 'tok-1', refresh_token: 'ref-1', expires_at: Date.now() / 1000 + 3600, email: USUARIO } });
  abiertas.push(m);
  await esperar(() => visible(m, 'app') && m.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  await esperar(() => /Datos al/.test(texto(m, 'estado')));
  m.doc.querySelector('.campo-btn[data-campo="maria_laura"]').dispatchEvent(new m.win.MouseEvent('click', { bubbles: true, cancelable: true }));
  await esperar(() => /falta vacas entoradas/.test(m.doc.getElementById('tab-resumen').textContent));
  chequear('marcación sin vacas entoradas muestra "falta vacas entoradas"',
    /falta vacas entoradas/.test(m.doc.getElementById('tab-resumen').textContent));

  // 12. 401 en las lecturas: vuelve al login con aviso.
  const d = abrir({ caido401: true, sesion: { access_token: 'tok-1', refresh_token: 'ref-1', expires_at: Date.now() / 1000 + 3600, email: USUARIO } });
  abiertas.push(d);
  await esperar(() => visible(d, 'login') && texto(d, 'login-aviso').length > 0);
  chequear('un 401 vuelve al login con aviso de sesión vencida',
    visible(d, 'login') && /sesión venció/.test(texto(d, 'login-aviso')), texto(d, 'login-aviso'));
  chequear('un 401 borra la sesión de sessionStorage', d.win.sessionStorage.getItem('gestion_sesion') === null);

  // 13. Salir: borra la sesión y vuelve al login.
  $(a, 'salir').dispatchEvent(new a.win.MouseEvent('click', { bubbles: true, cancelable: true }));
  await esperar(() => visible(a, 'login'));
  chequear('Salir cierra la sesión (login visible y sessionStorage vacío)',
    visible(a, 'login') && a.win.sessionStorage.getItem('gestion_sesion') === null);
  chequear('Salir llama al logout de Supabase', a.llamadas.some(l => l.url.includes('/auth/v1/logout')));

  // Errores de JS en cualquier escena.
  const errores = abiertas.reduce((s, x) => s.concat(x.errores), []);
  chequear('no hubo errores de JavaScript en la página', errores.length === 0, errores.slice(0, 3).join(' | '));

  for (const x of abiertas) { try { x.win.close(); } catch (e) { /* ya cerrada */ } }
  console.log('');
  console.log((total - fallas) + ' OK, ' + fallas + ' MAL (de ' + total + ')');
  if (fallas) { console.log('Gestión (página): hay fallas.'); process.exit(1); }
  console.log('Gestión (página): todo OK.');
})().catch(e => { console.error('Error inesperado:', e); process.exit(1); });
