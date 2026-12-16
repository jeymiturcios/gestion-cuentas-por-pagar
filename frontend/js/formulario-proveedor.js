// Diálogo "Registrar / Editar proveedor": la ficha completa (decisión 8 de la
// cliente). Lo obligatorio lo marca el HTML; el servidor lo vuelve a revisar
// todo y su mensaje es el que se muestra si algo no cuadra.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const PAIS_DE_UN_LOCAL = 'HN';

  // Campo del formulario → dato de la API. Los de texto vacíos se mandan
  // vacíos y el servidor los guarda como "sin dato".
  const CAMPOS_DE_TEXTO = {
    'campo-codigo': 'codigo',
    'campo-tipo': 'tipo',
    'campo-razon-social': 'razon_social',
    'campo-nombre-comercial': 'nombre_comercial',
    'campo-rtn': 'rtn',
    'campo-telefono': 'telefono',
    'campo-pbx': 'pbx',
    'campo-email': 'email',
    'campo-categoria': 'categoria',
    'campo-direccion': 'direccion',
    'campo-limite-moneda': 'limite_credito_moneda',
    'campo-centro-costo': 'centro_costo',
    'campo-contacto-nombre': 'contacto_nombre',
    'campo-contacto-telefono': 'contacto_telefono',
    'campo-contacto-email': 'contacto_email'
  };
  const CAMPOS_DE_NUMERO = {
    'campo-limite': 'limite_credito',
    'campo-plazo': 'plazo_credito_dias',
    'campo-descuento': 'descuento_porcentaje'
  };

  let empresa = null;
  let proveedor = null; // null: se registra uno nuevo
  let alGuardar = function () {};

  function preparar(opciones) {
    alGuardar = opciones.alGuardar;
    $('campo-tipo').addEventListener('change', ajustarAlTipo);
    $('formulario-proveedor').addEventListener('submit', function (evento) { void guardar(evento); });
    $('boton-cancelar-proveedor').addEventListener('click', cerrar);
  }

  // Sin proveedor, el formulario sale vacío para registrar uno nuevo.
  function abrir(empresaActual, proveedorElegido) {
    empresa = empresaActual;
    proveedor = proveedorElegido || null;

    $('formulario-proveedor').reset();
    $('titulo-dialogo-proveedor').textContent = proveedor ? 'Editar proveedor' : 'Registrar proveedor';
    $('campo-pais').value = PAIS_DE_UN_LOCAL;
    if (proveedor) llenar(proveedor);
    ajustarAlTipo();
    window.Portal.mostrarEstado('error-proveedor', '');

    $('dialogo-proveedor').showModal();
  }

  function cerrar() {
    $('dialogo-proveedor').close();
  }

  function llenar(p) {
    Object.keys(CAMPOS_DE_TEXTO).forEach(function (id) { $(id).value = p[CAMPOS_DE_TEXTO[id]] || ''; });
    Object.keys(CAMPOS_DE_NUMERO).forEach(function (id) {
      const valor = p[CAMPOS_DE_NUMERO[id]];
      $(id).value = valor === null || valor === undefined ? '' : valor;
    });
    $('campo-pais').value = p.codigo_pais || PAIS_DE_UN_LOCAL;
  }

  // Un local usa RTN de 14 dígitos; un extranjero, el NIT de su país, libre
  // (decisión de la autora, 15/12/2026).
  function ajustarAlTipo() {
    const local = $('campo-tipo').value === 'LOCAL';
    $('etiqueta-rtn').textContent = local ? 'RTN' : 'NIT o identificación fiscal';
    $('ayuda-rtn').textContent = local ? '(14 dígitos)' : '(como lo usa su país)';
    if (local) $('campo-rtn').setAttribute('pattern', '\\d{14}');
    else $('campo-rtn').removeAttribute('pattern');
  }

  function leerFormulario() {
    const datos = { empresa_id: empresa.id, codigo_pais: $('campo-pais').value.trim().toUpperCase() };
    Object.keys(CAMPOS_DE_TEXTO).forEach(function (id) { datos[CAMPOS_DE_TEXTO[id]] = $(id).value.trim(); });
    Object.keys(CAMPOS_DE_NUMERO).forEach(function (id) {
      datos[CAMPOS_DE_NUMERO[id]] = $(id).value === '' ? null : Number($(id).value);
    });
    return datos;
  }

  async function guardar(evento) {
    evento.preventDefault();
    const boton = $('boton-guardar-proveedor');

    // Desactivado mientras se envía: un doble clic no registra dos veces.
    boton.disabled = true;
    window.Portal.mostrarEstado('error-proveedor', '');

    try {
      await window.Portal.api(proveedor ? '/api/proveedores/' + encodeURIComponent(proveedor.id) : '/api/proveedores', {
        metodo: proveedor ? 'PUT' : 'POST',
        cuerpo: leerFormulario()
      });
      cerrar();
      await alGuardar();
    } catch (error) {
      window.Portal.mostrarEstado('error-proveedor', error.message);
    } finally {
      boton.disabled = false;
    }
  }


  window.FormularioProveedor = { preparar, abrir };
})();
