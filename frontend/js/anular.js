// Diálogo "Anular", el mismo para facturas, recargos y notas de crédito.
// Nada se borra: queda anulado, con el motivo (obligatorio) y quién lo anuló,
// que el servidor toma de la sesión.
(function () {
  const $ = function (id) { return document.getElementById(id); };

  let pedido = null; // { url, empresaId, alAnular }

  $('formulario-anular').addEventListener('submit', anular);
  $('boton-cancelar-anular').addEventListener('click', cerrar);

  // opciones: { titulo, detalle, aviso, textoBoton, url, empresaId, alAnular }
  function abrir(opciones) {
    pedido = opciones;

    $('formulario-anular').reset();
    $('titulo-dialogo-anular').textContent = opciones.titulo;
    $('anular-detalle').textContent = opciones.detalle;
    $('anular-aviso').textContent = opciones.aviso;
    $('boton-confirmar-anular').textContent = opciones.textoBoton;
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
      await window.Portal.api(pedido.url, {
        metodo: 'POST',
        cuerpo: { empresa_id: pedido.empresaId, motivo: $('campo-motivo-anulacion').value.trim() }
      });
      cerrar();
      await pedido.alAnular();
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

  window.Anular = { abrir };
})();
