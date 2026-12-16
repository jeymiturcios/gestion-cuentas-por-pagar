const { enviarCorreo } = require('../src/servicios/correo');

const CORREO = {
  para: ['gerente.demo@example.com'],
  asunto: 'Demo Norte: 1 CAI de proveedor por vencer',
  texto: 'Papeleria Demo vence en 7 días'
};

beforeEach(() => {
  process.env.RESEND_API_KEY = 're_prueba_123';
  process.env.CORREO_REMITENTE = 'Cuentas por Pagar <avisos@example.com>';
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'correo-1' }) });
});

afterEach(() => {
  delete process.env.RESEND_API_KEY;
  delete process.env.CORREO_REMITENTE;
  delete global.fetch;
});

describe('enviarCorreo', () => {
  it('manda el correo a Resend con la llave del servidor', async () => {
    const resultado = await enviarCorreo(CORREO);

    expect(resultado).toEqual({ error: null });
    expect(global.fetch).toHaveBeenCalledWith('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer re_prueba_123', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Cuentas por Pagar <avisos@example.com>',
        to: ['gerente.demo@example.com'],
        subject: 'Demo Norte: 1 CAI de proveedor por vencer',
        text: 'Papeleria Demo vence en 7 días'
      })
    });
  });

  it('devuelve un error si Resend lo rechaza', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({ message: 'dominio no verificado' }) });

    const resultado = await enviarCorreo(CORREO);

    expect(resultado.error).toEqual({ estado: 403, message: 'dominio no verificado' });
  });

  it('devuelve un error si no hay conexión con Resend', async () => {
    global.fetch.mockRejectedValue(new Error('sin red'));

    const resultado = await enviarCorreo(CORREO);

    expect(resultado.error).toEqual({ message: 'sin red' });
  });

  it.each(['RESEND_API_KEY', 'CORREO_REMITENTE'])('sin %s no intenta enviar', async (variable) => {
    delete process.env[variable];

    const resultado = await enviarCorreo(CORREO);

    expect(resultado.error).toEqual({ message: 'Falta configurar el envío de correos' });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
