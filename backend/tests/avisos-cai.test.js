const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));
jest.mock('../src/servicios/correo', () => ({ enviarCorreo: jest.fn() }));

const supabase = require('../src/supabase');
const { enviarCorreo } = require('../src/servicios/correo');
const app = require('../src/app');

const SECRETO = 'secreto-de-prueba-123';
const TAREA = { Authorization: `Bearer ${SECRETO}` };
const RUTA = '/api/tareas/avisos-cai';

const NORTE = '10000000-0000-0000-0000-000000000001';
const SUR = '10000000-0000-0000-0000-000000000002';

let respuestas;
let consultas;

// Una consulta encadenada (select().in().eq()…) que anota sus filtros y al
// final entrega la respuesta preparada para esa tabla.
function consulta(tabla) {
  const filtros = [];
  consultas.push({ tabla, filtros });
  const q = {
    select: () => q,
    in: (columna, valores) => { filtros.push(['in', columna, valores]); return q; },
    eq: (columna, valor) => { filtros.push(['eq', columna, valor]); return q; },
    then: (resolver, rechazar) => Promise.resolve(respuestas[tabla]).then(resolver, rechazar)
  };
  return q;
}

function proveedor(nombre, empresaId, fechaLimite, empresa = 'Demo Norte') {
  return {
    nombre_comercial: nombre,
    empresa_id: empresaId,
    cai: 'CAI-FICTICIO-' + nombre,
    cai_fecha_limite: fechaLimite,
    empresas: { nombre_comercial: empresa }
  };
}

function usuaria(empresaId, email, activa = true) {
  return { empresa_id: empresaId, usuarios: { email, activo: activa } };
}

// Martes 08/12/2026 a las 6:00 de Honduras (12:00 UTC): 15 días después es
// el 23/12 y 7 días después el 15/12.
function hoyEs(instanteUTC) {
  jest.useFakeTimers({
    now: new Date(instanteUTC),
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask']
  });
}

beforeEach(() => {
  process.env.CRON_SECRET = SECRETO;
  hoyEs('2026-12-08T12:00:00Z');
  consultas = [];
  respuestas = {
    proveedores: { data: [], error: null },
    empresa_usuarios: { data: [], error: null }
  };
  supabase.from.mockReset();
  supabase.from.mockImplementation(consulta);
  enviarCorreo.mockReset();
  enviarCorreo.mockResolvedValue({ error: null });
});

afterEach(() => {
  jest.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe('GET /api/tareas/avisos-cai: quién puede llamarla', () => {
  it('responde 401 sin el secreto, sin consultar la base', async () => {
    const respuesta = await request(app).get(RUTA);

    expect(respuesta.statusCode).toBe(401);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('responde 401 con un secreto equivocado', async () => {
    const respuesta = await request(app).get(RUTA).set({ Authorization: 'Bearer otro-secreto-123' });

    expect(respuesta.statusCode).toBe(401);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('responde 401 si el servidor no tiene secreto configurado, aunque manden uno', async () => {
    delete process.env.CRON_SECRET;

    const respuesta = await request(app).get(RUTA).set({ Authorization: 'Bearer undefined' });

    expect(respuesta.statusCode).toBe(401);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('no acepta una sesión de usuaria en lugar del secreto', async () => {
    const respuesta = await request(app).get(RUTA).set({ Authorization: 'Bearer token-de-sesion' });

    expect(respuesta.statusCode).toBe(401);
  });
});

describe('GET /api/tareas/avisos-cai: qué avisa', () => {
  it('busca los CAI de proveedores activos que vencen exactamente en 15 y en 7 días', async () => {
    await request(app).get(RUTA).set(TAREA);

    const proveedores = consultas.find((c) => c.tabla === 'proveedores');
    expect(proveedores.filtros).toEqual(expect.arrayContaining([
      ['in', 'cai_fecha_limite', ['2026-12-23', '2026-12-15']],
      ['eq', 'activo', true]
    ]));
  });

  it('cuenta los días en la hora de Honduras, no en la del servidor', async () => {
    // 03:00 UTC del 16/12 todavía es el 15/12 a las 21:00 en Honduras.
    hoyEs('2026-12-16T03:00:00Z');

    await request(app).get(RUTA).set(TAREA);

    const proveedores = consultas.find((c) => c.tabla === 'proveedores');
    expect(proveedores.filtros).toContainEqual(['in', 'cai_fecha_limite', ['2026-12-30', '2026-12-22']]);
  });

  it('manda un correo a cada usuaria activa de la empresa, con cada proveedor y sus días', async () => {
    respuestas.proveedores.data = [
      proveedor('Papeleria Demo', NORTE, '2026-12-15'),
      proveedor('Transportes Ejemplo', NORTE, '2026-12-23'),
      proveedor('Ferreteria Demo', SUR, '2026-12-23', 'Demo Sur')
    ];
    respuestas.empresa_usuarios.data = [
      usuaria(NORTE, 'gerente.demo@example.com'),
      usuaria(NORTE, 'analista.demo@example.com'),
      usuaria(NORTE, 'inactiva.demo@example.com', false),
      usuaria(SUR, 'gerente.demo@example.com')
    ];

    const respuesta = await request(app).get(RUTA).set(TAREA);

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toEqual({ correos_enviados: 3, proveedores_por_vencer: 3 });

    // Cada una recibe el suyo: ninguna ve el correo de las demás.
    const enviados = enviarCorreo.mock.calls.map(([c]) => [c.para, c.asunto]);
    expect(enviados).toEqual(expect.arrayContaining([
      [['gerente.demo@example.com'], 'Demo Norte: 2 CAI de proveedores por vencer'],
      [['analista.demo@example.com'], 'Demo Norte: 2 CAI de proveedores por vencer'],
      [['gerente.demo@example.com'], 'Demo Sur: 1 CAI de proveedor por vencer']
    ]));
    expect(enviarCorreo).toHaveBeenCalledTimes(3);

    const norte = enviarCorreo.mock.calls.find(([c]) => c.asunto.includes('Demo Norte'))[0];
    expect(norte.texto).toContain('Papeleria Demo');
    expect(norte.texto).toContain('vence en 7 días (15/12/2026)');
    expect(norte.texto).toContain('Transportes Ejemplo');
    expect(norte.texto).toContain('vence en 15 días (23/12/2026)');
    expect(norte.texto).toContain('CAI-FICTICIO-Papeleria Demo');
    expect(norte.texto.indexOf('Papeleria Demo')).toBeLessThan(norte.texto.indexOf('Transportes Ejemplo'));
  });

  it('solo pregunta por las usuarias de las empresas que tienen avisos', async () => {
    respuestas.proveedores.data = [proveedor('Papeleria Demo', NORTE, '2026-12-15')];

    await request(app).get(RUTA).set(TAREA);

    const usuarias = consultas.find((c) => c.tabla === 'empresa_usuarios');
    expect(usuarias.filtros).toEqual(expect.arrayContaining([
      ['in', 'empresa_id', [NORTE]],
      ['eq', 'activo', true]
    ]));
  });

  it('sin CAI por vencer no manda correos ni busca usuarias', async () => {
    const respuesta = await request(app).get(RUTA).set(TAREA);

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toEqual({ correos_enviados: 0, proveedores_por_vencer: 0 });
    expect(enviarCorreo).not.toHaveBeenCalled();
    expect(consultas.map((c) => c.tabla)).toEqual(['proveedores']);
  });

  it('una empresa sin usuarias activas no recibe correo', async () => {
    respuestas.proveedores.data = [proveedor('Papeleria Demo', NORTE, '2026-12-15')];
    respuestas.empresa_usuarios.data = [usuaria(NORTE, 'inactiva.demo@example.com', false)];

    const respuesta = await request(app).get(RUTA).set(TAREA);

    expect(respuesta.body).toEqual({ correos_enviados: 0, proveedores_por_vencer: 1 });
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
});

describe('GET /api/tareas/avisos-cai: cuando algo falla', () => {
  it('responde 500 si falla la consulta de proveedores, sin mandar correos', async () => {
    respuestas.proveedores = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).get(RUTA).set(TAREA);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudieron revisar los CAI');
    expect(enviarCorreo).not.toHaveBeenCalled();
  });

  it('responde 500 si falla la consulta de usuarias, sin mandar correos', async () => {
    respuestas.proveedores.data = [proveedor('Papeleria Demo', NORTE, '2026-12-15')];
    respuestas.empresa_usuarios = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).get(RUTA).set(TAREA);

    expect(respuesta.statusCode).toBe(500);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });

  it('si un correo falla, igual manda los demás y responde 500 diciendo cuántos fallaron', async () => {
    respuestas.proveedores.data = [
      proveedor('Papeleria Demo', NORTE, '2026-12-15'),
      proveedor('Ferreteria Demo', SUR, '2026-12-23', 'Demo Sur')
    ];
    respuestas.empresa_usuarios.data = [
      usuaria(NORTE, 'gerente.demo@example.com'),
      usuaria(SUR, 'gerente.demo@example.com')
    ];
    enviarCorreo.mockResolvedValueOnce({ error: { message: 'rechazado' } });

    const respuesta = await request(app).get(RUTA).set(TAREA);

    expect(enviarCorreo).toHaveBeenCalledTimes(2);
    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body).toEqual({
      error: 'No se pudieron enviar todos los avisos',
      correos_enviados: 1,
      correos_fallidos: 1
    });
  });
});
