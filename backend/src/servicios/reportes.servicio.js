// Reportes (requisitos.md, sección 3): estado de cuenta por proveedor,
// balance por proveedor y facturas pendientes. Lo que se calcula aquí son
// funciones puras (armar...), probadas sin base de datos.
const supabase = require('../supabase');
const { listarFacturas } = require('./facturas.servicio');
const { diasEntre } = require('./fechas');
const { MONEDAS, sumar, sumarPorMoneda } = require('./montos');
const { esFechaISO } = require('./validaciones');

// Tramos del estado de cuenta de ejemplo de la cliente; el último es
// "más de 90" (decisión de la autora, 16/12/2026). "hasta" = días vencidos.
const TRAMOS = [
  { nombre: 'No vencido', hasta: 0 },
  { nombre: '1 a 30 días', hasta: 30 },
  { nombre: '31 a 60 días', hasta: 60 },
  { nombre: '61 a 90 días', hasta: 90 },
  { nombre: 'Más de 90 días', hasta: Infinity }
];

const NOMBRES_RECARGO = { INTERES: 'Interés', RECARGO: 'Recargo' };

// ---------- Mora ----------

function tramoDeMora(diasVencidos) {
  return TRAMOS.find((t) => diasVencidos <= t.hasta).nombre;
}

// Cuánto saldo cae en cada tramo. La lista es de una sola moneda y cada
// fila trae su tramo y su saldo en el campo indicado.
function distribuirMora(lista, campo) {
  return TRAMOS.map((t) => ({
    tramo: t.nombre,
    monto: sumar(lista.filter((fila) => fila.tramo === t.nombre), campo)
  }));
}

// Días vencidos = fecha de corte − fecha de vencimiento (requisitos.md).
function conMora(factura, fechaCorte) {
  const dias = diasEntre(factura.fecha_vencimiento, fechaCorte);
  return { ...factura, dias_vencidos: dias, tramo: tramoDeMora(dias) };
}

// ---------- Estado de cuenta ----------

const COLUMNAS_ESTADO_DE_CUENTA = [
  'id, numero_factura, fecha_factura, fecha_vencimiento, moneda, total, concepto, anulado_at',
  'pago_aplicaciones(monto_aplicado, pagos(fecha, referencia, anulado_at))',
  'recargos(fecha, tipo, concepto, monto, anulado_at)',
  'notas_credito(numero, fecha, motivo, monto, anulado_at)'
].join(', ');

// Orden dentro de un mismo día: primero la factura y después lo que la mueve.
const ORDEN_DEL_DIA = { Factura: 0, Interés: 1, Recargo: 1, Pago: 2, 'Nota de crédito': 3 };

function validarEstadoDeCuenta({ proveedor_id, fecha_corte }) {
  if (!proveedor_id) return 'Elija un proveedor';
  if (fecha_corte !== undefined && !esFechaISO(fecha_corte)) return 'La fecha de corte no es válida';
  return null;
}

// Solo cuenta lo que no está anulado y ya existía en la fecha de corte.
function cuenta(fechaCorte) {
  return (movimiento) => !movimiento.anulado_at && movimiento.fecha <= fechaCorte;
}

// Los abonos (pagos y notas de crédito) restan: van con signo negativo.
function abonosYCargos(factura, fechaCorte) {
  const vigente = cuenta(fechaCorte);
  const pagos = factura.pago_aplicaciones
    .map((a) => ({ ...a.pagos, monto: Number(a.monto_aplicado) }))
    .filter(vigente)
    .map((p) => ({ fecha: p.fecha, tipo: 'Pago', numero: factura.numero_factura, referencia: p.referencia, monto: -p.monto }));
  const recargos = factura.recargos.filter(vigente).map((r) => ({
    fecha: r.fecha, tipo: NOMBRES_RECARGO[r.tipo], numero: factura.numero_factura,
    referencia: r.concepto || '', monto: Number(r.monto)
  }));
  const notas = factura.notas_credito.filter(vigente).map((n) => ({
    fecha: n.fecha, tipo: 'Nota de crédito', numero: n.numero,
    referencia: 'Factura ' + factura.numero_factura + ' · ' + n.motivo, monto: -Number(n.monto)
  }));
  return [...pagos, ...recargos, ...notas];
}

// La fila de la factura con lo que quedaba pendiente en la fecha de corte.
// Una factura sin saldo no tiene días vencidos ni tramo.
function filaDeFactura(factura, movimientos, fechaCorte) {
  const total = Number(factura.total);
  const pendiente = sumar([{ monto: total }, ...movimientos], 'monto');
  const mora = pendiente > 0 ? conMora(factura, fechaCorte) : { dias_vencidos: null, tramo: null };
  return {
    fecha: factura.fecha_factura, tipo: 'Factura', numero: factura.numero_factura,
    referencia: factura.concepto || '', vencimiento: factura.fecha_vencimiento,
    dias_vencidos: mora.dias_vencidos, tramo: mora.tramo, monto: total, pendiente
  };
}

function enOrden(a, b) {
  return a.fecha.localeCompare(b.fecha) || ORDEN_DEL_DIA[a.tipo] - ORDEN_DEL_DIA[b.tipo];
}

function conSaldoAcumulado(movimientos) {
  return movimientos.map((m, i) => ({ ...m, saldo_acumulado: sumar(movimientos.slice(0, i + 1), 'monto') }));
}

function cuentaDeUnaMoneda(moneda, facturas, fechaCorte) {
  const filas = facturas.flatMap((f) => {
    const movimientos = abonosYCargos(f, fechaCorte);
    return [filaDeFactura(f, movimientos, fechaCorte), ...movimientos];
  });
  const deFacturas = filas.filter((m) => m.tipo === 'Factura');
  return {
    moneda,
    movimientos: conSaldoAcumulado(filas.sort(enOrden)),
    saldo_total: sumar(deFacturas, 'pendiente'),
    mora: distribuirMora(deFacturas, 'pendiente')
  };
}

function armarEstadoDeCuenta(facturas, fechaCorte) {
  const existentes = facturas.filter((f) => !f.anulado_at && f.fecha_factura <= fechaCorte);
  return {
    fecha_corte: fechaCorte,
    cuentas: MONEDAS
      .map((moneda) => ({ moneda, lista: existentes.filter((f) => f.moneda === moneda) }))
      .filter(({ lista }) => lista.length > 0)
      .map(({ moneda, lista }) => cuentaDeUnaMoneda(moneda, lista, fechaCorte))
  };
}

function buscarProveedor(empresaId, proveedorId) {
  return supabase
    .from('proveedores')
    .select('codigo, nombre_comercial, razon_social')
    .eq('empresa_id', empresaId)
    .eq('id', proveedorId)
    .maybeSingle();
}

function facturasDelProveedor(empresaId, proveedorId) {
  return supabase
    .from('facturas')
    .select(COLUMNAS_ESTADO_DE_CUENTA)
    .eq('empresa_id', empresaId)
    .eq('proveedor_id', proveedorId)
    .order('fecha_factura');
}

async function obtenerEstadoDeCuenta(empresaId, proveedorId, fechaCorte) {
  const [proveedor, facturas] = await Promise.all([
    buscarProveedor(empresaId, proveedorId),
    facturasDelProveedor(empresaId, proveedorId)
  ]);

  const error = proveedor.error || facturas.error;
  if (error) return { data: null, error };
  if (!proveedor.data) return { data: null, error: { code: 'NO_EXISTE' } };

  return { data: { proveedor: proveedor.data, ...armarEstadoDeCuenta(facturas.data, fechaCorte) }, error: null };
}

// ---------- Balance por proveedor ----------

function claveDe(factura) {
  return factura.proveedor_id + '|' + factura.moneda;
}

// Facturado = total bruto + recargos (los cargos); el saldo lo calcula la base.
function cifras(lista) {
  return {
    facturado: sumar(lista, 'total') + sumar(lista, 'recargos'),
    pagado: sumar(lista, 'pagado'),
    notas_credito: sumar(lista, 'notas_credito'),
    saldo: sumar(lista, 'saldo')
  };
}

function armarBalances(facturas, fechaCorte) {
  const activas = facturas.filter((f) => !f.anulado_at);
  const grupos = new Map();
  activas.forEach((f) => grupos.set(claveDe(f), [...(grupos.get(claveDe(f)) || []), f]));

  const proveedores = [...grupos.values()].map((lista) => ({
    proveedor_id: lista[0].proveedor_id,
    proveedor: lista[0].proveedor,
    moneda: lista[0].moneda,
    ...cifras(lista)
  }));
  proveedores.sort((a, b) => a.proveedor.localeCompare(b.proveedor) || a.moneda.localeCompare(b.moneda));

  return {
    fecha_corte: fechaCorte,
    proveedores,
    totales: Object.fromEntries(MONEDAS.map((m) => [m, cifras(activas.filter((f) => f.moneda === m))]))
  };
}

async function obtenerBalances(empresaId, fechaCorte) {
  const { data, error } = await listarFacturas(empresaId);
  if (error) return { data: null, error };
  return { data: armarBalances(data, fechaCorte), error: null };
}

// ---------- Facturas pendientes ----------

function armarPendientes(facturasConSaldo, fechaCorte) {
  const facturas = facturasConSaldo
    .map((f) => conMora(f, fechaCorte))
    .sort((a, b) => b.dias_vencidos - a.dias_vencidos);
  return {
    fecha_corte: fechaCorte,
    facturas,
    totales: sumarPorMoneda(facturas, 'saldo'),
    mora: Object.fromEntries(MONEDAS.map((m) => [m, distribuirMora(facturas.filter((f) => f.moneda === m), 'saldo')]))
  };
}

async function obtenerPendientes(empresaId, fechaCorte) {
  const { data, error } = await listarFacturas(empresaId, { conSaldo: true });
  if (error) return { data: null, error };
  return { data: armarPendientes(data, fechaCorte), error: null };
}

module.exports = {
  TRAMOS,
  tramoDeMora,
  armarEstadoDeCuenta,
  armarBalances,
  armarPendientes,
  validarEstadoDeCuenta,
  obtenerEstadoDeCuenta,
  obtenerBalances,
  obtenerPendientes
};
