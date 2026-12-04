const supabase = require('../supabase');

async function verificarSesion(req, res, next) {
  const encabezado = req.headers.authorization || '';
  const [tipo, token] = encabezado.split(' ');

  if (tipo !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Sesion requerida' });
  }

  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return res.status(401).json({ error: 'Sesion invalida o vencida' });
  }

  const { data: membresias, error: errorMembresias } = await supabase
    .from('empresa_usuarios')
    .select('empresa_id')
    .eq('usuario_id', data.user.id)
    .eq('activo', true);

  if (errorMembresias) {
    return res.status(500).json({ error: 'No se pudo verificar el acceso' });
  }

  req.usuario = {
    id: data.user.id,
    email: data.user.email,
    empresas: membresias.map((membresia) => membresia.empresa_id)
  };

  next();
}

module.exports = verificarSesion;