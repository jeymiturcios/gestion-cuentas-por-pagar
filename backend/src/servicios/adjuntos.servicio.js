// Archivos adjuntos de una factura (requisitos.md: PDF, JPG o PNG, máximo
// 10 MB, archivos privados; decisiones de la autora, 16/12/2026).
//
// El archivo no pasa por la API: las funciones de Vercel aceptan cuerpos de
// unos 4.5 MB y el límite es 10 MB. Por eso se sube en tres pasos:
//   1. prepararSubida: revisa la factura y da un permiso firmado para subir.
//   2. El navegador sube el archivo directo al depósito privado.
//   3. confirmarSubida: revisa el archivo que de verdad llegó y lo registra.
// Para verlo, enlaceDeAdjunto da un enlace firmado que vence en 60 segundos.
const crypto = require('node:crypto');
const supabase = require('../supabase');
const { esTextoConContenido } = require('./validaciones');
const { nombreDeUsuario } = require('./formato');
const { resultadoDeAnulacion } = require('./anulaciones');

const DEPOSITO = 'adjuntos';
const BYTES_POR_MB = 1024 * 1024;
const TAMANO_MAXIMO = 10 * BYTES_POR_MB; // requisitos.md
const SEGUNDOS_DEL_ENLACE = 60;
const EXTENSIONES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
const NOMBRE_EN_LA_RUTA = /^[0-9a-f-]{36}\.(pdf|jpg|png)$/;
const UUID_INVALIDO = '22P02';

const COLUMNAS = [
  'id, nombre_archivo, mime_type, tamano_bytes, created_at, anulado_at, motivo_anulacion',
  'registrado_por:usuarios!adjuntos_created_by_fkey(nombre, email)'
].join(', ');

function error(codigo, mensaje) {
  return { data: null, error: { code: codigo, message: mensaje } };
}

// Un id que no es un uuid válido no puede existir en la empresa.
function deLaBase(resultado) {
  if (resultado.error && resultado.error.code === UUID_INVALIDO) return { data: null, error: null };
  return resultado;
}

// ---------- Validación ----------

function revisarTipoYTamano(mimeType, tamanoBytes) {
  if (!EXTENSIONES[mimeType]) return 'Solo se aceptan archivos PDF, JPG o PNG';
  if (!Number.isInteger(tamanoBytes) || tamanoBytes <= 0) return 'El archivo está vacío';
  if (tamanoBytes > TAMANO_MAXIMO) return 'El archivo pasa de 10 MB';
  return null;
}

function validarSubida({ empresa_id, nombre_archivo, mime_type, tamano_bytes }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esTextoConContenido(nombre_archivo)) return 'Falta el nombre del archivo';
  return revisarTipoYTamano(mime_type, tamano_bytes);
}

function validarConfirmacion({ empresa_id, ruta, nombre_archivo }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esTextoConContenido(ruta)) return 'Falta el archivo subido';
  if (!esTextoConContenido(nombre_archivo)) return 'Falta el nombre del archivo';
  return null;
}

// La ruta tiene que ser la que dio prepararSubida para esta factura:
// empresa/factura/<uuid>.<ext>. Así nadie registra el archivo de otra.
function esRutaDeLaFactura(ruta, empresaId, facturaId) {
  const carpeta = empresaId + '/' + facturaId + '/';
  return ruta.startsWith(carpeta) && NOMBRE_EN_LA_RUTA.test(ruta.slice(carpeta.length));
}

// ---------- 1. Preparar la subida ----------

async function buscarFactura(facturaId, empresaId) {
  return deLaBase(await supabase
    .from('facturas')
    .select('id, anulado_at')
    .eq('id', facturaId)
    .eq('empresa_id', empresaId)
    .maybeSingle());
}

// Una factura tiene un solo archivo vigente (decisión de la autora, 16/12/2026).
async function buscarArchivoVigente(facturaId, empresaId) {
  return supabase
    .from('adjuntos')
    .select('id')
    .eq('factura_id', facturaId)
    .eq('empresa_id', empresaId)
    .is('anulado_at', null)
    .limit(1)
    .maybeSingle();
}

// Devuelve el error que impide subir, o null si se puede.
async function impedimentoParaSubir(facturaId, empresaId) {
  const factura = await buscarFactura(facturaId, empresaId);
  if (factura.error) return factura;
  if (!factura.data) return error('NO_EXISTE');
  if (factura.data.anulado_at) return error('FACTURA_ANULADA');

  const vigente = await buscarArchivoVigente(facturaId, empresaId);
  if (vigente.error) return vigente;
  if (vigente.data) return error('YA_TIENE_ARCHIVO');
  return null;
}

async function prepararSubida(facturaId, datos) {
  const impedimento = await impedimentoParaSubir(facturaId, datos.empresa_id);
  if (impedimento) return impedimento;

  const ruta = datos.empresa_id + '/' + facturaId + '/' + crypto.randomUUID() + '.' + EXTENSIONES[datos.mime_type];
  const permiso = await supabase.storage.from(DEPOSITO).createSignedUploadUrl(ruta);
  if (permiso.error) return { data: null, error: permiso.error };
  return { data: { ruta, token: permiso.data.token }, error: null };
}

// ---------- 3. Confirmar la subida ----------

// Lo que se revisa es el archivo que de verdad llegó, no lo que dijo el navegador.
// Uno que no cumple se quita del depósito: nunca llegó a registrarse.
async function revisarArchivoSubido(ruta) {
  const deposito = supabase.storage.from(DEPOSITO);
  const { data: archivo, error: sinArchivo } = await deposito.info(ruta);
  if (sinArchivo) return error('SIN_ARCHIVO');

  const problema = revisarTipoYTamano(archivo.contentType, archivo.size);
  if (problema) {
    await deposito.remove([ruta]);
    return error('ARCHIVO_INVALIDO', problema);
  }
  return { data: archivo, error: null };
}

async function confirmarSubida(facturaId, datos, usuarioId) {
  if (!esRutaDeLaFactura(datos.ruta, datos.empresa_id, facturaId)) return error('RUTA_AJENA');

  const archivo = await revisarArchivoSubido(datos.ruta);
  if (archivo.error) return archivo;

  const { data, error: errorAlRegistrar } = await supabase.rpc('registrar_adjunto', {
    p_empresa_id: datos.empresa_id,
    p_factura_id: facturaId,
    p_nombre_archivo: datos.nombre_archivo.trim(),
    p_mime_type: archivo.data.contentType,
    p_tamano_bytes: archivo.data.size,
    p_ruta: datos.ruta,
    p_usuario_id: usuarioId
  });
  if (errorAlRegistrar) return { data: null, error: conCodigoDeLaPista(errorAlRegistrar) };
  return { data: { id: data }, error: null };
}

// La base marca con un hint la regla de un solo archivo (migración 12), para
// distinguirla de sus otros mensajes.
function conCodigoDeLaPista(errorDeLaBase) {
  if (errorDeLaBase.hint === 'YA_TIENE_ARCHIVO') return { code: 'YA_TIENE_ARCHIVO' };
  return errorDeLaBase;
}

// ---------- Ver ----------

function aplanarAdjunto({ registrado_por, ...datos }) {
  return { ...datos, tamano_bytes: Number(datos.tamano_bytes), registrado_por: nombreDeUsuario(registrado_por) };
}

async function listarAdjuntos(facturaId, empresaId) {
  const { data, error: errorAlListar } = deLaBase(await supabase
    .from('adjuntos')
    .select(COLUMNAS)
    .eq('factura_id', facturaId)
    .eq('empresa_id', empresaId)
    .order('created_at'));
  if (errorAlListar) return { data: null, error: errorAlListar };
  return { data: (data || []).map(aplanarAdjunto), error: null };
}

// Un archivo anulado ya no se ofrece para ver: era el equivocado.
async function enlaceDeAdjunto(adjuntoId, facturaId, empresaId) {
  const adjunto = deLaBase(await supabase
    .from('adjuntos')
    .select('url, anulado_at')
    .eq('id', adjuntoId)
    .eq('factura_id', facturaId)
    .eq('empresa_id', empresaId)
    .maybeSingle());
  if (adjunto.error) return adjunto;
  if (!adjunto.data) return error('NO_EXISTE');
  if (adjunto.data.anulado_at) return error('ANULADO');

  const firmado = await supabase.storage.from(DEPOSITO).createSignedUrl(adjunto.data.url, SEGUNDOS_DEL_ENLACE);
  if (firmado.error) return { data: null, error: firmado.error };
  return { data: { url: firmado.data.signedUrl }, error: null };
}

// ---------- Anular ----------

// Devuelve el código de anular_adjunto: OK, SIN_MOTIVO, NO_EXISTE o YA_ANULADO.
async function anularAdjunto({ adjuntoId, facturaId, empresaId, usuarioId, motivo }) {
  return resultadoDeAnulacion(await supabase.rpc('anular_adjunto', {
    p_adjunto_id: adjuntoId,
    p_factura_id: facturaId,
    p_empresa_id: empresaId,
    p_usuario_id: usuarioId,
    p_motivo: motivo.trim()
  }));
}

module.exports = {
  TAMANO_MAXIMO,
  validarSubida,
  validarConfirmacion,
  prepararSubida,
  confirmarSubida,
  listarAdjuntos,
  enlaceDeAdjunto,
  anularAdjunto
};
