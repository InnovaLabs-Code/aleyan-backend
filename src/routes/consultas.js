const express = require('express');
const router = express.Router();
const { consultarRuc } = require('../controllers/consultaController');

// Consulta de RUC en SUNAT. El token del proveedor vive solo en el servidor
// (RUC_API_TOKEN) y nunca se registra ni se devuelve al cliente.
router.post('/ruc', async (req, res) => {
  try {
    const data = await consultarRuc(req.body?.ruc);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    const status =
      typeof error.status === 'number' && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    const message = status >= 500 ? 'No se pudo consultar el RUC' : error.message;
    return res.status(status).json({ success: false, message });
  }
});

module.exports = router;
