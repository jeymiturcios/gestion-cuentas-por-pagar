// Pantalla de Vencimientos: facturas con saldo agrupadas por cuánto falta
// para que venzan. La clasificación y los totales los hace el servidor
// (vencimientos.servicio.js); aquí solo se muestran.
(async function () {
  const $ = function (id) { return document.getElementById(id); };

  // Cada clave es un grupo de la respuesta de /api/vencimientos y el sufijo
  // de sus elementos en vencimientos.html.
  const GRUPOS = {
    vencidas: 'No hay facturas vencidas.',
    en_7_dias: 'Ninguna factura vence en los próximos 7 días.',
    en_30_dias: 'Ninguna factura vence del día 8 al 30.'
  };
  const MONEDAS = ['HNL', 'USD'];

  await window.Portal.iniciar({ alCambiarEmpresa: cargar });

  // ---------- Datos ----------

  async function cargar(empresa) {
    limpiar();

    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }

    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando vencimientos…');

    try {
      const datos = await window.Portal.api('/api/vencimientos?' + new URLSearchParams({ empresa_id: empresa.id }));
      $('fecha-corte').textContent = 'Fecha de corte: ' + window.Portal.formatoFecha(datos.fecha_corte);
      Object.keys(GRUPOS).forEach(function (clave) { pintarGrupo(clave, datos[clave]); });
      mostrarEstado('');
    } catch (e) {
      mostrarEstado('No se pudieron cargar los vencimientos. Intente de nuevo.');
    }
  }

  function limpiar() {
    $('fecha-corte').textContent = '';
    Object.keys(GRUPOS).forEach(function (clave) {
      $('cuerpo-' + clave).replaceChildren();
      $('kpi-' + clave).textContent = '—';
      $('total-' + clave).textContent = '';
      window.Portal.mostrarEstado('estado-' + clave, '');
    });
  }

  // ---------- Pantalla ----------

  function pintarGrupo(clave, grupo) {
    $('kpi-' + clave).textContent = grupo.facturas.length;
    $('total-' + clave).textContent = textoDeTotales(grupo.totales);
    $('cuerpo-' + clave).replaceChildren.apply($('cuerpo-' + clave), grupo.facturas.map(filaDeFactura));
    window.Portal.mostrarEstado('estado-' + clave, grupo.facturas.length === 0 ? GRUPOS[clave] : '');
  }

  // Lempiras y dólares se muestran por separado; nunca se suman.
  function textoDeTotales(totales) {
    const conMonto = MONEDAS.filter(function (moneda) { return totales[moneda] > 0; });
    return conMonto.map(function (moneda) { return window.Portal.formatoMonto(totales[moneda], moneda); }).join(' · ');
  }

  function filaDeFactura(f) {
    const celda = window.Portal.celda;
    const tr = document.createElement('tr');
    tr.appendChild(celda('Proveedor', f.proveedor, 'Factura ' + f.numero_factura));
    tr.appendChild(celda('Vence', window.Portal.formatoFecha(f.fecha_vencimiento), textoDePlazo(f.dias_vencidos)));
    tr.appendChild(celda('Saldo', window.Portal.formatoMonto(f.saldo, f.moneda)));
    tr.appendChild(celdaDeAcciones(f));
    return tr;
  }

  function dias(cantidad) {
    return cantidad + (cantidad === 1 ? ' día' : ' días');
  }

  // dias_vencidos = fecha de corte − vencimiento: positivo si ya venció.
  function textoDePlazo(diasVencidos) {
    if (diasVencidos > 0) return 'Vencida hace ' + dias(diasVencidos);
    if (diasVencidos === 0) return 'Vence hoy';
    return 'Vence en ' + dias(-diasVencidos);
  }

  // Abre Pagos con el proveedor y la factura ya marcados.
  function celdaDeAcciones(f) {
    const td = document.createElement('td');
    td.dataset.etiqueta = 'Acciones';
    td.className = 'celda-acciones';

    const enlace = document.createElement('a');
    enlace.className = 'boton boton-borde boton-chico';
    enlace.href = '/pagos?' + new URLSearchParams({ proveedor: f.proveedor_id, factura: f.id });
    enlace.textContent = 'Registrar pago';
    enlace.setAttribute('aria-label', 'Registrar un pago a la factura ' + f.numero_factura);
    td.appendChild(enlace);
    return td;
  }

  function mostrarEstado(texto) {
    window.Portal.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
