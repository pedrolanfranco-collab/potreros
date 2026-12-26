// Service worker de la página Gestión del ejercicio: cachea solo la app shell (index.html, calculo.js,
// datos-campos.js, proyeccion.js, manifest.json e iconos) para que la página abra y muestre la última versión vista sin señal.
//
// Por qué NO se cachean datos ni llamadas: la página muestra información económica del campo y tiene login de
// Supabase. Sin señal no hay datos: nada de eso se guarda en el celular ni se sirve desde caché. Por eso este
// worker nunca responde a Supabase (*.supabase.co), a POST/PATCH ni a nada de otro origen o fuera del alcance
// (/potreros/gestion/).
//
// Estrategia de la app shell: primero la red (así una versión nueva llega apenas hay señal) y, si no hay red,
// la copia guardada. CACHE se sube en cada cambio de la página, igual que la versión al lado del título (ver LEEME.md).
const CACHE = 'gestion-v1.10';
// Prefijo de las cachés de ESTA app. Todas las apps de potreros comparten origen: solo se borran las cachés
// propias de versiones viejas, nunca las de las otras apps.
const PREFIJO = CACHE.replace(/[0-9.]+$/, '');
const SHELL = ['index.html', 'calculo.js', 'datos-campos.js', 'proyeccion.js', 'manifest.json',
  'icon-48x48.png', 'icon-72x72.png', 'icon-96x96.png', 'icon-144x144.png', 'icon-192x192.png', 'icon-512x512.png'];
const ALCANCE = self.registration.scope;           // https://.../potreros/gestion/
const ORIGEN = new URL(ALCANCE).origin;            // el de la app (no depende de self.location)
const RUTA_ALCANCE = new URL(ALCANCE).pathname;    // /potreros/gestion/
// Lo que se precarga al instalar (mismo nombre que en las demás apps: lo revisa tests/probar_sw_offline.js).
const PRECACHE_URLS = ['.', ...SHELL];

// Clave de caché de una URL de la app shell, o null si esa URL no es parte de la shell.
// "" (la raíz del alcance) y "index.html" son la misma página, y la query (?campo=...) no cambia el archivo.
function claveShell(url){
  if (url.origin !== ORIGEN) return null;                         // nunca cross-origin
  if (/(^|\.)supabase\.co$/.test(url.hostname)) return null;     // nunca Supabase
  if (!url.pathname.startsWith(RUTA_ALCANCE)) return null;       // solo dentro del alcance
  const nombre = url.pathname.slice(RUTA_ALCANCE.length) || 'index.html';
  return SHELL.includes(nombre) ? ALCANCE + nombre : null;
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => Promise.all(
      // de a uno: si un archivo falla, los demás igual se guardan
      PRECACHE_URLS.map(n => cache.add(claveShell(new URL(n, ALCANCE)) || new URL(n, ALCANCE).href).catch(() => {}))
    )).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE && k.startsWith(PREFIJO)).map(k => caches.delete(k))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                  // nunca tocar POST/PATCH (escrituras a Supabase)
  const clave = claveShell(new URL(req.url));
  if (!clave) return;                                // todo lo demás pasa directo a la red sin tocarlo
  event.respondWith(
    fetch(req).then(resp => {
      if (resp && resp.status === 200) {
        caches.open(CACHE).then(cache => cache.put(clave, resp.clone()));
      }
      return resp;
    }).catch(() => caches.match(clave).then(cached => cached || new Response('Sin conexión', { status: 503 })))
  );
});
