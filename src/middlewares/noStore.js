// Respuestas que contienen secretos efímeros (por ejemplo, la contraseña
// temporal de un reseteo) no deben almacenarse en cachés intermedias.
const noStore = (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  return next();
};

module.exports = { noStore };
