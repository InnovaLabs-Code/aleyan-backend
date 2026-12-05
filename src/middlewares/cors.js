// Archivo: src/middlewares/cors.js
const cors = require('cors');

// Orígenes de navegador permitidos. El frontend no define `server.port` en
// vite.config.ts; el config de Lovable (@lovable.dev/vite-tanstack-config)
// fija el servidor de desarrollo en 8080 (y el sandbox exige ese puerto).
// Por eso el origen local es http://localhost:8080, no 5173.
const ORIGEN_PRODUCCION = 'https://core.aleyansac.com';
const ORIGEN_LOCAL = 'http://localhost:8080';

const construirOrigenes = (entorno = process.env.NODE_ENV) => {
  const origenes = [ORIGEN_PRODUCCION];
  if (entorno !== 'production') origenes.push(ORIGEN_LOCAL);
  return new Set(origenes);
};

const ORIGENES_PERMITIDOS = construirOrigenes();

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

module.exports = { corsMiddleware, construirOrigenes, ORIGENES_PERMITIDOS };
