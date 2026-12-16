// Avisos por correo de los CAI por vencer (decisión 7 de la cliente):
// con 15 y 7 días de anticipación, a cada usuaria activa de la empresa del
// proveedor (decisión de la autora, 15/12/2026). Avisa el día exacto (15 y
// 7 días antes), así cada CAI genera dos avisos y no uno diario. Lo llama
// una vez al día la tarea programada.
const supabase = require('../supabase');
const { enviarCorreo } = require('./correo');
const { fechaCorta } = require('./formato');

const DIAS_AVISO_CAI = [15, 7];
const ZONA_HORARIA = 'America/Tegucigalpa';
const MS_POR_DIA = 24 * 60 * 60 * 1000;

// ---------- Fechas ----------

// La fecha de hoy en Honduras (el servidor de Vercel está en UTC).
function hoyEnHonduras() {
  // en-CA escribe las fechas como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA }).format(new Date());
}

function sumarDias(fechaISO, dias) {
  return new Date(Date.parse(fechaISO) + dias * MS_POR_DIA).toISOString().slice(0, 10);
}

// [{ dias: 15, fecha: '2026-12-23' }, { dias: 7, fecha: '2026-12-15' }]
function fechasDeAviso(hoy) {
  return DIAS_AVISO_CAI.map((dias) => ({ dias, fecha: sumarDias(hoy, dias) }));
}

// ---------- Consultas ----------

function buscarCaiPorVencer(fechas) {
  return supabase
    .from('proveedores')
    .select('nombre_comercial, empresa_id, cai, cai_fecha_limite, empresas(nombre_comercial)')
    .in('cai_fecha_limite', fechas)
    .eq('activo', true);
}

// Devuelve los correos de las usuarias activas, agrupados por empresa.
async function buscarDestinatarios(empresaIds) {
  const { data, error } = await supabase
    .from('empresa_usuarios')
    .select('empresa_id, usuarios(email, activo)')
    .in('empresa_id', empresaIds)
    .eq('activo', true);

  if (error) return { data: null, error };

  const porEmpresa = new Map();
  for (const { empresa_id, usuarios } of data) {
    if (usuarios && usuarios.activo) {
      porEmpresa.set(empresa_id, [...(porEmpresa.get(empresa_id) || []), usuarios.email]);
    }
  }
  return { data: porEmpresa, error: null };
}

// ---------- El correo ----------

function agruparPorEmpresa(proveedores) {
  const porEmpresa = new Map();
  for (const proveedor of proveedores) {
    const grupo = porEmpresa.get(proveedor.empresa_id) ||
      { nombre: proveedor.empresas.nombre_comercial, proveedores: [] };
    grupo.proveedores.push(proveedor);
    porEmpresa.set(proveedor.empresa_id, grupo);
  }
  return porEmpresa;
}

function lineaDeProveedor(proveedor, avisos) {
  const { dias } = avisos.find((a) => a.fecha === proveedor.cai_fecha_limite);
  return `- ${proveedor.nombre_comercial}: vence en ${dias} días ` +
    `(${fechaCorta(proveedor.cai_fecha_limite)}). CAI ${proveedor.cai}`;
}

function armarCorreo(empresa, para, avisos) {
  const cantidad = empresa.proveedores.length;
  const lineas = [...empresa.proveedores]
    .sort((a, b) => a.cai_fecha_limite.localeCompare(b.cai_fecha_limite))
    .map((proveedor) => lineaDeProveedor(proveedor, avisos));

  return {
    para,
    asunto: `${empresa.nombre}: ${cantidad} CAI de ${cantidad === 1 ? 'proveedor' : 'proveedores'} por vencer`,
    texto: [
      'Hola:',
      '',
      `Estos proveedores de ${empresa.nombre} tienen el CAI por vencer.`,
      'Pídales a tiempo su documentación actualizada.',
      '',
      ...lineas,
      '',
      'Este aviso lo envía el Sistema de Gestión de Cuentas por Pagar.'
    ].join('\n')
  };
}

// ---------- La tarea ----------

// Manda todos los correos aunque alguno falle, y cuenta cuántos salieron.
async function enviarTodos(correos) {
  const resultados = await Promise.all(correos.map(enviarCorreo));
  const fallidos = resultados.filter((r) => r.error).length;
  return { correos_enviados: correos.length - fallidos, correos_fallidos: fallidos };
}

async function enviarAvisosCai() {
  const avisos = fechasDeAviso(hoyEnHonduras());

  const { data: proveedores, error } = await buscarCaiPorVencer(avisos.map((a) => a.fecha));
  if (error) return { data: null, error };

  const resumen = { proveedores_por_vencer: proveedores.length };
  if (proveedores.length === 0) return { data: { ...resumen, correos_enviados: 0, correos_fallidos: 0 }, error: null };

  const empresas = agruparPorEmpresa(proveedores);
  const destinatarios = await buscarDestinatarios([...empresas.keys()]);
  if (destinatarios.error) return { data: null, error: destinatarios.error };

  // Un correo por usuaria: ninguna ve el correo de las demás, y si una
  // dirección falla, las otras igual reciben su aviso.
  const correos = [...empresas].flatMap(([empresaId, empresa]) =>
    (destinatarios.data.get(empresaId) || []).map((email) => armarCorreo(empresa, [email], avisos)));

  return { data: { ...resumen, ...(await enviarTodos(correos)) }, error: null };
}

module.exports = { enviarAvisosCai };
