const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');
const { clasificarVencimientos } = require('../src/servicios/vencimientos.servicio');
const { hoyEnHonduras, diasEntre } = require('../src/servicios/fechas');

const SESION = { Authorization: 'Bearer token-valido' };
const CORTE = '2026-12-16';

function factura(id, fechaVencimiento, saldo, moneda = 'HNL') {
  return { id, proveedor: 'Proveedor ' + id, numero_factura: 'F-' + id, fecha_vencimiento: fechaVencimiento, saldo, moneda };
}

function idsDe(grupo) {
  return grupo.facturas.map((f) => f.id);
}

describe('diasEntre', () => {
  // Cuenta de calendario: del 16/12/2026 al 15/01/2027 hay 15 + 15 = 30 días.
  it('cuenta los días de calendario aunque cruce de año', () => {
    expect(diasEntre('2026-12-16', '2027-01-15')).toBe(30);
    expect(diasEntre('2026-12-16', '2026-12-10')).toBe(-6);
  });
});

describe('hoyEnHonduras', () => {
  afterEach(() => jest.useRealTimers());

  // Honduras está 6 horas detrás de UTC: a las 9 de la noche del 16/12 en
  // Tegucigalpa ya es 17/12 en UTC, pero para la cliente sigue siendo el 16.
  it('usa la fecha de Honduras, no la de UTC', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-17T03:00:00Z'));
    expect(hoyEnHonduras()).toBe('2026-12-16');
  });
});

describe('clasificarVencimientos', () => {
  const facturas = [
    factura('vencida', '2026-12-10', 1000),
    factura('vence-hoy', '2026-12-16', 200),
    factura('en-7', '2026-12-23', 300),
    factura('en-8', '2026-12-24', 400),
    factura('en-30', '2027-01-15', 500),
    factura('en-31', '2027-01-16', 600),
    factura('vencida-usd', '2026-11-16', 50.1, 'USD')
  ];

  const resultado = clasificarVencimientos(facturas, CORTE);

  it('guarda la fecha de corte con la que se clasificó', () => {
    expect(resultado.fecha_corte).toBe(CORTE);
  });

  // Días vencidos = fecha de corte − fecha de vencimiento (requisitos.md).
  it('pone en Vencidas las que vencieron antes de la fecha de corte, con sus días vencidos', () => {
    expect(idsDe(resultado.vencidas)).toEqual(['vencida', 'vencida-usd']);
    expect(resultado.vencidas.facturas[0].dias_vencidos).toBe(6);
    expect(resultado.vencidas.facturas[1].dias_vencidos).toBe(30);
  });

  it('pone en "Vencen en 7 días" desde hoy hasta el día 7', () => {
    expect(idsDe(resultado.en_7_dias)).toEqual(['vence-hoy', 'en-7']);
    expect(resultado.en_7_dias.facturas[1].dias_vencidos).toBe(-7);
  });

  it('pone en "Vencen en 30 días" del día 8 al 30, y deja fuera las que vencen después', () => {
    expect(idsDe(resultado.en_30_dias)).toEqual(['en-8', 'en-30']);
  });

  // Lempiras y dólares nunca se suman entre sí.
  it('suma el saldo de cada grupo por moneda', () => {
    expect(resultado.vencidas.totales).toEqual({ HNL: 1000, USD: 50.1 });
    expect(resultado.en_7_dias.totales).toEqual({ HNL: 500, USD: 0 });
    expect(resultado.en_30_dias.totales).toEqual({ HNL: 900, USD: 0 });
  });

  // En JavaScript 0.29 * 100 da 28.999999999999996: sin pasar a centavos
  // enteros, L 0.29 + L 0.57 no daría exactamente L 0.86.
  it('suma en centavos para no arrastrar errores de decimales', () => {
    const conDecimales = clasificarVencimientos(
      [factura('a', '2026-12-01', 0.29), factura('b', '2026-12-02', 0.57)], CORTE
    );
    expect(conDecimales.vencidas.totales.HNL).toBe(0.86);
  });
});

describe('GET /api/vencimientos', () => {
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

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(new Date('2026-12-16T15:00:00Z'));
    respuestas = {
      facturas: {
        data: [
          { id: 'f1', numero_factura: 'F-1', fecha_vencimiento: '2026-12-10', moneda: 'HNL', proveedores: { nombre_comercial: 'Cables Demo' } },
          { id: 'f2', numero_factura: 'F-2', fecha_vencimiento: '2026-12-20', moneda: 'HNL', proveedores: { nombre_comercial: 'Cables Demo' } },
          { id: 'f3', numero_factura: 'F-3', fecha_vencimiento: '2026-12-01', moneda: 'HNL', proveedores: { nombre_comercial: 'Cables Demo' } }
        ],
        error: null
      },
      facturas_saldo: {
        data: [
          { id: 'f1', pagado: 0, recargos: 0, notas_credito: 0, saldo: 1150, estado_calculado: 'VENCIDA' },
          { id: 'f2', pagado: 0, recargos: 0, notas_credito: 0, saldo: 2300, estado_calculado: 'PENDIENTE' },
          { id: 'f3', pagado: 500, recargos: 0, notas_credito: 0, saldo: 0, estado_calculado: 'PAGADA' }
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

  it('sin sesión responde 401', async () => {
    const res = await request(app).get('/api/vencimientos?empresa_id=empresa-1');
    expect(res.status).toBe(401);
  });

  it('sin empresa responde 400', async () => {
    const res = await request(app).get('/api/vencimientos').set(SESION);
    expect(res.status).toBe(400);
  });

  it('con una empresa ajena responde 403', async () => {
    const res = await request(app).get('/api/vencimientos?empresa_id=empresa-ajena').set(SESION);
    expect(res.status).toBe(403);
  });

  it('si la base falla responde 500 con un mensaje sin tecnicismos', async () => {
    respuestas.facturas = { data: null, error: { message: 'boom' } };
    const res = await request(app).get('/api/vencimientos?empresa_id=empresa-1').set(SESION);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudieron obtener los vencimientos');
  });

  // Hoy es 16/12/2026 en Honduras. La pagada (saldo 0) no aparece.
  it('clasifica solo las facturas con saldo, con la fecha de hoy como corte', async () => {
    const res = await request(app).get('/api/vencimientos?empresa_id=empresa-1').set(SESION);
    expect(res.status).toBe(200);
    expect(res.body.fecha_corte).toBe('2026-12-16');
    expect(res.body.vencidas.facturas.map((f) => f.id)).toEqual(['f1']);
    expect(res.body.vencidas.facturas[0]).toMatchObject({ proveedor: 'Cables Demo', saldo: 1150, dias_vencidos: 6 });
    expect(res.body.en_7_dias.facturas.map((f) => f.id)).toEqual(['f2']);
    expect(res.body.en_30_dias.facturas).toEqual([]);
  });
});
