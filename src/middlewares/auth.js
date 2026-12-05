const identity = require('../services/identityService');

const RUTAS_PUBLICAS = new Set(['POST /api/login']);

const normalizarRuta = (ruta) => {
  const limpia = String(ruta || '/').replace(/\/+$/, '');
  return limpia === '' ? '/' : limpia;
};

const extraerToken = (req) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
};

const responderError = (res, status, message) =>
  res.status(status).json({ success: false, message });

const autenticar = async (req, res, next) => {
  // El preflight nunca exige token.
  if (req.method === 'OPTIONS') return next();

  const clavePublica = `${req.method} ${normalizarRuta(req.path)}`;
  if (RUTAS_PUBLICAS.has(clavePublica)) return next();

  const token = extraerToken(req);
  if (!token) return responderError(res, 401, 'Token de autenticación ausente');

  let usuarioAuth;
  try {
    usuarioAuth = await identity.verificarToken(token);
  } catch (error) {
    // Solo errores de autenticación 4xx del proveedor significan token
    // rechazado. Error de red, timeout o estado desconocido es infraestructura.
    if (error && Number(error.status) >= 400 && Number(error.status) < 500) {
      return responderError(res, 401, 'Token inválido o expirado');
    }
    return responderError(res, 500, 'Error interno del servidor');
  }

  if (!usuarioAuth.email || !usuarioAuth.email_confirmed_at) {
    return responderError(res, 403, 'Cuenta no habilitada');
  }

  let perfil;
  try {
    perfil = await identity.buscarPerfilPorEmail(usuarioAuth.email);
  } catch (error) {
    return responderError(res, 500, 'Error interno del servidor');
  }

  if (!perfil || perfil.is_active !== true) {
    return responderError(res, 403, 'Cuenta no habilitada');
  }

  let acceso;
  try {
    acceso = await identity.cargarRolesYPermisos(perfil.id);
  } catch (error) {
    return responderError(res, 500, 'Error interno del servidor');
  }

  req.usuario = {
    id: perfil.id,
    email: perfil.email,
    roles: acceso.roles,
    permisos: acceso.permisos,
    esAdmin: acceso.roles.some((rol) => rol.code === 'ADMIN'),
  };

  return next();
};

module.exports = { autenticar };
