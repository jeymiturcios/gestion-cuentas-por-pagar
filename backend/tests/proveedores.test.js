const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };
const EMPRESAS_DE_LA_USUARIA = ['empresa-1'];

let respuestaProveedores;
let consulta; // lo que la ruta le pidió a la tabla proveedores

// Una consulta encadenada que anota lo que se pidió y al final entrega la
// respuesta preparada, sea cual sea el último paso (order, single…).
function consultaDeProveedores() {
  consulta = { filtros: [], insertado: null, actualizado: null };
  const q = {
    insert: (fila) => { consulta.insertado = fila; return q; },
    update: (fila) => { consulta.actualizado = fila; return q; },
    select: () => q,
    eq: (columna, valor) => { consulta.filtros.push([columna, valor]); return q; },
    order: () => q,
    single: () => Promise.resolve(respuestaProveedores),
    maybeSingle: () => Promise.resolve(respuestaProveedores),
    then: (resolver, rechazar) => Promise.resolve(respuestaProveedores).then(resolver, rechazar)
  };
  return q;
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

// Proveedor local con lo obligatorio (decisión de la autora, 15/12/2026):
// código, razón social, nombre comercial, RTN, tipo y teléfono.
const proveedorValido = {
  empresa_id: 'empresa-1',
  codigo: 'P-001',
  razon_social: 'Distribuidora Ejemplo S. de R.L.',
  nombre_comercial: 'Distribuidora Ejemplo',
  rtn: '08011999123456',
  tipo: 'LOCAL',
  telefono: '2200-0000'
};

const ERROR_CODIGO_REPETIDO = {
  code: '23505',
  message: 'duplicate key value violates unique constraint "uq_proveedores_codigo_empresa"'
};

beforeEach(() => {
  respuestaProveedores = { data: null, error: null };
  consulta = null;
  supabase.from.mockReset();
  supabase.rpc.mockReset();
  supabase.auth.getUser.mockReset();

  supabase.auth.getUser.mockResolvedValue({
    data: { user: { id: 'usuaria-1', email: 'analista.demo@example.com' } },
    error: null
  });

  supabase.from.mockImplementation((tabla) =>
    tabla === 'empresa_usuarios' ? membresias() : consultaDeProveedores()
  );
});

describe('Sesión y acceso por empresa', () => {
  it('responde 401 si no trae sesión', async () => {
    const respuesta = await request(app).get('/api/proveedores?empresa_id=empresa-1');

    expect(respuesta.statusCode).toBe(401);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it.each([
    ['listar', (r) => r.get('/api/proveedores?empresa_id=empresa-ajena')],
    ['crear', (r) => r.post('/api/proveedores').send({ ...proveedorValido, empresa_id: 'empresa-ajena' })],
    ['editar', (r) => r.put('/api/proveedores/prov-1').send({ ...proveedorValido, empresa_id: 'empresa-ajena' })],
    ['desactivar', (r) => r.patch('/api/proveedores/prov-1/estado').send({ empresa_id: 'empresa-ajena', activo: false })],
    ['registrar un CAI', (r) => r.post('/api/proveedores/prov-1/cai').send({
      empresa_id: 'empresa-ajena', cai: 'CAI-1', rango_desde: '000-001-01-00000001',
      rango_hasta: '000-001-01-00000500', fecha_limite: '2027-01-31'
    })],
    ['desactivar un CAI', (r) => r.patch('/api/proveedores/prov-1/cai/cai-1/estado').send({ empresa_id: 'empresa-ajena', activo: false })]
  ])('responde 403 al %s en una empresa ajena, sin llegar a la base', async (_accion, pedir) => {
    const respuesta = await pedir(request(app)).set(SESION);

    expect(respuesta.statusCode).toBe(403);
    expect(respuesta.body.error).toBe('No tiene acceso a esa empresa');
    expect(supabase.from).not.toHaveBeenCalledWith('proveedores');
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

describe('POST /api/proveedores: validación', () => {
  it.each([
    ['falta la empresa', { empresa_id: undefined }, 'La empresa es obligatoria'],
    ['falta el código', { codigo: '  ' }, 'El código del proveedor es obligatorio'],
    ['la razón social está vacía', { razon_social: '   ' }, 'La razón social es obligatoria'],
    ['falta el nombre comercial', { nombre_comercial: '' }, 'El nombre comercial es obligatorio'],
    ['el tipo no es local ni extranjero', { tipo: 'OTRO' }, 'El tipo debe ser local o extranjero'],
    ['falta el teléfono', { telefono: ' ' }, 'El teléfono es obligatorio'],
    ['un local trae un RTN de 13 dígitos', { rtn: '0801199912345' }, 'El RTN de un proveedor local debe tener 14 dígitos'],
    ['un extranjero no trae NIT', { tipo: 'EXTRANJERO', rtn: '' }, 'Escriba el RTN o NIT del proveedor'],
    ['el código de país no tiene 2 letras', { codigo_pais: 'HND' }, 'El código de país debe tener 2 letras (HN, US…)'],
    ['el límite de crédito es negativo', { limite_credito: -1 }, 'El límite de crédito debe ser un número desde 0'],
    ['la moneda del límite no existe', { limite_credito: 1000, limite_credito_moneda: 'EUR' }, 'La moneda del límite debe ser lempiras o dólares'],
    ['el plazo no es un número entero', { plazo_credito_dias: 2.5 }, 'El plazo de crédito debe ser un número entero de días desde 0'],
    ['el descuento pasa de 100 %', { descuento_porcentaje: 120 }, 'El descuento debe estar entre 0 y 100 %'],
    ['el correo no es válido', { email: 'ventas-sin-arroba' }, 'El correo del proveedor no es válido'],
    ['el correo del contacto no es válido', { contacto_email: 'contacto' }, 'El correo del contacto no es válido']
  ])('responde 400 si %s', async (_caso, cambio, mensaje) => {
    const respuesta = await request(app).post('/api/proveedores').set(SESION).send({ ...proveedorValido, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(supabase.from).not.toHaveBeenCalledWith('proveedores');
  });
});

describe('POST /api/proveedores', () => {
  it('guarda solo los campos de la ficha, sin espacios de más y con el país en mayúsculas', async () => {
    respuestaProveedores = { data: { id: 'prov-1' }, error: null };

    const respuesta = await request(app).post('/api/proveedores').set(SESION).send({
      ...proveedorValido,
      codigo: '  P-001 ',
      codigo_pais: 'hn',
      direccion: ' Barrio Ficticio ',
      limite_credito: 50000,
      limite_credito_moneda: 'HNL',
      plazo_credito_dias: 30,
      descuento_porcentaje: 2.5,
      contacto_nombre: 'Contacto Ficticio',
      contacto_email: 'contacto@ejemplo.test',
      activo: false,
      id: 'id-del-navegador',
      cai: 'CAI-QUE-YA-NO-VA-AQUI'
    });

    expect(respuesta.statusCode).toBe(201);
    expect(consulta.insertado).toEqual({
      empresa_id: 'empresa-1',
      codigo: 'P-001',
      razon_social: 'Distribuidora Ejemplo S. de R.L.',
      nombre_comercial: 'Distribuidora Ejemplo',
      rtn: '08011999123456',
      tipo: 'LOCAL',
      codigo_pais: 'HN',
      telefono: '2200-0000',
      email: null,
      direccion: 'Barrio Ficticio',
      limite_credito: 50000,
      limite_credito_moneda: 'HNL',
      plazo_credito_dias: 30,
      descuento_porcentaje: 2.5,
      pbx: null,
      categoria: null,
      centro_costo: null,
      contacto_nombre: 'Contacto Ficticio',
      contacto_email: 'contacto@ejemplo.test',
      contacto_telefono: null
    });
  });

  it('un local sin país queda en HN y sin moneda de límite queda en lempiras', async () => {
    respuestaProveedores = { data: { id: 'prov-1' }, error: null };

    await request(app).post('/api/proveedores').set(SESION).send(proveedorValido);

    expect(consulta.insertado).toMatchObject({ codigo_pais: 'HN', limite_credito_moneda: 'HNL', limite_credito: null });
  });

  it('acepta un extranjero con NIT libre y límite en dólares', async () => {
    respuestaProveedores = { data: { id: 'prov-2' }, error: null };

    const respuesta = await request(app).post('/api/proveedores').set(SESION).send({
      ...proveedorValido, tipo: 'EXTRANJERO', rtn: 'NIT 12-345-A', codigo_pais: 'US',
      limite_credito: 2000, limite_credito_moneda: 'USD'
    });

    expect(respuesta.statusCode).toBe(201);
    expect(consulta.insertado).toMatchObject({ tipo: 'EXTRANJERO', rtn: 'NIT 12-345-A', codigo_pais: 'US', limite_credito_moneda: 'USD' });
  });

  it('responde 409 si el código ya existe en la empresa', async () => {
    respuestaProveedores = { data: null, error: ERROR_CODIGO_REPETIDO };

    const respuesta = await request(app).post('/api/proveedores').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.body.error).toBe('Ese código ya está registrado en esta empresa');
  });

  it('responde 409 si el RTN ya existe en la empresa', async () => {
    respuestaProveedores = {
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_proveedores_rtn_empresa"' }
    };

    const respuesta = await request(app).post('/api/proveedores').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.body.error).toBe('Ese RTN o NIT ya está registrado en esta empresa');
  });

  it('responde 500 si se repite otra cosa que no es el código ni el RTN', async () => {
    respuestaProveedores = { data: null, error: { code: '23505', message: 'duplicate key "pkey"' } };

    const respuesta = await request(app).post('/api/proveedores').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar el proveedor');
  });

  it('responde 500 si la base falla', async () => {
    respuestaProveedores = { data: null, error: { message: 'fallo' } };

    const respuesta = await request(app).post('/api/proveedores').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar el proveedor');
  });
});

describe('GET /api/proveedores', () => {
  const caiViejo = { id: 'c1', cai: 'CAI-VIEJO', rango_desde: '000-001-01-00000001', rango_hasta: '000-001-01-00000500', fecha_limite: '2026-06-30', activo: true };
  const caiNuevo = { id: 'c2', cai: 'CAI-NUEVO', rango_desde: '000-001-01-00000501', rango_hasta: '000-001-01-00001000', fecha_limite: '2027-06-30', activo: true };
  const caiInactivo = { id: 'c3', cai: 'CAI-INACTIVO', rango_desde: '000-002-01-00000001', rango_hasta: '000-002-01-00000500', fecha_limite: '2028-01-31', activo: false };

  it('responde 400 si falta la empresa', async () => {
    const respuesta = await request(app).get('/api/proveedores').set(SESION);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La empresa es obligatoria');
  });

  it('sin más, lista solo los activos (para registrar facturas y pagos)', async () => {
    respuestaProveedores = { data: [], error: null };

    await request(app).get('/api/proveedores?empresa_id=empresa-1').set(SESION);

    expect(consulta.filtros).toEqual([['empresa_id', 'empresa-1'], ['activo', true]]);
  });

  it('con incluir_inactivos=true lista también los desactivados (pantalla de Proveedores)', async () => {
    respuestaProveedores = { data: [], error: null };

    await request(app).get('/api/proveedores?empresa_id=empresa-1&incluir_inactivos=true').set(SESION);

    expect(consulta.filtros).toEqual([['empresa_id', 'empresa-1']]);
  });

  it('trae sus CAI ordenados por fecha límite y el CAI actual: el activo que vence más tarde', async () => {
    respuestaProveedores = {
      data: [
        { id: 'prov-1', proveedor_cai: [caiNuevo, caiInactivo, caiViejo] },
        { id: 'prov-2', proveedor_cai: [caiInactivo] },
        { id: 'prov-3', proveedor_cai: null }
      ],
      error: null
    };

    const respuesta = await request(app).get('/api/proveedores?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body[0].cais.map((c) => c.cai)).toEqual(['CAI-VIEJO', 'CAI-NUEVO', 'CAI-INACTIVO']);
    expect(respuesta.body[0].cai_actual).toEqual(caiNuevo);
    expect(respuesta.body[0]).not.toHaveProperty('proveedor_cai');
    expect(respuesta.body[1].cai_actual).toBeNull();
    expect(respuesta.body[2]).toMatchObject({ cais: [], cai_actual: null });
  });

  it('responde 500 si la base falla', async () => {
    respuestaProveedores = { data: null, error: { message: 'fallo' } };

    const respuesta = await request(app).get('/api/proveedores?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudieron obtener los proveedores');
  });
});

describe('PUT /api/proveedores/:id', () => {
  it('responde 400 con la misma validación que al crear', async () => {
    const respuesta = await request(app).put('/api/proveedores/prov-1').set(SESION).send({ ...proveedorValido, rtn: '123' });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('El RTN de un proveedor local debe tener 14 dígitos');
  });

  it('responde 404 si el proveedor no existe en esa empresa', async () => {
    respuestaProveedores = { data: null, error: null };

    const respuesta = await request(app).put('/api/proveedores/no-existe').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(404);
    expect(respuesta.body.error).toBe('Proveedor no encontrado');
  });

  it('actualiza la ficha de ese proveedor en esa empresa, sin tocar si está activo', async () => {
    respuestaProveedores = { data: { id: 'prov-1' }, error: null };

    const respuesta = await request(app).put('/api/proveedores/prov-1').set(SESION).send({ ...proveedorValido, activo: false });

    expect(respuesta.statusCode).toBe(200);
    expect(consulta.filtros).toEqual([['id', 'prov-1'], ['empresa_id', 'empresa-1']]);
    expect(consulta.actualizado).not.toHaveProperty('activo');
    expect(consulta.actualizado).not.toHaveProperty('empresa_id');
    expect(consulta.actualizado).toMatchObject({ codigo: 'P-001', updated_at: expect.any(String) });
  });

  it('responde 409 si el código nuevo ya lo usa otro proveedor', async () => {
    respuestaProveedores = { data: null, error: ERROR_CODIGO_REPETIDO };

    const respuesta = await request(app).put('/api/proveedores/prov-1').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(409);
  });

  it('responde 500 si la base falla', async () => {
    respuestaProveedores = { data: null, error: { message: 'fallo' } };

    const respuesta = await request(app).put('/api/proveedores/prov-1').set(SESION).send(proveedorValido);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo actualizar el proveedor');
  });
});

// Nada se borra: un proveedor se desactiva y se puede volver a activar
// (decisión de la autora, 15/12/2026).
describe('PATCH /api/proveedores/:id/estado', () => {
  it('desactiva el proveedor de esa empresa', async () => {
    respuestaProveedores = { data: { id: 'prov-1', activo: false }, error: null };

    const respuesta = await request(app).patch('/api/proveedores/prov-1/estado').set(SESION)
      .send({ empresa_id: 'empresa-1', activo: false });

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toEqual({ id: 'prov-1', activo: false });
    expect(consulta.actualizado).toEqual({ activo: false, updated_at: expect.any(String) });
    expect(consulta.filtros).toEqual([['id', 'prov-1'], ['empresa_id', 'empresa-1']]);
  });

  it.each([undefined, 'false', 0])('responde 400 si activo no es verdadero o falso (%p)', async (activo) => {
    const respuesta = await request(app).patch('/api/proveedores/prov-1/estado').set(SESION)
      .send({ empresa_id: 'empresa-1', activo });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Indique si el proveedor queda activo o no');
  });

  it('responde 400 sin empresa', async () => {
    const respuesta = await request(app).patch('/api/proveedores/prov-1/estado').set(SESION).send({ activo: true });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La empresa es obligatoria');
  });

  it('responde 404 si no existe en esa empresa', async () => {
    respuestaProveedores = { data: null, error: null };

    const respuesta = await request(app).patch('/api/proveedores/otro/estado').set(SESION)
      .send({ empresa_id: 'empresa-1', activo: true });

    expect(respuesta.statusCode).toBe(404);
  });

  it('responde 500 si la base falla', async () => {
    respuestaProveedores = { data: null, error: { message: 'fallo' } };

    const respuesta = await request(app).patch('/api/proveedores/prov-1/estado').set(SESION)
      .send({ empresa_id: 'empresa-1', activo: true });

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo cambiar el estado del proveedor');
  });
});

describe('POST /api/proveedores/:id/cai', () => {
  const caiValido = {
    empresa_id: 'empresa-1',
    cai: '  A1B2C3-D4E5F6  ',
    rango_desde: '000-001-01-00000001',
    rango_hasta: '000-001-01-00005000',
    fecha_limite: '2027-01-31'
  };

  beforeEach(() => {
    supabase.rpc.mockResolvedValue({ data: 'cai-9', error: null });
  });

  it('lo registra con la función de la base y la usuaria de la sesión', async () => {
    const respuesta = await request(app).post('/api/proveedores/prov-1/cai').set(SESION)
      .send({ ...caiValido, usuario_id: 'otra-usuaria' });

    expect(respuesta.statusCode).toBe(201);
    expect(respuesta.body).toEqual({ id: 'cai-9' });
    expect(supabase.rpc).toHaveBeenCalledWith('registrar_cai', {
      p_empresa_id: 'empresa-1',
      p_proveedor_id: 'prov-1',
      p_cai: 'A1B2C3-D4E5F6',
      p_rango_desde: '000-001-01-00000001',
      p_rango_hasta: '000-001-01-00005000',
      p_fecha_limite: '2027-01-31',
      p_usuario_id: 'usuaria-1'
    });
  });

  it.each([
    ['falta el número de CAI', { cai: ' ' }, 'Escriba el número de CAI'],
    ['el rango no tiene el formato del SAR', { rango_desde: '1' }, 'El rango debe tener el formato 000-001-01-00000001'],
    ['el rango está al revés', { rango_desde: '000-001-01-00009000' }, 'El "desde" debe ser menor o igual que el "hasta", en el mismo punto de emisión'],
    ['el rango mezcla puntos de emisión', { rango_hasta: '000-002-01-00005000' }, 'El "desde" debe ser menor o igual que el "hasta", en el mismo punto de emisión'],
    ['la fecha límite no es válida', { fecha_limite: '31/01/2027' }, 'La fecha límite del CAI no es válida']
  ])('responde 400 si %s, sin llegar a la base', async (_caso, cambio, mensaje) => {
    const respuesta = await request(app).post('/api/proveedores/prov-1/cai').set(SESION).send({ ...caiValido, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 400 con el mensaje de la base si el rango se cruza con otro CAI', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'El rango se cruza con el CAI CAI-1' } });

    const respuesta = await request(app).post('/api/proveedores/prov-1/cai').set(SESION).send(caiValido);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('El rango se cruza con el CAI CAI-1');
  });

  it('responde 400 si el id del proveedor no es válido', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });

    const respuesta = await request(app).post('/api/proveedores/no-es-uuid/cai').set(SESION).send(caiValido);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Los datos no son válidos');
  });

  it('responde 500 sin mostrar el error técnico si falla la base', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'detalle interno' } });

    const respuesta = await request(app).post('/api/proveedores/prov-1/cai').set(SESION).send(caiValido);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar el CAI');
  });
});

describe('PATCH /api/proveedores/:id/cai/:caiId/estado', () => {
  const RUTA = '/api/proveedores/prov-1/cai/cai-1/estado';

  it('cambia el estado con la función de la base y la usuaria de la sesión', async () => {
    supabase.rpc.mockResolvedValue({ data: 'OK', error: null });

    const respuesta = await request(app).patch(RUTA).set(SESION).send({ empresa_id: 'empresa-1', activo: false, usuario_id: 'otra' });

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toEqual({ mensaje: 'Listo' });
    expect(supabase.rpc).toHaveBeenCalledWith('cambiar_estado_cai', {
      p_cai_id: 'cai-1',
      p_empresa_id: 'empresa-1',
      p_activo: false,
      p_usuario_id: 'usuaria-1'
    });
  });

  it('responde 400 si activo no es verdadero o falso, sin llegar a la base', async () => {
    const respuesta = await request(app).patch(RUTA).set(SESION).send({ empresa_id: 'empresa-1', activo: 'si' });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Indique si el CAI queda activo o no');
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['SE_CRUZA', 409, 'Este CAI se cruza con otro CAI activo del proveedor: desactive ese primero'],
    ['NO_EXISTE', 404, 'El CAI no existe en esta empresa']
  ])('traduce %s de la base a %i', async (codigo, estado, mensaje) => {
    supabase.rpc.mockResolvedValue({ data: codigo, error: null });

    const respuesta = await request(app).patch(RUTA).set(SESION).send({ empresa_id: 'empresa-1', activo: true });

    expect(respuesta.statusCode).toBe(estado);
    expect(respuesta.body.error).toBe(mensaje);
  });

  it('responde 404 si el id del CAI no es válido', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });

    const respuesta = await request(app).patch('/api/proveedores/prov-1/cai/no-es-uuid/estado').set(SESION)
      .send({ empresa_id: 'empresa-1', activo: true });

    expect(respuesta.statusCode).toBe(404);
  });

  it('responde 500 si falla la base o devuelve un código desconocido', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'detalle' } });
    supabase.rpc.mockResolvedValueOnce({ data: 'OTRA_COSA', error: null });

    const primera = await request(app).patch(RUTA).set(SESION).send({ empresa_id: 'empresa-1', activo: true });
    const segunda = await request(app).patch(RUTA).set(SESION).send({ empresa_id: 'empresa-1', activo: true });

    expect(primera.statusCode).toBe(500);
    expect(segunda.statusCode).toBe(500);
    expect(segunda.body.error).toBe('No se pudo cambiar el estado del CAI');
  });
});
