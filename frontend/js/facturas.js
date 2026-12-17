// Pantalla de Facturas: lista con saldo y estado, indicadores y filtros.
// El registro de una factura nueva vive en formulario-factura.js, su detalle
// (recargos y notas de crédito) en detalle-factura.js y el diálogo de
// anular en anular.js.
(async function () {
  const $ = function (id) { return document.getElementById(id); };

  // Los estados los calcula la vista facturas_saldo en la base de datos.
  const ESTADOS = {
    PENDIENTE: { texto: 'Pendiente', clase: 'pill-gris' },
    PARCIAL: { texto: 'Parcial', clase: 'pill-naranja' },
    VENCIDA: { texto: 'Vencida', clase: 'pill-rojo' },
    PAGADA: { texto: 'Pagada', clase: 'pill-verde' },
    ANULADA: { texto: 'Anulada', clase: 'pill-gris' }
  };

  let facturas = [];
  let proveedores = [];

  $('buscador').addEventListener('input', pintar);
  $('filtro-estado').addEventListener('change', pintar);
  $('boton-nueva-factura').addEventListener('click', function () {
    window.FormularioFactura.abrir(window.Portal.empresaActual(), proveedores);
  });
  window.FormularioFactura.preparar({ alGuardar: recargar });
  window.DetalleFactura.preparar({
    alCambiar: recargar,
    buscarFactura: function (id) { return facturas.find(function (f) { return f.id === id; }); }
  });

  await window.Portal.iniciar({ alCambiarEmpresa: cargar });

  // ---------- Datos ----------

  function recargar() {
    return cargar(window.Portal.empresaActual());
  }

  async function cargar(empresa) {
    facturas = [];
    proveedores = [];
    $('cuerpo-tabla').replaceChildren();
    $('boton-nueva-factura').disabled = true;

    if (!empresa) {
      $('empresa-actual').textContent = '';
      mostrarEstado('Elija una empresa.');
      return;
    }

    $('empresa-actual').textContent = empresa.razon_social;
    mostrarEstado('Cargando facturas…');

    const deLaEmpresa = new URLSearchParams({ empresa_id: empresa.id });
    try {
      [facturas, proveedores] = await Promise.all([
        window.Portal.api('/api/facturas?' + deLaEmpresa),
        window.Portal.api('/api/proveedores?' + deLaEmpresa)
      ]);
      $('boton-nueva-factura').disabled = proveedores.length === 0;
      pintar();
    } catch (e) {
      mostrarEstado('No se pudieron cargar las facturas. Intente de nuevo.');
    }
  }

  // ---------- Pantalla ----------

  function pintar() {
    pintarResumen();

    const visibles = filtrar();
    $('contador').textContent = facturas.length;
    $('cuerpo-tabla').replaceChildren.apply($('cuerpo-tabla'), visibles.map(filaDeFactura));

    if (facturas.length === 0) mostrarEstado(mensajeSinFacturas());
    else if (visibles.length === 0) mostrarEstado('Ninguna factura coincide con la búsqueda.');
    else mostrarEstado('');
  }

  function mensajeSinFacturas() {
    return proveedores.length === 0
      ? 'Registre primero un proveedor para poder cargar sus facturas.'
      : 'Esta empresa todavía no tiene facturas registradas.';
  }

  function filtrar() {
    const termino = $('buscador').value.trim().toLowerCase();
    const estado = $('filtro-estado').value;

    return facturas.filter(function (f) {
      const coincideEstado = estado === '' || f.estado === estado;
      const coincideTexto = [f.proveedor, f.numero_factura]
        .some(function (valor) { return (valor || '').toLowerCase().includes(termino); });
      return coincideEstado && coincideTexto;
    });
  }

  function pintarResumen() {
    const conSaldo = facturas.filter(function (f) { return f.saldo > 0; });
    const vencidas = facturas.filter(function (f) { return f.estado === 'VENCIDA'; });

    $('kpi-con-saldo').textContent = conSaldo.length;
    $('kpi-vencidas').textContent = vencidas.length;
    $('kpi-saldo-hnl').textContent = totalEn(conSaldo, 'HNL');
    $('kpi-saldo-usd').textContent = totalEn(conSaldo, 'USD');
  }

  function totalEn(lista, moneda) {
    return window.Portal.formatoMonto(window.Portal.sumarPorMoneda(lista, 'saldo', moneda), moneda);
  }

  // El clip dice que la factura tiene su archivo vigente (los anulados no cuentan).
  function conClip(td, tieneArchivo) {
    if (!tieneArchivo) return td;
    const clip = document.createElement('span');
    clip.className = 'clip-archivo';
    clip.setAttribute('role', 'img');
    clip.setAttribute('aria-label', 'Tiene archivo');
    clip.title = 'Tiene archivo';
    clip.textContent = '📎';
    td.querySelector('.celda-secundaria').appendChild(clip);
    return td;
  }

  function filaDeFactura(f) {
    const celda = window.Portal.celda;
    const fecha = window.Portal.formatoFecha;
    const monto = window.Portal.formatoMonto;
    const tr = document.createElement('tr');

    tr.appendChild(conClip(celda('Proveedor', f.proveedor, 'Factura ' + f.numero_factura), f.tiene_archivo));
    tr.appendChild(celda('Fecha', fecha(f.fecha_factura)));
    tr.appendChild(celda('Vence', fecha(f.fecha_vencimiento)));
    tr.appendChild(celda('Total', monto(f.total, f.moneda)));
    tr.appendChild(celda('Saldo', monto(f.saldo, f.moneda)));
    tr.appendChild(celdaDeEstado(f.estado));
    tr.appendChild(celdaDeAcciones(f));

    if (f.estado === 'ANULADA') tr.className = 'fila-anulada';
    return tr;
  }

  // Toda factura tiene su detalle. Una anulada ya no se puede anular:
  // muestra el motivo en lugar del botón.
  function celdaDeAcciones(f) {
    const td = document.createElement('td');
    td.dataset.etiqueta = 'Acciones';
    td.className = 'celda-acciones';

    td.appendChild(window.Portal.botonChico('Detalle', 'Ver el detalle de la factura ' + f.numero_factura, function () {
      void window.DetalleFactura.abrir(window.Portal.empresaActual(), f);
    }));

    if (f.estado === 'ANULADA') {
      td.appendChild(window.Portal.motivoDeAnulacion(f.motivo_anulacion));
    } else {
      td.appendChild(window.Portal.botonChico('Anular', 'Anular la factura ' + f.numero_factura, function () {
        abrirAnulacion(f);
      }));
    }
    return td;
  }

  function abrirAnulacion(f) {
    window.Anular.abrir({
      titulo: 'Anular factura',
      detalle: 'Factura ' + f.numero_factura + ' de ' + (f.proveedor || 'proveedor') +
        ' por ' + window.Portal.formatoMonto(f.total, f.moneda) + '.',
      aviso: 'La factura no se borra: queda en la lista como "Anulada", con el motivo y quién la anuló.',
      textoBoton: 'Anular factura',
      url: '/api/facturas/' + encodeURIComponent(f.id) + '/anular',
      empresaId: window.Portal.empresaActual().id,
      alAnular: recargar
    });
  }

  function celdaDeEstado(estado) {
    const datos = ESTADOS[estado] || { texto: estado, clase: 'pill-gris' };
    const td = document.createElement('td');
    td.dataset.etiqueta = 'Estado';
    const pill = document.createElement('span');
    pill.className = 'pill ' + datos.clase;
    pill.textContent = datos.texto;
    td.appendChild(pill);
    return td;
  }

  function mostrarEstado(texto) {
    window.Portal.mostrarEstado('estado-tabla', texto);
  }
})().catch(window.Portal.mostrarFalloInesperado);
