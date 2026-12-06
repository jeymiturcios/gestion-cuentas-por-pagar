const supabase = require('../supabase');

// Solo las empresas activas de la membresia de la usuaria.
// Los ids vienen de verificarSesion, nunca del navegador.
function listarEmpresasDe(idsEmpresas) {
  return supabase
    .from('empresas')
    .select('id, razon_social, nombre_comercial')
    .in('id', idsEmpresas)
    .eq('activo', true)
    .order('nombre_comercial');
}

module.exports = { listarEmpresasDe };
