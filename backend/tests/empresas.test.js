const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };
const EMPRESAS_DE_LA_USUARIA = ['empresa-1', 'empresa-2'];

let consultaEmpresas;
let idsConsultados;

function baseResponde(resultado) {
  idsConsultados = null;
  consultaEmpresas = {
    select: () => consultaEmpresas,
    in: (columna, ids) => {
      idsConsultados = ids;
      return consultaEmpresas;
    },
    eq: () => consultaEmpresas,
    order: () => Promise.resolve(resultado)
  };
}

function membresias() {
  return {
    select: () => ({
      eq: () => ({
        eq: () => Promise.resolve({
          data: EMPRESAS_DE_LA_USUARIA.map((empresa_id) => ({ empresa_id })),
          error: null
        })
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

  supabase.from.mockImplementation((tabla) =>
    tabla === 'empresa_usuarios' ? membresias() : consultaEmpresas
  );
});

describe('GET /api/empresas', () => {
  it('responde 401 sin sesion y no consulta empresas', async () => {
    const respuesta = await request(app).get('/api/empresas');

    expect(respuesta.status).toBe(401);
    expect(supabase.from).not.toHaveBeenCalledWith('empresas');
  });

  it('devuelve las empresas a las que la usuaria tiene acceso', async () => {
    const empresas = [
      { id: 'empresa-1', nombre_comercial: 'Conexion Demo Sur' },
      { id: 'empresa-2', nombre_comercial: 'Telecable Demo Norte' }
    ];
    baseResponde({ data: empresas, error: null });

    const respuesta = await request(app).get('/api/empresas').set(SESION);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual(empresas);
  });

  it('solo consulta las empresas de la membresia de la usuaria', async () => {
    baseResponde({ data: [], error: null });

    await request(app).get('/api/empresas').set(SESION);

    expect(idsConsultados).toEqual(EMPRESAS_DE_LA_USUARIA);
  });

  it('responde 500 si la base de datos falla', async () => {
    baseResponde({ data: null, error: { message: 'fallo' } });

    const respuesta = await request(app).get('/api/empresas').set(SESION);

    expect(respuesta.status).toBe(500);
    expect(respuesta.body).toEqual({ error: 'No se pudieron obtener las empresas' });
  });
});
