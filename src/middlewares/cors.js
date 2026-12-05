// Archivo: src/middlewares/cors.js
const cors = require('cors');

// Producción y el origen local de Vite. vite.config no fija un puerto
// explícito, por lo que se usa el puerto por defecto de Vite (5173).
const ORIGENES_PERMITIDOS = new Set(['https://core.aleyansac.com', 'http://localhost:5173']);

const validarOrigen = (origin, callback) => {
  // Sin Origin (curl, server-to-server) no es una petición CORS de navegador.
  if (!origin || ORIGENES_PERMITIDOS.has(origin)) return callback(null, true);
  return callback(null, false);
};

const corsMiddleware = cors({
  origin: validarOrigen,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type'],
  optionsSuccessStatus: 204,
  preflightContinue: false,
});

module.exports = { corsMiddleware, ORIGENES_PERMITIDOS };
