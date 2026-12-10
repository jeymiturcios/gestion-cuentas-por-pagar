// Diálogo "Anular factura". La factura no se borra: queda anulada, con el
// motivo (obligatorio) y quién la anuló, que el servidor toma de la sesión.
(function () {
  const $ = function (id) { return document.getElementById(id); };

  let empresa = null;
  let factura = null;
  let alAnular = function () {};

  function preparar(opciones) {
    alAnular = opciones.alAnular;
    $('formulario-anular').addEventListener('submit', anular);
    $('boton-cancelar-anular').addEventListener('click', cerrar);
  }

  function abrir(empresaActual, facturaElegida) {
    empresa = empresaActual;
    factura = facturaElegida;

    $('formulario-anular').reset();
    $('anular-detalle').textContent = 'Factura ' + factura.numero_factura + ' de ' + (factura.proveedor || 'proveedor') +
      ' por ' + window.Portal.formatoMonto(factura.total, factura.moneda) + '.';
    mostrarError('');

    $('dialogo-anular').showModal();
  }

  function cerrar() {
    $('dialogo-anular').close();
  }

  async function anular(evento) {
    evento.preventDefault();
    const boton = $('boton-confirmar-anular');

    // Desactivado mientras se envía: un doble clic no manda dos anulaciones.
    boton.disabled = true;
    mostrarError('');

    try {
      await window.Portal.api('/api/facturas/' + encodeURIComponent(factura.id) + '/anular', {
        metodo: 'POST',
        cuerpo: { empresa_id: empresa.id, motivo: $('campo-motivo-anulacion').value.trim() }
      });
      cerrar();
      await alAnular();
    } catch (error) {
      mostrarError(error.message);
    } finally {
      boton.disabled = false;
    }
  }

  function mostrarError(texto) {
    $('error-anular').textContent = texto;
    $('error-anular').hidden = texto === '';
  }

  window.AnularFactura = { preparar, abrir };
})();
