// Estado de cuenta por proveedor (requisitos.md, sección 3): movimientos en
// orden de fecha, saldo acumulado, saldo total y distribución de la mora, a
// la fecha de corte que elija la usuaria. Se puede descargar en Excel.
// Todos los números los calcula el servidor.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const P = window.Portal;
  const R = window.PiezasReporte;

  let empresa = null;

  function preparar() {
    $('formulario-estado-cuenta').addEventListener('submit', ver);
    $('boton-excel').addEventListener('click', exportar);
    $('campo-proveedor-reporte').addEventListener('change', limpiarResultado);
    $('campo-fecha-corte').addEventListener('change', limpiarResultado);
  }

  // Incluye los proveedores desactivados: su historial sigue consultándose.
  function abrir(empresaActual, proveedores) {
    empresa = empresaActual;
    const vacia = new Option('Elija un proveedor', '');
    const opciones = proveedores.map(function (p) { return new Option(p.codigo + ' · ' + p.nombre_comercial, p.id); });
    $('campo-proveedor-reporte').replaceChildren.apply($('campo-proveedor-reporte'), [vacia].concat(opciones));
    $('campo-fecha-corte').value = P.hoyISO();
    limpiarResultado();
  }

  function limpiarResultado() {
    $('cuentas').replaceChildren();
    $('boton-excel').disabled = true;
    P.mostrarEstado('error-estado-cuenta', '');
  }

  function ruta(formato) {
    const parametros = {
      empresa_id: empresa.id,
      proveedor_id: $('campo-proveedor-reporte').value,
      fecha_corte: $('campo-fecha-corte').value
    };
    if (formato) parametros.formato = formato;
    return '/api/reportes/estado-cuenta?' + new URLSearchParams(parametros);
  }

  // Mientras se espera la respuesta, los botones quedan desactivados.
  async function conBotones(accion) {
    $('boton-ver-estado').disabled = true;
    $('boton-excel').disabled = true;
    P.mostrarEstado('error-estado-cuenta', '');
    try {
      await accion();
      $('boton-excel').disabled = false;
    } catch (error) {
      P.mostrarEstado('error-estado-cuenta', error.message);
    } finally {
      $('boton-ver-estado').disabled = false;
    }
  }

  function ver(evento) {
    evento.preventDefault();
    return conBotones(async function () { pintar(await P.api(ruta())); });
  }

  function exportar() {
    return conBotones(function () { return P.descargar(ruta('xlsx')); });
  }

  // ---------- Pantalla ----------

  function pintar(estado) {
    if (estado.cuentas.length === 0) {
      $('cuentas').replaceChildren(R.aviso('Este proveedor no tenía facturas a esa fecha.'));
      return;
    }
    $('cuentas').replaceChildren.apply($('cuentas'), estado.cuentas.map(cuentaEnPantalla));
  }

  function columnas(moneda) {
    const monto = function (valor) { return valor === undefined ? '' : P.formatoMonto(valor, moneda); };
    return [
      { titulo: 'Fecha', valor: function (m) { return P.formatoFecha(m.fecha); } },
      { titulo: 'Tipo', valor: function (m) { return m.tipo; } },
      { titulo: 'Número', valor: function (m) { return m.numero; }, detalle: function (m) { return m.referencia; } },
      {
        titulo: 'Vence',
        valor: function (m) { return P.formatoFecha(m.vencimiento); },
        detalle: function (m) { return R.textoDeAtraso(m.dias_vencidos); }
      },
      { titulo: 'Monto', valor: function (m) { return monto(m.monto); } },
      { titulo: 'Pendiente', valor: function (m) { return monto(m.pendiente); } },
      { titulo: 'Saldo acumulado', valor: function (m) { return monto(m.saldo_acumulado); } }
    ];
  }

  // Cada moneda es una cuenta aparte: lempiras y dólares no se suman.
  function cuentaEnPantalla(cuenta) {
    const seccion = R.bloque(
      'Cuenta en ' + R.nombreMoneda(cuenta.moneda),
      'Saldo total: ' + P.formatoMonto(cuenta.saldo_total, cuenta.moneda)
    );
    seccion.append(R.tabla(columnas(cuenta.moneda), cuenta.movimientos), R.mora(cuenta.mora, cuenta.moneda));
    return seccion;
  }

  window.EstadoCuenta = { preparar, abrir };
})();
