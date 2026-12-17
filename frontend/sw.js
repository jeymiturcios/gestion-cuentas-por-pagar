// Service worker de Cuentas por Pagar (ver ADR-007).
//
// Frontera con internet:
//   - LEER sin conexion: si.  Se guarda la ultima respuesta de las consultas
//     de solo lectura (empresas y proveedores) y se muestra con su fecha.
//   - ESCRIBIR sin conexion: no.  Registrar o corregir datos siempre va
//     directo al servidor; si no hay red, falla y la usuaria lo ve.
//   - Los datos guardados se borran al cerrar sesion y al iniciar una nueva.

const CACHE_SITIO = 'cxp-v14';        // HTML, CSS, JS e iconos
const CACHE_DATOS = 'cxp-datos-v1';  // ultimas respuestas de solo lectura de la API
const CACHES_VALIDAS = [CACHE_SITIO, CACHE_DATOS];

const PRECARGA = [
  '/',
  '/admin',
  '/facturas',
  '/pagos',
  '/inicio',
  '/vencimientos',
  '/reportes',
  '/offline',
  '/css/estilos.css',
  '/js/sesion.js',
  '/js/login.js',
  '/js/admin.js',
  '/js/formulario-proveedor.js',
  '/js/cai-proveedor.js',
  '/js/marco.js',
  '/js/portal.js',
  '/js/facturas.js',
  '/js/formulario-factura.js',
  '/js/anular.js',
  '/js/adjuntos-factura.js',
  '/js/detalle-factura.js',
  '/js/pagos.js',
  '/js/formulario-pago.js',
  '/js/vencimientos.js',
  '/js/inicio.js',
  '/js/piezas-reporte.js',
  '/js/estado-cuenta.js',
  '/js/reportes.js',
  '/vendor/supabase-2.119.2.js',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/iconos/icono.svg',
  '/iconos/icono-192.png',
  '/iconos/icono-512.png'
];

// Unicas rutas de la API que se pueden leer sin conexion.
const API_DE_LECTURA = ['/api/config', '/api/empresas', '/api/proveedores', '/api/facturas', '/api/pagos', '/api/vencimientos', '/api/resumen',
  '/api/reportes/balances', '/api/reportes/pendientes', '/api/reportes/estado-cuenta'];

self.addEventListener('install', function (evento) {
  evento.waitUntil(
    caches.open(CACHE_SITIO)
      .then(function (cache) { return cache.addAll(PRECARGA); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (evento) {
  evento.waitUntil(
    caches.keys()
      .then(function (nombres) {
        return Promise.all(nombres
          .filter(function (nombre) { return CACHES_VALIDAS.indexOf(nombre) === -1; })
          .map(function (nombre) { return caches.delete(nombre); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

// Guardar en la caché es trabajo en segundo plano: se entrega a evento.waitUntil()
// para que el navegador no apague el service worker antes de terminar y para que
// la promesa nunca quede suelta.
function guardarEnCache(evento, nombreCache, peticion, copia) {
  evento.waitUntil(
    caches.open(nombreCache)
      .then(function (cache) { return cache.put(peticion, copia); })
      .catch(function () { /* sin espacio o sin permiso: se sigue sin copia */ })
  );
}

// Guarda una copia de la respuesta con la fecha en que se obtuvo.
function guardarConFecha(evento, peticion, respuesta) {
  evento.waitUntil(
    respuesta.blob().then(function (cuerpo) {
      const cabeceras = new Headers(respuesta.headers);
      cabeceras.set('X-Guardado-En', new Date().toISOString());
      guardarEnCache(evento, CACHE_DATOS, peticion, new Response(cuerpo, {
        status: respuesta.status,
        statusText: respuesta.statusText,
        headers: cabeceras
      }));
    })
  );
}

function sinConexion() {
  return new Response(JSON.stringify({ error: 'Sin conexion y sin datos guardados' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' }
  });
}

// Datos: primero la red; sin red, la ultima copia guardada (con su fecha).
function leerDatos(evento, peticion) {
  return fetch(peticion)
    .then(function (respuesta) {
      if (respuesta.ok) guardarConFecha(evento, peticion, respuesta.clone());
      return respuesta;
    })
    .catch(function () {
      return caches.open(CACHE_DATOS)
        .then(function (cache) { return cache.match(peticion, { ignoreVary: true }); })
        .then(function (guardada) { return guardada || sinConexion(); });
    });
}

self.addEventListener('fetch', function (evento) {
  const peticion = evento.request;
  const url = new URL(peticion.url);

  // Solo GET de nuestro propio dominio. Las escrituras (POST, PUT) y Supabase
  // pasan directo a la red: nunca se simulan ni se encolan sin conexion.
  if (peticion.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    if (API_DE_LECTURA.indexOf(url.pathname) !== -1) evento.respondWith(leerDatos(evento, peticion));
    return; // /api/health y cualquier otra ruta: solo red
  }

  // Paginas: primero la red (siempre la version nueva); sin red, la copia guardada.
  if (peticion.mode === 'navigate') {
    evento.respondWith(
      fetch(peticion)
        .then(function (respuesta) {
          if (respuesta.ok) guardarEnCache(evento, CACHE_SITIO, peticion, respuesta.clone());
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
          if (respuesta.ok) guardarEnCache(evento, CACHE_SITIO, peticion, respuesta.clone());
          return respuesta;
        })
        .catch(function () { return guardada; });
      // Si ya se respondio con la copia, la actualizacion sigue en segundo plano.
      evento.waitUntil(deRed);
      return guardada || deRed;
    })
  );
});
