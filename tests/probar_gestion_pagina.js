/*
 * Gestión del ejercicio: abre gestion/index.html en jsdom con un fetch falso que imita Supabase (login, lecturas
 * paginadas de a 1000, escrituras con Prefer). Los scripts locales se meten en la página en línea, así jsdom
 * no toca la red. NUNCA se abre contra el Supabase real (regla 17 de CLAUDE.md).
 *
 * La base falsa es SCHEMA-AWARE: conoce las columnas reales de cada tabla que la página lee o escribe. Responde 400
 * (como PostgREST) si un select, order, filtro, on_conflict o cuerpo de POST/PATCH usa una columna que no existe, y 400
 * con código 23502 si una columna NOT NULL (sin default) va null o falta. Las columnas de gestion_* se verifican contra
 * los SQL de scripts/gestion/. También simula los CHECK del POST de movimientos de proyección.
 *
 * Verifica (docs/carpeta-verde/pagina.md, "Pruebas"): login y sesión en sessionStorage (nada en localStorage), error
 * de login, cabeceras apikey/Bearer, paginación con Range, select de eventos_sync con potrero, balance y celda negativa,
 * "falta" en la marcación sin vacas, POST merge-duplicates de un parámetro (on_conflict y solo lo que cambió), vaciar un
 * parámetro sin mandar null, aviso si la respuesta vuelve vacía, tramo con importe_usd, PATCH anulado=true, 401 renueva
 * el token una vez y reintenta (y vuelve al login si sigue fallando), 403 = sin permiso (no sesión vencida), inicial de
 * un ejercicio posterior (2027), sesión guardada, salir, y que no haya onclick= en el HTML.
 * PWA (bloque 20): manifest.json (campos, iconos con dimensiones reales leídas del IHDR), sw.js (CACHE = pie de la
 * página, solo la app shell, nunca Supabase ni POST, network-first, limpieza solo de cachés propias), registro de sw.js
 * en la página y CSP (csp_paginas.js) al día.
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
const proySrc = fs.readFileSync(path.join(raiz, 'gestion', 'proyeccion.js'), 'utf8');
const sqlSrc = ['gestion_tablas.sql', 'proyeccion_tablas.sql', 'tenencia_tablas.sql'].map(f =>
  fs.readFileSync(path.join(raiz, 'scripts', 'gestion', f), 'utf8').replace(/\r\n/g, '\n')).join('\n');
const SB = 'https://skkknfjpwcstefcroqjt.supabase.co';
const USUARIO = 'pedro@ejemplo.test', CLAVE = 'clave-de-prueba-1';

// ---------- Esquema real ----------
// gestion_*: copiado de gestion_tablas.sql y proyeccion_tablas.sql (y cruzado con ambos más abajo).
// eventos_sync y stock_potreros: las columnas que la app lee de la base (no las crea ese SQL).
const COLS = {
  eventos_sync: ['id', 'event_id', 'establecimiento', 'dispositivo', 'tipo', 'potrero', 'detalle', 'fecha_cliente', 'creado_en'],
  stock_potreros: ['establecimiento', 'potrero', 'clave', 'categoria', 'dueno', 'cantidad', 'especie', 'ug', 'actualizado_en', 'dispositivo'],
  gestion_parametros: ['establecimiento', 'ejercicio', 'clave', 'valor', 'actualizado_en', 'actualizado_por'],
  gestion_tramo_manual: ['id', 'establecimiento', 'ejercicio', 'fecha', 'clase', 'categoria', 'cantidad', 'kilos', 'importe_usd',
    'obs', 'anulado', 'creado_en', 'creado_por'],
  gestion_tenencia: ['id', 'establecimiento', 'nombre', 'forma', 'ha', 'ha_padron', 'padron', 'potreros', 'desde',
    'hasta', 'contraparte', 'precio', 'precio_unidad', 'obs', 'anulado', 'creado_en', 'creado_por'],
  gestion_proy_base: ['id', 'tipo', 'grupo', 'rubro', 'mes', 'fecha', 'monto_usd', 'cargado_en'],
  gestion_proy_linea: ['id', 'clase', 'fecha', 'mensual', 'categoria', 'cabezas', 'usd_cabeza', 'monto_usd', 'grupo', 'obs',
    'anulado', 'creado_en', 'creado_por'],
  gestion_proy_saldo: ['id', 'fecha', 'saldo_usd', 'anulado', 'creado_en', 'creado_por'],
};
// NOT NULL sin default: si falta o va null en un POST (o va null en un PATCH), Postgres responde 23502.
const NOT_NULL = {
  eventos_sync: [], stock_potreros: [],
  gestion_parametros: ['establecimiento', 'ejercicio', 'clave', 'valor'],
  gestion_tramo_manual: ['establecimiento', 'ejercicio', 'fecha', 'clase', 'categoria', 'cantidad'],
  gestion_tenencia: ['establecimiento', 'nombre', 'forma', 'ha', 'desde'],
  gestion_proy_base: ['tipo', 'grupo', 'rubro'],
  gestion_proy_linea: ['clase', 'fecha'],
  gestion_proy_saldo: ['fecha', 'saldo_usd'],
};
// Lee las columnas y los NOT NULL sin default de una tabla del SQL.
function columnasSql(tabla){
  const m = new RegExp('create table if not exists public\\.' + tabla + ' \\(([\\s\\S]*?)\\n\\);').exec(sqlSrc);
  if (!m) return null;
  const cols = [], nn = [];
  m[1].split('\n').forEach(linea => {
    const t = linea.trim();
    const n = /^ {2}([a-z_]+)\s/.exec(linea);
    if (!n || /^(primary|unique|foreign|check|constraint)$/.test(n[1])) return;
    cols.push(n[1]);
    if (/not null/.test(t) && !/default/.test(t)) nn.push(n[1]);
  });
  return { cols, nn };
}
const mismo = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function pgError(code, message){ return { code, message, details: null, hint: null }; }
function errorNotNull(tabla, col){
  return pgError('23502', `null value in column "${col}" of relation "${tabla}" violates not-null constraint`);
}
// Un select, order, on_conflict o filtro con una columna que no existe es 400 (42703), como PostgREST.
function revisarQuery(tabla, q){
  const cols = COLS[tabla];
  for (const c of (q.get('select') || '').split(',').filter(Boolean)) if (!cols.includes(c)) return pgError('42703', `column ${tabla}.${c} does not exist`);
  for (const p of (q.get('order') || '').split(',').filter(Boolean)) {
    const c = p.split('.')[0]; if (!cols.includes(c)) return pgError('42703', `column ${tabla}.${c} does not exist`);
  }
  for (const c of (q.get('on_conflict') || '').split(',').filter(Boolean)) if (!cols.includes(c)) return pgError('42703', `column ${tabla}.${c} does not exist`);
  for (const [k, v] of q) {
    if (['select', 'order', 'on_conflict', 'limit', 'offset'].includes(k)) continue;
    if (!cols.includes(k)) return pgError('42703', `column ${tabla}.${k} does not exist`);
    if (!/^eq\./.test(v) && v !== 'is.null') return pgError('PGRST100', 'operador no soportado por la base falsa: ' + v);
  }
  return null;
}
// Un POST o PATCH con una columna que no existe es 400 (PGRST204); un NOT NULL null o faltante es 400 (23502).
function revisarCuerpo(tabla, cuerpo, metodo){
  for (const f of (Array.isArray(cuerpo) ? cuerpo : [cuerpo])) {
    for (const k of Object.keys(f)) if (!COLS[tabla].includes(k)) return pgError('PGRST204', `Could not find the '${k}' column of '${tabla}'`);
    const nn = tabla === 'gestion_tenencia' ? NOT_NULL[tabla].concat('id', 'potreros', 'anulado', 'creado_en') : NOT_NULL[tabla];
    for (const k of Object.keys(f)) if (f[k] === null && nn.includes(k)) return errorNotNull(tabla, k);
    if (metodo === 'POST') for (const k of NOT_NULL[tabla]) if (!(k in f)) return errorNotNull(tabla, k);
    if (tabla === 'gestion_proy_linea' && metodo === 'POST' && !lineaProyValida(f)) {
      return pgError('23514', 'gestion_proy_linea viola un CHECK');
    }
  }
  return null;
}
function tenenciaValida(f){
  const numero = (n, minimo) => String(n).trim() !== '' && Number.isFinite(Number(n)) && Number(n) >= minimo;
  const fecha = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s && s >= '1900-01-01' && s <= '2100-12-31';
  return ['la_vuelta', 'maria_laura'].includes(f.establecimiento) && typeof f.nombre === 'string' && !!f.nombre.trim() &&
    ['propio', 'arrendamiento_toma', 'pastoreo_toma', 'pastoreo_da', 'arrendamiento_da'].includes(f.forma) &&
    numero(f.ha, 0) && Number(f.ha) > 0 && (f.ha_padron == null || (numero(f.ha_padron, 0) && Number(f.ha_padron) > 0)) &&
    fecha(f.desde) && (f.hasta == null || (fecha(f.hasta) && f.hasta >= f.desde)) &&
    ((f.precio == null && f.precio_unidad == null) || (f.precio != null && numero(f.precio, 0) &&
      ['usd_ha_mes', 'usd_ha_anio', 'usd_mes', 'usd_anio'].includes(f.precio_unidad)));
}

function tenencia(id, cambios){
  return {id, establecimiento: 'la_vuelta', nombre: 'Fracción inventada', forma: 'propio', ha: 100, desde: '2026-07-01',
    hasta: null, contraparte: null, precio: null, precio_unidad: null, ha_padron: null, padron: null, potreros: [],
    obs: null, anulado: false, creado_en: '2026-08-01T12:00:00Z', creado_por: null, ...cambios};
}
function lineaProyValida(f){
  const {clase, categoria, cabezas, usd_cabeza, monto_usd, grupo, mensual = false} = f;
  const importeValido = n => Number.isFinite(n) && n >= 0;
  if (typeof mensual !== 'boolean') return false;
  if (clase === 'venta') {
    return categoria != null && Number.isInteger(cabezas) && cabezas > 0 && cabezas <= 2147483647 &&
      importeValido(usd_cabeza) && monto_usd == null && grupo == null && !mensual;
  }
  if (!importeValido(monto_usd) || categoria != null || cabezas != null || usd_cabeza != null) return false;
  if (clase === 'gasto_ajuste') return ['campo', 'impuestos', 'familia'].includes(grupo) && !mensual;
  return ['otro_ingreso', 'prestamo_entra', 'salida'].includes(clase) && grupo == null;
}
function filtrar(filas, q){
  let out = filas;
  for (const [k, v] of q) if (!['select', 'order', 'on_conflict', 'limit', 'offset'].includes(k)) {
    out = out.filter(f => v === 'is.null' ? f[k] == null : String(f[k]) === v.slice(3));
  }
  return out;
}
function ordenar(filas, orden){
  if (!orden) return filas;
  const keys = orden.split(',').map(p => { const [c, d] = p.split('.'); return { c, desc: d === 'desc' }; });
  return filas.slice().sort((a, b) => {
    for (const k of keys) { const x = a[k.c], y = b[k.c]; if (x < y) return k.desc ? 1 : -1; if (x > y) return k.desc ? -1 : 1; }
    return 0;
  });
}
function proyectar(filas, sel){
  if (!sel) return filas;
  const cs = sel.split(',');
  return filas.map(f => { const o = {}; cs.forEach(c => { if (c in f) o[c] = f[c]; }); return o; });
}

// ---------- Fixtures (solo columnas reales) ----------
// Fila de eventos_sync. Orden de creado_en = orden de creación.
let secuencia = 0;
function ev(tipo, potrero, fecha, detalle, establecimiento){
  secuencia++;
  return { id: secuencia, event_id: 'ev-' + secuencia, establecimiento: establecimiento || 'la_vuelta', tipo, potrero,
    detalle: detalle || {}, fecha_cliente: fecha, creado_en: new Date(Date.UTC(2026, 9, 1) + secuencia * 1000).toISOString() };
}
// Fila de gestion_parametros.
function prm(clave, valor, ejercicio = 2026, establecimiento = 'la_vuelta'){
  return { establecimiento, ejercicio, clave, valor, actualizado_en: '2026-10-01T00:00:00Z', actualizado_por: null };
}
// Fila de gestion_tramo_manual.
function tramo(id, fila){
  return Object.assign({ id, establecimiento: 'la_vuelta', ejercicio: 2026, kilos: null, importe_usd: null, obs: null,
    anulado: false, creado_en: '2026-10-01T00:00:00Z', creado_por: null }, fila);
}
const ctxDatos = { window: {} };
vm.runInNewContext(datosSrc, ctxDatos);
const CAMPOS = ctxDatos.window.GESTION_CAMPOS;
const SEED_VAQ = Object.keys(CAMPOS.la_vuelta.seed).reduce((s, p) => s + ((CAMPOS.la_vuelta.seed[p].animales || {})['Vaquillonas 1-2 años'] || 0), 0);
// 1005 lluvias de 1 mm (cruza el corte de 1000 filas), y una venta que deja la categoría en -8.
const SEED_TER = Object.keys(CAMPOS.la_vuelta.seed).reduce((s, p) => s + ((CAMPOS.la_vuelta.seed[p].animales || {})['Terneros'] || 0), 0);
const EV_LV = (() => {
  const out = [];
  for (let i = 0; i < 1005; i++) out.push(ev('lluvia', 'La Vuelta', '15/10/2026', { id: 'll' + i, mm: 1 }));
  out.push(ev('venta', '14', '15/10/2026', { categoria: 'Vaquillonas 1-2 años', dueno: '', cantidad: SEED_VAQ + 8,
    fin: { kilosPie: 20000, importe: 40000 } }));
  return out;
})();
const EV_ML = [ev('lluvia', 'María Laura', '15/10/2026', { id: 'ml1', mm: 7 }, 'maria_laura')];
const TRAMO_LV = [tramo(7, { clase: 'entrada', categoria: 'Vacas', cantidad: 3, fecha: '2026-09-01', obs: 'prueba', importe_usd: 1500 })];
const EV_ARR = [ev('ingreso', '14', '11/09/2026', { categoria: 'Vaquillonas 1-2 años', dueno: '', cantidad: 5 }),
  ev('nacimiento', '14', '15/09/2026', { categoria: 'Terneros', dueno: '', cantidad: 7 })];
const TRAMO_VENTA = [tramo(8, { clase: 'venta', categoria: 'Vaquillonas 1-2 años', cantidad: 4, fecha: '2026-07-10' })];
const STOCK_1005 = Array.from({ length: 1005 }, (_, i) => ({ establecimiento: 'la_vuelta', potrero: 'P' + String(i).padStart(4, '0'),
  clave: 'k' + i, categoria: 'Vacas', especie: 'bovino', dueno: '', cantidad: 1, ug: 1 }));

/* Fetch falso. Opciones:
   caido401: todas las llamadas REST dan 401 (aun después de renovar: sesión vencida).
   expira401Una: la primera llamada REST da 401 (el token venció); después funciona.
   refreshFalla: la renovación del token (refresh_token) falla.
   gestion: respuesta de es_usuario_gestion (true por defecto; false = no habilitado; 'caido' = 401; 'prohibido' = 403).
   prohibido: 'todo' = todas las REST dan 403. prohibidoEscribir: los POST/PATCH dan 403.
   vacioUpsert: el POST de parámetros vuelve [] (la base no devolvió la fila). */
// Sesión guardada vigente (para entrar directo, sin login).
const sesionOk = () => ({ access_token: 'tok-1', refresh_token: 'ref-1', expires_at: Date.now() / 1000 + 3600, email: USUARIO });
// Valor de una celda de la tabla de balance (por categoría y título de columna). Números en formato uruguayo.
function celdaTabla(a, categoria, columna){
  const tabla = a.doc.querySelector('#tab-existencias table');
  if (!tabla) return null;
  const heads = [...tabla.querySelectorAll('thead th')].map(th => th.textContent.trim());
  const fila = [...tabla.querySelectorAll('tbody tr')].find(tr => tr.firstElementChild && tr.firstElementChild.textContent.trim() === categoria);
  if (!fila) return null;
  return Number(fila.children[heads.indexOf(columna)].textContent.trim().replace(/\./g, '').replace(',', '.'));
}
// Tarjeta del resumen por título (Marcación, Muertes, Señalada...).
function tarjetaDe(a, titulo){
  return [...a.doc.querySelectorAll('#tab-resumen .tarjeta')].find(t => t.querySelector('span') && t.querySelector('span').textContent.trim() === titulo) || null;
}

function abrir(o = {}){
  const llamadas = [], errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push(String((e && e.message) || e)));
  const datosUsados = o.datos || datosSrc;
  const scripts = {calculo: calculoSrc, 'datos-campos': datosUsados, proyeccion: proySrc};
  const quitar = h => h.replace(/<script src="(calculo|datos-campos|proyeccion)\.js"><\/script>/g, (m, n) =>
    '<script>' + scripts[n] + '</script>');
  const html = quitar(o.html || htmlOriginal);
  // Estado de la base falsa: los parámetros, el tramo y la proyección cambian con POST y PATCH.
  const base = {
    eventos_sync: o.eventos || EV_LV,
    stock_potreros: o.stock || [],
    gestion_parametros: (o.params || []).map(p => Object.assign({}, p)),
    gestion_tramo_manual: (o.tramo || []).map(t => Object.assign({}, t)),
    gestion_tenencia: (o.tenencia || []).map(t => ({...t})),
    gestion_proy_base: (o.proyBase || []).slice(),
    gestion_proy_linea: (o.proyLineas || []).map(f => ({...f})),
    gestion_proy_saldo: (o.proySaldos || []).slice(),
  };
  let pendiente401 = o.expira401Una ? 1 : 0;
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://x.github.io/potreros/gestion/' + (o.query || '') + (o.hash || ''), virtualConsole: vc,
    beforeParse(win){
      if (o.hoy) {
        const Fecha = win.Date;
        win.Date = class extends Fecha {
          constructor(...args){ super(...(args.length ? args : [o.hoy + 'T12:00:00'])); }
        };
      }
      win.addEventListener('error', e => errores.push('window.error: ' + e.message));
      if (o.sesion) win.sessionStorage.setItem('gestion_sesion', JSON.stringify(o.sesion));
      if (o.serviceWorker) Object.defineProperty(win.navigator, 'serviceWorker', { value: o.serviceWorker, configurable: true });
      win.fetch = async (url, opt = {}) => {
        const metodo = opt.method || 'GET', h = opt.headers || {};
        const body = opt.body !== undefined ? JSON.parse(opt.body) : undefined;
        llamadas.push({ url, metodo, headers: h, body });
        const res = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(cuerpo === undefined ? null : cuerpo)) });
        if (url.startsWith(SB + '/auth/v1/token?grant_type=password')) {
          if (body.email === USUARIO && body.password === CLAVE) return res(200, { access_token: 'tok-1', refresh_token: 'ref-1', expires_in: 3600, user: { email: USUARIO } });
          return res(400, { error: 'invalid_grant' });
        }
        if (url.startsWith(SB + '/auth/v1/token?grant_type=refresh_token')) {
          if (o.refreshFalla) return res(400, { error: 'invalid_grant' });
          return res(200, { access_token: 'tok-2', refresh_token: 'ref-2', expires_in: 3600, user: { email: USUARIO } });
        }
        if (url.startsWith(SB + '/auth/v1/logout')) return res(204, {});
        if (url.startsWith(SB + '/auth/v1/recover')) return res(o.recuperar || 200, {});
        if (url === SB + '/auth/v1/user' && metodo === 'PUT') return o.claveError ? res(o.claveError[0], { error_code: o.claveError[1] }) : res(200, { email: USUARIO });
        if (!url.startsWith(SB + '/rest/v1/')) throw new Error('red no esperada: ' + url);
        if (o.caido401) return res(401, { message: 'JWT expired' });
        if (pendiente401 > 0) { pendiente401--; return res(401, { message: 'JWT expired' }); }
        const u = new URL(url);
        const tabla = u.pathname.replace('/rest/v1/', '');
        if (tabla.startsWith('gestion_proy_') && o.proyError) return res(o.proyError, {});
        if (tabla === 'rpc/es_usuario_gestion') {
          if (o.gestion === 'caido') return res(401, { message: 'JWT expired' });
          if (o.gestion === 'prohibido' || o.prohibido === 'todo') return res(403, { message: 'permission denied' });
          return res(200, o.gestion === undefined ? true : o.gestion);
        }
        if (o.prohibido === 'todo') return res(403, pgError('42501', 'permission denied for table ' + tabla));
        if (!(tabla in base)) return res(404, {});
        if (metodo === 'GET') {
          const err = revisarQuery(tabla, u.searchParams);
          if (err) return res(400, err);
          let filas = ordenar(filtrar(base[tabla], u.searchParams), u.searchParams.get('order'));
          const rango = /^(\d+)-(\d+)$/.exec(h.Range || '');
          if (rango) filas = filas.slice(Number(rango[1]), Number(rango[2]) + 1);
          return res(200, proyectar(filas, u.searchParams.get('select')));
        }
        if (!['gestion_parametros', 'gestion_tramo_manual', 'gestion_tenencia', 'gestion_proy_linea', 'gestion_proy_saldo'].includes(tabla)) {
          return res(403, pgError('42501', 'permission denied for table ' + tabla));
        }
        if (o.prohibidoEscribir) return res(403, pgError('42501', 'permission denied for table ' + tabla));
        const err = revisarQuery(tabla, u.searchParams) || revisarCuerpo(tabla, body, metodo);
        if (err) return res(400, err);
        if (tabla === 'gestion_tenencia' && (metodo === 'POST' || metodo === 'PATCH')) {
          const afectados = metodo === 'POST' ? [] : filtrar(base[tabla], u.searchParams);
          const candidatas = metodo === 'POST' ? [tenencia('ten-' + llamadas.length, body)] : afectados.map(f => ({...f, ...body}));
          if (!candidatas.every(tenenciaValida)) return res(400, pgError('23514', 'gestion_tenencia viola un CHECK'));
          if (o.tenenciaVacia) return res(200, []);
          if (metodo === 'POST') base[tabla].push(...candidatas);
          else afectados.forEach(f => Object.assign(f, body));
          return h.Prefer === 'return=representation' ? res(metodo === 'POST' ? 201 : 200, candidatas) : res(204);
        }
        if (tabla === 'gestion_proy_linea' || tabla === 'gestion_proy_saldo') {
          if (h.Prefer !== 'return=representation') return res(204);
          if (o.proyVacio) return res(200, []);
          if (metodo === 'POST') {
            const fila = {id: 'proy-' + llamadas.length, anulado: false, creado_en: new Date(Date.now() + llamadas.length).toISOString(), ...body};
            base[tabla].push(fila);
            return res(201, [fila]);
          }
          if (metodo === 'PATCH') {
            const afectados = filtrar(base[tabla], u.searchParams);
            afectados.forEach(f => Object.assign(f, body));
            return res(200, afectados);
          }
        }
        if (metodo === 'POST' && tabla === 'gestion_parametros') {
          if (o.vacioUpsert) return res(201, []);
          const f = base[tabla].findIndex(p => p.establecimiento === body.establecimiento && p.ejercicio === body.ejercicio && p.clave === body.clave);
          const fila = Object.assign({ actualizado_en: '2026-12-01T00:00:00Z', actualizado_por: null }, body);
          if (f >= 0) base[tabla][f] = fila; else base[tabla].push(fila);
          return res(201, [fila]);
        }
        if (metodo === 'POST' && tabla === 'gestion_tramo_manual') {
          const fila = Object.assign({ id: 99, creado_en: '2026-12-01T00:00:00Z', creado_por: null, obs: null }, body);
          base[tabla].push(fila);
          return res(201, [fila]);
        }
        if (metodo === 'PATCH' && tabla === 'gestion_tramo_manual') {
          const afectados = filtrar(base[tabla], u.searchParams);
          afectados.forEach(f => Object.assign(f, body));
          return res(200, afectados.map(f => Object.assign({}, f)));
        }
        return res(404, {});
      };
    } });
  return { win: dom.window, doc: dom.window.document, llamadas, errores, html };
}
const $ = (a, id) => a.doc.getElementById(id);
const enviar = (a, form) => form.dispatchEvent(new a.win.Event('submit', { bubbles: true, cancelable: true }));
const clic = (a, el) => el.dispatchEvent(new a.win.MouseEvent('click', { bubbles: true, cancelable: true }));
const texto = (a, id) => ($(a, id) ? $(a, id).textContent : '');
function entrar(a, email, clave){
  $(a, 'login-email').value = email;
  $(a, 'login-pass').value = clave;
  enviar(a, $(a, 'form-login'));
}
const visible = (a, id) => $(a, id) && !$(a, id).hidden;
const posts = (a, tabla) => a.llamadas.filter(l => l.metodo === 'POST' && l.url.includes(tabla));
const sesionTokenDe = a => JSON.parse(a.win.sessionStorage.getItem('gestion_sesion') || 'null');

(async () => {
  const abiertas = [];

  // 0. El arnés: la base falsa rechaza lo que la base real rechazaría. Si no, las pruebas de abajo no prueban nada.
  const h0 = abrir({ sesion: sesionOk() }); abiertas.push(h0);
  const cab = { apikey: 'k', Authorization: 'Bearer tok-1', 'Content-Type': 'application/json' };
  const r400 = await h0.win.fetch(SB + '/rest/v1/gestion_tramo_manual?select=importe&establecimiento=eq.la_vuelta', { headers: cab });
  chequear('la base falsa rechaza un select con una columna que no existe (importe)', r400.status === 400 && (await r400.json()).code === '42703');
  const rNull = await h0.win.fetch(SB + '/rest/v1/gestion_parametros?on_conflict=establecimiento,ejercicio,clave',
    { method: 'POST', headers: cab, body: JSON.stringify({ establecimiento: 'la_vuelta', ejercicio: 2026, clave: 'superficie', valor: null }) });
  chequear('la base falsa rechaza valor null en gestion_parametros (23502)', rNull.status === 400 && (await rNull.json()).code === '23502');
  const rImp = await h0.win.fetch(SB + '/rest/v1/gestion_tramo_manual', { method: 'POST', headers: cab,
    body: JSON.stringify({ establecimiento: 'la_vuelta', ejercicio: 2026, clase: 'venta', categoria: 'Vacas', cantidad: 1, fecha: '2026-07-01', importe: 10 }) });
  chequear('la base falsa rechaza un POST con la columna importe (no existe: es importe_usd)', rImp.status === 400);
  const rFalta = await h0.win.fetch(SB + '/rest/v1/gestion_tramo_manual', { method: 'POST', headers: cab,
    body: JSON.stringify({ establecimiento: 'la_vuelta', ejercicio: 2026, clase: 'venta', categoria: 'Vacas', cantidad: 1 }) });
  chequear('la base falsa rechaza un POST sin fecha (NOT NULL, 23502)', rFalta.status === 400 && (await rFalta.json()).code === '23502');
  const rCheck = await h0.win.fetch(SB + '/rest/v1/gestion_proy_linea', {method: 'POST', headers: cab,
    body: JSON.stringify({clase: 'venta', fecha: '2026-12-20', categoria: 'Vacas', cabezas: 1, usd_cabeza: 0, mensual: true})});
  chequear('la base falsa rechaza una venta mensual (CHECK, 23514)', rCheck.status === 400 && (await rCheck.json()).code === '23514');

  // 0b. El esquema de la prueba es el del SQL (gestion_tablas.sql) y las fixtures usan solo columnas reales.
  for (const t of Object.keys(COLS).filter(t => t.startsWith('gestion_'))) {
    const sql = columnasSql(t);
    chequear(`el esquema de ${t} de la prueba coincide con scripts/gestion/gestion_tablas.sql`,
      !!sql && mismo(sql.cols, COLS[t]) && mismo(sql.nn, NOT_NULL[t]), sql ? JSON.stringify(sql) : 'no se encontró la tabla en el SQL');
  }
  const sobrantes = [[EV_LV[0], 'eventos_sync'], [EV_ML[0], 'eventos_sync'], [EV_ARR[0], 'eventos_sync'], [STOCK_1005[0], 'stock_potreros'],
    [TRAMO_LV[0], 'gestion_tramo_manual'], [TRAMO_VENTA[0], 'gestion_tramo_manual'], [prm('x', 1), 'gestion_parametros']]
    .reduce((s, [f, t]) => s.concat(Object.keys(f).filter(k => !COLS[t].includes(k)).map(k => t + '.' + k)), []);
  chequear('las fixtures del test solo tienen columnas que existen', sobrantes.length === 0, sobrantes.join(', '));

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
  const sesion = sesionTokenDe(a);
  chequear('la sesión queda en sessionStorage', !!(sesion && sesion.access_token === 'tok-1'));
  chequear('nada en localStorage', a.win.localStorage.length === 0);
  chequear('el mail del usuario aparece arriba', texto(a, 'usuario') === USUARIO);
  chequear('al entrar se consulta es_usuario_gestion con el Bearer del usuario (POST rpc)',
    a.llamadas.some(l => l.url === SB + '/rest/v1/rpc/es_usuario_gestion' && l.metodo === 'POST' && l.headers.Authorization === 'Bearer tok-1'));
  chequear('las lecturas del arranque no dan error (el select del tramo es válido)', /Datos al/.test(texto(a, 'estado')), texto(a, 'estado'));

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
  chequear('La Vuelta no muestra tablas de dotación por dueño', !a.doc.querySelector('#dotacion-mes, #dotacion-anual'));

  // 7. Escritura de un parámetro: POST con merge-duplicates y on_conflict, fila de vuelta, y solo lo que cambió.
  $(a, 'p-superficie').value = '500';
  enviar(a, $(a, 'form-params'));
  await esperar(() => posts(a, 'gestion_parametros').length > 0);
  const post = posts(a, 'gestion_parametros')[0];
  chequear('guardar un parámetro hace POST con merge-duplicates y return=representation',
    !!post && /merge-duplicates/.test(post.headers.Prefer) && /return=representation/.test(post.headers.Prefer), post && post.headers.Prefer);
  chequear('el upsert va a on_conflict=establecimiento,ejercicio,clave',
    !!post && post.url === SB + '/rest/v1/gestion_parametros?on_conflict=establecimiento,ejercicio,clave', post && post.url);
  chequear('el POST lleva clave superficie y valor 500, con el establecimiento y el ejercicio',
    !!post && post.body.clave === 'superficie' && post.body.valor === 500 && post.body.establecimiento === 'la_vuelta' && post.body.ejercicio === 2026,
    post && JSON.stringify(post.body));
  chequear('guardar solo superficie escribe una fila (no factor_lana, pesos ni vacío)', posts(a, 'gestion_parametros').length === 1,
    String(posts(a, 'gestion_parametros').length));
  await esperar(() => /Parámetros guardados/.test(texto(a, 'aviso')));
  chequear('con la fila de vuelta avisa que se guardó', /Parámetros guardados/.test(texto(a, 'aviso')), texto(a, 'aviso'));

  // 7b. Sin cambios no escribe nada (el factor de la lana muestra su default y no es un cambio).
  const nc = abrir({ sesion: sesionOk() }); abiertas.push(nc);
  await esperar(() => visible(nc, 'app') && /Datos al/.test(texto(nc, 'estado')));
  enviar(nc, $(nc, 'form-params'));
  await esperar(() => /No cambió ningún parámetro/.test(texto(nc, 'aviso')));
  chequear('sin ningún cambio no se escribe ninguna fila (ni factor_lana por su default)', posts(nc, 'gestion_parametros').length === 0,
    JSON.stringify(posts(nc, 'gestion_parametros').map(p => p.body)));

  // 7c. Vaciar un número: se escribe {"vacio": true} (nunca null) y al volver se lee como "no cargado".
  const vac = abrir({ params: [prm('superficie', 500)], sesion: sesionOk() }); abiertas.push(vac);
  await esperar(() => visible(vac, 'app') && $(vac, 'p-superficie') && $(vac, 'p-superficie').value === '500');
  chequear('la superficie guardada (500) se muestra en el formulario', $(vac, 'p-superficie').value === '500', $(vac, 'p-superficie').value);
  $(vac, 'p-superficie').value = '';
  enviar(vac, $(vac, 'form-params'));
  await esperar(() => posts(vac, 'gestion_parametros').length > 0);
  await esperar(() => /Parámetros guardados/.test(texto(vac, 'aviso')));
  const pv = posts(vac, 'gestion_parametros')[0];
  chequear('vaciar la superficie escribe {"vacio": true}, no null',
    !!pv && pv.body.clave === 'superficie' && JSON.stringify(pv.body.valor) === '{"vacio":true}', pv && JSON.stringify(pv.body));
  chequear('al volver a leer, la superficie vaciada es "no cargado" (campo vacío)', $(vac, 'p-superficie').value === '',
    $(vac, 'p-superficie').value);

  // 7d. Pesos: vaciar un peso escribe {} (no null) y al volver se lee como "no cargado".
  const pes = abrir({ params: [prm('pesos', { Vacas: { ini: 200, fin: 210 } })], sesion: sesionOk() }); abiertas.push(pes);
  await esperar(() => visible(pes, 'app') && pes.doc.querySelector('.p-peso[data-cat="Vacas"][data-momento="ini"]'));
  chequear('el peso guardado (200) se muestra', pes.doc.querySelector('.p-peso[data-cat="Vacas"][data-momento="ini"]').value === '200');
  pes.doc.querySelector('.p-peso[data-cat="Vacas"][data-momento="ini"]').value = '';
  enviar(pes, $(pes, 'form-params'));
  await esperar(() => posts(pes, 'gestion_parametros').length > 0);
  await esperar(() => /Parámetros guardados/.test(texto(pes, 'aviso')));
  const pp = posts(pes, 'gestion_parametros');
  chequear('vaciar un peso escribe pesos = {} (no null), y solo esa fila',
    pp.length === 1 && pp[0].body.clave === 'pesos' && JSON.stringify(pp[0].body.valor) === '{}', JSON.stringify(pp.map(p => p.body)));
  chequear('al volver a leer, los pesos vaciados son "no cargado"',
    pes.doc.querySelector('.p-peso[data-cat="Vacas"][data-momento="ini"]').value === '');

  // 8. Respuesta vacía: avisa que NO se guardó.
  const b = abrir({ vacioUpsert: true, sesion: sesionOk() });
  abiertas.push(b);
  await esperar(() => visible(b, 'app') && b.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  $(b, 'p-superficie').value = '321';
  enviar(b, $(b, 'form-params'));
  await esperar(() => /NO se guardó/.test(texto(b, 'aviso')));
  chequear('si la respuesta vuelve vacía avisa que NO se guardó', /NO se guardó/.test(texto(b, 'aviso')), texto(b, 'aviso'));

  // 8b. Sin permiso de escritura (403): avisa "sin permiso", no vuelve al login.
  const pw = abrir({ prohibidoEscribir: true, sesion: sesionOk() }); abiertas.push(pw);
  await esperar(() => visible(pw, 'app') && pw.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  $(pw, 'p-superficie').value = '400';
  enviar(pw, $(pw, 'form-params'));
  await esperar(() => /permiso/.test(texto(pw, 'aviso')));
  chequear('un 403 al guardar dice "no tenés permiso" y no cierra la sesión',
    /No tenés permiso/.test(texto(pw, 'aviso')) && visible(pw, 'app') && !visible(pw, 'login'), texto(pw, 'aviso'));

  // 9. Sesión guardada: entra directo, sin login.
  chequear('con sesión guardada en sessionStorage entra directo a la app', visible(b, 'app') && !visible(b, 'login'));

  // 10. Tramo: el renglón muestra importe_usd; anular hace PATCH con anulado=true.
  const c = abrir({ tramo: TRAMO_LV, sesion: sesionOk() });
  abiertas.push(c);
  await esperar(() => c.doc.querySelector('[data-anular="7"]'));
  chequear('el tramo muestra el importe en US$ (importe_usd = 1500)', /1\.500,00/.test(c.doc.getElementById('tab-datos').textContent));
  clic(c, c.doc.querySelector('[data-anular="7"]'));
  await esperar(() => c.llamadas.some(l => l.metodo === 'PATCH'));
  const patch = c.llamadas.find(l => l.metodo === 'PATCH');
  chequear('anular un renglón del tramo hace PATCH con anulado=true',
    !!patch && patch.url.includes('gestion_tramo_manual') && patch.url.includes('id=eq.7') && patch.body.anulado === true, patch && patch.url);
  await esperar(() => /Renglón anulado/.test(texto(c, 'aviso')));
  chequear('con la fila de vuelta avisa que se anuló', /Renglón anulado/.test(texto(c, 'aviso')), texto(c, 'aviso'));

  // 10b. Agregar un renglón: el POST usa importe_usd (la columna real), no importe.
  const ag = abrir({ sesion: sesionOk() }); abiertas.push(ag);
  await esperar(() => visible(ag, 'app') && /Datos al/.test(texto(ag, 'estado')));
  $(ag, 't-cant').value = '2';
  $(ag, 't-usd').value = '250';
  enviar(ag, $(ag, 'form-tramo'));
  await esperar(() => posts(ag, 'gestion_tramo_manual').length > 0);
  await esperar(() => /Renglón agregado/.test(texto(ag, 'aviso')));
  const pt = posts(ag, 'gestion_tramo_manual')[0];
  chequear('agregar un renglón escribe importe_usd (250) y no existe la columna importe',
    !!pt && pt.body.importe_usd === 250 && !('importe' in pt.body) && pt.body.ejercicio === 2026 && pt.body.establecimiento === 'la_vuelta',
    pt && JSON.stringify(pt.body));
  chequear('agregar un renglón lo deja como fila de vuelta (sin aviso de error)', /Renglón agregado/.test(texto(ag, 'aviso')), texto(ag, 'aviso'));

  // 11. Marcación sin vacas (María Laura): dice "falta", no un 0.
  const m = abrir({ eventos: EV_ML, sesion: sesionOk() });
  abiertas.push(m);
  await esperar(() => visible(m, 'app') && m.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  await esperar(() => /Datos al/.test(texto(m, 'estado')));
  clic(m, m.doc.querySelector('.campo-btn[data-campo="maria_laura"]'));
  await esperar(() => /falta vacas entoradas/.test(m.doc.getElementById('tab-resumen').textContent));
  chequear('marcación sin vacas entoradas muestra "falta vacas entoradas"',
    /falta vacas entoradas/.test(m.doc.getElementById('tab-resumen').textContent));

  // 11b. Lana: esquilas del ejercicio sin kg muestran "falta kg de lana" (no 0); con kg parcial, total y nota.
  const lanaSin = abrir({ eventos: [ev('esquila', '14', '15/11/2026', { id: 'e1', lana: [] }),
    ev('esquila', '14', '20/11/2026', { id: 'e2', lana: [{ tipo: 'vellon', bultos: 2, kg: null }] })], sesion: sesionOk() });
  abiertas.push(lanaSin);
  await esperar(() => visible(lanaSin, 'app') && lanaSin.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  await esperar(() => /Datos al/.test(texto(lanaSin, 'estado')));
  const tlSin = tarjetaDe(lanaSin, 'Lana');
  chequear('lana: esquilas sin kg muestran "falta kg de lana" (no 0)', !!tlSin && /falta kg de lana/.test(tlSin.textContent), tlSin && tlSin.textContent);
  const lanaParcial = abrir({ eventos: [ev('esquila', '14', '15/11/2026', { id: 'e3', lana: [{ tipo: 'vellon', bultos: 4, kg: 100 }] }),
    ev('esquila', '14', '20/11/2026', { id: 'e4', lana: [] }),
    ev('correccion', '14', '21/11/2026', { accion: 'eliminar', tipoOriginal: 'ajuste_manual', fechaOriginal: '20/11/2026',
      categoria: 'Terneros', cantidad: 35, dueno: '', reversar: { tipo: 'restar', potrero: '14', categoria: 'Terneros', dueno: '', cantidad: 35 } })],
    sesion: sesionOk() });
  abiertas.push(lanaParcial);
  await esperar(() => visible(lanaParcial, 'app') && lanaParcial.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  await esperar(() => /Datos al/.test(texto(lanaParcial, 'estado')));
  const tlPar = tarjetaDe(lanaParcial, 'Lana');
  chequear('lana parcial: muestra el total (100) y la nota de la esquila sin kg',
    !!tlPar && /100/.test(tlPar.textContent) && /1 esquila\(s\) sin kg de lana/.test(tlPar.textContent), tlPar && tlPar.textContent);
  // Pendientes: la corrección de un ajuste que no está en el registro se rotula en español.
  chequear('pendientes: rotula correccion_sin_original', /Corrección de un ajuste que no está en el registro/.test(lanaParcial.doc.getElementById('tab-pendientes').textContent),
    lanaParcial.doc.getElementById('tab-pendientes').textContent.slice(0, 200));

  // 12. 401 en las lecturas, con el refresh también vencido: vuelve al login con aviso.
  const d = abrir({ caido401: true, sesion: sesionOk() });
  abiertas.push(d);
  await esperar(() => visible(d, 'login') && texto(d, 'login-aviso').length > 0);
  chequear('un 401 que sigue después de renovar vuelve al login con aviso de sesión vencida',
    visible(d, 'login') && /sesión venció/.test(texto(d, 'login-aviso')), texto(d, 'login-aviso'));
  chequear('un 401 borra la sesión de sessionStorage', d.win.sessionStorage.getItem('gestion_sesion') === null);

  // 12b. 401 una vez: renueva el token UNA vez con el refresh_token, reintenta y entra.
  const rf = abrir({ expira401Una: true, sesion: sesionOk() }); abiertas.push(rf);
  await esperar(() => visible(rf, 'app') && rf.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  const renovaciones = rf.llamadas.filter(l => l.url.startsWith(SB + '/auth/v1/token?grant_type=refresh_token'));
  chequear('un 401 renueva el token una sola vez, con el refresh_token guardado',
    renovaciones.length === 1 && renovaciones[0].body.refresh_token === 'ref-1', JSON.stringify(renovaciones.map(r => r.body)));
  const rpcs = rf.llamadas.filter(l => l.url === SB + '/rest/v1/rpc/es_usuario_gestion');
  chequear('el 401 reintenta la misma llamada una vez, con el token nuevo',
    rpcs.length === 2 && rpcs[0].headers.Authorization === 'Bearer tok-1' && rpcs[1].headers.Authorization === 'Bearer tok-2', JSON.stringify(rpcs.map(r => r.headers.Authorization)));
  chequear('tras renovar, la app entra y guarda el token nuevo en sessionStorage',
    visible(rf, 'app') && sesionTokenDe(rf).access_token === 'tok-2');

  // 12c. 401 y la renovación falla: vuelve al login (sin reintentar).
  const rfa = abrir({ gestion: 'caido', refreshFalla: true, sesion: sesionOk() }); abiertas.push(rfa);
  await esperar(() => visible(rfa, 'login') && texto(rfa, 'login-aviso').length > 0);
  chequear('si la renovación falla, un 401 vuelve al login con aviso de sesión vencida',
    visible(rfa, 'login') && /sesión venció/.test(texto(rfa, 'login-aviso')), texto(rfa, 'login-aviso'));
  chequear('si la renovación falla no se reintenta la llamada',
    rfa.llamadas.filter(l => l.url === SB + '/rest/v1/rpc/es_usuario_gestion').length === 1);

  // 13. Salir: borra la sesión y vuelve al login.
  clic(a, $(a, 'salir'));
  await esperar(() => visible(a, 'login'));
  chequear('Salir cierra la sesión (login visible y sessionStorage vacío)',
    visible(a, 'login') && a.win.sessionStorage.getItem('gestion_sesion') === null);
  chequear('Salir esconde la barra de arriba y borra el email', !visible(a, 'barra') && texto(a, 'usuario') === '');
  // jsdom da display:none a todo lo que tiene hidden, aunque el CSS diga otra cosa: la regla se revisa en el archivo.
  chequear('el CSS esconde #barra con hidden (.fila le pone display:flex)', /^#barra\[hidden\]\{display:none\}/m.test(htmlOriginal));
  chequear('Salir llama al logout de Supabase', a.llamadas.some(l => l.url.includes('/auth/v1/logout')));

  // 14. Permiso: no habilitado no carga nada; lecturas vacías no cuentan como "no habilitado"; 401 en el permiso = login.
  const nh = abrir({ gestion: false, sesion: sesionOk() });
  abiertas.push(nh);
  await esperar(() => visible(nh, 'login') && texto(nh, 'login-aviso').length > 0);
  chequear('no habilitado: vuelve al login con el aviso de no habilitado',
    visible(nh, 'login') && !visible(nh, 'app') && /no está habilitado para la gestión/.test(texto(nh, 'login-aviso')), texto(nh, 'login-aviso'));
  chequear('no habilitado: el aviso va marcado como error', nh.doc.getElementById('login-aviso').classList.contains('mal'));
  chequear('no habilitado: no lee eventos, stock ni parámetros',
    !nh.llamadas.some(l => /\/rest\/v1\/(eventos_sync|stock_potreros|gestion_parametros|gestion_tramo_manual)/.test(l.url)));
  chequear('no habilitado: borra la sesión de sessionStorage', nh.win.sessionStorage.getItem('gestion_sesion') === null);

  // 14b. 403 en el permiso = sin permiso (no sesión vencida): avisa, no renueva el token y no borra la sesión.
  const pr = abrir({ gestion: 'prohibido', sesion: sesionOk() }); abiertas.push(pr);
  await esperar(() => visible(pr, 'login') && texto(pr, 'login-aviso').length > 0);
  chequear('403 al consultar el permiso dice "no tenés permiso" (no "sesión venció")',
    visible(pr, 'login') && /permiso para la gestión \(403\)/.test(texto(pr, 'login-aviso')) && !/sesión venció/.test(texto(pr, 'login-aviso')), texto(pr, 'login-aviso'));
  chequear('403 no pide renovar el token', !pr.llamadas.some(l => l.url.includes('grant_type=refresh_token')));

  const vacio = abrir({ eventos: [], stock: [], sesion: sesionOk() });
  abiertas.push(vacio);
  await esperar(() => visible(vacio, 'app') && /Datos al/.test(texto(vacio, 'estado')));
  chequear('lecturas vacías no cuentan como "no habilitado": la app se ve igual',
    visible(vacio, 'app') && !visible(vacio, 'login') && vacio.win.sessionStorage.getItem('gestion_sesion') !== null);

  const r401 = abrir({ gestion: 'caido', sesion: sesionOk() });
  abiertas.push(r401);
  await esperar(() => visible(r401, 'login') && texto(r401, 'login-aviso').length > 0);
  chequear('401 al consultar el permiso (y renovar no alcanza) vuelve al login con aviso de sesión vencida',
    visible(r401, 'login') && /sesión venció/.test(texto(r401, 'login-aviso')), texto(r401, 'login-aviso'));

  // 15. Paginación de stock_potreros: 2 páginas, orden potrero,clave y la columna clave en el select.
  const sk = abrir({ stock: STOCK_1005, sesion: sesionOk() });
  abiertas.push(sk);
  await esperar(() => sk.llamadas.filter(l => l.url.includes('/rest/v1/stock_potreros')).length >= 2);
  const sl = sk.llamadas.filter(l => l.url.includes('/rest/v1/stock_potreros'));
  chequear('stock_potreros se pide en 2 páginas (0-999 y 1000-1999)',
    sl.length === 2 && sl[0].headers.Range === '0-999' && sl[1].headers.Range === '1000-1999', JSON.stringify(sl.map(l => l.headers.Range)));
  chequear('stock_potreros se ordena por potrero.asc,clave.asc (clave única de la foto)',
    sl.length > 0 && sl.every(l => l.url.includes('order=potrero.asc,clave.asc')), sl[0] && sl[0].url);
  chequear('stock_potreros lee la columna clave', sl.length > 0 && sl.every(l => /select=[^&]*\bclave\b/.test(l.url)));

  // 16. Arranque: seed + ingreso del 11/09 (carga) + nacimiento del 15/09 + venta de tramo en julio (La Vuelta).
  const q = abrir({ eventos: EV_ARR, tramo: TRAMO_VENTA, sesion: sesionOk() });
  abiertas.push(q);
  await esperar(() => q.doc.querySelectorAll('#tab-existencias table tbody tr').length > 0);
  chequear('inicial de vaquillonas = seed + ingreso del 11/09 + venta de tramo (4)',
    celdaTabla(q, 'Vaquillonas 1-2 años', 'Inicial') === SEED_VAQ + 5 + 4, String(celdaTabla(q, 'Vaquillonas 1-2 años', 'Inicial')) + ' vs ' + (SEED_VAQ + 9));
  chequear('la columna carga de 2026-27 queda en 0 (la carga ya está en el inicial)',
    celdaTabla(q, 'Vaquillonas 1-2 años', 'Carga') === 0, String(celdaTabla(q, 'Vaquillonas 1-2 años', 'Carga')));
  chequear('nacimientos: el del 15/09 (7 terneros)', celdaTabla(q, 'Terneros', 'Nacim.') === 7, String(celdaTabla(q, 'Terneros', 'Nacim.')));
  chequear('la venta del tramo se descuenta una sola vez: final = seed + ingreso',
    celdaTabla(q, 'Vaquillonas 1-2 años', 'Final') === SEED_VAQ + 5, String(celdaTabla(q, 'Vaquillonas 1-2 años', 'Final')));
  chequear('el balance cierra con el arranque y el tramo', /El balance cierra/.test(texto(q, 'tab-existencias')), texto(q, 'tab-existencias').slice(0, 160));

  // 16b. Ejercicio 2027 (no es el arranque): la inicial es la existencia del 30/6/2027 de los hechos, sin el tramo de
  // 2026 (que es del arranque) y sin cortar en el 30/9/2026. Sin el corte de carga, la inicial incluye el ingreso y el
  // nacimiento de 2026 (que ocurrieron antes del 30/6/2027).
  const q27 = abrir({ eventos: EV_ARR, tramo: TRAMO_VENTA, sesion: sesionOk() });
  abiertas.push(q27);
  await esperar(() => q27.doc.querySelectorAll('#tab-existencias table tbody tr').length > 0);
  const sel = q27.doc.getElementById('ejercicio');
  const op27 = q27.doc.createElement('option'); op27.value = '2027'; op27.textContent = '2027-28';
  sel.appendChild(op27); sel.value = '2027';
  sel.dispatchEvent(new q27.win.Event('change', { bubbles: true }));
  await esperar(() => celdaTabla(q27, 'Vaquillonas 1-2 años', 'Inicial') === SEED_VAQ + 5);
  chequear('ejercicio 2027: la inicial de vaquillonas es la existencia del 30/6/2027 (seed + ingreso = ' + (SEED_VAQ + 5) + ')',
    celdaTabla(q27, 'Vaquillonas 1-2 años', 'Inicial') === SEED_VAQ + 5, String(celdaTabla(q27, 'Vaquillonas 1-2 años', 'Inicial')));
  chequear('ejercicio 2027: el nacimiento de 2026 (7 terneros) está en la inicial (seed de terneros + 7)',
    celdaTabla(q27, 'Terneros', 'Inicial') === SEED_TER + 7, String(celdaTabla(q27, 'Terneros', 'Inicial')) + ' vs ' + (SEED_TER + 7));
  chequear('ejercicio 2027 pide el tramo de su propio ejercicio (ejercicio=eq.2027)',
    q27.llamadas.some(l => l.url.includes('gestion_tramo_manual') && l.url.includes('ejercicio=eq.2027')));

  // 17. Marcación: sin vacas entoradas cargadas no usa las preñadas de la app (224 en La Vuelta); solo es pista.
  const sinVacas = abrir({ sesion: sesionOk() });
  abiertas.push(sinVacas);
  await esperar(() => tarjetaDe(sinVacas, 'Marcación'));
  const tm = tarjetaDe(sinVacas, 'Marcación').textContent;
  chequear('sin vacas entoradas la marcación dice "falta vacas entoradas"', /falta vacas entoradas/.test(tm), tm);
  chequear('la pista muestra las vacas preñadas de la app, sin usarlas como entoradas',
    /en la app figuran 224 vacas preñadas de la temporada/.test(tm) && !/sobre 224/.test(tm), tm);
  const conVacas = abrir({ params: [prm('vacas_entoradas', 300)], sesion: sesionOk() });
  abiertas.push(conVacas);
  await esperar(() => tarjetaDe(conVacas, 'Marcación'));
  const tm2 = tarjetaDe(conVacas, 'Marcación').textContent;
  chequear('con vacas entoradas cargadas (300) la marcación es un %, sin falta',
    /%/.test(tm2) && !/falta/.test(tm2) && /sobre 300 vacas entoradas/.test(tm2), tm2);

  // 18. Señalada: si las ovejas vienen de la app (no del parámetro), la tarjeta lo dice.
  const datosOvejas = datosSrc.replace('"ovejasEncarneradasTemporada": 0', '"ovejasEncarneradasTemporada": 180');
  const sen = abrir({ datos: datosOvejas, eventos: [ev('senalada', '14', '10/10/2026', { id: 's1', machos: 3, hembras: 4 })], sesion: sesionOk() });
  abiertas.push(sen);
  await esperar(() => tarjetaDe(sen, 'Señalada'));
  const ts = tarjetaDe(sen, 'Señalada').textContent;
  chequear('señalada con ovejas de la app: se marca "(dato de la app)" sobre 180 ovejas',
    /sobre 180 ovejas encarneradas \(dato de la app\)/.test(ts) && /3,9/.test(ts), ts);

  // 19. Mortandad (formulas.md §5): muerte propia de 10 sobre la existencia propia promedio, no la inicial.
  const mo = abrir({ eventos: [ev('muerte', '14', '15/10/2026', { categoria: 'Vaquillonas 1-2 años', dueno: '', cantidad: 10 })], sesion: sesionOk() });
  abiertas.push(mo);
  await esperar(() => tarjetaDe(mo, 'Muertes'));
  const tmu = tarjetaDe(mo, 'Muertes').textContent;
  const cerrado = new Date() >= new Date('2026-09-30T00:00:00Z');   // con algún mes de fin de mes cerrado hay promedio
  const mm = /mortandad ([\d.,]+) % \(sobre la existencia promedio ([\d.]+)\)/.exec(tmu);
  if (cerrado) {
    const prom = mm ? Number(mm[2].replace(/\./g, '')) : 0;
    chequear('mortandad = 10 muertes ÷ existencia promedio (con meses cerrados)',
      !!mm && prom > 0 && Math.abs(Number(mm[1].replace(',', '.')) - 10 / prom * 100) < 0.06, tmu);
  } else {
    chequear('mortandad sin meses cerrados muestra "falta existencia promedio"', /falta existencia promedio/.test(tmu), tmu);
  }

  // 20. PWA: manifest, iconos, sw.js (app shell solamente) y registro. Sin red: todo local y con fetch falso.
  const dirG = path.join(raiz, 'gestion');
  const man = JSON.parse(fs.readFileSync(path.join(dirG, 'manifest.json'), 'utf8'));
  chequear('manifest: nombre, nombre corto, descripción, display standalone y colores de la app',
    man.name === 'Gestión del ejercicio' && man.short_name === 'Gestión' && /La Vuelta y María Laura/.test(man.description || '')
    && man.display === 'standalone' && man.background_color === '#f3ecd9' && man.theme_color === '#2b3a24');
  chequear('manifest: start_url y scope dentro de /potreros/gestion/',
    man.start_url === '/potreros/gestion/' && man.scope === '/potreros/gestion/' && man.start_url.startsWith(man.scope));
  const TAMANOS = [48, 72, 96, 144, 192, 512];
  chequear('manifest: iconos de 48, 72, 96, 144, 192 y 512, y el 512 es "any maskable"',
    TAMANOS.every(t => (man.icons || []).some(i => i.sizes === t + 'x' + t && i.type === 'image/png'))
    && (man.icons || []).some(i => i.sizes === '512x512' && /maskable/.test(i.purpose || '') && /any/.test(i.purpose || '')));
  for (const i of man.icons || []) {
    const ruta = path.join(dirG, i.src);
    let dims = null, esPng = false;
    if (fs.existsSync(ruta)) {
      const b = fs.readFileSync(ruta);
      esPng = b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      dims = esPng ? b.readUInt32BE(16) + 'x' + b.readUInt32BE(20) : null;   // IHDR: ancho y alto
    }
    chequear('icono ' + i.src + ' existe, es PNG y mide ' + i.sizes, esPng && dims === i.sizes, dims + ' vs ' + i.sizes);
  }

  // sw.js: se evalúa en una vm con self, caches y fetch falsos. No hay red ni service worker real.
  const swSrc = fs.readFileSync(path.join(dirG, 'sw.js'), 'utf8');
  const ORIGEN = 'https://ejemplo.github.io', ALC = ORIGEN + '/potreros/gestion/';
  const cacheVersion = (/const CACHE = '([^']+)'/.exec(swSrc) || [])[1];
  const pieVersion = (/var VERSION_PAGINA = '([^']+)'/.exec(htmlOriginal) || [])[1];
  chequear('sw.js CACHE (' + cacheVersion + ') = gestion-' + pieVersion + ' de la página',
    !!cacheVersion && !!pieVersion && cacheVersion === 'gestion-' + pieVersion, cacheVersion + ' vs ' + pieVersion);
  chequear('la misma versión se ve al lado del título',
    new RegExp('<h1>Gestión del ejercicio <span id="version">' + pieVersion + '</span></h1>').test(htmlOriginal));

  const almacen = {};
  let redFalla = false, pedidosRed = [];
  const cachesFake = {
    open: async n => { almacen[n] = almacen[n] || new Map(); const m = almacen[n];
      return { put: async (k, v) => { m.set(k, v); }, add: async k => { m.set(k, new Response('shell', { status: 200 })); } }; },
    match: async k => { for (const m of Object.values(almacen)) if (m.has(k)) return m.get(k); return undefined; },
    keys: async () => Object.keys(almacen),
    delete: async n => { delete almacen[n]; return true; },
  };
  const fetchFake = async req => { pedidosRed.push(req.url); if (redFalla) throw new TypeError('sin red');
    return new Response('nuevo', { status: 200 }); };
  function cargarSw(){
    const escuchas = {}, promesas = [];
    const S = { location: new URL(ALC + 'sw.js'), registration: { scope: ALC }, clients: { claim() {} }, skipWaiting() {},
      addEventListener(t, f){ escuchas[t] = f; } };
    vm.runInNewContext(swSrc, { self: S, caches: cachesFake, fetch: fetchFake, Response, URL, Promise, console });
    return { escuchas, promesas };
  }
  // Un evento fetch falso: dice si el worker respondió (respondWith) y con qué promesa.
  async function pedir(sw, url, metodo = 'GET'){
    let rs = null;
    sw.escuchas.fetch({ request: { url, method: metodo, mode: 'navigate' }, respondWith(p){ rs = p; } });
    return { respondido: rs !== null, resp: rs ? await rs : null };
  }
  const sw = cargarSw();
  chequear('sw: Supabase (GET) no se intercepta ni se cachea',
    !(await pedir(sw, 'https://skkknfjpwcstefcroqjt.supabase.co/rest/v1/eventos_sync?select=id')).respondido);
  chequear('sw: Supabase (POST) no se intercepta',
    !(await pedir(sw, 'https://skkknfjpwcstefcroqjt.supabase.co/rest/v1/gestion_parametros', 'POST')).respondido);
  chequear('sw: un POST de la misma página no se intercepta',
    !(await pedir(sw, ALC + 'index.html', 'POST')).respondido);
  chequear('sw: un GET de otro origen no se intercepta',
    !(await pedir(sw, 'https://cdn.ejemplo.test/x.js')).respondido);
  chequear('sw: una página de otra carpeta (fuera del alcance) no se intercepta',
    !(await pedir(sw, ORIGEN + '/potreros/la-vuelta-pc/index.html')).respondido);
  chequear('sw: un archivo del alcance que no es app shell (datos) no se intercepta',
    !(await pedir(sw, ALC + 'eventos.json')).respondido);
  chequear('sw: index.html (GET de la página) sí responde con network-first',
    (await pedir(sw, ALC + 'index.html')).respondido);
  chequear('sw: la raíz del alcance y ?query también son la app shell',
    (await pedir(sw, ALC)).respondido && (await pedir(sw, ALC + '?campo=la_vuelta')).respondido);
  chequear('sw: calculo.js, datos-campos.js y proyeccion.js responden', (await pedir(sw, ALC + 'calculo.js')).respondido
    && (await pedir(sw, ALC + 'datos-campos.js')).respondido && (await pedir(sw, ALC + 'proyeccion.js')).respondido);

  // Install: guarda la app shell (y no toca la red de Supabase). Activate: borra solo cachés de esta app.
  const insta = cargarSw();
  let esperoInstall = null;
  insta.escuchas.install({ waitUntil(p){ esperoInstall = p; } });
  await esperoInstall;
  chequear('sw install: guarda index.html del alcance en ' + cacheVersion,
    !!almacen[cacheVersion] && almacen[cacheVersion].has(ALC + 'index.html') && almacen[cacheVersion].has(ALC + 'icon-192x192.png')
    && almacen[cacheVersion].has(ALC + 'proyeccion.js'));
  almacen['gestion-v0.9'] = new Map(); almacen['la-vuelta-pc-v4.18'] = new Map();
  let esperoAct = null;
  insta.escuchas.activate({ waitUntil(p){ esperoAct = p; } });
  await esperoAct;
  chequear('sw activate: borra cachés viejas de ESTA app y deja las de las otras apps del origen',
    !almacen['gestion-v0.9'] && !!almacen['la-vuelta-pc-v4.18'] && !!almacen[cacheVersion]);

  // Network-first: con red, la respuesta nueva; sin red, la copia guardada (no un 503 si hay copia).
  redFalla = false;
  const conRed = await pedir(sw, ALC + 'index.html');
  chequear('sw network-first: con red responde lo nuevo', conRed.resp && (await conRed.resp.text()) === 'nuevo');
  redFalla = true;
  const sinRed = await pedir(sw, ALC + 'index.html');
  chequear('sw network-first: sin red responde la copia guardada (no 503)', sinRed.resp && sinRed.resp.status === 200
    && (await sinRed.resp.text()) === 'nuevo' && sinRed.resp.status !== 503);
  redFalla = false;

  // La página registra sw.js (con navigator.serviceWorker falso, al cargar).
  const registros = [];
  const swFalso = { register(u){ registros.push(u); return Promise.resolve({}); }, addEventListener(){} };
  const reg = abrir({ sesion: sesionOk(), serviceWorker: swFalso });
  abiertas.push(reg);
  await esperar(() => registros.length > 0 && !reg.doc.getElementById('barra').hidden);   // espera a que termine de arrancar
  chequear('la página registra sw.js al cargar (si el navegador tiene service worker)', registros.length === 1 && registros[0] === 'sw.js',
    JSON.stringify(registros));
  const sinSw = abrir({ sesion: sesionOk() });   // navegador sin service worker: no debe fallar
  abiertas.push(sinSw);
  await esperar(() => !sinSw.doc.getElementById('barra').hidden);
  chequear('sin service worker la página carga y muestra la versión',
    sinSw.doc.getElementById('version').textContent === pieVersion, String(sinSw.doc.getElementById('version').textContent));

  // Manifest y worker enlazados desde la página; y la shell que se precachea existe en la carpeta.
  chequear('la página enlaza manifest.json, apple-touch-icon y theme-color',
    /<link rel="manifest" href="manifest.json">/.test(htmlOriginal) && /<link rel="apple-touch-icon" href="icon-192x192.png">/.test(htmlOriginal)
    && /<meta name="theme-color" content="#2b3a24">/.test(htmlOriginal));
  const shellFaltan = ['index.html', 'calculo.js', 'datos-campos.js', 'proyeccion.js', 'manifest.json'].filter(f => !fs.existsSync(path.join(dirG, f)));
  chequear('los archivos de la app shell existen en gestion/', shellFaltan.length === 0, shellFaltan.join(', '));

  // CSP: la meta que tiene la página es la que genera csp_paginas.js, y deja manifest y worker a 'self'.
  const { conCsp } = require('../template/csp_paginas.js');
  chequear('CSP de gestion/index.html al día (node template/csp_paginas.js no cambia nada)', conCsp(htmlOriginal) === htmlOriginal);
  const cspMeta = (/http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(htmlOriginal) || [])[1] || '';
  chequear('CSP: manifest y service worker salen de self (default-src y script-src \'self\', sin none ni externos)',
    /default-src 'self'/.test(cspMeta) && /script-src 'self'/.test(cspMeta) && !/(worker|manifest)-src/.test(cspMeta));

  // Formato de números: nunca "-0" (6/12/2026: la tarjeta de consumo mostraba "-0 cab."). Se toma fmt() del HTML.
  {
    const srcFmt = (/function fmt\(n, d\)\{[\s\S]*?\n\}/.exec(htmlOriginal) || [])[0];
    let fw = null;
    if (srcFmt) { const cx = {}; require('vm').createContext(cx); require('vm').runInContext(srcFmt + '; this.fmt = fmt;', cx); fw = cx.fmt; }
    chequear('fmt: -0, -0,2 y -0,004 se muestran como 0 (sin "-0")',
      typeof fw === 'function' && fw(-0) === '0' && fw(-0.2) === '0' && fw(-0.004, 2) === '0,00' && fw(-3) === '-3' && fw(1012) === '1.012',
      typeof fw === 'function' ? [fw(-0), fw(-0.2), fw(-0.004, 2), fw(-3), fw(1012)].join(' | ') : 'no encontré fmt() en el HTML');
  }

  // 21. Nota de existencias por lugar (potreros / vecinos / campo ajeno): el total no cambia, y la nota separa lo que
  // no cuenta la app (vecinos) de lo que sí (potreros). Fixture: un vecino_paso de 5 vaquillonas propias.
  const vecinoPaso = ev('vecino_paso', '14', '15/10/2026', { vecino: 'Vecino Juan', categoria: 'Vaquillonas 1-2 años', dueno: '', cantidad: 5 });
  const sinVec = abrir({ eventos: [], sesion: sesionOk() });
  abiertas.push(sinVec);
  const vec = abrir({ eventos: [vecinoPaso], sesion: sesionOk() });
  abiertas.push(vec);
  await esperar(() => tarjetaDe(vec, 'Existencias propias a hoy') && /en vecinos/.test(tarjetaDe(vec, 'Existencias propias a hoy').textContent));
  const tarjVec = tarjetaDe(vec, 'Existencias propias a hoy');
  const tarjSin = tarjetaDe(sinVec, 'Existencias propias a hoy');
  const nVec = (tarjVec && /en vecinos ([\d.]+)/.exec(tarjVec.textContent)) || null;
  const nPot = (tarjVec && /en potreros ([\d.]+)/.exec(tarjVec.textContent)) || null;
  const aNum = t => Number(String(t).replace(/\./g, ''));
  const valorTarjeta = t => aNum((/^[\d.]+/.exec(t.querySelector('b').textContent.trim()) || [''])[0]);
  const totVec = tarjVec ? valorTarjeta(tarjVec) : NaN;
  chequear('existencias a hoy: la nota muestra "en vecinos 5" (el vecino_paso)', !!nVec && aNum(nVec[1]) === 5, tarjVec && tarjVec.textContent);
  chequear('existencias a hoy: "en potreros" = total − vecinos (lo que cuenta la app)',
    !!nPot && aNum(nPot[1]) === totVec - 5, (nPot ? nPot[1] : 'sin nota') + ' vs ' + totVec);
  chequear('existencias a hoy: la nota no menciona campo ajeno si es cero', tarjVec && !/campo ajeno/.test(tarjVec.textContent));
  chequear('existencias a hoy sin vecinos: no hay nota de vecinos ni de campo ajeno',
    tarjSin && !/en vecinos|campo ajeno/.test(tarjSin.textContent), tarjSin && tarjSin.textContent);
  chequear('la nota de vecinos no cambia el total de existencias a hoy',
    tarjSin && tarjVec && valorTarjeta(tarjSin) === totVec,
    (tarjSin && valorTarjeta(tarjSin)) + ' vs ' + totVec);
  const notaTab = ($(vec, 'tab-existencias') && $(vec, 'tab-existencias').textContent) || '';
  chequear('pestaña Existencias: la misma separación bajo el total (en vecinos 5)',
    /Existencias propias al .*en potreros [\d.]+ · en vecinos 5/.test(notaTab), notaTab.slice(-200));

  // 22. ?campo= (v1.3, lo manda el botón 📈 de la app de potreros PC): deja elegido el campo de la URL, como si se
  // apretara su botón. Cualquier otro valor se ignora (queda La Vuelta). Nunca pide datos de otro campo.
  const qML = abrir({ query: '?campo=maria_laura', sesion: sesionOk() });
  abiertas.push(qML);
  await esperar(() => visible(qML, 'app') && qML.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  const botonML = qML.doc.querySelector('.campo-btn[data-campo="maria_laura"]');
  const botonLV = qML.doc.querySelector('.campo-btn[data-campo="la_vuelta"]');
  chequear('?campo=maria_laura: el botón María Laura queda elegido y La Vuelta no',
    botonML.getAttribute('aria-pressed') === 'true' && botonLV.getAttribute('aria-pressed') === 'false',
    botonML.getAttribute('aria-pressed') + ' / ' + botonLV.getAttribute('aria-pressed'));
  chequear('?campo=maria_laura: las lecturas van a María Laura (establecimiento=eq.maria_laura), no a La Vuelta',
    qML.llamadas.some(l => l.url.includes('eventos_sync') && l.url.includes('establecimiento=eq.maria_laura'))
    && !qML.llamadas.some(l => l.url.includes('eventos_sync') && l.url.includes('establecimiento=eq.la_vuelta')));

  const datosDotacion = 'window.GESTION_CAMPOS = ' + JSON.stringify({...CAMPOS, maria_laura: {...CAMPOS.maria_laura,
    seed: {Prueba: {animales: {'Vacas||Silvia': 50, 'Caballos||Silvia Dutra': 10, 'Ovejas||Mili': 200, 'Vacas||Teresa': 15}}}
  }}) + ';';
  const opcionesDotacion = {query: '?campo=maria_laura', sesion: sesionOk(), datos: datosDotacion,
    params: [prm('superficie', 300, 2026, 'maria_laura')],
    eventos: [ev('compra', 'Prueba', '15/10/2026', {categoria: 'Vacas', dueno: 'Mili', cantidad: 30}, 'maria_laura')]};
  const dot = abrir({...opcionesDotacion, hoy: '2026-11-15'});
  abiertas.push(dot);
  await esperar(() => dot.doc.querySelector('#dotacion-anual'));
  const filasDotacion = id => [...dot.doc.querySelectorAll('#' + id + ' tbody tr')]
    .map(tr => [...tr.cells].map(td => td.textContent.trim()).join('|')).join('\n');
  // 100 ha por dueño. En octubre Mili suma 30 UG vacunas a las 30 UG lanares de setiembre.
  chequear('María Laura: detalle de octubre sobre 300 ha, con Teresa aparte',
    /Último mes cerrado: oct 2026/.test(texto(dot, 'tab-carga')) &&
    filasDotacion('dotacion-mes') === [
      'Silvia|100,0|50,0|0,0|10,0|60,0|0,60', 'Mili|100,0|30,0|30,0|0,0|60,0|0,60',
      'Perico|100,0|0,0|0,0|0,0|0,0|0,00', 'Teresa|aparte|15,0|0,0|0,0|15,0|—',
      'Total|300,0|95,0|30,0|10,0|135,0|0,45'
    ].join('\n'), filasDotacion('dotacion-mes'));
  chequear('María Laura: solo setiembre y octubre, con promedio de los dos cierres',
    filasDotacion('dotacion-anual') === ['sep 2026|0,60|0,30|0,00|0,35', 'oct 2026|0,60|0,60|0,00|0,45',
      'Promedio|0,60|0,45|0,00|0,40'].join('\n'), filasDotacion('dotacion-anual'));
  // Corrección de dueño del 9/11: Teresa -> Perico. En la dotación cuenta desde el 11/9; la tabla de arriba no cambia.
  const correccionDueno = ev('movimiento_multi', 'Prueba', '09/11/2026', {destino: 'Prueba',
    items: [{categoria: 'Vacas', categoriaDestino: 'Vacas', dueno: 'Teresa', duenoDestino: 'Perico', cantidad: 15}]}, 'maria_laura');
  const datosCorregidos = JSON.parse(datosDotacion.slice(datosDotacion.indexOf('{'), -1));
  datosCorregidos.maria_laura.duenosCorregidos = {desde: '2026-09-11', eventos: [correccionDueno.event_id]};
  const cor = abrir({...opcionesDotacion, hoy: '2026-11-15', eventos: opcionesDotacion.eventos.concat(correccionDueno),
    datos: 'window.GESTION_CAMPOS = ' + JSON.stringify(datosCorregidos) + ';'});
  abiertas.push(cor);
  await esperar(() => cor.doc.querySelector('#dotacion-anual'));
  const filasCor = [...cor.doc.querySelectorAll('#dotacion-anual tbody tr')].map(tr => [...tr.cells].map(td => td.textContent.trim()).join('|')).join('\n');
  chequear('dueño corregido: Perico tiene las 15 UG de Teresa en los dos meses',
    filasCor === ['sep 2026|0,60|0,30|0,15|0,35', 'oct 2026|0,60|0,60|0,15|0,45', 'Promedio|0,60|0,45|0,15|0,40'].join('\n') &&
    !/Teresa/.test(texto(cor, 'tab-carga')), filasCor);
  // De propio (Silvia) a ajeno (Perico): si la corrección se usara fuera de la dotación, cambiarían la UG ajena, el
  // balance o las existencias. Se compara la misma página con y sin duenosCorregidos.
  const propioAAjeno = ev('movimiento_multi', 'Prueba', '09/11/2026', {destino: 'Prueba',
    items: [{categoria: 'Vacas', categoriaDestino: 'Vacas', dueno: 'Silvia', duenoDestino: 'Perico', cantidad: 20}]}, 'maria_laura');
  const paginas = [];
  for (const corregidos of [null, {desde: '2026-09-11', eventos: [propioAAjeno.event_id]}]) {
    datosCorregidos.maria_laura.duenosCorregidos = corregidos;
    const pag = abrir({...opcionesDotacion, hoy: '2026-11-15', eventos: opcionesDotacion.eventos.concat(propioAAjeno),
      datos: 'window.GESTION_CAMPOS = ' + JSON.stringify(datosCorregidos) + ';'});
    abiertas.push(pag);
    await esperar(() => pag.doc.querySelector('#dotacion-anual'));
    paginas.push(pag);
  }
  const [sinCorregir, corregida] = paginas;
  const cargaDe = a => a.doc.querySelector('#tab-carga table').textContent;
  chequear('dueño corregido: la dotación sí cambia (Silvia baja a 0,40 y Perico sube a 0,20)',
    /^Promedio0,600,450,000,40$/.test(sinCorregir.doc.querySelector('#dotacion-anual tr.total').textContent) &&
    /^Promedio0,400,450,200,40$/.test(corregida.doc.querySelector('#dotacion-anual tr.total').textContent),
    corregida.doc.querySelector('#dotacion-anual tr.total').textContent);
  chequear('dueño corregido: la carga por mes y la UG ajena quedan igual', cargaDe(sinCorregir) === cargaDe(corregida));
  ['tab-resumen', 'tab-existencias', 'tab-pendientes'].forEach(id => {
    chequear('dueño corregido: ' + id + ' queda igual', texto(sinCorregir, id).length > 0 && texto(sinCorregir, id) === texto(corregida, id));
  });

  const sinCierre = abrir({...opcionesDotacion, hoy: '2026-09-15'});
  abiertas.push(sinCierre);
  await esperar(() => /Dotación por dueño/.test(texto(sinCierre, 'tab-carga')));
  chequear('María Laura sin cierres muestra la nota y ninguna tabla de dotación',
    /Todavía no hay meses cerrados con datos/.test(texto(sinCierre, 'tab-carga')) &&
    !sinCierre.doc.querySelector('#dotacion-mes, #dotacion-anual'));

  const xyz = abrir({ query: '?campo=xyz', sesion: sesionOk() });
  abiertas.push(xyz);
  await esperar(() => visible(xyz, 'app') && xyz.doc.querySelectorAll('#tab-resumen .tarjeta').length > 0);
  chequear('?campo=xyz: se ignora y queda La Vuelta elegida',
    xyz.doc.querySelector('.campo-btn[data-campo="la_vuelta"]').getAttribute('aria-pressed') === 'true'
    && xyz.doc.querySelector('.campo-btn[data-campo="maria_laura"]').getAttribute('aria-pressed') === 'false');
  chequear('?campo=xyz: las lecturas van a La Vuelta y a ningún otro valor',
    xyz.llamadas.some(l => l.url.includes('eventos_sync') && l.url.includes('establecimiento=eq.la_vuelta'))
    && !xyz.llamadas.some(l => l.url.includes('establecimiento=eq.xyz')));

  // 23. Proyección de la empresa. Solo datos inventados, con fechas relativas al día de la prueba.
  const abrirProy = a => clic(a, a.doc.querySelector('[data-tab="proyeccion"]'));
  const listoProy = a => visible(a, 'proy-contenido') && !a.doc.querySelector('#proy-form-saldo button').disabled;
  const lecturasProy = a => a.llamadas.filter(l => l.metodo === 'GET' && l.url.includes('gestion_proy_'));
  const escribirCampo = (a, id, valor) => {
    const el = $(a, 'proy-' + id);
    el.value = valor;
    el.dispatchEvent(new a.win.Event('input', {bubbles: true}));
  };
  const ahora = new Date();
  const fechaLocal = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const hoy = fechaLocal(ahora);
  const ayer = fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1));
  const vence = fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth() + 1, 10));
  const nombre = '<img src=x onerror="alert(1)">';
  const baseProy = [
    {id: 1, tipo: 'gasto', grupo: 'campo', rubro: 'Prueba', mes: 1, fecha: null, monto_usd: 20},
    {id: 2, tipo: 'aviso', grupo: 'prestamo', rubro: nombre, mes: null, fecha: null, monto_usd: null},
    {id: 3, tipo: 'cuota', grupo: 'prestamo', rubro: nombre, mes: null, fecha: vence, monto_usd: 100},
    {id: 4, tipo: 'cuota', grupo: 'prestamo', rubro: nombre, mes: null, fecha: vence, monto_usd: 20},
  ];
  const stockProy = [
    {establecimiento: 'la_vuelta', dueno: CAMPOS.la_vuelta.duenosPropios[0], cantidad: 3},
    {establecimiento: 'maria_laura', dueno: CAMPOS.maria_laura.duenosPropios[0], cantidad: 2},
    {establecimiento: 'maria_laura', dueno: 'Ajeno de prueba', cantidad: 99},
  ].map((f, i) => ({potrero: 'P' + i, clave: 'k' + i, categoria: 'Vacas', especie: 'bovino', ...f}));
  const proy = abrir({sesion: sesionOk(), eventos: [], stock: stockProy, proyBase: baseProy,
    proyLineas: [{id: 'pasada', clase: 'salida', fecha: ayer, monto_usd: 5, mensual: false, anulado: false}]});
  abiertas.push(proy);
  await esperar(() => tarjetaDe(proy, 'Lluvia del ejercicio'));
  chequear('proyección se carga recién al abrir la pestaña', lecturasProy(proy).length === 0);
  const antesProy = proy.llamadas.length;
  abrirProy(proy);
  await esperar(() => listoProy(proy));
  const stockLeido = proy.llamadas.slice(antesProy).filter(l => l.url.includes('stock_potreros'));
  chequear('proyección lee las tres tablas paginadas y lee stock por separado de ambos campos',
    lecturasProy(proy).length === 3 && lecturasProy(proy).every(l => l.headers.Range === '0-999' && /order=.*id\.asc/.test(l.url)) &&
    stockLeido.length === 2 && ['la_vuelta', 'maria_laura'].every(c => stockLeido.some(l => l.url.includes('establecimiento=eq.' + c))));
  chequear('sin saldo indica cuánto juntar al cuarto mes, y distingue un movimiento pasado',
    /Falta cargar la plata que hay en los bancos.*hay que juntar US\$/.test(texto(proy, 'proy-aviso')) &&
    /ya pasó: no se cuenta/.test(texto(proy, 'proy-lista')));
  chequear('aviso y vencimiento escapan el nombre HTML, y agrupan cuotas iguales',
    texto(proy, 'proy-avisos').includes(nombre) && texto(proy, 'proy-vencen').includes(nombre) &&
    !proy.doc.querySelector('#tab-proyeccion img') && proy.doc.querySelectorAll('#proy-vencen tbody tr').length === 1 &&
    texto(proy, 'proy-vencen').endsWith('120'));
  chequear('hay gráfico accesible y categorías con stock propio de ambos campos',
    !!proy.doc.querySelector('#proy-svg svg[role="img"]') && texto(proy, 'proy-categoria').includes('Vacas (hay 5)'));
  const antesCampo = texto(proy, 'proy-tabla');
  clic(proy, proy.doc.querySelector('.campo-btn[data-campo="maria_laura"]'));
  await esperar(() => /Datos al/.test(texto(proy, 'estado')));
  chequear('proyección es independiente del campo y conserva los datos al volver a la pestaña',
    texto(proy, 'proy-tabla') === antesCampo && lecturasProy(proy).length === 3);
  const mandarSaldo = () => enviar(proy, $(proy, 'proy-form-saldo'));
  mandarSaldo();
  chequear('saldo con fecha de hoy por defecto y vacío rechazado', $(proy, 'proy-fecha').value === hoy &&
    posts(proy, 'gestion_proy_saldo').length === 0);
  escribirCampo(proy, 'saldo', '-5');
  mandarSaldo();
  mandarSaldo();
  await esperar(() => listoProy(proy) && /Falta plata en/.test(texto(proy, 'proy-aviso')));
  chequear('saldo negativo se guarda una vez con doble clic y muestra falta y peor mes',
    posts(proy, 'gestion_proy_saldo').length === 1 && posts(proy, 'gestion_proy_saldo')[0].body.saldo_usd === -5 &&
    /Falta plata en.*El peor mes/.test(texto(proy, 'proy-aviso')) && /US\$ -5/.test(texto(proy, 'proy-ultimo-saldo')));
  escribirCampo(proy, 'saldo', '10000');
  mandarSaldo();
  await esperar(() => listoProy(proy) && /alcanza/.test(texto(proy, 'proy-aviso')));
  chequear('saldo suficiente se confirma y alcanza', /La plata alcanza en todos los meses/.test(texto(proy, 'proy-aviso')));
  escribirCampo(proy, 'saldo', '99');
  const mes = $(proy, 'proy-mes').options[1].value;
  escribirCampo(proy, 'mes', mes);
  escribirCampo(proy, 'categoria', 'Vacas');
  escribirCampo(proy, 'cabezas', '6');
  escribirCampo(proy, 'usd-cabeza', '8');
  chequear('exceso de venta avisa antes de guardar', /hoy hay 5/.test(texto(proy, 'proy-aviso-venta')));
  for (const clase of ['venta', 'otro_ingreso', 'prestamo_entra', 'salida', 'gasto_ajuste']) {
    escribirCampo(proy, 'clase', clase);
    const mensual = ['otro_ingreso', 'prestamo_entra', 'salida'].includes(clase);
    $(proy, 'proy-mensual').checked = true;
    if (clase !== 'venta') escribirCampo(proy, 'importe', '0');
    if (clase === 'salida') escribirCampo(proy, 'dia', '9');
    const previas = lecturasProy(proy).length;
    enviar(proy, $(proy, 'proy-form-linea'));
    await esperar(() => listoProy(proy) && lecturasProy(proy).length === previas + 3);
    const post = posts(proy, 'gestion_proy_linea').at(-1);
    chequear('después de guardar ' + clase + ' no quedan "Todos los meses" ni el día para la carga siguiente',
      (!mensual || !$(proy, 'proy-mensual').checked) && $(proy, 'proy-dia').value === '');
    chequear('guardar ' + clase + ' respeta CHECK, día y recarga',
      post && post.headers.Prefer === 'return=representation' && post.body.clase === clase && post.body.mensual === mensual &&
      lineaProyValida(post.body) && (clase !== 'salida' || post.body.fecha === mes + '-09') &&
      (clase !== 'venta' || /-(28|29|30|31)$/.test(post.body.fecha)) && lecturasProy(proy).length === previas + 3);
  }
  // Una salida cargada después de una mensual es de una sola vez; con observación y sin día va al último del mes.
  escribirCampo(proy, 'clase', 'salida');
  escribirCampo(proy, 'importe', '7');
  escribirCampo(proy, 'obs', nombre);
  const cuantas = posts(proy, 'gestion_proy_linea').length;
  enviar(proy, $(proy, 'proy-form-linea'));
  await esperar(() => listoProy(proy) && posts(proy, 'gestion_proy_linea').length > cuantas && texto(proy, 'proy-lista').includes(nombre));
  const unica = posts(proy, 'gestion_proy_linea').at(-1).body;
  const ultimoDia = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate();
  chequear('salida de una sola vez: no mensual, último día del mes, manda la observación y la lista la escapa',
    unica.mensual === false && unica.fecha === mes + '-' + ultimoDia && unica.obs === nombre &&
    texto(proy, 'proy-lista').includes(nombre) && !proy.doc.querySelector('#proy-lista img'), JSON.stringify(unica));
  escribirCampo(proy, 'clase', 'gasto_ajuste');
  escribirCampo(proy, 'grupo', 'familia');
  escribirCampo(proy, 'importe', '33');
  enviar(proy, $(proy, 'proy-form-linea'));
  await esperar(() => listoProy(proy) && posts(proy, 'gestion_proy_linea').length > cuantas + 1);
  chequear('el ajuste manda el grupo elegido', posts(proy, 'gestion_proy_linea').at(-1).body.grupo === 'familia');
  const saldosAntes = posts(proy, 'gestion_proy_saldo').length;
  $(proy, 'proy-fecha').value = fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1));
  enviar(proy, $(proy, 'proy-form-saldo'));
  chequear('un saldo con fecha futura no se manda', posts(proy, 'gestion_proy_saldo').length === saldosAntes);
  $(proy, 'proy-fecha').value = ayer;
  enviar(proy, $(proy, 'proy-form-saldo'));
  await esperar(() => listoProy(proy) && posts(proy, 'gestion_proy_saldo').length > saldosAntes);
  chequear('después de guardar un saldo viejo, la fecha vuelve a hoy',
    posts(proy, 'gestion_proy_saldo').at(-1).body.fecha === ayer && $(proy, 'proy-fecha').value === hoy);
  escribirCampo(proy, 'saldo', '99');
  chequear('cambiar de clase y guardar movimientos conserva el borrador de saldo', $(proy, 'proy-saldo').value === '99');
  const sacar = proy.doc.querySelector('[data-sacar="pasada"]');
  clic(proy, sacar);
  await esperar(() => !proy.doc.querySelector('[data-sacar="pasada"]'));
  chequear('sacar anula con PATCH y requiere la fila de vuelta',
    proy.llamadas.some(l => l.metodo === 'PATCH' && l.url.includes('id=eq.pasada') && l.body.anulado === true &&
      l.headers.Prefer === 'return=representation') && !proy.doc.querySelector('[data-sacar="pasada"]'));
  clic(proy, $(proy, 'salir'));
  await esperar(() => visible(proy, 'login'));
  chequear('salir limpia la pantalla y los borradores de proyección', !$(proy, 'proy-contenido') && !texto(proy, 'tab-proyeccion').trim());
  entrar(proy, USUARIO, CLAVE);
  await esperar(() => visible(proy, 'app'));
  const lecturasViejas = lecturasProy(proy).length;
  abrirProy(proy);
  await esperar(() => listoProy(proy));
  chequear('al volver a entrar se relee proyección y el saldo queda sin borrador',
    lecturasProy(proy).length === lecturasViejas + 3 && $(proy, 'proy-saldo').value === '');

  // Saldo de hace 40 días que no alcanza: aviso, color, gráfico, tabla y vencimientos solo a 6 meses.
  const lejos = n => fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth() + n, 1));
  const corta = abrir({sesion: sesionOk(), eventos: [], stock: stockProy,
    proySaldos: [{id: 's', fecha: fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 40)), saldo_usd: 50, anulado: false}],
    proyBase: [{id: 1, tipo: 'cuota', grupo: 'prestamo', rubro: 'Cerca', mes: null, fecha: lejos(2), monto_usd: 80},
      {id: 2, tipo: 'cuota', grupo: 'prestamo', rubro: 'Lejos', mes: null, fecha: lejos(9), monto_usd: 1000}]});
  abiertas.push(corta);
  await esperar(() => visible(corta, 'app'));
  abrirProy(corta);
  await esperar(() => listoProy(corta));
  const barras = [...corta.doc.querySelectorAll('#proy-svg path')].map(b => /neg/.test(b.getAttribute('fill')));
  const filaTabla = n => [...corta.doc.querySelectorAll('#proy-tabla tbody tr')].find(f => f.textContent.includes(n));
  chequear('falta plata: monto, peor mes, color y aviso de saldo viejo',
    /Falta plata en .*US\$ 30El peor mes.*faltan US\$ 1\.030/.test(texto(corta, 'proy-aviso').replace(/\.\s*El/, 'El').replace(/30\s+El/, '30El')) &&
    $(corta, 'proy-aviso').classList.contains('mal') && /saldo tiene 40 días/.test(texto(corta, 'proy-avisos')), texto(corta, 'proy-aviso'));
  chequear('gráfico: 19 barras, las dos primeras azules y las demás rojas, con el peor mes escrito',
    barras.length === 19 && barras.every((neg, i) => neg === (i > 1)) &&
    corta.doc.querySelector('#proy-svg text.valor').textContent === '-1.030');
  chequear('tabla: la cuota está en su mes, y los vencimientos llegan solo a seis meses',
    filaTabla('Cuotas').querySelectorAll('td')[2].textContent === '80' &&
    texto(corta, 'proy-vencen').includes('Cerca') && !texto(corta, 'proy-vencen').includes('Lejos'));
  corta.doc.querySelector('[data-mes-proy="2"]').dispatchEvent(new corta.win.MouseEvent('click', {bubbles: true}));
  chequear('tocar una barra muestra el cartelito', visible(corta, 'proy-tip') && /quedan US\$ -30/.test(texto(corta, 'proy-tip')));

  const casosProy = {proyVacio: true, sesion: sesionOk(), eventos: [],
    proySaldos: [{id: 'saldo', fecha: hoy, saldo_usd: 0, anulado: false}], proyError: 404};
  const sinTablas = abrir(casosProy);
  abiertas.push(sinTablas);
  await esperar(() => visible(sinTablas, 'app'));
  abrirProy(sinTablas);
  await esperar(() => visible(sinTablas, 'proy-reintentar'));
  clic(sinTablas, sinTablas.doc.querySelector('[data-tab="pendientes"]'));
  chequear('404 se muestra dentro de proyección y las otras pestañas siguen funcionando',
    /404/.test(texto(sinTablas, 'proy-estado')) && visible(sinTablas, 'proy-reintentar') &&
    visible(sinTablas, 'tab-pendientes') && /No hay pendientes/.test(texto(sinTablas, 'tab-pendientes')));
  casosProy.proyError = 0;
  abrirProy(sinTablas);
  clic(sinTablas, $(sinTablas, 'proy-reintentar'));
  await esperar(() => listoProy(sinTablas));
  chequear('base vacía con saldo cero avisa que falta el script sin decir que alcanza',
    /Falta correr el script/.test(texto(sinTablas, 'proy-aviso')) && /US\$ 0/.test(texto(sinTablas, 'proy-ultimo-saldo')));
  escribirCampo(sinTablas, 'saldo', '25');
  enviar(sinTablas, $(sinTablas, 'proy-form-saldo'));
  await esperar(() => /NO se guardó/.test(texto(sinTablas, 'proy-msg-saldo')));
  chequear('respuesta vacía de proyección indica no guardado y conserva el formulario',
    /NO se guardó/.test(texto(sinTablas, 'proy-msg-saldo')) && $(sinTablas, 'proy-saldo').value === '25');
  casosProy.proyError = 401;
  enviar(sinTablas, $(sinTablas, 'proy-form-saldo'));
  await esperar(() => visible(sinTablas, 'login'));
  chequear('sesión vencida en proyección vuelve al login y borra la vista',
    visible(sinTablas, 'login') && !$(sinTablas, 'proy-contenido'));

  // 22. Olvidé mi contraseña (v1.7): pedir el mail, volver con el enlace y guardar la contraseña nueva.
  const jwt = 'x.' + Buffer.from(JSON.stringify({ email: USUARIO })).toString('base64url') + '.y';
  const HASH = '#access_token=' + jwt + '&expires_in=3600&refresh_token=ref-r&token_type=bearer&type=recovery';
  const abrirR = o => { const x = abrir(o); abiertas.push(x); return x; };
  const guardarClave = (x, c1, c2) => { $(x, 'clave-1').value = c1; $(x, 'clave-2').value = c2; enviar(x, $(x, 'form-clave')); };

  const rc = abrirR({ query: 'index.html?campo=maria_laura' });
  await esperar(() => visible(rc, 'login'));
  $(rc, 'login-email').value = USUARIO;
  clic(rc, $(rc, 'login-olvide'));
  chequear('Olvidé mi contraseña muestra solo su pantalla, con el email ya escrito',
    visible(rc, 'recuperar') && !visible(rc, 'login') && !visible(rc, 'clave-nueva') && $(rc, 'recuperar-email').value === USUARIO);
  clic(rc, $(rc, 'recuperar-volver'));
  chequear('Volver vuelve al login', visible(rc, 'login') && !visible(rc, 'recuperar'));
  clic(rc, $(rc, 'login-olvide'));
  enviar(rc, $(rc, 'form-recuperar'));
  await esperar(() => visible(rc, 'login'));
  const pedido = rc.llamadas.find(l => l.url.includes('/auth/v1/recover'));
  chequear('pide el mail con el email y la dirección exacta de la página (sin ?campo= ni index.html)',
    pedido && pedido.metodo === 'POST' && pedido.body.email === USUARIO &&
    new URL(pedido.url).searchParams.get('redirect_to') === 'https://x.github.io/potreros/gestion/', JSON.stringify(pedido));
  chequear('avisa que mire el mail', /le llega un mail/.test(texto(rc, 'login-aviso')), texto(rc, 'login-aviso'));

  const rm = abrirR({ recuperar: 429 });
  await esperar(() => visible(rm, 'login'));
  clic(rm, $(rm, 'login-olvide'));
  $(rm, 'recuperar-email').value = USUARIO;
  enviar(rm, $(rm, 'form-recuperar'));
  await esperar(() => texto(rm, 'recuperar-error'));
  chequear('muchos pedidos seguidos (429): avisa y sigue en la pantalla', /muchos mails/.test(texto(rm, 'recuperar-error')) && visible(rm, 'recuperar'));

  const rn = abrirR({ hash: HASH, sesion: sesionOk() });
  await esperar(() => visible(rn, 'clave-nueva'));
  chequear('el enlace del mail abre Contraseña nueva, aunque haya una sesión guardada', visible(rn, 'clave-nueva') && !visible(rn, 'login') && !visible(rn, 'app'));
  chequear('el token se borra de la dirección y no se guarda todavía',
    !rn.win.location.href.includes('access_token') && rn.win.sessionStorage.getItem('gestion_sesion') === null, rn.win.location.href);
  guardarClave(rn, 'nueva-clave-1', 'nueva-clave-2');
  chequear('dos contraseñas distintas: avisa y no manda nada', /no son iguales/.test(texto(rn, 'clave-error')) && !rn.llamadas.some(l => l.metodo === 'PUT'));
  guardarClave(rn, 'corta', 'corta');
  chequear('contraseña corta: avisa y no manda nada', /8 caracteres/.test(texto(rn, 'clave-error')) && !rn.llamadas.some(l => l.metodo === 'PUT'));
  guardarClave(rn, 'nueva-clave-1', 'nueva-clave-1');
  await esperar(() => visible(rn, 'app'));
  const put = rn.llamadas.find(l => l.metodo === 'PUT');
  chequear('guarda la contraseña con el token del enlace', put && put.body.password === 'nueva-clave-1' && put.headers.Authorization === 'Bearer ' + jwt);
  chequear('después de guardar entra a la app, con el email y la sesión', visible(rn, 'app') && !visible(rn, 'clave-nueva') &&
    texto(rn, 'usuario') === USUARIO && sesionTokenDe(rn).refresh_token === 'ref-r');
  chequear('la contraseña no queda en el formulario ni guardada', $(rn, 'clave-1').value === '' && $(rn, 'clave-2').value === '' &&
    !JSON.stringify(Object.assign({}, rn.win.sessionStorage, rn.win.localStorage)).includes('nueva-clave-1'));

  for (const [error, patron, pantalla] of [[[422, 'same_password'], /Esa ya es tu contraseña/, 'clave-nueva'], [[422, 'weak_password'], /muy fácil/, 'clave-nueva'],
    [[403, 'bad_jwt'], /venció o ya se usó/, 'login']]) {
    const x = abrirR({ hash: HASH, claveError: error });
    await esperar(() => visible(x, 'clave-nueva'));
    guardarClave(x, 'nueva-clave-1', 'nueva-clave-1');
    await esperar(() => patron.test(texto(x, 'clave-error') + texto(x, 'login-aviso')));
    chequear('error al guardar ' + error[1] + ': avisa y no entra', patron.test(texto(x, 'clave-error') + texto(x, 'login-aviso')) &&
      visible(x, pantalla) && !visible(x, 'app') && x.win.sessionStorage.getItem('gestion_sesion') === null);
  }
  const rv = abrirR({ hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid' });
  await esperar(() => texto(rv, 'login-aviso'));
  chequear('enlace vencido: login con aviso', visible(rv, 'login') && /venció o ya se usó/.test(texto(rv, 'login-aviso')) && !rv.win.location.hash);
  const rh = abrirR({});
  await esperar(() => visible(rh, 'login'));
  rh.win.location.hash = HASH;
  await esperar(() => visible(rh, 'clave-nueva'));
  chequear('enlace abierto en una pestaña que ya tenía la página: también anda', visible(rh, 'clave-nueva') && !rh.win.location.hash);
  chequear('recuperar contraseña: sin errores de JavaScript', [rc, rm, rn, rv, rh].every(x => x.errores.length === 0), JSON.stringify([rc, rm, rn, rv, rh].map(x => x.errores)));

  // Tenencia: campo y animales inventados, con tres cierres y una entrada a mitad de octubre.
  {
    const campoTenencia = {
      ...CAMPOS.la_vuelta, potreros: [{nombre: 'Prueba', ha: 300}], dobles: [], desgloseHa: null,
      seed: {Prueba: {animales: {'Vacas||': 60}}}
    };
    const datosTenencia = 'window.GESTION_CAMPOS = ' + JSON.stringify({...CAMPOS, la_vuelta: campoTenencia});
    const opcionesTenencia = {hoy: '2026-12-15', eventos: [], datos: datosTenencia, sesion: sesionOk()};
    const primero = tenencia('a', {nombre: 'Primera fracción', ha: 300});
    const segundo = tenencia('b', {nombre: '<img src=x>', contraparte: '<em>Cooperativa Ficticia</em>', ha: '300',
      forma: 'arrendamiento_toma', desde: '2026-10-15', precio: 10, precio_unidad: 'usd_ha_anio'});
    const fuera = tenencia('c', {nombre: 'Fracción anterior', hasta: '2026-06-30', desde: '2026-01-01'});
    const abrirTenencia = async (o) => {
      const x = abrir({...opcionesTenencia, ...o});
      abiertas.push(x);
      await esperar(() => $(x, 'form-tenencia'));
      clic(x, x.doc.querySelector('[data-tab="tenencia"]'));
      return x;
    };
    const sinTenencia = await abrirTenencia({tenencia: [{...primero, anulado: true}], params: [prm('superficie', 300)]});
    const conTenencia = await abrirTenencia({tenencia: [primero, segundo, fuera, tenencia('otro-campo', {
      establecimiento: 'maria_laura', nombre: 'Otra fracción'
    })], params: [prm('superficie', 999)]});
    const cierresTenencia = x => [...x.doc.querySelectorAll('#tab-carga tbody tr')].filter(tr => tr.cells[1].textContent === 'con datos')
      .map(tr => [...tr.cells].slice(2).map(c => c.textContent).join('|')).join(';');
    const valorTarjeta = (x, titulo) => [...x.doc.querySelectorAll('#tab-resumen .tarjeta')]
      .find(t => t.querySelector('span').textContent === titulo).querySelector('b').textContent;
    chequear('sin tenencia vigente en la lista: se mantienen superficie, carga de los cierres y promedio anteriores',
      cierresTenencia(sinTenencia) === '60,0|0,0|300,0|0,20;60,0|0,0|300,0|0,20;60,0|0,0|300,0|0,20' &&
      valorTarjeta(sinTenencia, 'Superficie de pastoreo') === '300,0 ha' &&
      valorTarjeta(sinTenencia, 'Carga promedio del ejercicio') === '0,20 UG/ha', cierresTenencia(sinTenencia));
    chequear('Tenencia se lee por campo con orden estable y la entrada cambia desde octubre; promedio 180/1500',
      conTenencia.llamadas.some(l => l.url.includes('gestion_tenencia?select=') && l.url.includes('establecimiento=eq.la_vuelta') &&
        l.url.includes('order=desde.asc,id.asc') && !l.url.includes('ejercicio=')) &&
      cierresTenencia(conTenencia) === '60,0|0,0|300,0|0,20;60,0|0,0|600,0|0,10;60,0|0,0|600,0|0,10' &&
      valorTarjeta(conTenencia, 'Carga promedio del ejercicio') === '0,12 UG/ha' &&
      valorTarjeta(conTenencia, 'Superficie de pastoreo') === '600,0 ha' &&
      /Manda la lista de Tenencia/.test(texto(conTenencia, 'tab-datos')), cierresTenencia(conTenencia));
    const listaTenencia = $(conTenencia, 'tenencia-lista');
    chequear('Tenencia muestra porcentajes, superficie ponderada, pago y fila fuera del ejercicio',
      /Fracción anterior.*0,00 %/.test(listaTenencia.tBodies[0].rows[0].textContent) &&
      /70,96 %212,9pago 2\.128,77/.test(listaTenencia.tBodies[0].rows[2].textContent) &&
      listaTenencia.tFoot.textContent.includes('512,9') && !listaTenencia.textContent.includes('Otra fracción') &&
      /al 1\/7: 300,0 ha.*512,9/.test(texto(conTenencia, 'tab-resumen')));
    chequear('Tenencia escapa nombre y contraparte, abre su pestaña y La Vuelta no muestra reparto',
      listaTenencia.textContent.includes(segundo.nombre) && listaTenencia.textContent.includes(segundo.contraparte) &&
      !listaTenencia.querySelector('img, em') && visible(conTenencia, 'tab-tenencia') && !$(conTenencia, 'tenencia-reparto'));

    const tenML = await abrirTenencia({...opcionesDotacion, hoy: '2026-11-15', tenencia: [
      {...primero, establecimiento: 'maria_laura'}, {...segundo, establecimiento: 'maria_laura'}
    ]});
    chequear('Tenencia en María Laura: octubre reparte 600 ha en tercios y el promedio usa 100 + 200 ha por dueño',
      tenML.doc.querySelector('#dotacion-mes tbody tr').cells[1].textContent === '200,0' &&
      /^Promedio0,400,300,000,27$/.test(tenML.doc.querySelector('#dotacion-anual .total').textContent) &&
      /Silvia 171,0 ha.*Mili 171,0 ha.*Perico 171,0 ha/.test(texto(tenML, 'tenencia-reparto')));

    const conAvisos = await abrirTenencia({tenencia: [
      {...primero, ha: 100, desde: '2026-10-15', hasta: '2026-11-30'},
      tenencia('dado', {ha: 75, forma: 'arrendamiento_da', desde: '2026-10-20', potreros: ['Prueba']})
    ]});
    const advertencias = texto(conAvisos, 'tenencia-avisos');
    chequear('Tenencia avisa por diferencia con mapa, exceso al día siguiente de una salida, animales y cierres sin ha',
      conAvisos.doc.querySelectorAll('#tenencia-avisos li').length === 4 &&
      /0,0 ha propias y tomadas, y 300,0 ha/.test(advertencias) && /supera.*01\/12\/2026/.test(advertencias) &&
      /Prueba.*60 animales/.test(advertencias) && /meses cerrados sin hectáreas/.test(advertencias) &&
      /falta superficie/.test(texto(conAvisos, 'tab-carga')) &&
      valorTarjeta(conAvisos, 'Carga promedio del ejercicio') === '2,40 UG/ha', advertencias);
    const arriendoNoCuenta = await abrirTenencia({tenencia: [
      primero, tenencia('dado', {ha: 75, forma: 'arrendamiento_da'})
    ]});
    chequear('Tenencia compara con el mapa antes de restar el arrendamiento dado',
      !$(arriendoNoCuenta, 'tenencia-avisos') && valorTarjeta(arriendoNoCuenta, 'Superficie de pastoreo') === '225,0 ha');
    // Potreros dobles: arrendar el doble avisa por los animales de una parte, y al revés.
    const conDobles = 'window.GESTION_CAMPOS = ' + JSON.stringify({...CAMPOS, la_vuelta: {...campoTenencia,
      potreros: [{nombre: 'A', ha: 100}, {nombre: 'B', ha: 200}, {nombre: 'A+B', ha: 300}],
      dobles: [{doble: 'A+B', partes: ['A', 'B']}], seed: {B: {animales: {'Vacas||': 7}}, 'A+B': {animales: {'Vacas||': 9}}}}});
    for (const [dado, espera] of [['A+B', [/potrero B .* 7 animales/, /potrero A\+B .* 9 animales/]], ['A', [/potrero A\+B .* 9 animales/]]]) {
      const x = await abrirTenencia({datos: conDobles, tenencia: [primero, tenencia('dado', {ha: 75, forma: 'arrendamiento_da', potreros: [dado]})]});
      const items = [...x.doc.querySelectorAll('#tenencia-avisos li')].map(li => li.textContent);
      chequear('Tenencia cruza potreros dobles al avisar por animales (' + dado + ')',
        items.length === espera.length && espera.every(re => items.some(t => re.test(t))), items.join(' | '));
    }
    const cabTenencia = {Authorization: 'Bearer tok-1', Prefer: 'return=representation'};
    const rutaTenencia = SB + '/rest/v1/gestion_tenencia';
    const rechazos = await Promise.all([
      {ha: 'NaN'}, {ha_padron: 'Infinity'}, {precio: 'Infinity', precio_unidad: 'usd_mes'},
      {precio: 50}, {hasta: '2026-06-30'}, {nombre: '  '}
    ].map(cambios => sinTenencia.win.fetch(rutaTenencia, {
      method: 'POST', headers: cabTenencia, body: JSON.stringify(tenencia('invalida', cambios))
    })));
    chequear('La base falsa de Tenencia rechaza números no finitos, precio sin unidad, fecha invertida y nombre vacío',
      rechazos.every(r => r.status === 400));

    const llenarTenencia = (x, cambios) => {
      for (const [k, v] of Object.entries({nombre: 'Lote de prueba', forma: 'pastoreo_toma', ha: '80', desde: '2026-09-15',
        contraparte: 'Estancia Ficticia', precio: '25', 'precio-unidad': 'usd_mes', ...cambios})) $(x, 'ten-' + k).value = v;
      $(x, 'ten-forma').dispatchEvent(new x.win.Event('change', {bubbles: true}));
    };
    const altaTen = await abrirTenencia({});
    llenarTenencia(altaTen, {'ha-padron': '0'});
    enviar(altaTen, $(altaTen, 'form-tenencia'));
    chequear('Tenencia valida hectáreas de padrón antes del POST',
      /hectáreas de padrón/.test(texto(altaTen, 'aviso')) && posts(altaTen, 'gestion_tenencia').length === 0);
    await esperar(() => !altaTen.doc.querySelector('#form-tenencia button').disabled);
    for (const mala of [{desde: '0026-07-01'}, {hasta: '20261-12-31'}, {hasta: '2126-12-31'}]) {
      llenarTenencia(altaTen, {'ha-padron': '', ...mala});
      enviar(altaTen, $(altaTen, 'form-tenencia'));
      chequear('Tenencia rechaza el año mal tecleado ' + JSON.stringify(mala), posts(altaTen, 'gestion_tenencia').length === 0 &&
        /fecha de (entrada|salida)/.test(texto(altaTen, 'aviso')), texto(altaTen, 'aviso'));
      await esperar(() => !altaTen.doc.querySelector('#form-tenencia button').disabled);
    }
    llenarTenencia(altaTen, {hasta: '', 'ha-padron': '90', padron: '1234', obs: 'Observación ficticia', 'precio-unidad': ''});
    enviar(altaTen, $(altaTen, 'form-tenencia'));
    chequear('Tenencia valida el par precio y unidad', /precio y elegí su unidad/.test(texto(altaTen, 'aviso')));
    await esperar(() => !altaTen.doc.querySelector('#form-tenencia button').disabled);
    $(altaTen, 'ten-precio-unidad').value = 'usd_mes';
    $(altaTen, 'ten-potreros').options[0].selected = true;
    enviar(altaTen, $(altaTen, 'form-tenencia'));
    enviar(altaTen, $(altaTen, 'form-tenencia'));
    await esperar(() => $(altaTen, 'tenencia-lista').tBodies[0].rows.length === 1);
    const altas = posts(altaTen, 'gestion_tenencia');
    chequear('Tenencia acepta alta con detalles, devuelve y muestra la fila, y el doble clic hace un POST',
      altas.length === 1 && altas[0].headers.Prefer === 'return=representation' &&
      altas[0].body.ha_padron === 90 && altas[0].body.padron === '1234' && altas[0].body.obs === 'Observación ficticia' &&
      altas[0].body.potreros[0] === 'Prueba' && /Lote de prueba.*25,00 US\$\/mes.*pago/.test(texto(altaTen, 'tenencia-lista')));
    clic(altaTen, altaTen.doc.querySelector('[data-terminar]'));
    const formFin = altaTen.doc.querySelector('[data-fin-tenencia]');
    const parches = () => altaTen.llamadas.filter(l => l.metodo === 'PATCH' && l.url.includes('gestion_tenencia'));
    formFin.elements.hasta.value = '2026-09-14';
    enviar(altaTen, formFin);
    chequear('Tenencia abre Terminar dentro de la fila y valida salida anterior a la entrada',
      !formFin.hidden && parches().length === 0 && /posterior a la entrada/.test(texto(altaTen, 'aviso')));
    await esperar(() => !formFin.querySelector('button').disabled);
    formFin.elements.hasta.value = '2026-10-31';
    enviar(altaTen, formFin);
    await esperar(() => !altaTen.doc.querySelector('[data-terminar]'));
    chequear('Terminar hace PATCH por id y establecimiento; muestra la fecha y saca el botón',
      parches().length === 1 && parches()[0].body.hasta === '2026-10-31' &&
      /id=eq\.ten-.*&establecimiento=eq\.la_vuelta/.test(parches()[0].url) && /31\/10\/2026/.test(texto(altaTen, 'tenencia-lista')));
    clic(altaTen, altaTen.doc.querySelector('[data-anular-tenencia]'));
    await esperar(() => !altaTen.doc.querySelector('[data-anular-tenencia]'));
    chequear('Anular guarda anulado=true y quita la fila al volver a leer',
      parches().length === 2 && parches()[1].body.anulado === true && !texto(altaTen, 'tenencia-lista').includes('Lote de prueba'));
    llenarTenencia(altaTen, {forma: 'propio'});
    enviar(altaTen, $(altaTen, 'form-tenencia'));
    await esperar(() => /Renglón de tenencia agregado/.test(texto(altaTen, 'aviso')));
    chequear('Tenencia propia omite precio y unidad aunque el formulario tenga valores',
      !('precio' in posts(altaTen, 'gestion_tenencia')[1].body) && !('precio_unidad' in posts(altaTen, 'gestion_tenencia')[1].body));

    const editable = tenencia('edicion', {nombre: 'Fracción ficticia', forma: 'arrendamiento_toma', ha: 100,
      desde: '2026-07-01', hasta: '2027-06-30', contraparte: 'Persona ficticia', precio: 2,
      precio_unidad: 'usd_ha_mes', potreros: ['Prueba', 'Potrero anterior'], padron: 'F-1',
      ha_padron: 99.5, obs: 'Nota ficticia'});
    const editar = x => clic(x, x.doc.querySelector('[data-editar-tenencia="edicion"]'));
    const parchesEdicion = x => x.llamadas.filter(l => l.metodo === 'PATCH' && l.url.includes('gestion_tenencia'));
    const valorTen = (x, campo) => $(x, 'ten-' + campo).value;
    const seleccionTen = x => [...$(x, 'ten-potreros').selectedOptions].map(o => o.value).join('|');
    const ed = await abrirTenencia({tenencia: [editable]});
    const scroll = [];
    ed.win.HTMLElement.prototype.scrollIntoView = function(){ scroll.push(this.id); };
    editar(ed);
    chequear('Editar Tenencia llena todos los campos de una fila terminada y enfoca el nombre',
      ['nombre', 'forma', 'ha', 'desde', 'hasta', 'contraparte', 'precio', 'precio-unidad', 'padron', 'ha-padron', 'obs']
        .map(c => valorTen(ed, c)).join('|') ===
        'Fracción ficticia|arrendamiento_toma|100|2026-07-01|2027-06-30|Persona ficticia|2|usd_ha_mes|F-1|99,5|Nota ficticia' &&
      seleccionTen(ed) === 'Prueba|Potrero anterior' && texto(ed, 'ten-titulo') === 'Editar: Fracción ficticia' &&
      texto(ed, 'ten-guardar') === 'Guardar cambios' && visible(ed, 'ten-cancelar') &&
      ed.doc.activeElement === $(ed, 'ten-nombre') && scroll[0] === 'ten-nombre');
    chequear('La pantalla muestra US$/ha/mes como primera unidad y calcula el pago del ejercicio',
      $(ed, 'ten-precio-unidad').options[1].value === 'usd_ha_mes' &&
      /2,00 US\$\/ha\/mes.*pago 2\.400,00/.test(texto(ed, 'tenencia-lista')));
    for (const [campo, invalido, mensaje] of [
      ['ha', '1.234,5', /Las hectáreas/], ['ha', '12abc', /Las hectáreas/],
      ['ha-padron', '1,2,3', /hectáreas de padrón/], ['precio', 'Infinity', /El precio/], ['precio', '1e3', /El precio/]
    ]) {
      const input = $(ed, 'ten-' + campo), anterior = input.value;
      input.value = invalido;
      enviar(ed, $(ed, 'form-tenencia'));
      chequear('Tenencia rechaza ' + invalido + ' junto al formulario', parchesEdicion(ed).length === 0 &&
        mensaje.test(texto(ed, 'ten-mensaje')) && texto(ed, 'ten-mensaje') === texto(ed, 'aviso'));
      input.value = anterior;
      await esperar(() => !$(ed, 'ten-guardar').disabled);
    }
    $(ed, 'ten-ha').value = '409,7';
    $(ed, 'ten-precio').value = '2.5';
    $(ed, 'ten-hasta').value = '';
    enviar(ed, $(ed, 'form-tenencia'));
    enviar(ed, $(ed, 'form-tenencia'));
    await esperar(() => scroll.includes('aviso'));
    const cambios = parchesEdicion(ed);
    const esperado = {nombre: editable.nombre, forma: editable.forma, ha: 409.7, desde: editable.desde,
      hasta: null, contraparte: editable.contraparte, precio: 2.5, precio_unidad: 'usd_ha_mes',
      potreros: editable.potreros, padron: editable.padron, ha_padron: editable.ha_padron, obs: editable.obs};
    chequear('Editar envía un solo PATCH acotado, conserva detalles, acepta coma y punto, y reabre',
      cambios.length === 1 && cambios[0].url.endsWith('?id=eq.edicion&establecimiento=eq.la_vuelta&anulado=eq.false') &&
      Object.keys(cambios[0].body).length === Object.keys(esperado).length &&
      Object.keys(esperado).every(k => JSON.stringify(cambios[0].body[k]) === JSON.stringify(esperado[k])) &&
      /sigue/.test(texto(ed, 'tenencia-lista')) && /Cambios.*guardados/.test(texto(ed, 'ten-mensaje')) &&
      texto(ed, 'ten-mensaje') === texto(ed, 'aviso') && !visible(ed, 'ten-cancelar'), cambios[0].body);
    editar(ed);
    llenarTenencia(ed, {forma: 'propio'});
    enviar(ed, $(ed, 'form-tenencia'));
    await esperar(() => /Cambios.*guardados/.test(texto(ed, 'ten-mensaje')));
    chequear('Pasar a propio borra precio y unidad', parchesEdicion(ed)[1].body.precio === null &&
      parchesEdicion(ed)[1].body.precio_unidad === null);
    editar(ed);
    $(ed, 'ten-nombre').value = '';
    enviar(ed, $(ed, 'form-tenencia'));
    await esperar(() => !$(ed, 'ten-guardar').disabled);
    clic(ed, $(ed, 'ten-cancelar'));
    chequear('Cancelar limpia el aviso y las opciones adicionales', !texto(ed, 'ten-mensaje') &&
      !texto(ed, 'aviso') && !$(ed, 'ten-potreros').querySelector('[data-potrero-guardado]'));
    llenarTenencia(ed, {precio: '2,5', 'precio-unidad': 'usd_ha_mes'});
    enviar(ed, $(ed, 'form-tenencia'));
    await esperar(() => /agregado/.test(texto(ed, 'ten-mensaje')));
    chequear('Después de cancelar, el alta mensual hace POST y avisa junto al formulario',
      posts(ed, 'gestion_tenencia').length === 1 && posts(ed, 'gestion_tenencia')[0].body.precio === 2.5 &&
      posts(ed, 'gestion_tenencia')[0].body.precio_unidad === 'usd_ha_mes' && parchesEdicion(ed).length === 2);
    editar(ed);
    clic(ed, ed.doc.querySelector('.campo-btn[data-campo="maria_laura"]'));
    await esperar(() => !ed.doc.querySelector('[data-editar-tenencia="edicion"]'));
    llenarTenencia(ed);
    enviar(ed, $(ed, 'form-tenencia'));
    await esperar(() => /agregado/.test(texto(ed, 'ten-mensaje')));
    chequear('Cambiar de campo descarta la edición y el siguiente guardado es un alta del otro campo',
      posts(ed, 'gestion_tenencia')[1].body.establecimiento === 'maria_laura' && parchesEdicion(ed).length === 2);

    const contexto = await abrirTenencia({hoy: '2027-12-15', tenencia: [editable]});
    editar(contexto);
    const ejercicioTen = $(contexto, 'ejercicio');
    const anteriorTen = ejercicioTen.value;
    ejercicioTen.value = [...ejercicioTen.options].find(o => o.value !== anteriorTen).value;
    const formAnterior = $(contexto, 'form-tenencia');
    ejercicioTen.dispatchEvent(new contexto.win.Event('change', {bubbles: true}));
    await esperar(() => $(contexto, 'form-tenencia') !== formAnterior);
    chequear('Cambiar de ejercicio vuelve al formulario de alta', !visible(contexto, 'ten-cancelar') &&
      texto(contexto, 'ten-guardar') === 'Agregar renglón' && parchesEdicion(contexto).length === 0);
    editar(contexto);
    clic(contexto, contexto.doc.querySelector('[data-anular-tenencia="edicion"]'));
    await esperar(() => !contexto.doc.querySelector('[data-editar-tenencia="edicion"]'));
    chequear('Anular la fila en edición cierra el formulario de edición',
      !visible(contexto, 'ten-cancelar') && texto(contexto, 'ten-guardar') === 'Agregar renglón');

    // Se guarda, pero la relectura se corta: la memoria queda con lo guardado, no con lo viejo.
    const corte = await abrirTenencia({tenencia: [{...editable, hasta: null}, tenencia('otra', {nombre: 'Otra ficticia'})]});
    const fetchSano = corte.win.fetch;
    corte.win.fetch = (u, op) => (!op || !op.method || op.method === 'GET') && String(u).includes('/rest/v1/')
      ? Promise.reject(new TypeError('sin red')) : fetchSano(u, op);
    const finCorte = corte.doc.querySelector('[data-fin-tenencia="edicion"]');
    clic(corte, finCorte.previousElementSibling);
    editar(corte);
    finCorte.elements.hasta.value = '2026-09-30';
    enviar(corte, finCorte);
    chequear('Con una edición abierta no se termina ni se anula otro renglón', parchesEdicion(corte).length === 0 &&
      /Guardá o cancelá/.test(texto(corte, 'ten-mensaje')));
    $(corte, 'ten-obs').value = 'Escrito ficticio';
    clic(corte, corte.doc.querySelector('[data-anular-tenencia="otra"]'));
    chequear('Anular otro renglón no pierde lo escrito en la edición', parchesEdicion(corte).length === 0 &&
      valorTen(corte, 'obs') === 'Escrito ficticio');
    clic(corte, $(corte, 'ten-cancelar'));
    enviar(corte, finCorte);
    await esperar(() => /No se pudieron actualizar/.test(texto(corte, 'aviso')));
    await esperar(() => !$(corte, 'ten-guardar').disabled);
    editar(corte);
    chequear('Si falla la relectura, Editar muestra la salida recién guardada', valorTen(corte, 'hasta') === '2026-09-30' &&
      parchesEdicion(corte).length === 1);
    $(corte, 'ten-obs').value = 'Nota nueva';
    enviar(corte, $(corte, 'form-tenencia'));
    await esperar(() => parchesEdicion(corte).length === 2 && !visible(corte, 'ten-cancelar'));
    chequear('Y guardar no borra esa salida; la edición se cierra y avisa', parchesEdicion(corte)[1].body.hasta === '2026-09-30' &&
      /guardados.*No se pudieron actualizar/.test(texto(corte, 'ten-mensaje')));

    for (const [opciones, mensaje] of [[{prohibidoEscribir: true}, /403/], [{tenenciaVacia: true}, /NO se guardó/]]) {
      const x = await abrirTenencia({...opciones, tenencia: [primero]});
      llenarTenencia(x);
      enviar(x, $(x, 'form-tenencia'));
      await esperar(() => mensaje.test(texto(x, 'aviso')));
      chequear('Tenencia avisa por alta fallida ' + mensaje, mensaje.test(texto(x, 'aviso')) &&
        !texto(x, 'tenencia-lista').includes('Lote de prueba'));
      await esperar(() => !x.doc.querySelector('[data-anular-tenencia]').disabled);
      clic(x, x.doc.querySelector('[data-anular-tenencia]'));
      await esperar(() => /No se anuló/.test(texto(x, 'aviso')));
      chequear('Tenencia mantiene la fila al fallar el PATCH ' + mensaje, /No se anuló/.test(texto(x, 'aviso')) &&
        mensaje.test(texto(x, 'aviso')) && texto(x, 'tenencia-lista').includes('Primera fracción'));
      const e = await abrirTenencia({...opciones, tenencia: [editable]});
      editar(e);
      $(e, 'ten-obs').value = 'Cambio ficticio sin guardar';
      enviar(e, $(e, 'form-tenencia'));
      await esperar(() => mensaje.test(texto(e, 'ten-mensaje')));
      chequear('Editar conserva lo escrito y el modo edición ante ' + mensaje, parchesEdicion(e).length === 1 &&
        valorTen(e, 'obs') === 'Cambio ficticio sin guardar' && seleccionTen(e) === 'Prueba|Potrero anterior' &&
        visible(e, 'ten-cancelar') && /Editar:/.test(texto(e, 'ten-titulo')) &&
        texto(e, 'ten-mensaje') === texto(e, 'aviso'));
    }

  }

  // Errores de JS en cualquier escena.
  const errores = abiertas.reduce((s, x) => s.concat(x.errores), []);
  chequear('no hubo errores de JavaScript en la página', errores.length === 0, errores.slice(0, 3).join(' | '));

  for (const x of abiertas) { try { x.win.close(); } catch (e) { /* ya cerrada */ } }

  console.log('');
  console.log((total - fallas) + ' OK, ' + fallas + ' MAL (de ' + total + ')');
  if (fallas) { console.log('Gestión (página): hay fallas.'); process.exit(1); }
  console.log('Gestión (página): todo OK.');
})().catch(e => { console.error('Error inesperado:', e); process.exit(1); });
