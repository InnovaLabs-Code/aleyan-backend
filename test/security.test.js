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
        signInWithPassword: async () => ({
          data: { session: { access_token: 'mock-token' } },
          error: null,
        }),
        admin: {
          listUsers: async () => ({ data: { users: [] }, error: null }),
          updateUserById: async () => ({ data: {}, error: null }),
        },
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
const { supabase } = require('../src/config/supabase');
const { corsMiddleware, construirOrigenes } = require('../src/middlewares/cors');
const { autenticar } = require('../src/middlewares/auth');
const { autorizar } = require('../src/middlewares/authorization');
const {
  protegerCreacion,
  protegerActualizacion,
  protegerReset,
} = require('../src/middlewares/adminEscalation');
const { noStore } = require('../src/middlewares/noStore');
const consultas = require('../src/routes/consultas');
const loginRouter = require('../src/routes/login');
const { resetearPassword } = require('../src/controllers/usuarioController');
const usuariosRouter = require('../src/routes/usuarios');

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

const chain = (result) => {
  const query = {
    select: () => query,
    update: () => query,
    insert: async () => ({ data: null, error: null }),
    delete: () => query,
    eq: () => query,
    single: async () => result,
  };
  return query;
};

const mockUsuarioEscrituras = (t, perfil) => {
  t.mock.method(supabase, 'from', (tabla) => {
    if (tabla === 'users') return chain({ data: perfil, error: null });
    return chain({ data: null, error: null });
  });
};

const actorAdminOperativo = (t, permisos = ['USUARIOS_EDITAR']) =>
  mockSesion(t, {
    roles: [{ id: 4, code: 'JEFE-ADMINISTRADOR', name: 'Jefe Administrador' }],
    permisos,
  });

const app = crearApp();

const crearAppUsuariosReal = () => {
  const appUsuarios = express();
  appUsuarios.use(express.json());
  appUsuarios.use(autenticar);
  appUsuarios.use(autorizar);
  appUsuarios.use('/api/usuarios', usuariosRouter);
  return appUsuarios;
};
const appUsuariosReal = crearAppUsuariosReal();

// App para probar el middleware de autenticación con Supabase simulado.
const appRateLimit = express();
appRateLimit.use(express.json());
appRateLimit.use(autenticar);
appRateLimit.get('/api/almacenes', OK);

// App separada para probar el router real de login sin alterar el stub usado
// por el resto de pruebas de autorización.
const appAuth = express();
appAuth.use(corsMiddleware);
appAuth.use(express.json());
appAuth.use(autenticar);
appAuth.use(autorizar);
appAuth.use('/api/login', loginRouter);

const cadenaPerfil = (respuesta) => ({
  select: () => ({
    eq: () => ({
      single: async () => respuesta,
    }),
  }),
});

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
  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 9,
    is_active: true,
    user_roles: [{ roles: { code: 'ADMIN' } }],
  }));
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
  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 9,
    email: 'normal@example.com',
    is_active: true,
    user_roles: [],
  }));
  const res = await conToken(request(app).post('/api/usuarios/reset').send({ id: 9 }));
  assert.equal(res.status, 200);
});

test('actor no ADMIN no puede resetear la contraseña de una cuenta ADMIN', async (t) => {
  mockSesion(t, { permisos: ['USUARIOS_EDITAR'] });
  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 9,
    is_active: true,
    user_roles: [{ roles: { code: 'ADMIN' } }],
  }));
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
    .set('Origin', 'http://localhost:8080')
    .set('Access-Control-Request-Method', 'GET');
  assert.equal(res.status, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:8080');
  assert.match(res.headers['access-control-allow-headers'], /Authorization/i);
});

test('en producción no se permite localhost', () => {
  const produccion = construirOrigenes('production');
  assert.equal(produccion.has('https://core.aleyansac.com'), true);
  assert.equal(produccion.has('http://localhost:8080'), false);

  const desarrollo = construirOrigenes('development');
  assert.equal(desarrollo.has('http://localhost:8080'), true);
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

test('PUT autentica password contra el perfil objetivo, no el email del body', async (t) => {
  actorAdminOperativo(t);
  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 10,
    email: 'objetivo@example.com',
    is_active: true,
    user_roles: [],
  }));
  t.mock.method(identity, 'obtenerRolPorNombreOCode', async () => null);
  mockUsuarioEscrituras(t, { id: 10, email: 'objetivo@example.com' });
  t.mock.method(supabase.auth.admin, 'listUsers', async () => ({
    data: { users: [
      { id: 'uid-objetivo', email: 'objetivo@example.com' },
      { id: 'uid-admin', email: 'admin@example.com' },
    ] },
    error: null,
  }));
  const updateAuth = t.mock.method(supabase.auth.admin, 'updateUserById', async () => ({ data: {}, error: null }));

  const res = await conToken(request(appUsuariosReal).put('/api/usuarios').send({
    id: 10,
    name: 'Objetivo',
    lastName: 'Usuario',
    status: 'activo',
    email: 'admin@example.com',
    password: 'nueva-clave-segura',
  }));

  assert.equal(res.status, 200);
  assert.equal(updateAuth.mock.calls.length, 1);
  assert.equal(updateAuth.mock.calls[0].arguments[0], 'uid-objetivo');
});

test('PUT no permite a un actor JEFE-ADMINISTRADOR editar un ADMIN', async (t) => {
  actorAdminOperativo(t);
  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 10,
    email: 'admin@example.com',
    is_active: true,
    user_roles: [{ roles: { code: 'ADMIN' } }],
  }));
  const updateAuth = t.mock.method(supabase.auth.admin, 'updateUserById', async () => ({ data: {}, error: null }));

  const res = await conToken(request(appUsuariosReal).put('/api/usuarios').send({
    id: 10,
    name: 'Admin',
    lastName: 'Usuario',
    status: 'activo',
    email: 'admin@example.com',
    password: 'nueva-clave-segura',
  }));

  assert.equal(res.status, 403);
  assert.equal(updateAuth.mock.calls.length, 0);
});

test('PUT y reset sin id responden 400', async (t) => {
  actorAdminOperativo(t);
  const put = await conToken(request(appUsuariosReal).put('/api/usuarios').send({ status: 'activo' }));
  const reset = await conToken(request(appUsuariosReal).post('/api/usuarios/reset').send({}));
  assert.equal(put.status, 400);
  assert.equal(reset.status, 400);
});

test('no permite desactivar ni quitar rol al último ADMIN activo', async (t) => {
  mockSesion(t, {
    roles: [{ id: 1, code: 'ADMIN', name: 'Administrador General' }],
    permisos: ['USUARIOS_EDITAR'],
  });
  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 10,
    email: 'admin@example.com',
    is_active: true,
    user_roles: [{ roles: { code: 'ADMIN' } }],
  }));
  t.mock.method(identity, 'obtenerRolPorNombreOCode', async (valor) =>
    valor ? { id: 2, code: 'ALMACEN', name: 'Almacén' } : null,
  );
  t.mock.method(identity, 'contarAdministradoresActivos', async () => 1);

  const desactivar = await conToken(request(appUsuariosReal).put('/api/usuarios').send({
    id: 10,
    status: 'inactivo',
  }));
  const quitarRol = await conToken(request(appUsuariosReal).put('/api/usuarios').send({
    id: 10,
    name: 'Admin',
    lastName: 'Usuario',
    status: 'activo',
    role: 'ALMACEN',
  }));

  assert.equal(desactivar.status, 400);
  assert.equal(quitarRol.status, 400);
  assert.match(desactivar.body.message, /administrador activo/i);
});

test('error 429 de getUser responde 500', async (t) => {
  const error = new Error('rate limited');
  error.status = 429;
  t.mock.method(identity, 'verificarToken', async () => { throw error; });
  const res = await conToken(request(appRateLimit).get('/api/almacenes'));
  assert.equal(res.status, 500);
});

test('login de cuenta inactiva responde 403 genérico y no entrega token', async (t) => {
  t.mock.method(supabase.auth, 'signInWithPassword', async () => ({
    data: { session: { access_token: 'token-que-no-debe-salir' } },
    error: null,
  }));
  t.mock.method(supabase, 'from', () =>
    cadenaPerfil({
      data: { id: 1, is_active: false, user_roles: [] },
      error: null,
    }),
  );

  const res = await request(appAuth)
    .post('/api/login')
    .send({ email: 'inactivo@example.com', password: 'secreto' });

  assert.equal(res.status, 403);
  assert.equal(res.body.message, 'No autorizado');
  assert.equal(res.body.data, undefined);
  assert.equal(JSON.stringify(res.body).includes('token-que-no-debe-salir'), false);
});

test('login sin perfil en core.users responde 403 genérico y no entrega token', async (t) => {
  t.mock.method(supabase.auth, 'signInWithPassword', async () => ({
    data: { session: { access_token: 'token-que-no-debe-salir' } },
    error: null,
  }));
  t.mock.method(supabase, 'from', () =>
    cadenaPerfil({
      data: null,
      error: { code: 'PGRST116', message: 'no rows returned' },
    }),
  );

  const res = await request(appAuth)
    .post('/api/login')
    .send({ email: 'nadie@example.com', password: 'secreto' });

  assert.equal(res.status, 403);
  assert.equal(res.body.message, 'No autorizado');
  assert.equal(JSON.stringify(res.body).includes('token-que-no-debe-salir'), false);
});

test('login de cuenta activa entrega token', async (t) => {
  t.mock.method(supabase.auth, 'signInWithPassword', async () => ({
    data: { session: { access_token: 'token-valido' } },
    error: null,
  }));
  t.mock.method(supabase, 'from', () =>
    cadenaPerfil({
      data: {
        id: 7,
        is_active: true,
        full_name: 'Usuario Activo',
        user_roles: [{ roles: { name: 'Administrador General', code: 'ADMIN', role_permissions: [] } }],
      },
      error: null,
    }),
  );

  const res = await request(appAuth)
    .post('/api/login')
    .send({ email: 'activo@example.com', password: 'secreto' });

  assert.equal(res.status, 200);
  assert.equal(res.body.data.token, 'token-valido');
});

test('la respuesta de reset no se cachea', async () => {
  const appReset = express();
  appReset.post('/reset', noStore, OK);

  const res = await request(appReset).post('/reset').send({});
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('resetearPassword no registra la contraseña temporal', async (t) => {
  const registros = [];
  const espias = ['log', 'info', 'debug', 'warn', 'error'].map((metodo) =>
    t.mock.method(console, metodo, (...args) => registros.push(JSON.stringify(args))),
  );

  t.mock.method(identity, 'obtenerUsuarioPorId', async () => ({
    id: 9,
    email: 'normal@example.com',
    is_active: true,
    user_roles: [],
  }));
  t.mock.method(supabase.auth.admin, 'listUsers', async () => ({
    data: { users: [{ id: 'auth-9', email: 'normal@example.com' }] },
    error: null,
  }));
  t.mock.method(supabase.auth.admin, 'updateUserById', async () => ({ data: {}, error: null }));
  const objetivo = { id: 9, email: 'normal@example.com' };
  const resultado = await resetearPassword({ id: 9 }, objetivo);

  assert.equal(resultado.email, 'normal@example.com');
  assert.equal(typeof resultado.temporaryPassword, 'string');
  assert.ok(resultado.temporaryPassword.length > 0);
  assert.equal(registros.some((salida) => salida.includes(resultado.temporaryPassword)), false);
});

test('ruta o método sin entrada en el mapa responde 403', async (t) => {
  mockSesion(t, { permisos: ['STOCK_CREAR'] });
  const res = await conToken(request(app).delete('/api/almacenes'));
  // DELETE sí existe en el mapa (STOCK_ELIMINAR), así que debe denegar por permiso.
  assert.equal(res.status, 403);

  const sinEntrada = await conToken(request(app).patch('/api/almacenes'));
  assert.equal(sinEntrada.status, 403);
});
