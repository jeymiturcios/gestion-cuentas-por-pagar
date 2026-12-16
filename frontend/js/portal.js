// Arranque común de todas las pantallas del portal: sesión, empresas,
// botón Salir y avisos sin conexión. Cada pantalla llama Portal.iniciar()
// y solo se ocupa de sus propios datos.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const CLAVE_EMPRESA = 'cxp.empresa';
  const CACHE_DATOS = 'cxp-datos-v1'; // el mismo nombre que usa sw.js (ADR-007)
  const ESPERA_PARA_LIBERAR_MS = 1000; // el navegador ya empezó la descarga

  const formatoFechaCorta = new Intl.DateTimeFormat('es-HN', { day: '2-digit', month: 'short', year: 'numeric' });
  const formatoFechaHora = new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short' });
  const formatoNumero = new Intl.NumberFormat('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  let sesion = null;
  let empresas = [];

  // ---------- Sin sesión no se muestra nada ----------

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

  // ---------- Llamadas a la API ----------

  // Llama a la API con la sesión y traduce los errores en un mensaje para la
  // usuaria. Devuelve la respuesta tal cual: JSON (api) o un archivo (descargar).
  async function pedir(ruta, opciones) {
    const { metodo = 'GET', cuerpo, acepta = 'application/json' } = opciones || {};
    const encabezados = { Authorization: 'Bearer ' + sesion.access_token, Accept: acepta };
    if (cuerpo !== undefined) encabezados['Content-Type'] = 'application/json';

    let respuesta;
    try {
      respuesta = await fetch(ruta, {
        method: metodo,
        headers: encabezados,
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
      });
    } catch (e) {
      // fetch solo falla así cuando no llegó al servidor (sin red, servidor caído).
      throw new Error('No hay conexión con el servidor. Revise su internet e intente de nuevo.');
    }

    if (respuesta.status === 401) {
      await borrarDatosGuardados();
      await window.Sesion.cerrarSesion();
      irAlLogin();
      throw new Error('Sesion vencida');
    }

    if (!respuesta.ok) {
      // La API explica el problema en { error }; ese texto es el que ve la usuaria.
      const datos = await respuesta.json().catch(function () { return {}; });
      throw new Error(datos.error || 'No se pudo completar la operación. Intente de nuevo.');
    }

    avisoSinConexion(respuesta.headers.get('X-Guardado-En'));
    return respuesta;
  }

  async function api(ruta, opciones) {
    return (await pedir(ruta, opciones)).json();
  }

  // Un archivo de la API (el Excel) necesita la sesión, por eso no es un
  // enlace común: se pide, se arma un enlace temporal y se hace clic.
  // El nombre del archivo lo pone el servidor.
  async function descargar(ruta) {
    const respuesta = await pedir(ruta, { acepta: '*/*' });
    const nombre = /filename="([^"]+)"/.exec(respuesta.headers.get('Content-Disposition') || '');
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(await respuesta.blob());
    enlace.download = nombre ? nombre[1] : 'reporte.xlsx';
    enlace.click();
    setTimeout(function () { URL.revokeObjectURL(enlace.href); }, ESPERA_PARA_LIBERAR_MS);
  }

  // El id que viaja a la API sale de la lista que entregó el servidor, no del
  // <select>: un valor manipulado en la página no llega a armar la URL.
  function empresaActual() {
    return empresas.find(function (e) { return e.id === $('selector-empresa').value; });
  }

  // ---------- Piezas de pantalla que comparten todas las tablas ----------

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

  // Botón chico de una fila (Detalle, Anular…). La etiqueta dice sobre qué
  // actúa, para quien usa lector de pantalla.
  function botonChico(texto, etiqueta, alHacerClic) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'boton boton-borde boton-chico';
    boton.textContent = texto;
    boton.setAttribute('aria-label', etiqueta);
    boton.addEventListener('click', alHacerClic);
    return boton;
  }

  // Lo anulado no se borra: en lugar del botón Anular muestra su motivo.
  function motivoDeAnulacion(motivo) {
    const span = document.createElement('span');
    span.className = 'celda-motivo';
    span.textContent = 'Motivo: ' + motivo;
    return span;
  }

  function mostrarEstado(idElemento, texto) {
    $(idElemento).textContent = texto;
    $(idElemento).hidden = texto === '';
  }

  function formatoFecha(fechaISO) {
    return fechaISO ? formatoFechaCorta.format(new Date(fechaISO + 'T00:00:00')) : '';
  }

  // Espacio que no se corta ( ): la "L" nunca queda en una línea y la cifra en otra.
  function formatoMonto(monto, moneda) {
    return (moneda === 'USD' ? '$ ' : 'L ') + formatoNumero.format(monto);
  }

  // Lempiras y dólares nunca se suman entre sí. Se suma en centavos enteros
  // por la misma razón que en el servidor: evitar errores de decimales.
  function sumarPorMoneda(lista, campo, moneda) {
    const centavos = lista
      .filter(function (fila) { return fila.moneda === moneda; })
      .reduce(function (suma, fila) { return suma + Math.round(fila[campo] * 100); }, 0);
    return centavos / 100;
  }

  // Totales que ya sumó el servidor ({ HNL, USD }): cada moneda por su lado,
  // solo las que tienen monto. Sin ningún monto se muestra L 0.00.
  function textoDeTotales(totales) {
    const conMonto = ['HNL', 'USD'].filter(function (moneda) { return totales[moneda] > 0; });
    if (conMonto.length === 0) return formatoMonto(0, 'HNL');
    return conMonto.map(function (moneda) { return formatoMonto(totales[moneda], moneda); }).join(' · ');
  }

  // La fecha de hoy en la hora de Honduras, como la escribe un <input type="date">.
  function hoyISO() {
    const hoy = new Date();
    const dosDigitos = function (n) { return String(n).padStart(2, '0'); };
    return hoy.getFullYear() + '-' + dosDigitos(hoy.getMonth() + 1) + '-' + dosDigitos(hoy.getDate());
  }

  // Un error no previsto no debe dejar la pantalla de carga girando para siempre.
  function mostrarFalloInesperado(error) {
    console.error('No se pudo iniciar el portal:', error);
    $('texto-carga').textContent = 'Ocurrió un error al abrir el portal. Recargue la página.';
    $('enlace-login').hidden = false;
  }

  // ---------- Arranque ----------

  async function iniciar(opciones) {
    const alCambiarEmpresa = opciones.alCambiarEmpresa;

    try {
      sesion = await window.Sesion.obtenerSesion();
    } catch (e) {
      falloDeCarga('No se pudo verificar la sesión. Intente de nuevo en unos minutos.');
      return false;
    }

    if (!sesion) {
      irAlLogin();
      return false;
    }

    const cliente = await window.Sesion.obtenerCliente();
    cliente.auth.onAuthStateChange(function (evento, nuevaSesion) {
      if (!nuevaSesion) irAlLogin();
      else sesion = nuevaSesion;
    });

    const correo = sesion.user.email || '';
    $('correo-usuaria').textContent = correo;
    $('avatar').textContent = correo.slice(0, 2).toUpperCase();

    try {
      empresas = await api('/api/empresas');
    } catch (e) {
      falloDeCarga('No se pudieron cargar sus empresas.');
      return false;
    }

    $('pantalla-carga').hidden = true;
    $('portal').hidden = false;

    const selector = $('selector-empresa');

    if (empresas.length === 0) {
      selector.disabled = true;
      mostrarEstado('estado-tabla', 'Su cuenta todavía no tiene empresas asignadas. Pídale acceso al administrador.');
      return false;
    }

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
      void alCambiarEmpresa(empresaActual()); // cada pantalla maneja y muestra sus errores
    });

    $('boton-salir').addEventListener('click', async function () {
      localStorage.removeItem(CLAVE_EMPRESA);
      await borrarDatosGuardados();
      await window.Sesion.cerrarSesion();
      window.location.replace('/');
    });

    // Al volver la conexión se piden los datos frescos y el aviso desaparece.
    window.addEventListener('online', function () { void alCambiarEmpresa(empresaActual()); });
    window.addEventListener('offline', function () {
      const aviso = $('aviso-sin-conexion');
      if (aviso.hidden) {
        aviso.textContent = 'Sin conexión: lo que ve puede no estar al día. Solo lectura.';
        aviso.hidden = false;
      }
    });

    await alCambiarEmpresa(empresaActual());
    return true;
  }

  window.Portal = {
    iniciar, api, descargar, empresaActual, celda, botonChico, motivoDeAnulacion, mostrarEstado,
    formatoFecha, formatoMonto, sumarPorMoneda, textoDeTotales, hoyISO, mostrarFalloInesperado
  };
})();