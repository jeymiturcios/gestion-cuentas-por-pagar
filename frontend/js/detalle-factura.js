// Diálogo "Detalle de la factura": de dónde sale el saldo, y sus recargos y
// notas de crédito (decisiones 10 y 11 de la cliente). Desde aquí se agregan
// y se anulan. El saldo nunca se calcula aquí: lo trae la API.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;

  const TIPOS_RECARGO = { INTERES: 'Interés', RECARGO: 'Recargo' };
  const AVISO_ANULAR = 'No se borra: queda en el historial de la factura, con el motivo y quién lo anuló.';

  let empresa = null;
  let factura = null;
  let alCambiar = null;     // los entrega facturas.js en preparar()
  let buscarFactura = null;
  let consultaActual = 0; // descarta respuestas viejas si se abre otra factura

  // Los dos formularios se manejan igual; solo cambian sus campos.
  const FORMULARIOS = {
    recargo: {
      ruta: 'recargos',
      cuerpo: function () {
        return {
          fecha: $('campo-recargo-fecha').value,
          tipo: $('campo-recargo-tipo').value,
          concepto: $('campo-recargo-concepto').value.trim(),
          monto: Number($('campo-recargo-monto').value)
        };
      }
    },
    nota: {
      ruta: 'notas-credito',
      cuerpo: function () {
        return {
          numero: $('campo-nota-numero').value.trim(),
          fecha: $('campo-nota-fecha').value,
          motivo: $('campo-nota-motivo').value.trim(),
          monto: Number($('campo-nota-monto').value)
        };
      }
    }
  };

  function preparar(opciones) {
    alCambiar = opciones.alCambiar;
    buscarFactura = opciones.buscarFactura;

    $('boton-cerrar-detalle').addEventListener('click', function () { $('dialogo-detalle').close(); });
    Object.keys(FORMULARIOS).forEach(function (nombre) {
      $('boton-agregar-' + nombre).addEventListener('click', function () { mostrarFormulario(nombre); });
      $('boton-cancelar-' + nombre).addEventListener('click', function () { ocultarFormulario(nombre); });
      // guardar maneja y muestra sus propios errores.
      $('formulario-' + nombre).addEventListener('submit', function (evento) { void guardar(evento, nombre); });
    });
    window.AdjuntosFactura.preparar();
  }

  async function abrir(empresaActual, facturaElegida) {
    empresa = empresaActual;
    factura = facturaElegida;
    Object.keys(FORMULARIOS).forEach(ocultarFormulario);
    pintarFactura();
    $('dialogo-detalle').showModal();
    await Promise.all([cargarMovimientos(), window.AdjuntosFactura.abrir(empresa, factura, alCambiar)]);
  }

  // ---------- La factura y su saldo ----------

  function pintarFactura() {
    const monto = function (valor) { return P.formatoMonto(valor, factura.moneda); };
    const anulada = factura.estado === 'ANULADA';

    $('titulo-dialogo-detalle').textContent = 'Factura ' + factura.numero_factura;
    $('detalle-sub').textContent = (factura.proveedor || 'Proveedor') + ' · Vence ' + P.formatoFecha(factura.fecha_vencimiento);
    $('detalle-total').textContent = monto(factura.total);
    $('detalle-recargos').textContent = monto(factura.recargos);
    $('detalle-pagado').textContent = monto(factura.pagado);
    $('detalle-notas').textContent = monto(factura.notas_credito);
    $('detalle-saldo').textContent = monto(factura.saldo);

    // En una factura anulada no se registran notas ni recargos (decisión de la autora, 13/12/2026).
    $('detalle-anulada').hidden = !anulada;
    $('boton-agregar-recargo').hidden = anulada;
    $('boton-agregar-nota').hidden = anulada;
    // Una nota de crédito nunca supera el saldo; la base lo vuelve a revisar.
    $('campo-nota-monto').max = factura.saldo;
    $('ayuda-nota-monto').textContent = '(hasta ' + monto(factura.saldo) + ')';
  }

  // Después de guardar o anular: la lista de facturas trae el saldo nuevo.
  async function despuesDeCambiar() {
    await alCambiar();
    factura = buscarFactura(factura.id) || factura;
    pintarFactura();
    await cargarMovimientos();
  }

  // ---------- Recargos y notas de crédito ----------

  async function cargarMovimientos() {
    const consulta = ++consultaActual;
    P.mostrarEstado('estado-recargos', 'Cargando…');
    P.mostrarEstado('estado-notas', 'Cargando…');
    $('lista-recargos').replaceChildren();
    $('lista-notas').replaceChildren();

    try {
      const datos = await P.api('/api/facturas/' + encodeURIComponent(factura.id) + '/movimientos?' +
        new URLSearchParams({ empresa_id: empresa.id }));
      if (consulta !== consultaActual) return;

      pintarLista('recargos', datos.recargos.map(itemDeRecargo), 'Esta factura no tiene recargos ni intereses.');
      pintarLista('notas', datos.notas_credito.map(itemDeNota), 'Esta factura no tiene notas de crédito.');
    } catch (error) {
      if (consulta !== consultaActual) return;
      P.mostrarEstado('estado-recargos', error.message);
      P.mostrarEstado('estado-notas', '');
    }
  }

  function pintarLista(nombre, items, siVacia) {
    $('lista-' + nombre).replaceChildren.apply($('lista-' + nombre), items);
    P.mostrarEstado('estado-' + nombre, items.length === 0 ? siVacia : '');
  }

  function itemDeRecargo(r) {
    return itemDeMovimiento(r, {
      titulo: TIPOS_RECARGO[r.tipo] + (r.concepto ? ' · ' + r.concepto : ''),
      nombre: TIPOS_RECARGO[r.tipo].toLowerCase(),
      ruta: 'recargos',
      textoBoton: 'Anular recargo'
    });
  }

  function itemDeNota(n) {
    return itemDeMovimiento(n, {
      titulo: 'Nota ' + n.numero + ' · ' + n.motivo,
      nombre: 'nota de crédito ' + n.numero,
      ruta: 'notas-credito',
      textoBoton: 'Anular nota de crédito'
    });
  }

  function itemDeMovimiento(movimiento, como) {
    const li = document.createElement('li');
    li.className = 'movimiento' + (movimiento.anulado_at ? ' movimiento-anulado' : '');

    const texto = document.createElement('div');
    const titulo = document.createElement('strong');
    titulo.textContent = como.titulo;
    const detalle = document.createElement('small');
    detalle.textContent = P.formatoFecha(movimiento.fecha) +
      (movimiento.registrado_por ? ' · Registró ' + movimiento.registrado_por : '');
    texto.append(titulo, detalle);

    const monto = document.createElement('span');
    monto.className = 'movimiento-monto';
    monto.textContent = P.formatoMonto(movimiento.monto, factura.moneda);

    li.append(texto, monto, accionDeMovimiento(movimiento, como));
    return li;
  }

  // Uno anulado muestra su motivo; uno activo, el botón para anularlo.
  function accionDeMovimiento(movimiento, como) {
    if (movimiento.anulado_at) {
      const motivo = document.createElement('small');
      motivo.className = 'movimiento-motivo';
      motivo.textContent = 'Anulado: ' + movimiento.motivo_anulacion;
      return motivo;
    }

    return P.botonChico('Anular', 'Anular ' + como.nombre, function () {
      window.Anular.abrir({
        titulo: como.textoBoton,
        detalle: como.titulo + ' por ' + P.formatoMonto(movimiento.monto, factura.moneda) + '.',
        aviso: AVISO_ANULAR,
        textoBoton: como.textoBoton,
        url: '/api/facturas/' + encodeURIComponent(factura.id) + '/' + como.ruta + '/' +
          encodeURIComponent(movimiento.id) + '/anular',
        empresaId: empresa.id,
        alAnular: despuesDeCambiar
      });
    });
  }

  // ---------- Agregar ----------

  function mostrarFormulario(nombre) {
    $('formulario-' + nombre).reset();
    $('campo-' + nombre + '-fecha').value = P.hoyISO();
    mostrarError(nombre, '');
    $('formulario-' + nombre).hidden = false;
    $('boton-agregar-' + nombre).hidden = true;
  }

  function ocultarFormulario(nombre) {
    $('formulario-' + nombre).hidden = true;
    $('boton-agregar-' + nombre).hidden = factura !== null && factura.estado === 'ANULADA';
  }

  async function guardar(evento, nombre) {
    evento.preventDefault();
    const formulario = FORMULARIOS[nombre];
    const boton = $('boton-guardar-' + nombre);

    // Desactivado mientras se envía: un doble clic no registra dos veces.
    boton.disabled = true;
    mostrarError(nombre, '');

    try {
      await P.api('/api/facturas/' + encodeURIComponent(factura.id) + '/' + formulario.ruta, {
        metodo: 'POST',
        cuerpo: Object.assign({ empresa_id: empresa.id }, formulario.cuerpo())
      });
      ocultarFormulario(nombre);
      await despuesDeCambiar();
    } catch (error) {
      mostrarError(nombre, error.message);
    } finally {
      boton.disabled = false;
    }
  }

  function mostrarError(nombre, texto) {
    $('error-' + nombre).textContent = texto;
    $('error-' + nombre).hidden = texto === '';
  }

  window.DetalleFactura = { preparar, abrir };
})();
