// Las tareas programadas no tienen una usuaria con sesión: las llama Vercel,
// que manda "Authorization: Bearer <CRON_SECRET>". Sin el secreto correcto
// (o si el servidor no tiene uno) no pasa nadie.
const { timingSafeEqual } = require('node:crypto');

// Compara sin revelar por el tiempo de respuesta cuántos caracteres acertó.
function esIgual(recibido, esperado) {
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

function verificarTareaProgramada(req, res, next) {
  const secreto = process.env.CRON_SECRET;
  const encabezado = req.headers.authorization || '';

  if (!secreto || !esIgual(encabezado, `Bearer ${secreto}`)) {
    return res.status(401).json({ error: 'No autorizado' });
  }

  next();
}

module.exports = verificarTareaProgramada;
