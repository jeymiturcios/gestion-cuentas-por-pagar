// El estado de cuenta en Excel (requisitos.md: "exportable a Excel").
// Usa los mismos números que el reporte en pantalla: aquí no se calcula nada.
const ExcelJS = require('exceljs');

const NOMBRE_MONEDA = { HNL: 'lempiras', USD: 'dólares' };
const FORMATO_MONTO = '#,##0.00';
const FORMATO_FECHA = 'dd/mm/yyyy';
const TAMANO_TITULO = 14;

const ENCABEZADOS = [
  'Fecha', 'Tipo', 'Número', 'Referencia', 'Vencimiento',
  'Días vencidos', 'Monto del documento', 'Monto pendiente', 'Saldo acumulado'
];
const ANCHOS = [14, 16, 22, 40, 13, 13, 20, 17, 17];
const COLUMNAS_DE_FECHA = [1, 5];
const COLUMNAS_DE_MONTO = [7, 8, 9];

// En UTC, para que Excel muestre el mismo día que guarda la base.
function aFecha(fechaISO) {
  return fechaISO ? new Date(fechaISO + 'T00:00:00Z') : null;
}

function enNegrita(fila) {
  fila.font = { bold: true };
  return fila;
}

function conFormato(fila, columnas, formato) {
  columnas.forEach((columna) => { fila.getCell(columna).numFmt = formato; });
  return fila;
}

function filaDeMovimiento(m) {
  return [
    aFecha(m.fecha), m.tipo, m.numero, m.referencia, aFecha(m.vencimiento),
    m.dias_vencidos ?? null, m.monto, m.pendiente ?? null, m.saldo_acumulado
  ];
}

function escribirEncabezado(hoja, estado) {
  const titulo = hoja.addRow(['Estado de cuenta']);
  titulo.font = { bold: true, size: TAMANO_TITULO };
  hoja.addRow(['Proveedor', estado.proveedor.codigo + ' · ' + estado.proveedor.nombre_comercial]);
  hoja.addRow(['Razón social', estado.proveedor.razon_social]);
  conFormato(hoja.addRow(['Fecha de corte', aFecha(estado.fecha_corte)]), [2], FORMATO_FECHA);
}

// Cada moneda va en su propia cuenta: lempiras y dólares no se suman.
function escribirCuenta(hoja, cuenta) {
  const moneda = NOMBRE_MONEDA[cuenta.moneda];
  hoja.addRow([]);
  enNegrita(hoja.addRow(['Cuenta en ' + moneda]));
  enNegrita(hoja.addRow(ENCABEZADOS));
  cuenta.movimientos.forEach((m) => {
    const fila = hoja.addRow(filaDeMovimiento(m));
    conFormato(fila, COLUMNAS_DE_FECHA, FORMATO_FECHA);
    conFormato(fila, COLUMNAS_DE_MONTO, FORMATO_MONTO);
  });
  conFormato(enNegrita(hoja.addRow(['Saldo total en ' + moneda, cuenta.saldo_total])), [2], FORMATO_MONTO);

  hoja.addRow([]);
  enNegrita(hoja.addRow(['Distribución de la mora en ' + moneda]));
  cuenta.mora.forEach((t) => conFormato(hoja.addRow([t.tramo, t.monto]), [2], FORMATO_MONTO));
}

function estadoDeCuentaEnExcel(estado) {
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet('Estado de cuenta');
  ANCHOS.forEach((ancho, i) => { hoja.getColumn(i + 1).width = ancho; });

  escribirEncabezado(hoja, estado);
  estado.cuentas.forEach((cuenta) => escribirCuenta(hoja, cuenta));
  return libro.xlsx.writeBuffer();
}

module.exports = { estadoDeCuentaEnExcel };
