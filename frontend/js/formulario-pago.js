// Diálogo "Registrar pago". Un mismo cheque o transferencia puede pagar
// varias facturas del mismo proveedor (decisión 5 de la cliente), todas en
// la misma moneda. El total que se ve es solo una vista previa: lo suma la base.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const MONEDAS = { HNL: 'Lempiras', USD: 'Dólares' };

  let empresa = null;
  let facturas = [];          // facturas con saldo del proveedor elegido
  let consultaActual = 0;     // para descartar respuestas viejas si se cambia de proveedor rápido
  let alGuardar = function () {};

  function preparar(opciones) {
    alGuardar = opciones.alGuardar;
    $('campo-proveedor-pago').addEventListener('change', cargarFacturas);
    $('lista-facturas-pago').addEventListener('change', alMarcarFactura);
    $('lista-facturas-pago').addEventListener('input', actualizarResumen);
    $('formulario-pago').addEventListener('submit', guardar);
    $('boton-cancelar-pago').addEventListener('click', cerrar);
  }

  // preseleccion es opcional: { proveedorId, facturaId }, cuando se llega
  // desde Vencimientos con una factura ya elegida.
  function abrir(empresaActual, proveedores, preseleccion) {
    empresa = empresaActual;
    facturas = [];

    $('formulario-pago').reset();
    llenarProveedores(proveedores);
    $('campo-fecha-pago').value = window.Portal.hoyISO();
    $('lista-facturas-pago').replaceChildren();
    window.Portal.mostrarEstado('estado-facturas-pago', 'Elija un proveedor para ver sus facturas pendientes.');
    avisarMoneda('');
    mostrarError('');
    actualizarResumen();

    $('dialogo-pago').showModal();
    if (preseleccion) void marcarFactura(preseleccion);
  }

  // Elige el proveedor, espera sus facturas y marca la pedida como si la
  // usuaria hubiera hecho clic (así se revisa la moneda igual que siempre).
  async function marcarFactura(preseleccion) {
    $('campo-proveedor-pago').value = preseleccion.proveedorId;
    await cargarFacturas();
    const casilla = $('pagar-' + preseleccion.facturaId);
    if (!casilla) return;
    casilla.checked = true;
    casilla.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function cerrar() {
    $('dialogo-pago').close();
  }

  function llenarProveedores(proveedores) {
    const vacia = new Option('Elija un proveedor', '');
    const opciones = proveedores.map(function (p) { return new Option(p.nombre_comercial, p.id); });
    $('campo-proveedor-pago').replaceChildren.apply($('campo-proveedor-pago'), [vacia].concat(opciones));
  }

  // ---------- Facturas del proveedor ----------

  async function cargarFacturas() {
    const proveedorId = $('campo-proveedor-pago').value;
    const consulta = ++consultaActual;
    facturas = [];
    $('lista-facturas-pago').replaceChildren();
    avisarMoneda('');
    actualizarResumen();
    if (!proveedorId) return;

    window.Portal.mostrarEstado('estado-facturas-pago', 'Buscando facturas pendientes…');
    try {
      const filtro = new URLSearchParams({ empresa_id: empresa.id, proveedor_id: proveedorId, con_saldo: 'true' });
      const respuesta = await window.Portal.api('/api/facturas?' + filtro);
      if (consulta !== consultaActual) return;
      facturas = ordenarParaPagar(respuesta);
      pintarFacturas();
    } catch (error) {
      if (consulta === consultaActual) window.Portal.mostrarEstado('estado-facturas-pago', error.message);
    }
  }

  // Las vencidas primero; después, la que vence antes.
  function ordenarParaPagar(lista) {
    return lista.slice().sort(function (a, b) {
      const vencidaA = a.estado === 'VENCIDA' ? 0 : 1;
      const vencidaB = b.estado === 'VENCIDA' ? 0 : 1;
      return vencidaA - vencidaB || a.fecha_vencimiento.localeCompare(b.fecha_vencimiento);
    });
  }

  function pintarFacturas() {
    $('lista-facturas-pago').replaceChildren.apply($('lista-facturas-pago'), facturas.map(filaDeFactura));
    window.Portal.mostrarEstado('estado-facturas-pago',
      facturas.length === 0 ? 'Este proveedor no tiene facturas pendientes de pago.' : '');
  }

  function filaDeFactura(f) {
    const fila = document.createElement('div');
    fila.className = 'factura-a-pagar';

    const casilla = document.createElement('input');
    casilla.type = 'checkbox';
    casilla.value = f.id;
    casilla.id = 'pagar-' + f.id;

    const etiqueta = document.createElement('label');
    etiqueta.htmlFor = casilla.id;
    const numero = document.createElement('strong');
    numero.textContent = f.numero_factura;
    const detalle = document.createElement('small');
    detalle.textContent = (f.estado === 'VENCIDA' ? 'Vencida · ' : '') + 'Vence ' +
      window.Portal.formatoFecha(f.fecha_vencimiento) + ' · Saldo ' + window.Portal.formatoMonto(f.saldo, f.moneda);
    etiqueta.append(numero, detalle);

    // Lleno con todo el saldo; nunca puede pasar del saldo.
    const monto = document.createElement('input');
    monto.type = 'number';
    monto.min = '0.01';
    monto.step = '0.01';
    monto.max = String(f.saldo);
    monto.value = String(f.saldo);
    monto.disabled = true;
    monto.required = true;
    monto.inputMode = 'decimal';
    monto.dataset.factura = f.id;
    monto.setAttribute('aria-label', 'Monto a pagar a la factura ' + f.numero_factura);

    fila.append(casilla, etiqueta, monto);
    return fila;
  }

  // ---------- Marcar facturas ----------

  function facturaPorId(id) {
    return facturas.find(function (f) { return f.id === id; });
  }

  function marcadas() {
    return Array.from($('lista-facturas-pago').querySelectorAll('input[type="checkbox"]:checked'));
  }

  function monedaDelPago() {
    const primera = marcadas()[0];
    return primera ? facturaPorId(primera.value).moneda : null;
  }

  // Lempiras y dólares no se mezclan en un mismo pago.
  function alMarcarFactura(evento) {
    const casilla = evento.target;
    if (casilla.type !== 'checkbox') return;

    const otras = marcadas().filter(function (c) { return c !== casilla; });
    const monedaOtras = otras.length ? facturaPorId(otras[0].value).moneda : null;
    if (casilla.checked && monedaOtras && facturaPorId(casilla.value).moneda !== monedaOtras) {
      casilla.checked = false;
      avisarMoneda('No se pueden mezclar lempiras y dólares en un mismo pago. Registre un pago por cada moneda.');
    } else {
      avisarMoneda('');
    }

    casilla.parentElement.querySelector('input[type="number"]').disabled = !casilla.checked;
    actualizarResumen();
  }

  function avisarMoneda(texto) {
    window.Portal.mostrarEstado('aviso-moneda-pago', texto);
  }

  // ---------- Resumen y envío ----------

  function aplicaciones() {
    return marcadas().map(function (casilla) {
      const monto = casilla.parentElement.querySelector('input[type="number"]');
      return { factura_id: casilla.value, monto: Number(monto.value) };
    });
  }

  function actualizarResumen() {
    const moneda = monedaDelPago();
    const lista = aplicaciones().map(function (a) { return { moneda: moneda, monto: a.monto }; });

    $('previa-cantidad').textContent = lista.length;
    $('previa-moneda').textContent = moneda ? MONEDAS[moneda] : '—';
    $('previa-total-pago').textContent = moneda
      ? window.Portal.formatoMonto(window.Portal.sumarPorMoneda(lista, 'monto', moneda), moneda)
      : '—';

    const enDolares = moneda === 'USD';
    $('grupo-tipo-cambio-pago').hidden = !enDolares;
    $('campo-tipo-cambio-pago').required = enDolares;
  }

  function leerFormulario() {
    const moneda = monedaDelPago();
    return {
      empresa_id: empresa.id,
      proveedor_id: $('campo-proveedor-pago').value,
      fecha: $('campo-fecha-pago').value,
      moneda: moneda,
      tipo_cambio: moneda === 'USD' ? Number($('campo-tipo-cambio-pago').value) : undefined,
      forma_pago: $('campo-forma-pago').value,
      banco: $('campo-banco').value,
      numero_cuenta: $('campo-cuenta').value.trim(),
      referencia: $('campo-referencia').value.trim(),
      nota: $('campo-nota-pago').value.trim() || undefined,
      aplicaciones: aplicaciones()
    };
  }

  async function guardar(evento) {
    evento.preventDefault();
    if (marcadas().length === 0) {
      mostrarError('Elija al menos una factura');
      return;
    }

    const boton = $('boton-guardar-pago');
    // Desactivado mientras se envía: un doble clic no registra el pago dos veces.
    boton.disabled = true;
    mostrarError('');

    try {
      await window.Portal.api('/api/pagos', { metodo: 'POST', cuerpo: leerFormulario() });
      cerrar();
      await alGuardar();
    } catch (error) {
      mostrarError(error.message);
    } finally {
      boton.disabled = false;
    }
  }

  function mostrarError(texto) {
    window.Portal.mostrarEstado('error-pago', texto);
  }

  window.FormularioPago = { preparar, abrir };
})();
