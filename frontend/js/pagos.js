// Pantalla de Pagos: lista de pagos con sus facturas y quién los registró.
// El registro de un pago nuevo vive en formulario-pago.js.
(async function () {
  const $ = function (id) { return document.getElementById(id); };

  const FORMAS_DE_PAGO = { CHEQUE: 'Cheque', TRANSFERENCIA: 'Transferencia' };

  let pagos = [];
  let proveedores = [];

  $('buscador').addEventListener('input', pintar);
  $('boton-nuevo-pago').addEventListener('click', function () {
    window.FormularioPago.abrir(window.Portal.empresaActual(), proveedores);
  });
  window.FormularioPago.preparar({ alGuardar: recargar });

  await window.Portal.iniciar({ alCambiarEmpresa: cargar });
  abrirPagoPedido();

  // Desde Vencimientos se llega con /pagos?proveedor=…&factura=…: se abre el
  // diálogo con esa factura marcada. El proveedor tiene que ser de la empresa
  // elegida; si no, se ignora. Se limpia la dirección para que recargar la
  // página no vuelva a abrir el diálogo.
  function abrirPagoPedido() {
    const pedido = new URLSearchParams(window.location.search);
    const proveedorId = pedido.get('proveedor');
    if (!proveedores.some(function (p) { return p.id === proveedorId; })) return;

    window.history.replaceState(null, '', window.location.pathname);
    window.FormularioPago.abrir(window.Portal.empresaActual(), proveedores, {
      proveedorId: proveedorId,
      facturaId: pedido.get('factura')
    });
  }

  // ---------- Datos ----------

  function recargar() {
    return cargar(window.Portal.empresaActual());
  }

  async function cargar(empresa) {
    pagos = [];
    proveedores = [];
    $('cuerpo-tabla').replaceChildren();
    $('boton-nuevo-pago').disabled = true;

    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }

    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando pagos…');

    const deLaEmpresa = new URLSearchParams({ empresa_id: empresa.id });
    try {
      [pagos, proveedores] = await Promise.all([
        window.Portal.api('/api/pagos?' + deLaEmpresa),
        window.Portal.api('/api/proveedores?' + deLaEmpresa)
      ]);
      $('boton-nuevo-pago').disabled = proveedores.length === 0;
      pintar();
    } catch (e) {
      mostrarEstado('No se pudieron cargar los pagos. Intente de nuevo.');
    }
  }

  // ---------- Pantalla ----------

  function pintar() {
    pintarResumen();

    const visibles = filtrar();
    $('contador').textContent = pagos.length;
    $('cuerpo-tabla').replaceChildren.apply($('cuerpo-tabla'), visibles.map(filaDePago));

    if (pagos.length === 0) mostrarEstado('Esta empresa todavía no tiene pagos registrados.');
    else if (visibles.length === 0) mostrarEstado('Ningún pago coincide con la búsqueda.');
    else mostrarEstado('');
  }

  function filtrar() {
    const termino = $('buscador').value.trim().toLowerCase();
    return pagos.filter(function (p) {
      const textos = [p.proveedor, p.referencia].concat(p.facturas.map(function (f) { return f.numero_factura; }));
      return textos.some(function (valor) { return (valor || '').toLowerCase().includes(termino); });
    });
  }

  // Un pago anulado no cuenta en los totales.
  function pintarResumen() {
    const activos = pagos.filter(function (p) { return !p.anulado_at; });
    $('kpi-cantidad').textContent = activos.length;
    $('kpi-pagado-hnl').textContent = totalEn(activos, 'HNL');
    $('kpi-pagado-usd').textContent = totalEn(activos, 'USD');
  }

  function totalEn(lista, moneda) {
    return window.Portal.formatoMonto(window.Portal.sumarPorMoneda(lista, 'monto', moneda), moneda);
  }

  function filaDePago(p) {
    const celda = window.Portal.celda;
    const monto = window.Portal.formatoMonto;
    const tr = document.createElement('tr');

    tr.appendChild(celda('Proveedor', p.proveedor, p.nota));
    tr.appendChild(celda('Fecha', window.Portal.formatoFecha(p.fecha)));
    tr.appendChild(celda('Forma de pago', FORMAS_DE_PAGO[p.forma_pago] + ' · ' + p.banco, p.referencia));
    tr.appendChild(celda('Facturas', p.facturas.map(function (f) {
      return f.numero_factura + ' (' + monto(f.monto, p.moneda) + ')';
    }).join(', ')));
    tr.appendChild(celda('Monto', monto(p.monto, p.moneda)));
    tr.appendChild(celda('Registrado por', p.registrado_por));
    tr.appendChild(celdaDeAcciones(p));

    if (p.anulado_at) tr.className = 'fila-anulada';
    return tr;
  }

  // Un pago anulado ya no se puede anular: muestra el motivo en lugar del botón.
  function celdaDeAcciones(p) {
    const td = document.createElement('td');
    td.dataset.etiqueta = 'Acciones';
    td.className = 'celda-acciones';

    td.appendChild(p.anulado_at
      ? window.Portal.motivoDeAnulacion(p.motivo_anulacion)
      : window.Portal.botonChico('Anular', 'Anular el pago ' + p.referencia, function () { abrirAnulacion(p); }));
    return td;
  }

  function abrirAnulacion(p) {
    window.Anular.abrir({
      titulo: 'Anular pago',
      detalle: FORMAS_DE_PAGO[p.forma_pago] + ' ' + p.referencia + ' de ' + (p.proveedor || 'proveedor') +
        ' por ' + window.Portal.formatoMonto(p.monto, p.moneda) + '.',
      aviso: 'El pago no se borra: queda en la lista tachado, con el motivo y quién lo anuló. ' +
        'Sus facturas vuelven a tener saldo.',
      textoBoton: 'Anular pago',
      url: '/api/pagos/' + encodeURIComponent(p.id) + '/anular',
      empresaId: window.Portal.empresaActual().id,
      alAnular: recargar
    });
  }

  function mostrarEstado(texto) {
    window.Portal.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
