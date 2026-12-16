// Diálogo "Registrar factura". Mientras se escribe muestra el vencimiento,
// el ISV y el total; al guardar, el servidor los vuelve a calcular y es su
// cálculo el que queda registrado.
(function () {
  const $ = function (id) { return document.getElementById(id); };
  const ISV_PREDETERMINADO = 15;
  const DIAS_CREDITO_PREDETERMINADOS = 30;
  const FORMATO_SAR = /^\d{3}-\d{3}-\d{2}-\d{8}$/; // 000-001-01-00000001

  let empresa = null;
  let proveedores = [];
  let alGuardar = function () {};

  function preparar(opciones) {
    alGuardar = opciones.alGuardar;
    $('formulario-factura').addEventListener('input', actualizarVistaPrevia);
    $('campo-proveedor').addEventListener('change', usarPlazoDelProveedor);
    $('formulario-factura').addEventListener('submit', guardar);
    $('boton-cancelar-factura').addEventListener('click', cerrar);
  }

  function abrir(empresaActual, listaProveedores) {
    empresa = empresaActual;
    proveedores = listaProveedores;

    $('formulario-factura').reset();
    llenarProveedores();
    $('campo-fecha').value = window.Portal.hoyISO();
    $('campo-isv').value = ISV_PREDETERMINADO;
    $('campo-exento').value = 0;
    mostrarError('');
    usarPlazoDelProveedor();

    $('dialogo-factura').showModal();
  }

  function cerrar() {
    $('dialogo-factura').close();
  }

  function llenarProveedores() {
    const opciones = proveedores.map(function (p) {
      const opcion = document.createElement('option');
      opcion.value = p.id;
      opcion.textContent = p.nombre_comercial;
      return opcion;
    });
    $('campo-proveedor').replaceChildren.apply($('campo-proveedor'), opciones);
  }

  function leerFormulario() {
    const moneda = $('campo-moneda').value;
    return {
      empresa_id: empresa.id,
      proveedor_id: $('campo-proveedor').value,
      numero_factura: $('campo-numero').value.trim(),
      fecha_factura: $('campo-fecha').value,
      dias_credito: Number($('campo-dias').value),
      moneda: moneda,
      tipo_cambio: moneda === 'USD' ? Number($('campo-tipo-cambio').value) : undefined,
      subtotal_gravado: Number($('campo-gravado').value),
      subtotal_exento: Number($('campo-exento').value),
      isv_porcentaje: Number($('campo-isv').value),
      concepto: $('campo-concepto').value.trim() || undefined
    };
  }

  // ---------- Vista previa del cálculo ----------

  function actualizarVistaPrevia() {
    const datos = leerFormulario();
    const enDolares = datos.moneda === 'USD';
    $('grupo-tipo-cambio').hidden = !enDolares;
    $('campo-tipo-cambio').required = enDolares;

    const montos = calcularMontos(datos);
    $('previa-vence').textContent = calcularVencimiento(datos.fecha_factura, datos.dias_credito);
    $('previa-isv').textContent = window.Portal.formatoMonto(montos.isv, datos.moneda);
    $('previa-total').textContent = window.Portal.formatoMonto(montos.total, datos.moneda);

    avisarCai(datos);
  }

  // Mismo cálculo en centavos que hace el servidor (facturas.servicio.js):
  // el ISV solo sobre lo gravado; el exento se suma sin impuesto.
  function calcularMontos(datos) {
    const gravado = Math.round((datos.subtotal_gravado || 0) * 100);
    const exento = Math.round((datos.subtotal_exento || 0) * 100);
    const isv = Math.round(gravado * (datos.isv_porcentaje || 0) / 100);
    return { isv: isv / 100, total: (gravado + exento + isv) / 100 };
  }

  function calcularVencimiento(fechaFactura, diasCredito) {
    const vence = new Date(fechaFactura + 'T00:00:00Z');
    if (Number.isNaN(vence.getTime()) || !Number.isInteger(diasCredito)) return '—';
    vence.setUTCDate(vence.getUTCDate() + diasCredito);
    return window.Portal.formatoFecha(vence.toISOString().slice(0, 10));
  }

  function proveedorElegido() {
    return proveedores.find(function (p) { return p.id === $('campo-proveedor').value; });
  }

  // El plazo de crédito del proveedor llena los días de crédito; se pueden cambiar.
  function usarPlazoDelProveedor() {
    const proveedor = proveedorElegido();
    const plazo = proveedor && proveedor.plazo_credito_dias;
    $('campo-dias').value = Number.isInteger(plazo) ? plazo : DIAS_CREDITO_PREDETERMINADOS;
    actualizarVistaPrevia();
  }

  // El mismo criterio que el servidor (cai.servicio.js): el CAI activo cuyo
  // rango, con el formato del SAR, contiene el número de la factura.
  function caiQueCubre(numero, cais) {
    return (cais || []).find(function (c) {
      return c.activo && FORMATO_SAR.test(numero) && c.rango_desde <= numero && numero <= c.rango_hasta;
    });
  }

  // Solo avisa, no bloquea (decisión de la autora, 15/12/2026): la factura se
  // guarda sin CAI si ninguno la cubre.
  function avisarCai(datos) {
    const proveedor = proveedorElegido();
    const cai = proveedor && datos.numero_factura ? caiQueCubre(datos.numero_factura, proveedor.cais) : null;
    let aviso = '';

    if (proveedor && datos.numero_factura && !cai) {
      aviso = 'Ningún CAI activo de este proveedor cubre ese número de factura. Se guardará sin CAI.';
    } else if (cai && datos.fecha_factura > cai.fecha_limite) {
      aviso = 'El CAI que cubre esta factura venció el ' + window.Portal.formatoFecha(cai.fecha_limite) +
        '. Revise la factura antes de guardarla.';
    }

    $('aviso-cai').textContent = aviso;
    $('aviso-cai').hidden = aviso === '';
  }

  // ---------- Guardar ----------

  async function guardar(evento) {
    evento.preventDefault();
    const boton = $('boton-guardar-factura');

    // Desactivado mientras se envía: un doble clic no manda la factura dos veces.
    boton.disabled = true;
    mostrarError('');

    try {
      await window.Portal.api('/api/facturas', { metodo: 'POST', cuerpo: leerFormulario() });
      cerrar();
      await alGuardar();
    } catch (error) {
      mostrarError(error.message);
    } finally {
      boton.disabled = false;
    }
  }

  function mostrarError(texto) {
    $('error-factura').textContent = texto;
    $('error-factura').hidden = texto === '';
  }

  window.FormularioFactura = { preparar, abrir };
})();
