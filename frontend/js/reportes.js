// Pantalla de Reportes: elige entre estado de cuenta (estado-cuenta.js),
// balance por proveedor y facturas pendientes. Los números los calcula el
// servidor (reportes.servicio.js); aquí solo se muestran.
(async function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;
  const R = window.PiezasReporte;

  let empresa = null;

  // Los reportes que se cargan al elegirlos. El estado de cuenta espera a que
  // la usuaria elija proveedor y fecha.
  const REPORTES = {
    'estado-cuenta': null,
    balances: { ruta: '/api/reportes/balances', destino: 'contenido-balances', armar: armarBalance },
    pendientes: { ruta: '/api/reportes/pendientes', destino: 'contenido-pendientes', armar: armarPendientes }
  };

  window.EstadoCuenta.preparar();
  $('tipo-reporte').addEventListener('change', function () { void mostrarReporte(); });

  await P.iniciar({ alCambiarEmpresa: cargar });

  // ---------- Datos ----------

  async function cargar(empresaActual) {
    empresa = empresaActual;

    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }

    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando proveedores…');

    try {
      const filtro = new URLSearchParams({ empresa_id: empresa.id, incluir_inactivos: 'true' });
      window.EstadoCuenta.abrir(empresa, await P.api('/api/proveedores?' + filtro));
      mostrarEstado('');
      await mostrarReporte();
    } catch (e) {
      mostrarEstado('No se pudieron cargar los proveedores. Intente de nuevo.');
    }
  }

  async function mostrarReporte() {
    const tipo = $('tipo-reporte').value;
    Object.keys(REPORTES).forEach(function (clave) { $('reporte-' + clave).hidden = clave !== tipo; });
    if (REPORTES[tipo] && empresa) await cargarReporte(REPORTES[tipo]);
  }

  async function cargarReporte(reporte) {
    $(reporte.destino).replaceChildren();
    mostrarEstado('Cargando el reporte…');
    try {
      const datos = await P.api(reporte.ruta + '?' + new URLSearchParams({ empresa_id: empresa.id }));
      $(reporte.destino).replaceChildren(reporte.armar(datos));
      mostrarEstado('');
    } catch (e) {
      mostrarEstado('No se pudo cargar el reporte. Intente de nuevo.');
    }
  }

  // ---------- Balance por proveedor ----------

  function soloSaldos(totales) {
    return { HNL: totales.HNL.saldo, USD: totales.USD.saldo };
  }

  function armarBalance(balance) {
    if (balance.proveedores.length === 0) return R.aviso('Esta empresa todavía no tiene facturas.');

    const montoDe = function (campo) {
      return function (fila) { return P.formatoMonto(fila[campo], fila.moneda); };
    };
    const seccion = R.bloque(
      'Balance al ' + P.formatoFecha(balance.fecha_corte),
      'Saldo: ' + P.textoDeTotales(soloSaldos(balance.totales))
    );
    seccion.appendChild(R.tabla([
      { titulo: 'Proveedor', valor: function (f) { return f.proveedor; } },
      { titulo: 'Moneda', valor: function (f) { return R.nombreMoneda(f.moneda); } },
      { titulo: 'Facturado', valor: montoDe('facturado') },
      { titulo: 'Pagado', valor: montoDe('pagado') },
      { titulo: 'Notas de crédito', valor: montoDe('notas_credito') },
      { titulo: 'Saldo', valor: montoDe('saldo') }
    ], balance.proveedores));
    return seccion;
  }

  // ---------- Facturas pendientes ----------

  function armarPendientes(pendientes) {
    if (pendientes.facturas.length === 0) return R.aviso('No hay facturas pendientes de pago.');

    const seccion = R.bloque(
      'Pendientes al ' + P.formatoFecha(pendientes.fecha_corte),
      'Total: ' + P.textoDeTotales(pendientes.totales)
    );
    Object.keys(pendientes.mora)
      .filter(function (moneda) { return pendientes.totales[moneda] > 0; })
      .forEach(function (moneda) { seccion.appendChild(R.mora(pendientes.mora[moneda], moneda)); });

    seccion.appendChild(R.tabla([
      {
        titulo: 'Proveedor',
        valor: function (f) { return f.proveedor; },
        detalle: function (f) { return 'Factura ' + f.numero_factura; }
      },
      {
        titulo: 'Vence',
        valor: function (f) { return P.formatoFecha(f.fecha_vencimiento); },
        detalle: function (f) { return R.textoDeAtraso(f.dias_vencidos); }
      },
      { titulo: 'Tramo', valor: function (f) { return f.tramo; } },
      { titulo: 'Saldo', valor: function (f) { return P.formatoMonto(f.saldo, f.moneda); } }
    ], pendientes.facturas));
    return seccion;
  }

  function mostrarEstado(texto) {
    P.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
