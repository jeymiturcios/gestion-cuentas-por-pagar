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

    if (p.anulado_at) tr.className = 'fila-anulada';
    return tr;
  }

  function mostrarEstado(texto) {
    window.Portal.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
