const request = require('supertest');

const app = require('../src/app');

const VARIABLES = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];
let respaldo;

beforeEach(() => {
  respaldo = Object.fromEntries(VARIABLES.map((nombre) => [nombre, process.env[nombre]]));
});

afterEach(() => {
  VARIABLES.forEach((nombre) => {
    if (respaldo[nombre] === undefined) delete process.env[nombre];
    else process.env[nombre] = respaldo[nombre];
  });
});

describe('GET /api/config', () => {
  it('entrega la URL y la llave publica de Supabase para el navegador', async () => {
    process.env.SUPABASE_URL = 'https://proyecto-demo.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'llave-publica-demo';

    const respuesta = await request(app).get('/api/config');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({
      supabaseUrl: 'https://proyecto-demo.supabase.co',
      supabaseAnonKey: 'llave-publica-demo'
    });
  });

  it('nunca entrega la llave de servicio', async () => {
    process.env.SUPABASE_URL = 'https://proyecto-demo.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'llave-publica-demo';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'llave-secreta-demo';

    const respuesta = await request(app).get('/api/config');

    expect(JSON.stringify(respuesta.body)).not.toContain('llave-secreta-demo');
  });

  it('responde 503 si falta la configuracion', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;

    const respuesta = await request(app).get('/api/config');

    expect(respuesta.status).toBe(503);
    expect(respuesta.body).toEqual({ error: 'Configuracion incompleta' });
  });
});
