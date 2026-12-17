// Sección "Archivo de la factura" del detalle: subir, ver y anular el PDF,
// JPG o PNG de la factura, uno vigente por factura (requisitos.md; decisiones
// de la autora, 16/12/2026).
// El archivo va directo al depósito privado con un permiso que da la API, y
// después la API lo revisa y lo registra. Para verlo, la API da un enlace que
// vence en 60 segundos. Aquí se revisa antes de subir solo para avisar rápido:
// la que decide es la API.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;

  const DEPOSITO = 'adjuntos';
  const BYTES_POR_KB = 1024;
  const BYTES_POR_MB = 1024 * BYTES_POR_KB;
  const TAMANO_MAXIMO = 10 * BYTES_POR_MB;
  const TIPOS_ACEPTADOS = ['application/pdf', 'image/jpeg', 'image/png'];
  const AVISO_ANULAR = 'No se borra: pasa a "anulados", con el motivo y quién lo anuló, y ya no se puede abrir. Después puede subir el archivo correcto.';

  let empresa = null;
  let factura = null;
  let alCambiarLista = null; // recarga la lista de facturas, para el clip
  let consultaActual = 0; // descarta respuestas viejas si se abre otra factura

  function rutaDeAdjuntos() {
    return '/api/facturas/' + encodeURIComponent(factura.id) + '/adjuntos';
  }

  function preparar() {
    $('boton-subir-adjunto').addEventListener('click', function () { $('campo-adjunto').click(); });
    $('boton-ver-anulados').addEventListener('click', alternarAnulados);
    // subir maneja y muestra sus propios errores.
    $('campo-adjunto').addEventListener('change', function () { void subir(); });
  }

  async function abrir(empresaActual, facturaElegida, alCambiar) {
    empresa = empresaActual;
    factura = facturaElegida;
    alCambiarLista = alCambiar;
    mostrarError('');
    await cargar();
  }

  // Después de subir o anular: el archivo aquí y el clip en la lista.
  async function despuesDeCambiar() {
    await Promise.all([cargar(), alCambiarLista()]);
  }

  // Se puede subir solo si la factura no está anulada (solo se ven los que
  // ya tenía) y no tiene un archivo vigente: uno por factura (decisión de la
  // autora, 16/12/2026). Para cambiarlo, se anula el actual.
  function permitirSubir(hayVigente) {
    $('boton-subir-adjunto').hidden = factura.estado === 'ANULADA' || hayVigente;
  }

  // ---------- Lista ----------

  async function cargar() {
    const consulta = ++consultaActual;
    P.mostrarEstado('estado-adjuntos', 'Cargando…');
    $('lista-adjuntos').replaceChildren();
    $('boton-subir-adjunto').hidden = true; // hasta saber si ya tiene uno
    pintarAnulados([]);

    try {
      const adjuntos = await P.api(rutaDeAdjuntos() + '?' + new URLSearchParams({ empresa_id: empresa.id }));
      if (consulta !== consultaActual) return;
      const vigentes = adjuntos.filter(function (adjunto) { return !adjunto.anulado_at; });
      const anulados = adjuntos.filter(function (adjunto) { return adjunto.anulado_at; });

      $('lista-adjuntos').replaceChildren.apply($('lista-adjuntos'), vigentes.map(itemDeAdjunto));
      P.mostrarEstado('estado-adjuntos', vigentes.length === 0 ? 'Esta factura no tiene archivo.' : '');
      pintarAnulados(anulados);
      permitirSubir(vigentes.length > 0);
    } catch (error) {
      if (consulta !== consultaActual) return;
      P.mostrarEstado('estado-adjuntos', error.message);
    }
  }

  // Los anulados no se borran (decisión de la autora, 16/12/2026): quedan
  // plegados debajo, para que lo vigente sea lo primero que se ve.
  function pintarAnulados(anulados) {
    const boton = $('boton-ver-anulados');
    const lista = $('lista-adjuntos-anulados');
    lista.replaceChildren.apply(lista, anulados.map(itemDeAdjunto));
    lista.hidden = true;
    boton.hidden = anulados.length === 0;
    boton.setAttribute('aria-expanded', 'false');
    boton.textContent = textoDeAnulados(anulados.length, false);
  }

  function textoDeAnulados(cantidad, abiertos) {
    const cuantos = cantidad === 1 ? '1 anulado' : cantidad + ' anulados';
    return (abiertos ? 'Ocultar ' : 'Ver ') + cuantos;
  }

  function alternarAnulados() {
    const boton = $('boton-ver-anulados');
    const lista = $('lista-adjuntos-anulados');
    lista.hidden = !lista.hidden;
    boton.setAttribute('aria-expanded', String(!lista.hidden));
    boton.textContent = textoDeAnulados(lista.children.length, !lista.hidden);
  }

  function textoDeTamano(bytes) {
    if (bytes < BYTES_POR_MB) return Math.max(1, Math.round(bytes / BYTES_POR_KB)) + ' KB';
    return (bytes / BYTES_POR_MB).toFixed(1) + ' MB';
  }

  function itemDeAdjunto(adjunto) {
    const li = document.createElement('li');
    li.className = 'movimiento' + (adjunto.anulado_at ? ' movimiento-anulado' : '');

    const texto = document.createElement('div');
    const nombre = document.createElement('strong');
    nombre.textContent = adjunto.nombre_archivo;
    const detalle = document.createElement('small');
    detalle.textContent = textoDeTamano(adjunto.tamano_bytes) + ' · ' +
      P.formatoFecha(adjunto.created_at.slice(0, 10)) +
      (adjunto.registrado_por ? ' · Subió ' + adjunto.registrado_por : '');
    texto.append(nombre, detalle);

    li.append(texto, accionesDeAdjunto(adjunto));
    return li;
  }

  // Uno anulado muestra su motivo; uno activo, los botones Ver y Anular.
  function accionesDeAdjunto(adjunto) {
    if (adjunto.anulado_at) {
      const motivo = document.createElement('small');
      motivo.className = 'movimiento-motivo';
      motivo.textContent = 'Anulado: ' + adjunto.motivo_anulacion;
      return motivo;
    }

    const acciones = document.createElement('div');
    acciones.className = 'acciones-adjunto';
    acciones.append(
      P.botonChico('Ver', 'Ver ' + adjunto.nombre_archivo, function () { void ver(adjunto); }),
      P.botonChico('Anular', 'Anular ' + adjunto.nombre_archivo, function () { anular(adjunto); })
    );
    return acciones;
  }

  // ---------- Ver ----------

  // La pestaña se abre en el mismo clic (si no, el navegador la bloquea) y
  // recibe la dirección cuando llega el enlace firmado.
  async function ver(adjunto) {
    mostrarError('');
    const pestana = window.open('', '_blank');
    try {
      const { url } = await P.api(rutaDeAdjuntos() + '/' + encodeURIComponent(adjunto.id) + '/enlace?' +
        new URLSearchParams({ empresa_id: empresa.id }));
      if (!pestana) {
        mostrarError('El navegador bloqueó la pestaña nueva. Permita las ventanas emergentes de este sitio.');
        return;
      }
      pestana.opener = null;
      pestana.location.href = url;
    } catch (error) {
      if (pestana) pestana.close();
      mostrarError(error.message);
    }
  }

  // ---------- Anular ----------

  function anular(adjunto) {
    window.Anular.abrir({
      titulo: 'Anular archivo',
      detalle: adjunto.nombre_archivo + ' (' + textoDeTamano(adjunto.tamano_bytes) + ').',
      aviso: AVISO_ANULAR,
      textoBoton: 'Anular archivo',
      url: rutaDeAdjuntos() + '/' + encodeURIComponent(adjunto.id) + '/anular',
      empresaId: empresa.id,
      alAnular: despuesDeCambiar
    });
  }

  // ---------- Subir ----------

  function problemaDelArchivo(archivo) {
    if (!TIPOS_ACEPTADOS.includes(archivo.type)) return 'Solo se aceptan archivos PDF, JPG o PNG';
    if (archivo.size === 0) return 'El archivo está vacío';
    if (archivo.size > TAMANO_MAXIMO) return 'El archivo pasa de 10 MB';
    return null;
  }

  // 1. Permiso de la API · 2. subida directa al depósito · 3. la API lo registra.
  async function subirArchivo(archivo) {
    const permiso = await P.api(rutaDeAdjuntos() + '/subida', {
      metodo: 'POST',
      cuerpo: { empresa_id: empresa.id, nombre_archivo: archivo.name, mime_type: archivo.type, tamano_bytes: archivo.size }
    });

    const cliente = await window.Sesion.obtenerCliente();
    const { error } = await cliente.storage.from(DEPOSITO)
      .uploadToSignedUrl(permiso.ruta, permiso.token, archivo, { contentType: archivo.type });
    if (error) throw new Error('No se pudo subir el archivo. Revise su conexión e intente de nuevo.');

    await P.api(rutaDeAdjuntos(), {
      metodo: 'POST',
      cuerpo: { empresa_id: empresa.id, ruta: permiso.ruta, nombre_archivo: archivo.name }
    });
  }

  async function subir() {
    const campo = $('campo-adjunto');
    const archivo = campo.files[0];
    campo.value = ''; // así se puede volver a elegir el mismo archivo
    if (!archivo) return;

    mostrarError('');
    const problema = problemaDelArchivo(archivo);
    if (problema) {
      mostrarError(problema);
      return;
    }

    // Desactivado mientras sube: un doble clic no sube dos veces.
    const boton = $('boton-subir-adjunto');
    boton.disabled = true;
    P.mostrarEstado('estado-adjuntos', 'Subiendo ' + archivo.name + '…');
    try {
      await subirArchivo(archivo);
      await despuesDeCambiar();
    } catch (error) {
      P.mostrarEstado('estado-adjuntos', '');
      mostrarError(error.message);
    } finally {
      boton.disabled = false;
    }
  }

  function mostrarError(texto) {
    $('error-adjunto').textContent = texto;
    $('error-adjunto').hidden = texto === '';
  }

  window.AdjuntosFactura = { preparar, abrir };
})();
