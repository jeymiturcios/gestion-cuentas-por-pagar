// Diálogo "Anular", el mismo para facturas, pagos, recargos y notas de crédito.
// Nada se borra: queda anulado, con el motivo (obligatorio) y quién lo anuló,
// que el servidor toma de la sesión.
// El diálogo se crea aquí, para no repetirlo en el HTML de cada pantalla.
(function () {
  const $ = function (id) { return document.getElementById(id); };

  const MARCADO = [
    '<dialog id="dialogo-anular" class="dialogo" aria-labelledby="titulo-dialogo-anular">',
    '  <form id="formulario-anular" class="dialogo-formulario">',
    '    <h2 id="titulo-dialogo-anular">Anular</h2>',
    '    <p id="anular-detalle" class="portal-sub"></p>',
    '    <p id="anular-aviso" class="alerta alerta-aviso"></p>',
    '    <div class="campo">',
    '      <label for="campo-motivo-anulacion">Motivo de la anulación</label>',
    '      <textarea id="campo-motivo-anulacion" rows="3" maxlength="500" required></textarea>',
    '    </div>',
    '    <p id="error-anular" class="alerta alerta-error" role="alert" hidden></p>',
    '    <div class="dialogo-acciones">',
    '      <button id="boton-cancelar-anular" class="boton boton-borde" type="button">Cancelar</button>',
    '      <button id="boton-confirmar-anular" class="boton boton-peligro" type="submit">Anular</button>',
    '    </div>',
    '  </form>',
    '</dialog>'
  ].join('\n');

  let pedido = null; // { url, empresaId, alAnular }

  document.body.insertAdjacentHTML('beforeend', MARCADO);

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
