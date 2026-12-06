const request = require('supertest');

const app = require('../src/app');

let respaldo;

beforeEach(() => {
  respaldo = process.env.ORIGENES_PERMITIDOS;
});

afterEach(() => {
  if (respaldo === undefined) delete process.env.ORIGENES_PERMITIDOS;
  else process.env.ORIGENES_PERMITIDOS = respaldo;
});

describe('CORS', () => {
  it('no autoriza a otro sitio a leer la API', async () => {
    delete process.env.ORIGENES_PERMITIDOS;

    const respuesta = await request(app).get('/api/health').set('Origin', 'https://sitio-ajeno.example');

    expect(respuesta.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('autoriza solo los origenes de ORIGENES_PERMITIDOS', async () => {
    process.env.ORIGENES_PERMITIDOS = 'http://localhost:5055, https://otro-permitido.example';

    const permitido = await request(app).get('/api/health').set('Origin', 'http://localhost:5055');
    const ajeno = await request(app).get('/api/health').set('Origin', 'https://sitio-ajeno.example');

    expect(permitido.headers['access-control-allow-origin']).toBe('http://localhost:5055');
    expect(ajeno.headers['access-control-allow-origin']).toBeUndefined();
  });
});
