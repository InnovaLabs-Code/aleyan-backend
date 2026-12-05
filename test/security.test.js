// Pruebas de seguridad del backend con node:test + supertest.
// No tocan Supabase: las funciones de identidad se mockean y el proveedor de
// RUC se sustituye por un fetch simulado.

// Pruebas herméticas: el token de proveedor es un valor simulado solo para
// el entorno de test; no se lee ningún archivo de entorno.
process.env.RUC_API_TOKEN = 'test-token';

// Aislar config antes de importar cualquier módulo para que las pruebas no
// carguen .env ni inicialicen un cliente Supabase real.
const supabaseConfigPath = require.resolve('../src/config/supabase');
require.cache[supabaseConfigPath] = {
  id: supabaseConfigPath,
  filename: supabaseConfigPath,
  loaded: true,
  exports: {
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: null }, error: new Error('mock only') }),
        admin: {},
      },
      from: () => {
        throw new Error('Supabase mock should not be called by these tests');
      },
    },
  },
};

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');

const identity = require('../src/services/identityService');
const { corsMiddleware } = require('../src/middlewares/cors');
const { autenticar } = require('../src/middlewares/auth');
const { autorizar } = require('../src/middlewares/authorization');
const {
  protegerCreacion,
  protegerActualizacion,
  protegerReset,
} = require('../src/middlewares/adminEscalation');
const consultas = require('../src/routes/consultas');

const OK = (req, res) => res.status(200).json({ success: true, data: {} });

const crearApp = () => {
  const app = express();
  app.use(corsMiddleware);
  app.use(express.json());
  app.use(autenticar);
  app.use(autorizar);

  app.post('/api/login', OK);
  app.get('/api/almacenes', OK);
  app.get('/api/clientes', OK);
  app.post('/api/clientes', OK);
  app.get('/api/permisos', OK);
  app.post('/api/permisos', OK);
  app.post('/api/usuarios', protegerCreacion, OK);
  app.put('/api/usuarios', protegerActualizacion, OK);
  app.post('/api/usuarios/reset', protegerReset, OK);
  app.use('/api/consultas', consultas);

  return app;
};

const app = crearApp();

const actor = (opciones = {}) => ({
  roles: opciones.roles || [{ id: 2, code: 'ALMACEN', name: 'Gestor de Almacen' }],
  permisos: opciones.permisos || [],
  email: opciones.email || 'user@example.com',
  confirmado: opciones.confirmado === undefined ? '2025-01-01T00:00:00Z' : opciones.confirmado,
});

const mockSesion = (t, opciones = {}) => {
  const datos = actor(opciones);
  t.mock.method(identity, 'verificarToken', async () => ({
    email: datos.email,
    email_confirmed_at: datos.confirmado,
  }));
  t.mock.method(identity, 'buscarPerfilPorEmail', async () => ({
    id: 7,
    email: datos.email,
    is_active: true,
  }));
  t.mock.method(identity, 'cargarRolesYPermisos', async () => ({
    roles: datos.roles,
    permisos: datos.permisos,
  }));
};

const conToken = (peticion) => peticion.set('Authorization', 'Bearer token-valido');

test('sin token responde 401', async () => {
  const res = await request(app).get('/api/almacenes');
  assert.equal(res.status, 401);
});

test('bearer malformado responde 401', async () => {
  const res = await request(app).get('/api/almacenes').set('Authorization', 'Token abc');
  assert.equal(res.status, 401);
});

test('token inválido responde 401', async (t) => {
  t.mock.method(identity, 'verificarToken', async () => {
    const error = new Error('invalid token');
    error.status = 401;
    throw error;
  });
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 401);
});

test('token expirado responde 401', async (t) => {
  t.mock.method(identity, 'verificarToken', async () => {
    const error = new Error('token expired');
    error.status = 401;
    throw error;
  });
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 401);
});

test('fallo de infraestructura responde 500 genérico', async (t) => {
  t.mock.method(identity, 'verificarToken', async () => {
    const error = new Error('detalle interno sensible');
    error.status = 503;
    throw error;
  });
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 500);
  assert.equal(res.body.message, 'Error interno del servidor');
});

test('usuario inexistente en core.users responde 403', async (t) => {
  t.mock.method(identity, 'verificarToken', async () => ({
    email: 'nadie@example.com',
    email_confirmed_at: '2025-01-01T00:00:00Z',
  }));
  t.mock.method(identity, 'buscarPerfilPorEmail', async () => null);
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 403);
});

test('usuario inactivo responde 403', async (t) => {
  t.mock.method(identity, 'verificarToken', async () => ({
    email: 'inactivo@example.com',
    email_confirmed_at: '2025-01-01T00:00:00Z',
  }));
  t.mock.method(identity, 'buscarPerfilPorEmail', async () => ({
    id: 8,
    email: 'inactivo@example.com',
    is_active: false,
  }));
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 403);
});

test('email no confirmado responde 403', async (t) => {
  t.mock.method(identity, 'verificarToken', async () => ({
    email: 'sinconfirmar@example.com',
    email_confirmed_at: null,
  }));
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 403);
});

test('GET auth-only permite usuario activo sin permisos', async (t) => {
  mockSesion(t);
  const res = await conToken(request(app).get('/api/almacenes'));
  assert.equal(res.status, 200);
});

test('GET sensible sin permiso responde 403', async (t) => {
  mockSesion(t, { permisos: [] });
  const res = await conToken(request(app).get('/api/clientes'));
  assert.equal(res.status, 403);
});

test('escritura sin permiso responde 403', async (t) => {
  mockSesion(t, { permisos: ['CLIENTES_LEER'] });
  const res = await conToken(request(app).post('/api/clientes').send({}));
  assert.equal(res.status, 403);
});

test('escritura con permiso pasa al controlador', async (t) => {
  mockSesion(t, { permisos: ['CLIENTES_CREAR'] });
  const res = await conToken(request(app).post('/api/clientes').send({}));
  assert.equal(res.status, 200);
});

test('RUC con permiso alternativo devuelve solo los campos saneados', async (t) => {
  mockSesion(t, { permisos: ['PROVEEDORES_CREAR'] });
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({
      success: true,
      data: {
        nombre_o_razon_social: 'ACME SAC',
        departamento: 'LIMA',
        provincia: 'LIMA',
        distrito: 'MIRAFLORES',
        direccion_completa: 'AV. SIEMPRE VIVA 123',
        estado: 'ACTIVO',
        condicion: 'HABIDO',
        dato_extra: 'no debe salir',
      },
    }),
  }));

  const res = await conToken(
    request(app).post('/api/consultas/ruc').send({ ruc: '20123456789' }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, {
    legalName: 'ACME SAC',
    city: 'LIMA, LIMA, MIRAFLORES',
    address: 'AV. SIEMPRE VIVA 123',
    status: 'ACTIVO',
    condition: 'HABIDO',
  });
  assert.equal(JSON.stringify(res.body).includes('no debe salir'), false);
});

test('RUC sin los permisos requeridos responde 403', async (t) => {
  mockSesion(t, { permisos: ['USUARIOS_LEER'] });
  const res = await conToken(
    request(app).post('/api/consultas/ruc').send({ ruc: '20123456789' }),
  );
  assert.equal(res.status, 403);
});

test('actor no ADMIN no puede asignar el rol ADMIN', async (t) => {
  mockSesion(t, { permisos: ['USUARIOS_CREAR'] });
  t.mock.method(identity, 'obtenerRolPorNombreOCode', async () => ({
    id: 1,
    code: 'ADMIN',
    name: 'Administrador General',
  }));
  const res = await conToken(
    request(app).post('/api/usuarios').send({ role: 'Administrador General' }),
  );
  assert.equal(res.status, 403);
});

test('actor ADMIN puede asignar el rol ADMIN', async (t) => {
  mockSesion(t, { roles: [{ id: 1, code: 'ADMIN', name: 'Administrador General' }], permisos: ['USUARIOS_CREAR'] });
  t.mock.method(identity, 'obtenerRolPorNombreOCode', async () => ({
    id: 1,
    code: 'ADMIN',
    name: 'Administrador General',
  }));
  const res = await conToken(
    request(app).post('/api/usuarios').send({ role: 'Administrador General' }),
  );
  assert.equal(res.status, 200);
});

test('actor no ADMIN no puede editar una cuenta ADMIN', async (t) => {
  mockSesion(t, { permisos: ['USUARIOS_EDITAR'] });
  t.mock.method(identity, 'usuarioTieneRolAdmin', async () => true);
  const res = await conToken(
    request(app).put('/api/usuarios').send({ id: 9, status: 'inactivo' }),
  );
  assert.equal(res.status, 403);
});

test('POST /api/usuarios/reset sin USUARIOS_EDITAR responde 403', async (t) => {
  mockSesion(t, { permisos: [] });
  const res = await conToken(request(app).post('/api/usuarios/reset').send({ id: 9 }));
  assert.equal(res.status, 403);
});

test('actor no ADMIN puede resetear una cuenta no ADMIN con USUARIOS_EDITAR', async (t) => {
  mockSesion(t, { permisos: ['USUARIOS_EDITAR'] });
  t.mock.method(identity, 'usuarioTieneRolAdmin', async () => false);
  const res = await conToken(request(app).post('/api/usuarios/reset').send({ id: 9 }));
  assert.equal(res.status, 200);
});

test('actor no ADMIN no puede resetear la contraseña de una cuenta ADMIN', async (t) => {
  mockSesion(t, { permisos: ['USUARIOS_EDITAR'] });
  t.mock.method(identity, 'usuarioTieneRolAdmin', async () => true);
  const res = await conToken(request(app).post('/api/usuarios/reset').send({ id: 9 }));
  assert.equal(res.status, 403);
});

test('/api/permisos sin rol ADMIN responde 403', async (t) => {
  mockSesion(t);
  const res = await conToken(request(app).get('/api/permisos'));
  assert.equal(res.status, 403);
});

test('/api/permisos POST sin rol ADMIN responde 403', async (t) => {
  mockSesion(t);
  const res = await conToken(request(app).post('/api/permisos').send({}));
  assert.equal(res.status, 403);
});

test('/api/permisos GET y POST con rol ADMIN responden 200', async (t) => {
  mockSesion(t, { roles: [{ id: 1, code: 'ADMIN', name: 'Administrador General' }] });
  const get = await conToken(request(app).get('/api/permisos'));
  assert.equal(get.status, 200);
  const post = await conToken(request(app).post('/api/permisos').send({}));
  assert.equal(post.status, 200);
});

test('OPTIONS desde origen permitido no exige JWT y devuelve CORS', async () => {
  const res = await request(app)
    .options('/api/almacenes')
    .set('Origin', 'http://localhost:5173')
    .set('Access-Control-Request-Method', 'GET');
  assert.equal(res.status, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');
  assert.match(res.headers['access-control-allow-headers'], /Authorization/i);
});

test('OPTIONS desde origen no permitido no habilita CORS', async () => {
  const res = await request(app)
    .options('/api/almacenes')
    .set('Origin', 'https://sitio-malicioso.example')
    .set('Access-Control-Request-Method', 'GET');
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('POST /api/login es público', async () => {
  const res = await request(app).post('/api/login').send({});
  assert.equal(res.status, 200);
});

test('ruta o método sin entrada en el mapa responde 403', async (t) => {
  mockSesion(t, { permisos: ['STOCK_CREAR'] });
  const res = await conToken(request(app).delete('/api/almacenes'));
  // DELETE sí existe en el mapa (STOCK_ELIMINAR), así que debe denegar por permiso.
  assert.equal(res.status, 403);

  const sinEntrada = await conToken(request(app).patch('/api/almacenes'));
  assert.equal(sinEntrada.status, 403);
});
