// Pantalla de Inicio: lo más importante de la empresa de un vistazo.
// Los montos los suma el servidor (/api/resumen); el estado de los CAI sale
// de cai-proveedor.js, el mismo que usa la lista de proveedores.
(async function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;

  await P.iniciar({ alCambiarEmpresa: cargar });

  // ---------- Datos ----------

  async function cargar(empresa) {
    limpiar();

    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }

    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando resumen…');

    const deLaEmpresa = new URLSearchParams({ empresa_id: empresa.id });
    try {
      const [resumen, proveedores] = await Promise.all([
        P.api('/api/resumen?' + deLaEmpresa),
        P.api('/api/proveedores?' + deLaEmpresa)
      ]);
      pintarMontos(resumen);
      pintarCai(proveedores);
      pintarPagos(resumen.ultimos_pagos);
      mostrarEstado('');
    } catch (e) {
      mostrarEstado('No se pudo cargar el resumen. Intente de nuevo.');
    }
  }

  function limpiar() {
    ['fecha-corte', 'detalle-vencido', 'detalle-en-7-dias', 'detalle-cai'].forEach(function (id) {
      $(id).textContent = '';
    });
    ['kpi-saldo', 'kpi-vencido', 'kpi-en-7-dias', 'kpi-cai'].forEach(function (id) {
      $(id).textContent = '—';
    });
    $('cuerpo-pagos').replaceChildren();
    P.mostrarEstado('estado-pagos', '');
  }

  // ---------- Pantalla ----------

  function facturas(cantidad) {
    return cantidad + (cantidad === 1 ? ' factura' : ' facturas');
  }

  function pintarMontos(resumen) {
    $('fecha-corte').textContent = 'Al ' + P.formatoFecha(resumen.fecha_corte);
    $('kpi-saldo').textContent = P.textoDeTotales(resumen.saldo);
    $('kpi-vencido').textContent = P.textoDeTotales(resumen.vencido.totales);
    $('detalle-vencido').textContent = facturas(resumen.vencido.cantidad);
    $('kpi-en-7-dias').textContent = P.textoDeTotales(resumen.en_7_dias.totales);
    $('detalle-en-7-dias').textContent = facturas(resumen.en_7_dias.cantidad);
  }

  function pintarCai(proveedores) {
    const conteo = window.CaiProveedor.contarPorEstado(proveedores);
    $('kpi-cai').textContent = conteo['por-vencer'];
    $('detalle-cai').textContent = conteo.vencido + ' con CAI vencido o sin CAI';
  }

  function pintarPagos(pagos) {
    $('cuerpo-pagos').replaceChildren.apply($('cuerpo-pagos'), pagos.map(filaDePago));
    P.mostrarEstado('estado-pagos', pagos.length === 0 ? 'Todavía no hay pagos registrados.' : '');
  }

  function filaDePago(p) {
    const tr = document.createElement('tr');
    tr.appendChild(P.celda('Proveedor', p.proveedor, p.referencia));
    tr.appendChild(P.celda('Fecha', P.formatoFecha(p.fecha)));
    tr.appendChild(P.celda('Monto', P.formatoMonto(p.monto, p.moneda)));
    tr.appendChild(P.celda('Registrado por', p.registrado_por));
    return tr;
  }

  function mostrarEstado(texto) {
    P.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
