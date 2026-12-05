const identity = require('../services/identityService');

// Regla de escalada: solo un actor con rol ADMIN puede asignar el rol ADMIN,
// editar/desactivar cuentas ADMIN o resetear su contraseña. El actor y el
// objetivo se resuelven siempre en la base de datos.

const denegarEscalada = (res) =>
  res.status(403).json({
    success: false,
    message: 'No autorizado para operar sobre cuentas administradoras',
  });

const faltaObjetivo = (res) =>
  res.status(400).json({ success: false, message: 'Falta el identificador del usuario' });

const falloInfraestructura = (res) =>
  res.status(500).json({ success: false, message: 'Error interno del servidor' });

const protegerCreacion = async (req, res, next) => {
  try {
    const rolResuelto = await identity.obtenerRolPorNombreOCode(req.body?.role);
    req.rolResuelto = rolResuelto;
    if (rolResuelto?.code === 'ADMIN' && !req.usuario?.esAdmin) return denegarEscalada(res);
    return next();
  } catch (error) {
    return falloInfraestructura(res);
  }
};

const protegerActualizacion = async (req, res, next) => {
  try {
    const objetivoId = req.body?.id;
    if (objetivoId === undefined || objetivoId === null || objetivoId === '') {
      return faltaObjetivo(res);
    }

    const objetivo = await identity.obtenerUsuarioPorId(objetivoId);
    if (!objetivo) return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
    const rolResuelto = await identity.obtenerRolPorNombreOCode(req.body?.role);
    const objetivoEsAdmin = (objetivo.user_roles || []).some((relacion) => relacion.roles?.code === 'ADMIN');
    const roleProvided = Object.prototype.hasOwnProperty.call(req.body || {}, 'role');
    const amenazaUltimoAdmin =
      objetivoEsAdmin &&
      objetivo.is_active === true &&
      (roleProvided && rolResuelto?.code !== 'ADMIN' || req.body?.status === 'inactivo');

    if ((rolResuelto?.code === 'ADMIN' || objetivoEsAdmin) && !req.usuario?.esAdmin) {
      return denegarEscalada(res);
    }

    if (amenazaUltimoAdmin) {
      const administradoresActivos = await identity.contarAdministradoresActivos();
      if (administradoresActivos <= 1) {
        return res.status(400).json({
          success: false,
          message: 'No se puede dejar el sistema sin un administrador activo',
        });
      }
    }

    req.objetivo = objetivo;
    req.rolResuelto = rolResuelto;
    return next();
  } catch (error) {
    return falloInfraestructura(res);
  }
};

const protegerReset = async (req, res, next) => {
  try {
    const objetivoId = req.body?.id;
    if (objetivoId === undefined || objetivoId === null || objetivoId === '') {
      return faltaObjetivo(res);
    }
    const objetivo = await identity.obtenerUsuarioPorId(objetivoId);
    if (!objetivo) return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
    const objetivoEsAdmin = (objetivo.user_roles || []).some((relacion) => relacion.roles?.code === 'ADMIN');
    if (objetivoEsAdmin && !req.usuario?.esAdmin) return denegarEscalada(res);
    req.objetivo = objetivo;
    return next();
  } catch (error) {
    return falloInfraestructura(res);
  }
};

module.exports = { protegerCreacion, protegerActualizacion, protegerReset };
