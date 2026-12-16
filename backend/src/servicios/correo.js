// Envío de correos con Resend (https://resend.com), por su API: no hace
// falta instalar una librería. La llave y el remitente salen de las
// variables de entorno; nunca del código ni del repositorio.
const URL_RESEND = 'https://api.resend.com/emails';

// Devuelve { error: null } si Resend lo aceptó, o { error } si no.
async function enviarCorreo({ para, asunto, texto }) {
  const { RESEND_API_KEY, CORREO_REMITENTE } = process.env;
  if (!RESEND_API_KEY || !CORREO_REMITENTE) {
    return { error: { message: 'Falta configurar el envío de correos' } };
  }

  try {
    const respuesta = await fetch(URL_RESEND, {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: CORREO_REMITENTE, to: para, subject: asunto, text: texto })
    });
    if (respuesta.ok) return { error: null };

    const { message } = await respuesta.json();
    return { error: { estado: respuesta.status, message } };
  } catch (error) {
    return { error: { message: error.message } };
  }
}

module.exports = { enviarCorreo };
