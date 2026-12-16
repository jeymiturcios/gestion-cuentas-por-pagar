const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };
const RUTA = '/api/resumen?empresa_id=empresa-1';

let respuestas;

function consulta(tabla) {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => Promise.resolve(respuestas[tabla]),
    in: () => Promise.resolve(respuestas[tabla])
  };
  return q;
}

function membresias() {
  return {
    select: () => ({
      eq: () => ({ eq: () => Promise.resolve({ data: [{ empresa_id: 'empresa-1' }], error: null }) })
    })
  };
}

function facturaDb(id, fechaVencimiento, moneda) {
  return { id, numero_factura: 'F-' + id, fecha_vencimiento: fechaVencimiento, moneda, proveedores: { nombre_comercial: 'Cables Demo' } };
}

function saldoDb(id, saldo) {
  return { id, pagado: 0, recargos: 0, notas_credito: 0, saldo, estado_calculado: 'PENDIENTE' };
}

function pagoDb(id, fecha, anulado) {
  return {
    id, fecha, monto: 100, moneda: 'HNL', referencia: 'CHQ-' + id,
    anulado_at: anulado ? '2026-12-15T10:00:00Z' : null,
    proveedores: { nombre_comercial: 'Cables Demo' },
    registrado_por: { nombre: 'Analista Demo', email: 'analista.demo@example.com' },
    pago_aplicaciones: []
  };
}

beforeEach(() => {
  // Hoy es 16/12/2026 en Honduras.
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(new Date('2026-12-16T15:00:00Z'));
  respuestas = {
    facturas: {
      data: [
        facturaDb('vencida', '2026-12-10', 'HNL'),
        facturaDb('en-4-dias', '2026-12-20', 'HNL'),
        facturaDb('en-dolares', '2027-01-30', 'USD'),
        facturaDb('pagada', '2026-12-01', 'HNL')
      ],
      error: null
    },
    facturas_saldo: {
      data: [saldoDb('vencida', 1150), saldoDb('en-4-dias', 2300), saldoDb('en-dolares', 100.5), saldoDb('pagada', 0)],
      error: null
    },
    // Como la base: del más reciente al más viejo.
    pagos: {
      data: [
        pagoDb('p7', '2026-12-16'), pagoDb('p6', '2026-12-15', true), pagoDb('p5', '2026-12-14'),
        pagoDb('p4', '2026-12-13'), pagoDb('p3', '2026-12-12'), pagoDb('p2', '2026-12-11'), pagoDb('p1', '2026-12-10')
      ],
      error: null
    }
  };
  supabase.from.mockReset();
  supabase.auth.getUser.mockReset();
  supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'usuaria-1' } }, error: null });
  supabase.from.mockImplementation((tabla) => (tabla === 'empresa_usuarios' ? membresias() : consulta(tabla)));
});

afterEach(() => jest.useRealTimers());

describe('GET /api/resumen', () => {
  it('sin sesión responde 401', async () => {
    expect((await request(app).get(RUTA)).status).toBe(401);
  });

  it('sin empresa responde 400', async () => {
    expect((await request(app).get('/api/resumen').set(SESION)).status).toBe(400);
  });

  it('con una empresa ajena responde 403', async () => {
    expect((await request(app).get('/api/resumen?empresa_id=empresa-ajena').set(SESION)).status).toBe(403);
  });

  it.each(['facturas', 'pagos'])('si falla la consulta de %s responde 500 sin tecnicismos', async (tabla) => {
    respuestas[tabla] = { data: null, error: { message: 'boom' } };
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudo obtener el resumen');
  });

  // Cuenta a mano: L 1,150 + L 2,300 = L 3,450; los dólares van aparte.
  it('suma el saldo por pagar por moneda, sin mezclar lempiras y dólares', async () => {
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.status).toBe(200);
    expect(res.body.fecha_corte).toBe('2026-12-16');
    expect(res.body.saldo).toEqual({ HNL: 3450, USD: 100.5 });
  });

  it('separa lo vencido y lo que vence en los próximos 7 días, con cuántas facturas son', async () => {
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.body.vencido).toEqual({ cantidad: 1, totales: { HNL: 1150, USD: 0 } });
    expect(res.body.en_7_dias).toEqual({ cantidad: 1, totales: { HNL: 2300, USD: 0 } });
  });

  // Un pago anulado no cuenta: se salta y se toman los 5 siguientes.
  it('trae los últimos 5 pagos sin contar los anulados', async () => {
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.body.ultimos_pagos.map((p) => p.id)).toEqual(['p7', 'p5', 'p4', 'p3', 'p2']);
    expect(res.body.ultimos_pagos[0]).toMatchObject({ proveedor: 'Cables Demo', monto: 100, registrado_por: 'Analista Demo' });
  });
});
