// Ficha del proveedor (decisión 8 de la cliente y de la autora, 15/12/2026).
// Obligatorios: código, razón social, nombre comercial, RTN/NIT, tipo y
// teléfono. Un proveedor no se borra: se desactiva. Su CAI vive en su propia
// tabla (cai.servicio.js).
const supabase = require('../supabase');
const { MONEDAS, esNumero, esTextoConContenido } = require('./validaciones');
const { caiActual, ordenarPorFechaLimite } = require('./cai.servicio');

const TIPOS = ['LOCAL', 'EXTRANJERO'];
const PAIS_DE_UN_LOCAL = 'HN';
const RTN_LOCAL = /^\d{14}$/;
const CODIGO_PAIS = /^[A-Z]{2}$/;
const CORREO = /^[^\s@]+@[^\s@]+$/;
const DESCUENTO_MAXIMO = 100;

// ---------- Validación ----------

function validarProveedor(datos) {
  return validarIdentidad(datos) || validarCredito(datos) || validarCorreos(datos);
}

function validarIdentidad({ empresa_id, codigo, razon_social, nombre_comercial, tipo, rtn, telefono, codigo_pais }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esTextoConContenido(codigo)) return 'El código del proveedor es obligatorio';
  if (!esTextoConContenido(razon_social)) return 'La razón social es obligatoria';
  if (!esTextoConContenido(nombre_comercial)) return 'El nombre comercial es obligatorio';
  if (!TIPOS.includes(tipo)) return 'El tipo debe ser local o extranjero';
  if (tipo === 'LOCAL' && !RTN_LOCAL.test(rtn)) return 'El RTN de un proveedor local debe tener 14 dígitos';
  if (!esTextoConContenido(rtn)) return 'Escriba el RTN o NIT del proveedor';
  if (!esTextoConContenido(telefono)) return 'El teléfono es obligatorio';
  if (codigo_pais !== undefined && !CODIGO_PAIS.test(String(codigo_pais).trim().toUpperCase())) {
    return 'El código de país debe tener 2 letras (HN, US…)';
  }
  return null;
}

function esOpcionalDesdeCero(valor) {
  return valor === undefined || valor === null || (esNumero(valor) && valor >= 0);
}

function validarCredito({ limite_credito, limite_credito_moneda, plazo_credito_dias, descuento_porcentaje }) {
  if (!esOpcionalDesdeCero(limite_credito)) return 'El límite de crédito debe ser un número desde 0';
  if (limite_credito_moneda !== undefined && !MONEDAS.includes(limite_credito_moneda)) {
    return 'La moneda del límite debe ser lempiras o dólares';
  }
  if (!esOpcionalDesdeCero(plazo_credito_dias) || (esNumero(plazo_credito_dias) && !Number.isInteger(plazo_credito_dias))) {
    return 'El plazo de crédito debe ser un número entero de días desde 0';
  }
  if (!esOpcionalDesdeCero(descuento_porcentaje) || descuento_porcentaje > DESCUENTO_MAXIMO) {
    return 'El descuento debe estar entre 0 y 100 %';
  }
  return null;
}

function esCorreoOpcional(valor) {
  return !esTextoConContenido(valor) || CORREO.test(valor.trim());
}

function validarCorreos({ email, contacto_email }) {
  if (!esCorreoOpcional(email)) return 'El correo del proveedor no es válido';
  if (!esCorreoOpcional(contacto_email)) return 'El correo del contacto no es válido';
  return null;
}

// ---------- La ficha que se guarda ----------

function textoOpcional(valor) {
  return esTextoConContenido(valor) ? valor.trim() : null;
}

function numeroOpcional(valor) {
  return esNumero(valor) ? valor : null;
}

// Solo los campos de la ficha: el id, la empresa y si está activo nunca los
// cambia el formulario.
function camposDeLaFicha(datos) {
  return {
    codigo: datos.codigo.trim(),
    razon_social: datos.razon_social.trim(),
    nombre_comercial: datos.nombre_comercial.trim(),
    rtn: datos.rtn.trim(),
    tipo: datos.tipo,
    codigo_pais: textoOpcional(datos.codigo_pais)?.toUpperCase() || PAIS_DE_UN_LOCAL,
    telefono: datos.telefono.trim(),
    email: textoOpcional(datos.email),
    direccion: textoOpcional(datos.direccion),
    limite_credito: numeroOpcional(datos.limite_credito),
    limite_credito_moneda: datos.limite_credito_moneda || MONEDAS[0],
    plazo_credito_dias: numeroOpcional(datos.plazo_credito_dias),
    descuento_porcentaje: numeroOpcional(datos.descuento_porcentaje),
    pbx: textoOpcional(datos.pbx),
    categoria: textoOpcional(datos.categoria),
    centro_costo: textoOpcional(datos.centro_costo),
    contacto_nombre: textoOpcional(datos.contacto_nombre),
    contacto_email: textoOpcional(datos.contacto_email),
    contacto_telefono: textoOpcional(datos.contacto_telefono)
  };
}

function ahora() {
  return new Date().toISOString();
}

function crearProveedor(datos) {
  return supabase
    .from('proveedores')
    .insert({ empresa_id: datos.empresa_id, ...camposDeLaFicha(datos) })
    .select()
    .single();
}

function actualizarProveedor(id, datos) {
  return supabase
    .from('proveedores')
    .update({ ...camposDeLaFicha(datos), updated_at: ahora() })
    .eq('id', id)
    .eq('empresa_id', datos.empresa_id)
    .select()
    .maybeSingle();
}

function cambiarEstadoProveedor(id, empresaId, activo) {
  return supabase
    .from('proveedores')
    .update({ activo, updated_at: ahora() })
    .eq('id', id)
    .eq('empresa_id', empresaId)
    .select('id, activo')
    .maybeSingle();
}

// ---------- Listar ----------

// Deja cada proveedor con su tabla de CAI ordenada y el CAI que se muestra.
function conSusCai({ proveedor_cai, ...proveedor }) {
  const cais = ordenarPorFechaLimite(proveedor_cai);
  return { ...proveedor, cais, cai_actual: caiActual(cais) };
}

// Sin incluirInactivos solo trae los activos: los que se usan al registrar
// facturas y pagos.
async function listarProveedores(empresaId, { incluirInactivos = false } = {}) {
  let consulta = supabase
    .from('proveedores')
    .select('*, proveedor_cai(id, cai, rango_desde, rango_hasta, fecha_limite, activo)')
    .eq('empresa_id', empresaId);

  if (!incluirInactivos) consulta = consulta.eq('activo', true);

  const { data, error } = await consulta.order('razon_social');
  if (error) return { data: null, error };
  return { data: data.map(conSusCai), error: null };
}

module.exports = {
  validarProveedor,
  crearProveedor,
  actualizarProveedor,
  cambiarEstadoProveedor,
  listarProveedores
};
