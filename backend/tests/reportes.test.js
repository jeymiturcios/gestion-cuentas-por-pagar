const request = require('supertest');
const ExcelJS = require('exceljs');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');
const {
  tramoDeMora,
  armarEstadoDeCuenta,
  armarBalances,
  armarPendientes
} = require('../src/servicios/reportes.servicio');

const SESION = { Authorization: 'Bearer token-valido' };
const CORTE = '2026-12-16';

// ---------- Datos armados a mano ----------
// Estado de cuenta de Cables Demo al 16/12/2026. Cuentas de la cliente:
//   F-3: L 1,000, su pago fue anulado          → pendiente 1,000 (venció 31/08: 107 días)
//   F-1: L 11,500 − pago 5,000 + interés 100   → pendiente 6,600 (venció 31/10: 46 días)
//   F-2: L 2,300 − nota de crédito 300         → pendiente 2,000 (vence 31/12: no vencida)
//   Saldo total en lempiras: 1,000 + 6,600 + 2,000 = 9,600.
//   F-6: $ 500, venció 16/11 (30 días)         → cuenta aparte en dólares.
// Quedan fuera: F-4 (es posterior al corte), F-5 (anulada) y el pago del 20/12.

function pago(fecha, monto, referencia, anulado) {
  return { monto_aplicado: String(monto), pagos: { fecha, referencia, anulado_at: anulado ? '2026-09-02T10:00:00Z' : null } };
}

function facturaDb(datos) {
  return {
    concepto: null, anulado_at: null, moneda: 'HNL',
    pago_aplicaciones: [], recargos: [], notas_credito: [],
    ...datos
  };
}

const FACTURAS_DEL_PROVEEDOR = [
  facturaDb({ id: 'f3', numero_factura: 'F-3', fecha_factura: '2026-08-01', fecha_vencimiento: '2026-08-31', total: '1000.00',
    pago_aplicaciones: [pago('2026-09-01', 1000, 'CHQ-ANULADO', true)] }),
  facturaDb({ id: 'f1', numero_factura: 'F-1', fecha_factura: '2026-10-01', fecha_vencimiento: '2026-10-31', total: '11500.00',
    pago_aplicaciones: [pago('2026-11-05', 5000, 'CHQ-1'), pago('2026-12-20', 1000, 'CHQ-FUTURO')],
    recargos: [{ fecha: '2026-11-20', tipo: 'INTERES', concepto: 'Pago atrasado', monto: '100.00', anulado_at: null }] }),
  facturaDb({ id: 'f2', numero_factura: 'F-2', fecha_factura: '2026-12-01', fecha_vencimiento: '2026-12-31', total: '2300.00',
    notas_credito: [{ numero: 'NC-1', fecha: '2026-12-05', motivo: 'Descuento', monto: '300.00', anulado_at: null }] }),
  facturaDb({ id: 'f4', numero_factura: 'F-4', fecha_factura: '2026-12-20', fecha_vencimiento: '2027-01-19', total: '800.00' }),
  facturaDb({ id: 'f5', numero_factura: 'F-5', fecha_factura: '2026-09-10', fecha_vencimiento: '2026-10-10', total: '999.00',
    anulado_at: '2026-09-11T10:00:00Z' }),
  facturaDb({ id: 'f6', numero_factura: 'F-6', fecha_factura: '2026-11-01', fecha_vencimiento: '2026-11-16', total: '500.00', moneda: 'USD' })
];

const PROVEEDOR = { codigo: 'PROV-0001', nombre_comercial: 'Cables Demo', razon_social: 'Distribuidora de Cable Ficticia S.A.' };

function cuentaEn(estado, moneda) {
  return estado.cuentas.find((c) => c.moneda === moneda);
}

function moraEn(mora) {
  return Object.fromEntries(mora.map((t) => [t.tramo, t.monto]));
}

// ---------- Tramos de mora ----------
// Tramos del estado de cuenta de ejemplo de la cliente; el último es
// "más de 90" (decisión de la autora, 16/12/2026).

describe('tramoDeMora', () => {
  it.each([
    [-5, 'No vencido'], [0, 'No vencido'],
    [1, '1 a 30 días'], [30, '1 a 30 días'],
    [31, '31 a 60 días'], [60, '31 a 60 días'],
    [61, '61 a 90 días'], [90, '61 a 90 días'],
    [91, 'Más de 90 días'], [400, 'Más de 90 días']
  ])('con %i días vencidos cae en "%s"', (dias, tramo) => {
    expect(tramoDeMora(dias)).toBe(tramo);
  });
});

// ---------- Estado de cuenta ----------

describe('armarEstadoDeCuenta', () => {
  const estado = armarEstadoDeCuenta(FACTURAS_DEL_PROVEEDOR, CORTE);
  const lempiras = cuentaEn(estado, 'HNL');

  it('separa una cuenta por moneda: lempiras y dólares nunca se suman', () => {
    expect(estado.cuentas.map((c) => c.moneda)).toEqual(['HNL', 'USD']);
  });

  it('lista los movimientos en orden de fecha, con el saldo acumulado', () => {
    expect(lempiras.movimientos.map((m) => [m.fecha, m.tipo, m.numero, m.monto, m.saldo_acumulado])).toEqual([
      ['2026-08-01', 'Factura', 'F-3', 1000, 1000],
      ['2026-10-01', 'Factura', 'F-1', 11500, 12500],
      ['2026-11-05', 'Pago', 'F-1', -5000, 7500],
      ['2026-11-20', 'Interés', 'F-1', 100, 7600],
      ['2026-12-01', 'Factura', 'F-2', 2300, 9900],
      ['2026-12-05', 'Nota de crédito', 'NC-1', -300, 9600]
    ]);
  });

  it('deja fuera lo anulado y lo posterior a la fecha de corte', () => {
    const numeros = lempiras.movimientos.map((m) => m.referencia + ' ' + m.numero).join(' | ');
    expect(numeros).not.toMatch(/F-4|F-5|CHQ-ANULADO|CHQ-FUTURO/);
  });

  // Días vencidos = fecha de corte − fecha de vencimiento (requisitos.md).
  it('pone en cada factura su vencimiento, sus días vencidos y su monto pendiente', () => {
    const facturas = lempiras.movimientos.filter((m) => m.tipo === 'Factura');
    expect(facturas.map((m) => [m.numero, m.vencimiento, m.dias_vencidos, m.pendiente])).toEqual([
      ['F-3', '2026-08-31', 107, 1000],
      ['F-1', '2026-10-31', 46, 6600],
      ['F-2', '2026-12-31', -15, 2000]
    ]);
  });

  it('da el saldo total y la distribución de la mora de cada moneda', () => {
    expect(lempiras.saldo_total).toBe(9600);
    expect(moraEn(lempiras.mora)).toEqual({
      'No vencido': 2000, '1 a 30 días': 0, '31 a 60 días': 6600, '61 a 90 días': 0, 'Más de 90 días': 1000
    });
    const dolares = cuentaEn(estado, 'USD');
    expect(dolares.saldo_total).toBe(500);
    expect(moraEn(dolares.mora)['1 a 30 días']).toBe(500);
  });

  it('una factura ya pagada no tiene días vencidos ni entra en la mora', () => {
    const pagada = armarEstadoDeCuenta([facturaDb({
      id: 'p', numero_factura: 'P-1', fecha_factura: '2026-10-01', fecha_vencimiento: '2026-10-31', total: '100.00',
      pago_aplicaciones: [pago('2026-10-15', 100, 'CHQ-9')]
    })], CORTE);
    const cuenta = cuentaEn(pagada, 'HNL');
    expect(cuenta.movimientos[0]).toMatchObject({ pendiente: 0, dias_vencidos: null });
    expect(cuenta.saldo_total).toBe(0);
    expect(cuenta.mora.every((t) => t.monto === 0)).toBe(true);
  });
});

// ---------- Balance por proveedor ----------

describe('armarBalances', () => {
  // Filas como las devuelve listarFacturas (con su saldo ya calculado).
  const facturas = [
    { proveedor_id: 'p1', proveedor: 'Cables Demo', moneda: 'HNL', total: 11500, recargos: 100, pagado: 5000, notas_credito: 0, saldo: 6600, anulado_at: null },
    { proveedor_id: 'p1', proveedor: 'Cables Demo', moneda: 'HNL', total: 2300, recargos: 0, pagado: 0, notas_credito: 300, saldo: 2000, anulado_at: null },
    { proveedor_id: 'p1', proveedor: 'Cables Demo', moneda: 'USD', total: 500, recargos: 0, pagado: 0, notas_credito: 0, saldo: 500, anulado_at: null },
    { proveedor_id: 'p2', proveedor: 'Imprenta Ejemplo', moneda: 'HNL', total: 1000, recargos: 0, pagado: 1000, notas_credito: 0, saldo: 0, anulado_at: null },
    { proveedor_id: 'p2', proveedor: 'Imprenta Ejemplo', moneda: 'HNL', total: 999, recargos: 0, pagado: 0, notas_credito: 0, saldo: 0, anulado_at: '2026-12-01T00:00:00Z' }
  ];
  const balance = armarBalances(facturas, CORTE);

  // Cables Demo en lempiras: facturado 11,500 + 100 de interés + 2,300 = 13,900;
  // pagado 5,000; notas 300; saldo 13,900 − 5,000 − 300 = 8,600.
  it('da facturado, pagado, notas de crédito y saldo por proveedor y moneda, sin las anuladas', () => {
    expect(balance.proveedores).toEqual([
      { proveedor_id: 'p1', proveedor: 'Cables Demo', moneda: 'HNL', facturado: 13900, pagado: 5000, notas_credito: 300, saldo: 8600 },
      { proveedor_id: 'p1', proveedor: 'Cables Demo', moneda: 'USD', facturado: 500, pagado: 0, notas_credito: 0, saldo: 500 },
      { proveedor_id: 'p2', proveedor: 'Imprenta Ejemplo', moneda: 'HNL', facturado: 1000, pagado: 1000, notas_credito: 0, saldo: 0 }
    ]);
  });

  it('da los totales de la empresa por moneda', () => {
    expect(balance.fecha_corte).toBe(CORTE);
    expect(balance.totales).toEqual({
      HNL: { facturado: 14900, pagado: 6000, notas_credito: 300, saldo: 8600 },
      USD: { facturado: 500, pagado: 0, notas_credito: 0, saldo: 500 }
    });
  });
});

// ---------- Facturas pendientes ----------

describe('armarPendientes', () => {
  const pendientes = armarPendientes([
    { id: 'a', moneda: 'HNL', fecha_vencimiento: '2026-12-31', saldo: 2000 },
    { id: 'b', moneda: 'HNL', fecha_vencimiento: '2026-08-31', saldo: 1000 },
    { id: 'c', moneda: 'HNL', fecha_vencimiento: '2026-10-31', saldo: 6600 },
    { id: 'd', moneda: 'USD', fecha_vencimiento: '2026-11-16', saldo: 500 }
  ], CORTE);

  it('ordena de la más atrasada a la que vence más tarde, con días vencidos y tramo', () => {
    expect(pendientes.facturas.map((f) => [f.id, f.dias_vencidos, f.tramo])).toEqual([
      ['b', 107, 'Más de 90 días'],
      ['c', 46, '31 a 60 días'],
      ['d', 30, '1 a 30 días'],
      ['a', -15, 'No vencido']
    ]);
  });

  it('reparte la mora y el total por moneda', () => {
    expect(pendientes.totales).toEqual({ HNL: 9600, USD: 500 });
    expect(moraEn(pendientes.mora.HNL)).toEqual({
      'No vencido': 2000, '1 a 30 días': 0, '31 a 60 días': 6600, '61 a 90 días': 0, 'Más de 90 días': 1000
    });
    expect(moraEn(pendientes.mora.USD)['1 a 30 días']).toBe(500);
  });
});

// ---------- Rutas ----------

describe('rutas de reportes', () => {
  let respuestas;
  let filtros;

  function consulta(tabla) {
    const q = {
      select: () => q,
      eq: (columna, valor) => { filtros.push([tabla, columna, valor]); return q; },
      order: () => Promise.resolve(respuestas[tabla]),
      in: () => Promise.resolve(respuestas[tabla]),
      maybeSingle: () => Promise.resolve(respuestas[tabla])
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
    filtros = [];
    respuestas = {
      proveedores: { data: PROVEEDOR, error: null },
      facturas: { data: FACTURAS_DEL_PROVEEDOR, error: null },
      facturas_saldo: { data: [], error: null }
    };
    supabase.from.mockReset();
    supabase.auth.getUser.mockReset();
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'usuaria-1' } }, error: null });
    supabase.from.mockImplementation((tabla) => (tabla === 'empresa_usuarios' ? membresias() : consulta(tabla)));
  });

  afterEach(() => jest.useRealTimers());

  function balancesDeLaBase() {
    respuestas.facturas = {
      data: [{ id: 'x', proveedor_id: 'p1', moneda: 'HNL', total: '1150.00', anulado_at: null, fecha_vencimiento: '2026-12-10',
        proveedores: { nombre_comercial: 'Cables Demo' } }],
      error: null
    };
    respuestas.facturas_saldo = {
      data: [{ id: 'x', pagado: '150.00', recargos: '0', notas_credito: '0', saldo: '1000.00', estado_calculado: 'VENCIDA' }],
      error: null
    };
  }

  describe.each([
    ['/api/reportes/balances', 'No se pudo obtener el balance por proveedor'],
    ['/api/reportes/pendientes', 'No se pudieron obtener las facturas pendientes'],
    ['/api/reportes/estado-cuenta', 'No se pudo obtener el estado de cuenta']
  ])('%s', (ruta, mensajeDeFalla) => {
    const conProveedor = ruta.endsWith('estado-cuenta') ? '&proveedor_id=p1' : '';

    it('sin sesión responde 401', async () => {
      expect((await request(app).get(ruta + '?empresa_id=empresa-1' + conProveedor)).status).toBe(401);
    });

    it('sin empresa responde 400', async () => {
      expect((await request(app).get(ruta + '?x=1' + conProveedor).set(SESION)).status).toBe(400);
    });

    it('con una empresa ajena responde 403', async () => {
      expect((await request(app).get(ruta + '?empresa_id=empresa-ajena' + conProveedor).set(SESION)).status).toBe(403);
    });

    it('si la base falla responde 500 sin tecnicismos', async () => {
      respuestas.facturas = { data: null, error: { message: 'boom' } };
      const res = await request(app).get(ruta + '?empresa_id=empresa-1' + conProveedor).set(SESION);
      expect(res.status).toBe(500);
      expect(res.body.error).toBe(mensajeDeFalla);
    });
  });

  it('el balance usa el saldo que calcula la base', async () => {
    balancesDeLaBase();
    const res = await request(app).get('/api/reportes/balances?empresa_id=empresa-1').set(SESION);
    expect(res.status).toBe(200);
    expect(res.body.proveedores[0]).toMatchObject({ proveedor: 'Cables Demo', facturado: 1150, pagado: 150, saldo: 1000 });
  });

  it('las pendientes usan la fecha de hoy como corte', async () => {
    balancesDeLaBase();
    const res = await request(app).get('/api/reportes/pendientes?empresa_id=empresa-1').set(SESION);
    expect(res.status).toBe(200);
    expect(res.body.fecha_corte).toBe('2026-12-16');
    expect(res.body.facturas[0]).toMatchObject({ proveedor: 'Cables Demo', dias_vencidos: 6, tramo: '1 a 30 días' });
  });

  describe('estado de cuenta', () => {
    const RUTA = '/api/reportes/estado-cuenta?empresa_id=empresa-1&proveedor_id=p1';

    it('sin proveedor responde 400', async () => {
      const res = await request(app).get('/api/reportes/estado-cuenta?empresa_id=empresa-1').set(SESION);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Elija un proveedor');
    });

    it('con una fecha de corte inválida responde 400', async () => {
      const res = await request(app).get(RUTA + '&fecha_corte=16/12/2026').set(SESION);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('La fecha de corte no es válida');
    });

    it('con un proveedor que no es de la empresa responde 404', async () => {
      respuestas.proveedores = { data: null, error: null };
      const res = await request(app).get(RUTA).set(SESION);
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('El proveedor no existe en esta empresa');
    });

    it('busca solo las facturas de ese proveedor y de esa empresa', async () => {
      await request(app).get(RUTA).set(SESION);
      expect(filtros).toEqual(expect.arrayContaining([
        ['facturas', 'empresa_id', 'empresa-1'], ['facturas', 'proveedor_id', 'p1'],
        ['proveedores', 'empresa_id', 'empresa-1'], ['proveedores', 'id', 'p1']
      ]));
    });

    it('sin fecha de corte usa la de hoy', async () => {
      const res = await request(app).get(RUTA).set(SESION);
      expect(res.status).toBe(200);
      expect(res.body.fecha_corte).toBe('2026-12-16');
      expect(res.body.proveedor).toEqual(PROVEEDOR);
      expect(cuentaEn(res.body, 'HNL').saldo_total).toBe(9600);
    });

    // Para sacar el estado de cuenta de un mes anterior: al 30/11 todavía no
    // existían F-2 ni la nota de crédito: 1,000 + 11,500 − 5,000 + 100 = 7,600.
    it('con una fecha de corte anterior cuenta solo lo que existía ese día', async () => {
      const res = await request(app).get(RUTA + '&fecha_corte=2026-11-30').set(SESION);
      expect(res.body.fecha_corte).toBe('2026-11-30');
      expect(cuentaEn(res.body, 'HNL').saldo_total).toBe(7600);
    });

    it('con formato=xlsx entrega un Excel con los mismos números', async () => {
      const res = await request(app).get(RUTA + '&formato=xlsx').set(SESION)
        .buffer(true).parse((respuesta, listo) => {
          const partes = [];
          respuesta.on('data', (parte) => partes.push(parte));
          respuesta.on('end', () => listo(null, Buffer.concat(partes)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/spreadsheetml/);
      expect(res.headers['content-disposition']).toBe('attachment; filename="estado-de-cuenta-PROV-0001-2026-12-16.xlsx"');

      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(res.body);
      const filas = [];
      libro.worksheets[0].eachRow((fila) => filas.push(fila.values.slice(1)));
      const texto = JSON.stringify(filas);
      expect(texto).toContain('Cables Demo');
      expect(filas).toContainEqual(expect.arrayContaining(['Saldo total en lempiras', 9600]));
      expect(filas).toContainEqual(expect.arrayContaining(['Más de 90 días', 1000]));
    });
  });
});
