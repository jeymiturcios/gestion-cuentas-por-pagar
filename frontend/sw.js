// Service worker de Cuentas por Pagar.
// Regla principal: solo se guarda la "cascara" del sitio (HTML, CSS, JS, iconos).
// Nunca se guardan respuestas de /api ni de Supabase: son datos financieros
// y deben venir siempre frescos del servidor y con sesion.

const VERSION = 'cxp-v1';

const PRECARGA = [
  '/',
  '/login',
  '/admin',
  '/offline',
  '/css/estilos.css',
  '/js/sesion.js',
  '/js/login.js',
  '/js/admin.js',
  '/vendor/supabase-2.119.2.js',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/iconos/icono.svg',
  '/iconos/icono-192.png',
  '/iconos/icono-512.png'
];

self.addEventListener('install', function (evento) {
  evento.waitUntil(
    caches.open(VERSION)
      .then(function (cache) { return cache.addAll(PRECARGA); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (evento) {
  evento.waitUntil(
    caches.keys()
      .then(function (nombres) {
        return Promise.all(nombres
          .filter(function (nombre) { return nombre !== VERSION; })
          .map(function (nombre) { return caches.delete(nombre); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (evento) {
  const peticion = evento.request;
  const url = new URL(peticion.url);

  // Solo GET de nuestro propio dominio; Supabase y otros dominios pasan directo.
  if (peticion.method !== 'GET' || url.origin !== self.location.origin) return;

  // La API nunca pasa por la cache.
  if (url.pathname.startsWith('/api/')) return;

  // Paginas: primero la red (siempre la version nueva); sin red, la copia guardada.
  if (peticion.mode === 'navigate') {
    evento.respondWith(
      fetch(peticion)
        .then(function (respuesta) {
          const copia = respuesta.clone();
          if (respuesta.ok) caches.open(VERSION).then(function (cache) { cache.put(peticion, copia); });
          return respuesta;
        })
        .catch(function () {
          return caches.match(peticion).then(function (guardada) {
            return guardada || caches.match('/offline');
          });
        })
    );
    return;
  }

  // Archivos estaticos: se responde con la copia y se actualiza en segundo plano.
  evento.respondWith(
    caches.match(peticion).then(function (guardada) {
      const deRed = fetch(peticion)
        .then(function (respuesta) {
          if (respuesta.ok) {
            const copia = respuesta.clone();
            caches.open(VERSION).then(function (cache) { cache.put(peticion, copia); });
          }
          return respuesta;
        })
        .catch(function () { return guardada; });
      return guardada || deRed;
    })
  );
});
