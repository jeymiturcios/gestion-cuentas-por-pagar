(async function () {
  const $ = function (id) { return document.getElementById(id); };
  const CLAVE_EMPRESA = 'cxp.empresa';
  const DIAS_AVISO_CAI = 30; // Pendiente de confirmar con la cliente.

  const CACHE_DATOS = 'cxp-datos-v1'; // el mismo nombre que usa sw.js (ADR-007)

  const formatoFecha = new Intl.DateTimeFormat('es-HN', { day: '2-digit', month: 'short', year: 'numeric' });
  const formatoFechaHora = new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short' });

  let sesion = null;
  let proveedores = [];

  // ---------- 1. Sin sesión no se muestra nada ----------

  function irAlLogin() {
    window.location.replace('/');
  }

  // Los datos guardados para leer sin conexión no deben quedar en el
  // dispositivo cuando la sesión termina.
  function borrarDatosGuardados() {
    if (!('caches' in window)) return Promise.resolve();
    return caches.delete(CACHE_DATOS).catch(function () { /* sin caché que borrar */ });
  }

  // Si la respuesta vino de la copia guardada, sw.js le pone X-Guardado-En.
  function avisoSinConexion(guardadoEn) {
    const aviso = $('aviso-sin-conexion');
    if (guardadoEn) {
      aviso.textContent = 'Sin conexión: mostrando datos guardados el ' +
        formatoFechaHora.format(new Date(guardadoEn)) + ' · Solo lectura';
      aviso.hidden = false;
    } else if (navigator.onLine) {
      aviso.hidden = true;
    }
  }

  function falloDeCarga(texto) {
    $('texto-carga').textContent = texto;
    $('enlace-login').hidden = false;
    document.querySelector('.girador').hidden = true;
  }

  try {
    sesion = await window.Sesion.obtenerSesion();
  } catch (e) {
    falloDeCarga('No se pudo verificar la sesión. Intente de nuevo en unos minutos.');
    return;
  }

  if (!sesion) {
    irAlLogin();
    return;
  }

  const cliente = await window.Sesion.obtenerCliente();
  cliente.auth.onAuthStateChange(function (evento, nuevaSesion) {
    if (!nuevaSesion) irAlLogin();
    else sesion = nuevaSesion;
  });

  async function api(ruta) {
    const respuesta = await fetch(ruta, {
      headers: { Authorization: 'Bearer ' + sesion.access_token, Accept: 'application/json' }
    });

    if (respuesta.status === 401) {
      await borrarDatosGuardados();
      await window.Sesion.cerrarSesion();
      irAlLogin();
      throw new Error('Sesion vencida');
    }

    if (!respuesta.ok) throw new Error('La API respondio ' + respuesta.status);
    avisoSinConexion(respuesta.headers.get('X-Guardado-En'));
    return respuesta.json();
  }

  // ---------- 2. Datos de la usuaria y sus empresas ----------

  const correo = sesion.user.email || '';
  $('correo-usuaria').textContent = correo;
  $('avatar').textContent = correo.slice(0, 2).toUpperCase();

  let empresas;
  try {
    empresas = await api('/api/empresas');
  } catch (e) {
    falloDeCarga('No se pudieron cargar sus empresas.');
    return;
  }

  $('pantalla-carga').hidden = true;
  $('portal').hidden = false;

  if (empresas.length === 0) {
    $('selector-empresa').disabled = true;
    mostrarEstado('Su cuenta todavía no tiene empresas asignadas. Pídale acceso al administrador.');
    return;
  }

  const selector = $('selector-empresa');
  empresas.forEach(function (empresa) {
    const opcion = document.createElement('option');
    opcion.value = empresa.id;
    opcion.textContent = empresa.nombre_comercial;
    selector.appendChild(opcion);
  });

  const guardada = localStorage.getItem(CLAVE_EMPRESA);
  if (guardada && empresas.some(function (e) { return e.id === guardada; })) {
    selector.value = guardada;
  }

  selector.addEventListener('change', function () {
    localStorage.setItem(CLAVE_EMPRESA, selector.value);
    void cargarProveedores(); // maneja sus propios errores y los muestra en la tabla
  });

  $('buscador').addEventListener('input', pintar);

  $('boton-salir').addEventListener('click', async function () {
    localStorage.removeItem(CLAVE_EMPRESA);
    await borrarDatosGuardados();
    await window.Sesion.cerrarSesion();
    window.location.replace('/');
  });

  // Al volver la conexión se piden los datos frescos y el aviso desaparece.
  window.addEventListener('online', function () { void cargarProveedores(); });
  window.addEventListener('offline', function () {
    const aviso = $('aviso-sin-conexion');
    if (aviso.hidden) {
      aviso.textContent = 'Sin conexión: lo que ve puede no estar al día. Solo lectura.';
      aviso.hidden = false;
    }
  });

  await cargarProveedores();

  // ---------- 3. Proveedores ----------

  async function cargarProveedores() {
    // El id que viaja a la API sale de la lista que entregó el servidor, no del
    // <select>: un valor manipulado en la página no llega a armar la URL.
    const empresa = empresas.find(function (e) { return e.id === selector.value; });
    proveedores = [];
    $('cuerpo-tabla').replaceChildren();
    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }
    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando proveedores…');

    try {
      proveedores = await api('/api/proveedores?' + new URLSearchParams({ empresa_id: empresa.id }));
      pintar();
    } catch (e) {
      mostrarEstado('No se pudieron cargar los proveedores. Intente de nuevo.');
    }
  }

  function estadoCai(fechaLimite) {
    if (!fechaLimite) return { texto: 'Sin CAI', clase: 'pill-gris', grupo: 'vencido' };

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const limite = new Date(fechaLimite + 'T00:00:00');
    const dias = Math.round((limite - hoy) / 86400000);

    if (dias < 0) return { texto: 'Vencido', clase: 'pill-rojo', grupo: 'vencido' };
    if (dias <= DIAS_AVISO_CAI) {
      return { texto: dias === 0 ? 'Vence hoy' : 'Vence en ' + dias + (dias === 1 ? ' día' : ' días'), clase: 'pill-naranja', grupo: 'por-vencer' };
    }
    return { texto: 'Vigente', clase: 'pill-verde', grupo: 'vigente' };
  }

  function celda(etiqueta, principal, secundario) {
    const td = document.createElement('td');
    td.dataset.etiqueta = etiqueta;
    const fuerte = document.createElement('span');
    fuerte.className = 'celda-principal';
    fuerte.textContent = principal || '—';
    td.appendChild(fuerte);
    if (secundario) {
      const sub = document.createElement('span');
      sub.className = 'celda-secundaria';
      sub.textContent = secundario;
      td.appendChild(sub);
    }
    return td;
  }

  function pintar() {
    const termino = $('buscador').value.trim().toLowerCase();
    const visibles = proveedores.filter(function (p) {
      return [p.razon_social, p.nombre_comercial, p.rtn]
        .some(function (valor) { return (valor || '').toLowerCase().includes(termino); });
    });

    const conteo = { vigente: 0, 'por-vencer': 0, vencido: 0 };
    proveedores.forEach(function (p) { conteo[estadoCai(p.cai_fecha_limite).grupo] += 1; });
    $('kpi-total').textContent = proveedores.length;
    $('kpi-vigente').textContent = conteo.vigente;
    $('kpi-por-vencer').textContent = conteo['por-vencer'];
    $('kpi-vencido').textContent = conteo.vencido;
    $('contador').textContent = proveedores.length;

    const filas = visibles.map(function (p) {
      const estado = estadoCai(p.cai_fecha_limite);
      const tr = document.createElement('tr');

      tr.appendChild(celda('Proveedor', p.nombre_comercial, p.razon_social));
      tr.appendChild(celda('RTN', p.rtn));
      tr.appendChild(celda('Contacto', p.telefono, p.email));
      tr.appendChild(celda('CAI vence', p.cai_fecha_limite ? formatoFecha.format(new Date(p.cai_fecha_limite + 'T00:00:00')) : null));

      const tdEstado = document.createElement('td');
      tdEstado.dataset.etiqueta = 'Estado del CAI';
      const pill = document.createElement('span');
      pill.className = 'pill ' + estado.clase;
      pill.textContent = estado.texto;
      tdEstado.appendChild(pill);
      tr.appendChild(tdEstado);

      return tr;
    });

    $('cuerpo-tabla').replaceChildren.apply($('cuerpo-tabla'), filas);

    if (proveedores.length === 0) mostrarEstado('Esta empresa todavía no tiene proveedores registrados.');
    else if (visibles.length === 0) mostrarEstado('Ningún proveedor coincide con la búsqueda.');
    else mostrarEstado('');
  }

  function mostrarEstado(texto) {
    $('estado-tabla').textContent = texto;
    $('estado-tabla').hidden = texto === '';
  }
})().catch(function (error) {
  // Un error no previsto no debe dejar la pantalla de carga girando para siempre.
  console.error('No se pudo iniciar el portal:', error);
  document.getElementById('texto-carga').textContent = 'Ocurrió un error al abrir el portal. Recargue la página.';
  document.getElementById('enlace-login').hidden = false;
});
