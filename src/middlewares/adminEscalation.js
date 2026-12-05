const identity = require('../services/identityService');

// Regla de escalada: solo un actor con rol ADMIN puede asignar el rol ADMIN,
// editar/desactivar cuentas ADMIN o resetear su contraseña. El actor y el
// objetivo se resuelven siempre en la base de datos.

const denegarEscalada = (res) =>
  res.status(403).json({
    success: false,
    message: 'No autorizado para operar sobre cuentas administradoras',
  });

const falloInfraestructura = (res) =>
  res.status(500).json({ success: false, message: 'Error interno del servidor' });

const rolEsAdmin = async (valor) => {
  if (valor === undefined || valor === null || valor === '') return false;
  const rol = await identity.obtenerRolPorNombreOCode(valor);
  return Boolean(rol && rol.code === 'ADMIN');
};

const protegerCreacion = async (req, res, next) => {
  try {
    const asignaAdmin = await rolEsAdmin(req.body?.role);
    if (asignaAdmin && !req.usuario?.esAdmin) return denegarEscalada(res);
    return next();
  } catch (error) {
    return falloInfraestructura(res);
  }
};

const protegerActualizacion = async (req, res, next) => {
  try {
    const objetivoId = req.body?.id;
    const asignaAdmin = await rolEsAdmin(req.body?.role);
    const objetivoEsAdmin = await identity.usuarioTieneRolAdmin(objetivoId);

    if ((asignaAdmin || objetivoEsAdmin) && !req.usuario?.esAdmin) {
      return denegarEscalada(res);
    }
    return next();
  } catch (error) {
    return falloInfraestructura(res);
  }
};

const protegerReset = async (req, res, next) => {
  try {
    const objetivoEsAdmin = await identity.usuarioTieneRolAdmin(req.body?.id);
    if (objetivoEsAdmin && !req.usuario?.esAdmin) return denegarEscalada(res);
    return next();
  } catch (error) {
    return falloInfraestructura(res);
  }
};

module.exports = { protegerCreacion, protegerActualizacion, protegerReset };
