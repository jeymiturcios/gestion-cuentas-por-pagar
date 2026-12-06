const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };

function membresias() {
  return {
    select: () => ({
      eq: () => ({
        eq: () => Promise.resolve({ data: [{ empresa_id: 'empresa-1' }], error: null })
      })
    })
  };
}

beforeEach(() => {
  supabase.from.mockReset();
  supabase.auth.getUser.mockReset();

  supabase.auth.getUser.mockResolvedValue({
    data: { user: { id: 'usuaria-1', email: 'analista.demo@example.com' } },
    error: null
  });
});

describe('Manejador de errores', () => {
  test('responde 400 en JSON cuando el cuerpo no es JSON valido', async () => {
    const respuesta = await request(app)
      .post('/api/proveedores')
      .set(SESION)
      .set('Content-Type', 'application/json')
      .send('{ "razon_social": ');

    expect(respuesta.status).toBe(400);
    expect(respuesta.body).toEqual({ error: 'El cuerpo de la peticion no es JSON valido' });
  });

  test('responde 500 en JSON si la base lanza una excepcion en una ruta', async () => {
    supabase.from.mockImplementation((tabla) => {
      if (tabla === 'empresa_usuarios') return membresias();
      throw new Error('se cayo la conexion');
    });

    const respuesta = await request(app)
      .get('/api/proveedores?empresa_id=empresa-1')
      .set(SESION);

    expect(respuesta.status).toBe(500);
    expect(respuesta.body).toEqual({ error: 'Error interno del servidor' });
  });

  test('responde 500 en JSON si falla la verificacion de la sesion', async () => {
    supabase.auth.getUser.mockRejectedValue(new Error('Supabase no responde'));

    const respuesta = await request(app)
      .get('/api/proveedores?empresa_id=empresa-1')
      .set(SESION);

    expect(respuesta.status).toBe(500);
    expect(respuesta.body).toEqual({ error: 'Error interno del servidor' });
    expect(respuesta.body.error).not.toMatch(/Supabase/);
  });
});