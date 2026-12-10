const supabase = require('../supabase');

const MONEDAS = ['HNL', 'USD'];
const ISV_PREDETERMINADO = 15; // confirmado por la cliente (07/11/2026)

// Todo en centavos enteros: en JavaScript 100.10 * 15 da 1501.4999...
// y el ISV saldría un centavo menos. Las fechas en UTC, para que la zona
// horaria no corra el vencimiento un día.
function calcularFactura({ fecha_factura, dias_credito, subtotal, isv_porcentaje }) {
  const centavos = Math.round(subtotal * 100);
  const isvCentavos = Math.round(centavos * isv_porcentaje / 100);

  const vencimiento = new Date(fecha_factura + 'T00:00:00Z');
  vencimiento.setUTCDate(vencimiento.getUTCDate() + dias_credito);

  return {
    fecha_vencimiento: vencimiento.toISOString().slice(0, 10),
    subtotal: centavos / 100,
    isv: isvCentavos / 100,
    total: (centavos + isvCentavos) / 100
  };
}

function esNumero(valor) {
  return typeof valor === 'number' && Number.isFinite(valor);
}

function validarFactura(datos) {
  const {
    empresa_id, proveedor_id, numero_factura, fecha_factura,
    dias_credito, moneda, tipo_cambio, subtotal, isv_porcentaje
  } = datos;

  if (!empresa_id) return 'La empresa es obligatoria';
  if (!proveedor_id) return 'El proveedor es obligatorio';
  if (!numero_factura || String(numero_factura).trim() === '') {
    return 'El número de factura es obligatorio';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha_factura || '')) {
    return 'La fecha de la factura no es válida';
  }
  if (!Number.isInteger(dias_credito) || dias_credito < 0) {
    return 'Los días de crédito deben ser un número entero desde 0';
  }
  if (!MONEDAS.includes(moneda)) return 'La moneda debe ser lempiras o dólares';
  if (moneda === 'USD' && !(esNumero(tipo_cambio) && tipo_cambio > 0)) {
    return 'El tipo de cambio es obligatorio para facturas en dólares';
  }
  if (!esNumero(subtotal) || subtotal < 0) return 'El subtotal debe ser un número desde 0';
  if (isv_porcentaje !== undefined &&
      !(esNumero(isv_porcentaje) && isv_porcentaje >= 0 && isv_porcentaje <= 100)) {
    return 'El ISV debe estar entre 0 y 100 %';
  }

  return null;
}

async function crearFactura(datos) {
  // El proveedor tiene que ser de la misma empresa; de él se copia el CAI (ADR-003).
  const { data: proveedor, error: errorProveedor } = await supabase
    .from('proveedores')
    .select('cai, cai_rango_desde, cai_rango_hasta')
    .eq('id', datos.proveedor_id)
    .eq('empresa_id', datos.empresa_id)
    .maybeSingle();

  if (errorProveedor) return { data: null, error: errorProveedor };
  if (!proveedor) return { data: null, error: { code: 'PROVEEDOR' } };

  const isvPorcentaje = datos.isv_porcentaje ?? ISV_PREDETERMINADO;
  const montos = calcularFactura({
    fecha_factura: datos.fecha_factura,
    dias_credito: datos.dias_credito,
    subtotal: datos.subtotal,
    isv_porcentaje: isvPorcentaje
  });

  return supabase
    .from('facturas')
    .insert({
      empresa_id: datos.empresa_id,
      proveedor_id: datos.proveedor_id,
      numero_factura: String(datos.numero_factura).trim(),
      cai: proveedor.cai,
      rango_cai: proveedor.cai ? proveedor.cai_rango_desde + ' al ' + proveedor.cai_rango_hasta : null,
      fecha_factura: datos.fecha_factura,
      dias_credito: datos.dias_credito,
      moneda: datos.moneda,
      tipo_cambio: datos.moneda === 'HNL' ? 1 : datos.tipo_cambio,
      isv_porcentaje: isvPorcentaje,
      concepto: datos.concepto || null,
      ...montos
    })
    .select()
    .single();
}

async function listarFacturas(empresaId, { proveedorId, conSaldo } = {}) {
  let consulta = supabase
    .from('facturas')
    .select('*, proveedores(nombre_comercial)')
    .eq('empresa_id', empresaId);

  if (proveedorId) consulta = consulta.eq('proveedor_id', proveedorId);

  const { data: facturas, error } = await consulta.order('fecha_vencimiento');
  if (error) return { data: null, error };
  if (facturas.length === 0) return { data: [], error: null };

  // El saldo y el estado los calcula la vista facturas_saldo.
  const { data: saldos, error: errorSaldos } = await supabase
    .from('facturas_saldo')
    .select('id, pagado, saldo, estado_calculado')
    .in('id', facturas.map((factura) => factura.id));

  if (errorSaldos) return { data: null, error: errorSaldos };

  const saldoPorId = new Map(saldos.map((fila) => [fila.id, fila]));

  const resultado = facturas.map((factura) => {
    const { proveedores, ...datos } = factura;
    const saldo = saldoPorId.get(factura.id);
    return {
      ...datos,
      proveedor: proveedores ? proveedores.nombre_comercial : null,
      pagado: Number(saldo.pagado),
      saldo: Number(saldo.saldo),
      estado: saldo.estado_calculado
    };
  });

  return {
    data: conSaldo ? resultado.filter((factura) => factura.saldo > 0) : resultado,
    error: null
  };
}

module.exports = {
  calcularFactura,
  validarFactura,
  crearFactura,
  listarFacturas
};
