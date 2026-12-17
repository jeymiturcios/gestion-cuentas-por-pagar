const supabase = require('../supabase');
const { MONEDAS, esNumero, esFechaISO, faltaTipoCambio } = require('./validaciones');
const { resultadoDeAnulacion } = require('./anulaciones');
const { caiQueCubre } = require('./cai.servicio');
const { aCentavos } = require('./montos');

const ISV_PREDETERMINADO = 15; // confirmado por la cliente (07/11/2026)

// El ISV se cobra solo sobre lo gravado; el exento se suma al total bruto
// sin impuesto (decisión 9 de la cliente).
// Todo en centavos enteros: en JavaScript 100.10 * 15 da 1501.4999...
// y el ISV saldría un centavo menos.
function calcularMontos({ subtotal_gravado, subtotal_exento, isv_porcentaje }) {
  const gravado = aCentavos(subtotal_gravado);
  const exento = aCentavos(subtotal_exento);
  const isv = Math.round(gravado * isv_porcentaje / 100);

  return {
    subtotal_gravado: gravado / 100,
    subtotal_exento: exento / 100,
    subtotal: (gravado + exento) / 100,
    isv: isv / 100,
    total: (gravado + exento + isv) / 100
  };
}

// En UTC, para que la zona horaria no corra el vencimiento un día.
function calcularVencimiento(fechaFactura, diasCredito) {
  const vencimiento = new Date(fechaFactura + 'T00:00:00Z');
  vencimiento.setUTCDate(vencimiento.getUTCDate() + diasCredito);
  return vencimiento.toISOString().slice(0, 10);
}

function calcularFactura(datos) {
  return {
    fecha_vencimiento: calcularVencimiento(datos.fecha_factura, datos.dias_credito),
    ...calcularMontos(datos)
  };
}

function esMontoValido(valor) {
  return esNumero(valor) && valor >= 0;
}

function validarFactura(datos) {
  return validarDatosGenerales(datos) || validarMontos(datos);
}

function validarDatosGenerales(datos) {
  const {
    empresa_id, proveedor_id, numero_factura, fecha_factura,
    dias_credito, moneda, tipo_cambio
  } = datos;

  if (!empresa_id) return 'La empresa es obligatoria';
  if (!proveedor_id) return 'El proveedor es obligatorio';
  if (!numero_factura || String(numero_factura).trim() === '') {
    return 'El número de factura es obligatorio';
  }
  if (!esFechaISO(fecha_factura)) return 'La fecha de la factura no es válida';
  if (!Number.isInteger(dias_credito) || dias_credito < 0) {
    return 'Los días de crédito deben ser un número entero desde 0';
  }
  if (!MONEDAS.includes(moneda)) return 'La moneda debe ser lempiras o dólares';
  if (faltaTipoCambio(moneda, tipo_cambio)) return 'El tipo de cambio es obligatorio para facturas en dólares';

  return null;
}

function validarMontos({ subtotal_gravado, subtotal_exento, isv_porcentaje }) {
  if (!esMontoValido(subtotal_gravado)) return 'El subtotal gravado debe ser un número desde 0';
  if (subtotal_exento !== undefined && !esMontoValido(subtotal_exento)) {
    return 'El subtotal exento debe ser un número desde 0';
  }
  if (isv_porcentaje !== undefined &&
      !(esNumero(isv_porcentaje) && isv_porcentaje >= 0 && isv_porcentaje <= 100)) {
    return 'El ISV debe estar entre 0 y 100 %';
  }

  return null;
}

// El proveedor tiene que ser de la misma empresa; de su tabla de CAI se copia
// el que cubre el número de la factura (ADR-003).
function buscarProveedorDeEmpresa(proveedorId, empresaId) {
  return supabase
    .from('proveedores')
    .select('activo, proveedor_cai(cai, rango_desde, rango_hasta, fecha_limite, activo)')
    .eq('id', proveedorId)
    .eq('empresa_id', empresaId)
    .maybeSingle();
}

// Sin un CAI que cubra el número se guarda sin CAI: la pantalla ya lo avisó
// (decisión de la autora, 15/12/2026).
function copiaDelCai(numeroFactura, proveedor) {
  const cai = caiQueCubre(numeroFactura, proveedor.proveedor_cai);
  return {
    cai: cai ? cai.cai : null,
    rango_cai: cai ? cai.rango_desde + ' al ' + cai.rango_hasta : null
  };
}

// Arma la fila a guardar solo con lo que el servidor acepta o calcula:
// los montos y el vencimiento que mande el navegador se ignoran.
function armarFilaDeFactura(datos, proveedor) {
  const isvPorcentaje = datos.isv_porcentaje ?? ISV_PREDETERMINADO;
  const calculo = calcularFactura({
    fecha_factura: datos.fecha_factura,
    dias_credito: datos.dias_credito,
    subtotal_gravado: datos.subtotal_gravado,
    subtotal_exento: datos.subtotal_exento ?? 0,
    isv_porcentaje: isvPorcentaje
  });

  const numeroFactura = String(datos.numero_factura).trim();

  return {
    empresa_id: datos.empresa_id,
    proveedor_id: datos.proveedor_id,
    numero_factura: numeroFactura,
    ...copiaDelCai(numeroFactura, proveedor),
    fecha_factura: datos.fecha_factura,
    dias_credito: datos.dias_credito,
    moneda: datos.moneda,
    tipo_cambio: datos.moneda === 'HNL' ? 1 : datos.tipo_cambio,
    isv_porcentaje: isvPorcentaje,
    concepto: datos.concepto || null,
    ...calculo
  };
}

async function crearFactura(datos) {
  const { data: proveedor, error } = await buscarProveedorDeEmpresa(datos.proveedor_id, datos.empresa_id);

  if (error) return { data: null, error };
  if (!proveedor) return { data: null, error: { code: 'PROVEEDOR' } };
  if (!proveedor.activo) return { data: null, error: { code: 'PROVEEDOR_INACTIVO' } };

  return supabase
    .from('facturas')
    .insert(armarFilaDeFactura(datos, proveedor))
    .select()
    .single();
}

function consultarFacturas(empresaId, proveedorId) {
  let consulta = supabase
    .from('facturas')
    .select('*, proveedores(nombre_comercial), adjuntos(anulado_at)')
    .eq('empresa_id', empresaId);

  if (proveedorId) consulta = consulta.eq('proveedor_id', proveedorId);

  return consulta.order('fecha_vencimiento');
}

// El saldo y el estado se calculan en un solo lugar: la vista facturas_saldo.
function consultarSaldos(idsDeFacturas) {
  return supabase
    .from('facturas_saldo')
    .select('id, pagado, recargos, notas_credito, saldo, estado_calculado')
    .in('id', idsDeFacturas);
}

// Para el clip de la lista: solo cuenta el archivo vigente, no los anulados.
function tieneArchivoVigente(adjuntos) {
  return (adjuntos || []).some((adjunto) => !adjunto.anulado_at);
}

// Junta cada factura con su saldo y deja el proveedor y el archivo como
// campos simples.
function unirConSaldos(facturas, saldos) {
  const saldoPorId = new Map(saldos.map((fila) => [fila.id, fila]));

  return facturas.map((factura) => {
    const { proveedores, adjuntos, ...datos } = factura;
    const saldo = saldoPorId.get(factura.id);
    return {
      ...datos,
      proveedor: proveedores ? proveedores.nombre_comercial : null,
      tiene_archivo: tieneArchivoVigente(adjuntos),
      pagado: Number(saldo.pagado),
      recargos: Number(saldo.recargos),
      notas_credito: Number(saldo.notas_credito),
      saldo: Number(saldo.saldo),
      estado: saldo.estado_calculado
    };
  });
}

async function listarFacturas(empresaId, { proveedorId, conSaldo } = {}) {
  const { data: facturas, error } = await consultarFacturas(empresaId, proveedorId);
  if (error) return { data: null, error };
  if (facturas.length === 0) return { data: [], error: null };

  const { data: saldos, error: errorSaldos } = await consultarSaldos(facturas.map((f) => f.id));
  if (errorSaldos) return { data: null, error: errorSaldos };

  const resultado = unirConSaldos(facturas, saldos);
  return {
    data: conSaldo ? resultado.filter((factura) => factura.saldo > 0) : resultado,
    error: null
  };
}

// La función anular_factura de la base revisa y anula todo o nada, y devuelve
// un código: OK, SIN_MOTIVO, NO_EXISTE, YA_ANULADA o TIENE_MOVIMIENTOS.
async function anularFactura({ facturaId, empresaId, usuarioId, motivo }) {
  return resultadoDeAnulacion(await supabase.rpc('anular_factura', {
    p_factura_id: facturaId,
    p_empresa_id: empresaId,
    p_usuario_id: usuarioId,
    p_motivo: motivo
  }));
}

module.exports = {
  calcularFactura,
  validarFactura,
  crearFactura,
  listarFacturas,
  anularFactura
};
