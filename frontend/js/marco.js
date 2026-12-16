// Marco común de todas las pantallas del portal: pantalla de carga, barra
// superior y menú. Está en un solo lugar para que cada página no repita el
// mismo HTML y para que una sección nueva del menú se agregue una sola vez.
// Todo el HTML de aquí es fijo: no lleva ningún dato de la usuaria.
(function () {
  const ICONOS = {
    marca: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
    empresa: '<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
    salir: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    inicio: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    proveedores: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/>',
    facturas: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    pagos: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
    vencimientos: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    reportes: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'
  };

  // Una sección sin ruta todavía no existe: se muestra como "Pronto".
  const SECCIONES = [
    { nombre: 'Inicio', icono: 'inicio', ruta: '/inicio' },
    { nombre: 'Proveedores', icono: 'proveedores', ruta: '/admin' },
    { nombre: 'Facturas', icono: 'facturas', ruta: '/facturas' },
    { nombre: 'Pagos', icono: 'pagos', ruta: '/pagos' },
    { nombre: 'Vencimientos', icono: 'vencimientos', ruta: '/vencimientos' },
    { nombre: 'Reportes', icono: 'reportes', ruta: '/reportes' }
  ];

  const PANTALLA_CARGA =
    '<span class="girador" aria-hidden="true"></span>' +
    '<p id="texto-carga">Verificando sesión…</p>' +
    '<a id="enlace-login" class="boton boton-primario" href="/" hidden>Ir a iniciar sesión</a>';

  const BARRA =
    '<a class="marca" href="/inicio" aria-label="Cuentas por Pagar, portal">' +
      '<span class="marca-icono" aria-hidden="true"><svg viewBox="0 0 24 24">' + ICONOS.marca + '</svg></span>' +
      '<span class="marca-texto"><strong>Cuentas por Pagar</strong><small>Gestión financiera</small></span>' +
    '</a>' +
    '<div class="portal-acciones">' +
      '<label class="selector-empresa">' +
        '<span class="visualmente-oculto">Empresa</span>' +
        icono('empresa') +
        '<select id="selector-empresa"></select>' +
      '</label>' +
      '<div class="usuaria">' +
        '<span id="avatar" class="avatar" aria-hidden="true"></span>' +
        '<span id="correo-usuaria" class="usuaria-correo"></span>' +
      '</div>' +
      '<button id="boton-salir" class="boton boton-borde" type="button">' + icono('salir') + '<span>Salir</span></button>' +
    '</div>';

  function icono(nombre) {
    return '<svg aria-hidden="true" viewBox="0 0 24 24">' + ICONOS[nombre] + '</svg>';
  }

  // Con cleanUrls la ruta llega como /facturas; en local puede llegar como /facturas.html.
  function rutaActual() {
    return window.location.pathname.replace(/\.html$/, '');
  }

  function itemDelMenu(seccion) {
    if (!seccion.ruta) {
      return '<span class="portal-item" aria-disabled="true">' + icono(seccion.icono) +
        seccion.nombre + ' <em>Pronto</em></span>';
    }
    const activa = seccion.ruta === rutaActual();
    return '<a class="portal-item' + (activa ? ' activo' : '') + '" href="' + seccion.ruta + '"' +
      (activa ? ' aria-current="page"' : '') + '>' + icono(seccion.icono) + seccion.nombre + '</a>';
  }

  function crear(etiqueta, atributos, html) {
    const elemento = document.createElement(etiqueta);
    Object.keys(atributos).forEach(function (nombre) { elemento.setAttribute(nombre, atributos[nombre]); });
    elemento.innerHTML = html;
    return elemento;
  }

  function armarMarco() {
    document.body.prepend(crear('div', {
      id: 'pantalla-carga', class: 'pantalla-carga', role: 'status', 'aria-live': 'polite'
    }, PANTALLA_CARGA));

    document.getElementById('portal').prepend(crear('header', { class: 'portal-barra' }, BARRA));

    document.querySelector('.portal-cuerpo').prepend(crear('nav', {
      class: 'portal-menu', 'aria-label': 'Secciones del portal'
    }, '<p class="portal-menu-titulo">Menú principal</p>' + SECCIONES.map(itemDelMenu).join('')));
  }

  armarMarco();
})();
