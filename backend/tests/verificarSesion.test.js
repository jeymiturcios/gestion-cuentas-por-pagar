jest.mock('../src/supabase', () => ({
  auth: { getUser: jest.fn() },
  from: jest.fn()
}));

const supabase = require('../src/supabase');
const verificarSesion = require('../src/middlewares/verificarSesion');

const USUARIA = { id: 'usuaria-1', email: 'gerente.demo@example.com' };

function crearRespuesta() {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

function tokenValido() {
  supabase.auth.getUser.mockResolvedValue({ data: { user: USUARIA }, error: null });
}

function membresiasResponden(resultado) {
  supabase.from.mockReturnValue({
    select: () => ({
      eq: () => ({
        eq: () => Promise.resolve(resultado)
      })
    })
  });
}

beforeEach(() => {
  supabase.auth.getUser.mockReset();
  supabase.from.mockReset();
});

describe('verificarSesion', () => {
  it('responde 401 si no trae el encabezado Authorization', async () => {
    const req = { headers: {} };
    const res = crearRespuesta();
    const next = jest.fn();

    await verificarSesion(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
    expect(supabase.auth.getUser).not.toHaveBeenCalled();
  });

  it('responde 401 si el encabezado no es de tipo Bearer', async () => {
    const req = { headers: { authorization: 'Basic abc123' } };
    const res = crearRespuesta();
    const next = jest.fn();

    await verificarSesion(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('responde 401 si el token es invalido o esta vencido', async () => {
    supabase.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'invalid JWT' }
    });
    const req = { headers: { authorization: 'Bearer token-falso' } };
    const res = crearRespuesta();
    const next = jest.fn();

    await verificarSesion(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('responde 500 si no se pueden leer las membresias', async () => {
    tokenValido();
    membresiasResponden({ data: null, error: { message: 'falla de red' } });
    const req = { headers: { authorization: 'Bearer token-valido' } };
    const res = crearRespuesta();
    const next = jest.fn();

    await verificarSesion(req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
  });

  it('deja pasar y carga la usuaria con sus empresas', async () => {
    tokenValido();
    membresiasResponden({
      data: [{ empresa_id: 'empresa-1' }, { empresa_id: 'empresa-2' }],
      error: null
    });
    const req = { headers: { authorization: 'Bearer token-valido' } };
    const res = crearRespuesta();
    const next = jest.fn();

    await verificarSesion(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(supabase.auth.getUser).toHaveBeenCalledWith('token-valido');
    expect(req.usuario).toEqual({
      id: 'usuaria-1',
      email: 'gerente.demo@example.com',
      empresas: ['empresa-1', 'empresa-2']
    });
  });
});