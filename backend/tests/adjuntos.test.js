const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() },
  storage: { from: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };
const EMPRESA = 'empresa-1';
const FACTURA = 'factura-1';
const BASE = '/api/facturas/' + FACTURA + '/adjuntos';
const UUID_DEL_ARCHIVO = '0b6f5a4e-1c2d-4e3f-9a8b-7c6d5e4f3a2b';
const RUTA_VALIDA = EMPRESA + '/' + FACTURA + '/' + UUID_DEL_ARCHIVO + '.pdf';
const DIEZ_MB = 10 * 1024 * 1024; // requisitos.md: máximo 10 MB

let respuestas;
let filtros;
let deposito;

// .is('anulado_at', null) busca el archivo vigente: tiene su propia respuesta.
function consulta(tabla) {
  let clave = tabla;
  const q = {
    select: () => q,
    eq: (columna, valor) => { filtros.push([tabla, columna, valor]); return q; },
    is: (columna, valor) => { filtros.push([tabla, columna, valor]); clave = tabla + ':vigente'; return q; },
    limit: () => q,
    order: () => Promise.resolve(respuestas[clave]),
    maybeSingle: () => Promise.resolve(respuestas[clave])
  };
  return q;
}

function membresias() {
  return {
    select: () => ({
      eq: () => ({ eq: () => Promise.resolve({ data: [{ empresa_id: EMPRESA }], error: null }) })
    })
  };
}

beforeEach(() => {
  filtros = [];
  respuestas = {
    facturas: { data: { id: FACTURA, anulado_at: null }, error: null },
    adjuntos: { data: { url: RUTA_VALIDA, anulado_at: null }, error: null },
    'adjuntos:vigente': { data: null, error: null } // la factura todavía no tiene archivo
  };
  deposito = {
    createSignedUploadUrl: jest.fn().mockResolvedValue({ data: { token: 'permiso-firmado' }, error: null }),
    info: jest.fn().mockResolvedValue({ data: { size: 2048, contentType: 'application/pdf' }, error: null }),
    remove: jest.fn().mockResolvedValue({ data: [], error: null }),
    createSignedUrl: jest.fn().mockResolvedValue({ data: { signedUrl: 'https://enlace-firmado' }, error: null })
  };
  supabase.from.mockReset();
  supabase.rpc.mockReset();
  supabase.rpc.mockResolvedValue({ data: 'adjunto-nuevo', error: null });
  supabase.storage.from.mockReset();
  supabase.storage.from.mockReturnValue(deposito);
  supabase.auth.getUser.mockReset();
  supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'usuaria-1' } }, error: null });
  supabase.from.mockImplementation((tabla) => (tabla === 'empresa_usuarios' ? membresias() : consulta(tabla)));
});

// ---------- 1. Preparar la subida ----------

describe('POST /api/facturas/:id/adjuntos/subida', () => {
  const pedir = (cuerpo) => request(app).post(BASE + '/subida').set(SESION).send({
    empresa_id: EMPRESA, nombre_archivo: 'factura.pdf', mime_type: 'application/pdf', tamano_bytes: 2048, ...cuerpo
  });

  it('sin sesión responde 401', async () => {
    expect((await request(app).post(BASE + '/subida').send({})).status).toBe(401);
  });

  it.each([
    ['sin empresa', { empresa_id: undefined }, 'La empresa es obligatoria'],
    ['sin nombre', { nombre_archivo: ' ' }, 'Falta el nombre del archivo'],
    ['un Word', { mime_type: 'application/msword' }, 'Solo se aceptan archivos PDF, JPG o PNG'],
    ['un archivo vacío', { tamano_bytes: 0 }, 'El archivo está vacío'],
    ['un archivo de 10 MB y 1 byte', { tamano_bytes: DIEZ_MB + 1 }, 'El archivo pasa de 10 MB']
  ])('con %s responde 400', async (_caso, cambio, mensaje) => {
    const res = await pedir(cambio);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
  });

  it.each([['image/jpeg'], ['image/png']])('acepta %s', async (tipo) => {
    expect((await pedir({ mime_type: tipo })).status).toBe(201);
  });

  it('acepta un archivo de 10 MB justos', async () => {
    expect((await pedir({ tamano_bytes: DIEZ_MB })).status).toBe(201);
  });

  it('con una empresa ajena responde 403', async () => {
    expect((await pedir({ empresa_id: 'empresa-ajena' })).status).toBe(403);
  });

  it('con una factura que no es de la empresa responde 404', async () => {
    respuestas.facturas = { data: null, error: null };
    const res = await pedir({});
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('La factura no existe en esta empresa');
  });

  it('con un id de factura que no es válido responde 404', async () => {
    respuestas.facturas = { data: null, error: { code: '22P02' } };
    expect((await pedir({})).status).toBe(404);
  });

  // Decisión de la autora (16/12/2026): a una factura anulada no se le suben archivos.
  it('a una factura anulada responde 409', async () => {
    respuestas.facturas = { data: { id: FACTURA, anulado_at: '2026-12-10T00:00:00Z' }, error: null };
    const res = await pedir({});
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('La factura está anulada: no se le adjuntan archivos');
    expect(deposito.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  // Decisión de la autora (16/12/2026): un solo archivo vigente por factura.
  it('si la factura ya tiene un archivo vigente responde 409 y no da permiso', async () => {
    respuestas['adjuntos:vigente'] = { data: { id: 'a1' }, error: null };
    const res = await pedir({});
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Esta factura ya tiene un archivo. Para cambiarlo, anule el actual.');
    expect(deposito.createSignedUploadUrl).not.toHaveBeenCalled();
    expect(filtros).toEqual(expect.arrayContaining([
      ['adjuntos', 'factura_id', FACTURA], ['adjuntos', 'empresa_id', EMPRESA], ['adjuntos', 'anulado_at', null]
    ]));
  });

  it('si falla la búsqueda del archivo vigente responde 500', async () => {
    respuestas['adjuntos:vigente'] = { data: null, error: { code: 'XX000' } };
    const res = await pedir({});
    expect(res.status).toBe(500);
    expect(deposito.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('da un permiso para subir a una ruta propia de la empresa y la factura', async () => {
    const res = await pedir({ mime_type: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.token).toBe('permiso-firmado');
    expect(res.body.ruta).toMatch(new RegExp('^' + EMPRESA + '/' + FACTURA + '/[0-9a-f-]{36}\\.png$'));
    expect(deposito.createSignedUploadUrl).toHaveBeenCalledWith(res.body.ruta);
    expect(supabase.storage.from).toHaveBeenCalledWith('adjuntos');
    expect(filtros).toEqual(expect.arrayContaining([['facturas', 'empresa_id', EMPRESA], ['facturas', 'id', FACTURA]]));
  });

  it.each([
    ['la base', () => { respuestas.facturas = { data: null, error: { code: 'XX000' } }; }],
    ['el depósito', () => { deposito.createSignedUploadUrl.mockResolvedValue({ data: null, error: { message: 'boom' } }); }]
  ])('si falla %s responde 500 sin tecnicismos', async (_caso, romper) => {
    romper();
    const res = await pedir({});
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudo preparar la subida del archivo');
  });
});

// ---------- 3. Confirmar la subida ----------

describe('POST /api/facturas/:id/adjuntos', () => {
  const pedir = (cuerpo) => request(app).post(BASE).set(SESION).send({
    empresa_id: EMPRESA, ruta: RUTA_VALIDA, nombre_archivo: ' factura.pdf ', ...cuerpo
  });

  it.each([
    ['sin empresa', { empresa_id: undefined }, 'La empresa es obligatoria'],
    ['sin ruta', { ruta: '' }, 'Falta el archivo subido'],
    ['sin nombre', { nombre_archivo: '' }, 'Falta el nombre del archivo']
  ])('%s responde 400', async (_caso, cambio, mensaje) => {
    const res = await pedir(cambio);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
  });

  it('con una empresa ajena responde 403', async () => {
    expect((await pedir({ empresa_id: 'empresa-ajena' })).status).toBe(403);
  });

  it.each([
    ['de otra factura', EMPRESA + '/otra-factura/' + UUID_DEL_ARCHIVO + '.pdf'],
    ['de otra empresa', 'empresa-2/' + FACTURA + '/' + UUID_DEL_ARCHIVO + '.pdf'],
    ['con carpetas de más', EMPRESA + '/' + FACTURA + '/../x/' + UUID_DEL_ARCHIVO + '.pdf'],
    ['con otra extensión', EMPRESA + '/' + FACTURA + '/' + UUID_DEL_ARCHIVO + '.exe']
  ])('no registra una ruta %s (400)', async (_caso, ruta) => {
    const res = await pedir({ ruta });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Ese archivo no es de esta factura');
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('si el archivo no llegó al depósito responde 400', async () => {
    deposito.info.mockResolvedValue({ data: null, error: { message: 'Object not found' } });
    const res = await pedir({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No se encontró el archivo subido. Intente subirlo de nuevo.');
  });

  // Se revisa el archivo que de verdad llegó, no lo que dijo el navegador.
  it.each([
    ['pasa de 10 MB', { size: DIEZ_MB + 1, contentType: 'application/pdf' }, 'El archivo pasa de 10 MB'],
    ['no es PDF, JPG ni PNG', { size: 10, contentType: 'text/html' }, 'Solo se aceptan archivos PDF, JPG o PNG']
  ])('si el archivo que llegó %s, lo quita y responde 400', async (_caso, archivo, mensaje) => {
    deposito.info.mockResolvedValue({ data: archivo, error: null });
    const res = await pedir({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
    expect(deposito.remove).toHaveBeenCalledWith([RUTA_VALIDA]);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('registra el archivo con el tamaño y el tipo reales, y quién lo subió', async () => {
    deposito.info.mockResolvedValue({ data: { size: 4096, contentType: 'application/pdf' }, error: null });
    const res = await pedir({});
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 'adjunto-nuevo' });
    expect(supabase.rpc).toHaveBeenCalledWith('registrar_adjunto', {
      p_empresa_id: EMPRESA,
      p_factura_id: FACTURA,
      p_nombre_archivo: 'factura.pdf',
      p_mime_type: 'application/pdf',
      p_tamano_bytes: 4096,
      p_ruta: RUTA_VALIDA,
      p_usuario_id: 'usuaria-1'
    });
  });

  it('si la base dice que la factura está anulada, responde 400 con su mensaje', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'La factura está anulada: no se le adjuntan archivos' } });
    const res = await pedir({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('La factura está anulada: no se le adjuntan archivos');
  });

  // Si otra usuaria subió uno al mismo tiempo, la base lo detiene con su mensaje.
  it('si la base dice que ya tiene un archivo, responde 409 con su mensaje', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', hint: 'YA_TIENE_ARCHIVO', message: 'mensaje de la base' } });
    const res = await pedir({});
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Esta factura ya tiene un archivo. Para cambiarlo, anule el actual.');
  });

  it('el mismo archivo no se registra dos veces (409)', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '23505' } });
    const res = await pedir({});
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Ese archivo ya está registrado');
  });

  it('si la base falla responde 500 sin tecnicismos', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    const res = await pedir({});
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudo guardar el archivo');
  });
});

// ---------- Ver ----------

describe('GET /api/facturas/:id/adjuntos', () => {
  it('sin empresa responde 400 y con una ajena 403', async () => {
    expect((await request(app).get(BASE).set(SESION)).status).toBe(400);
    expect((await request(app).get(BASE + '?empresa_id=empresa-ajena').set(SESION)).status).toBe(403);
  });

  it('lista los archivos con quién los subió, sin la ruta interna', async () => {
    respuestas.adjuntos = {
      data: [{
        id: 'a1', nombre_archivo: 'factura.pdf', mime_type: 'application/pdf', tamano_bytes: '2048',
        created_at: '2026-12-16T15:00:00Z', anulado_at: null, motivo_anulacion: null,
        registrado_por: { nombre: null, email: 'analista.demo@example.com' }
      }],
      error: null
    };
    const res = await request(app).get(BASE + '?empresa_id=' + EMPRESA).set(SESION);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([expect.objectContaining({ id: 'a1', tamano_bytes: 2048, registrado_por: 'analista.demo@example.com' })]);
    expect(res.body[0]).not.toHaveProperty('url');
    expect(filtros).toEqual(expect.arrayContaining([['adjuntos', 'factura_id', FACTURA], ['adjuntos', 'empresa_id', EMPRESA]]));
  });

  it('si la base falla responde 500', async () => {
    respuestas.adjuntos = { data: null, error: { code: 'XX000' } };
    const res = await request(app).get(BASE + '?empresa_id=' + EMPRESA).set(SESION);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudieron obtener los archivos');
  });
});

describe('GET /api/facturas/:id/adjuntos/:adjuntoId/enlace', () => {
  const RUTA = BASE + '/a1/enlace?empresa_id=' + EMPRESA;

  it('con una empresa ajena responde 403', async () => {
    expect((await request(app).get(BASE + '/a1/enlace?empresa_id=empresa-ajena').set(SESION)).status).toBe(403);
  });

  // Archivo privado: el enlace vence en 60 segundos.
  it('da un enlace firmado que vence en 60 segundos', async () => {
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ url: 'https://enlace-firmado' });
    expect(deposito.createSignedUrl).toHaveBeenCalledWith(RUTA_VALIDA, 60);
    expect(filtros).toEqual(expect.arrayContaining([
      ['adjuntos', 'id', 'a1'], ['adjuntos', 'factura_id', FACTURA], ['adjuntos', 'empresa_id', EMPRESA]
    ]));
  });

  it('con un archivo que no es de esa factura responde 404', async () => {
    respuestas.adjuntos = { data: null, error: null };
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('El archivo no existe en esta factura');
  });

  it('un archivo anulado ya no se ofrece para ver (409)', async () => {
    respuestas.adjuntos = { data: { url: RUTA_VALIDA, anulado_at: '2026-12-16T00:00:00Z' }, error: null };
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.status).toBe(409);
    expect(deposito.createSignedUrl).not.toHaveBeenCalled();
  });

  it('si falla el depósito responde 500', async () => {
    deposito.createSignedUrl.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const res = await request(app).get(RUTA).set(SESION);
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudo abrir el archivo');
  });
});

// ---------- Anular ----------

describe('POST /api/facturas/:id/adjuntos/:adjuntoId/anular', () => {
  const pedir = (cuerpo) => request(app).post(BASE + '/a1/anular').set(SESION)
    .send({ empresa_id: EMPRESA, motivo: 'Era el PDF de otra factura', ...cuerpo });

  it('sin motivo responde 400', async () => {
    expect((await pedir({ motivo: ' ' })).status).toBe(400);
  });

  it('con una empresa ajena responde 403', async () => {
    expect((await pedir({ empresa_id: 'empresa-ajena' })).status).toBe(403);
  });

  it('anula con motivo y quién lo hizo sale de la sesión', async () => {
    supabase.rpc.mockResolvedValue({ data: 'OK', error: null });
    const res = await pedir({ usuario_id: 'otra-persona' });
    expect(res.status).toBe(200);
    expect(supabase.rpc).toHaveBeenCalledWith('anular_adjunto', {
      p_adjunto_id: 'a1', p_factura_id: FACTURA, p_empresa_id: EMPRESA,
      p_usuario_id: 'usuaria-1', p_motivo: 'Era el PDF de otra factura'
    });
  });

  it.each([
    ['NO_EXISTE', 404], ['YA_ANULADO', 409]
  ])('traduce %s en %i', async (codigo, estado) => {
    supabase.rpc.mockResolvedValue({ data: codigo, error: null });
    expect((await pedir({})).status).toBe(estado);
  });

  it('si la base falla responde 500', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000' } });
    const res = await pedir({});
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('No se pudo anular el archivo');
  });
});
