// Pantalla de Facturas: lista con saldo y estado, indicadores y filtros.
// El registro de una factura nueva vive en formulario-factura.js.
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
  window.AnularFactura.preparar({ alAnular: recargar });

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
    $('kpi-saldo-hnl').textContent = window.Portal.formatoMonto(sumarSaldos(conSaldo, 'HNL'), 'HNL');
    $('kpi-saldo-usd').textContent = window.Portal.formatoMonto(sumarSaldos(conSaldo, 'USD'), 'USD');
  }

  // Lempiras y dólares nunca se suman entre sí. Se suma en centavos enteros
  // por la misma razón que en el servidor: evitar errores de decimales.
  function sumarSaldos(lista, moneda) {
    const centavos = lista
      .filter(function (f) { return f.moneda === moneda; })
      .reduce(function (suma, f) { return suma + Math.round(f.saldo * 100); }, 0);
    return centavos / 100;
  }

  function filaDeFactura(f) {
    const celda = window.Portal.celda;
    const fecha = window.Portal.formatoFecha;
    const monto = window.Portal.formatoMonto;
    const tr = document.createElement('tr');

    tr.appendChild(celda('Proveedor', f.proveedor, 'Factura ' + f.numero_factura));
    tr.appendChild(celda('Fecha', fecha(f.fecha_factura)));
    tr.appendChild(celda('Vence', fecha(f.fecha_vencimiento)));
    tr.appendChild(celda('Total', monto(f.total, f.moneda)));
    tr.appendChild(celda('Saldo', monto(f.saldo, f.moneda)));
    tr.appendChild(celdaDeEstado(f.estado));
    tr.appendChild(celdaDeAcciones(f));

    if (f.estado === 'ANULADA') tr.className = 'fila-anulada';
    return tr;
  }

  // Una anulada ya no se puede anular; muestra el motivo en su lugar.
  function celdaDeAcciones(f) {
    if (f.estado === 'ANULADA') return window.Portal.celda('Motivo', f.motivo_anulacion);

    const td = document.createElement('td');
    td.dataset.etiqueta = 'Acciones';
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'boton boton-borde boton-chico';
    boton.textContent = 'Anular';
    boton.setAttribute('aria-label', 'Anular la factura ' + f.numero_factura);
    boton.addEventListener('click', function () {
      window.AnularFactura.abrir(window.Portal.empresaActual(), f);
    });
    td.appendChild(boton);
    return td;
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
