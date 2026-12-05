const express = require('express');
const router = express.Router();
const { iniciarSesion } = require('../controllers/authController');

router.post('/', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Faltan credenciales' });
    }

    const datosAcceso = await iniciarSesion(email, password);
    return res.status(200).json({ success: true, data: datosAcceso });
    
  } catch (error) {
    // 403: cuenta inexistente o inactiva. El mensaje es genérico para no
    // revelar si el correo existe. 500: fallo de infraestructura.
    const status = Number(error.status) || 401;
    const message =
      status === 403
        ? 'No autorizado'
        : status === 500
          ? 'Error interno del servidor'
          : 'Correo o contraseña incorrectos';
    return res.status(status).json({ success: false, message });
  }
});

module.exports = router;