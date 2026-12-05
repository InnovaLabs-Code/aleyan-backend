// Mapa único ruta + método -> autorización.
// Tipos:
//   publico    -> no requiere sesión (solo login)
//   auth       -> JWT válido + core.users activo
//   permiso    -> requiere el código indicado
//   alguno     -> requiere al menos uno de los códigos indicados
//   rolAdmin   -> requiere rol ADMIN (comprobado en BD)
// Los recursos marcados PROVISIONAL usan códigos existentes hasta definir
// permisos propios; no se crean códigos nuevos en esta fase.

const MAPA_AUTORIZACION = {
  '/api/login': {
    POST: { tipo: 'publico' },
  },
  '/api/almacenes': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'STOCK_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'STOCK_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'STOCK_ELIMINAR' },
  },
  // PROVISIONAL: sin permiso propio de Áreas; se usa USUARIOS_*.
  '/api/areas': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'USUARIOS_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'USUARIOS_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'USUARIOS_ELIMINAR' },
  },
  '/api/categorias': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'PRODUCTOS_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'PRODUCTOS_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'PRODUCTOS_ELIMINAR' },
  },
  '/api/clientes': {
    GET: { tipo: 'permiso', codigo: 'CLIENTES_LEER' },
    POST: { tipo: 'permiso', codigo: 'CLIENTES_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'CLIENTES_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'CLIENTES_ELIMINAR' },
  },
  // PROVISIONAL: sin permiso propio de Formas de pago; se usa COMPRAS_*.
  '/api/formas_pago': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'COMPRAS_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'COMPRAS_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'COMPRAS_ELIMINAR' },
  },
  '/api/permisos': {
    GET: { tipo: 'rolAdmin' },
    POST: { tipo: 'rolAdmin' },
  },
  // PROVISIONAL: sin permiso propio de Personal; se usa USUARIOS_*.
  '/api/personal': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'USUARIOS_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'USUARIOS_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'USUARIOS_ELIMINAR' },
  },
  '/api/proveedores': {
    GET: { tipo: 'permiso', codigo: 'PROVEEDORES_LEER' },
    POST: { tipo: 'permiso', codigo: 'PROVEEDORES_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'PROVEEDORES_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'PROVEEDORES_ELIMINAR' },
  },
  // PROVISIONAL: sin permiso propio de Proyectos; se usa CLIENTES_*.
  '/api/proyectos': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'CLIENTES_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'CLIENTES_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'CLIENTES_ELIMINAR' },
  },
  '/api/ubicaciones': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'STOCK_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'STOCK_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'STOCK_ELIMINAR' },
  },
  '/api/unidades': {
    GET: { tipo: 'auth' },
    POST: { tipo: 'permiso', codigo: 'PRODUCTOS_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'PRODUCTOS_EDITAR' },
    DELETE: { tipo: 'permiso', codigo: 'PRODUCTOS_ELIMINAR' },
  },
  '/api/usuarios': {
    GET: { tipo: 'permiso', codigo: 'USUARIOS_LEER' },
    POST: { tipo: 'permiso', codigo: 'USUARIOS_CREAR' },
    PUT: { tipo: 'permiso', codigo: 'USUARIOS_EDITAR' },
  },
  '/api/usuarios/reset': {
    POST: { tipo: 'permiso', codigo: 'USUARIOS_EDITAR' },
  },
  '/api/consultas/ruc': {
    POST: {
      tipo: 'alguno',
      codigos: ['PROVEEDORES_CREAR', 'PROVEEDORES_EDITAR', 'CLIENTES_CREAR', 'CLIENTES_EDITAR'],
    },
  },
};

const normalizarRuta = (ruta) => {
  const limpia = String(ruta || '/').replace(/\/+$/, '');
  return limpia === '' ? '/' : limpia;
};

const tienePermiso = (req, codigo) =>
  Array.isArray(req.usuario?.permisos) && req.usuario.permisos.includes(codigo);

const denegar = (res) => res.status(403).json({ success: false, message: 'No autorizado' });

// Rechaza rutas/métodos no declarados incluso si el request no trae JWT.
const validarRutaDeclarada = (req, res, next) => {
  if (req.method === 'OPTIONS') return next();

  const entrada = MAPA_AUTORIZACION[normalizarRuta(req.path)];
  const regla = entrada ? entrada[req.method] : undefined;
  if (!regla) return denegar(res);
  return next();
};

const autorizar = (req, res, next) => {
  if (req.method === 'OPTIONS') return next();

  const entrada = MAPA_AUTORIZACION[normalizarRuta(req.path)];
  const regla = entrada ? entrada[req.method] : undefined;

  // La ruta se valida también aquí como defensa en profundidad.
  if (!regla) return denegar(res);

  switch (regla.tipo) {
    case 'publico':
      return next();
    case 'auth':
      return req.usuario ? next() : denegar(res);
    case 'permiso':
      return tienePermiso(req, regla.codigo) ? next() : denegar(res);
    case 'alguno':
      return regla.codigos.some((codigo) => tienePermiso(req, codigo))
        ? next()
        : denegar(res);
    case 'rolAdmin':
      return req.usuario?.esAdmin ? next() : denegar(res);
    default:
      return denegar(res);
  }
};

module.exports = { autorizar, validarRutaDeclarada, MAPA_AUTORIZACION };
