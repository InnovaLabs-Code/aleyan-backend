const RUC_API_URL = 'https://api.json.pe/api/ruc';

const errorConEstado = (message, status) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const consultarRuc = async (ruc) => {
  const valor = String(ruc || '').trim();
  if (!/^\d{11}$/.test(valor)) {
    throw errorConEstado('El RUC debe tener exactamente 11 dígitos', 400);
  }

  const token = process.env.RUC_API_TOKEN;
  if (!token) {
    throw errorConEstado('Servicio de consulta de RUC no configurado', 500);
  }

  let respuesta;
  try {
    respuesta = await fetch(RUC_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ruc: valor }),
    });
  } catch (error) {
    throw errorConEstado('No se pudo consultar el RUC', 502);
  }

  if (!respuesta.ok) {
    throw errorConEstado('No se pudo consultar el RUC', 502);
  }

  let cuerpo;
  try {
    cuerpo = await respuesta.json();
  } catch (error) {
    throw errorConEstado('Respuesta inválida del servicio de RUC', 502);
  }

  const info = cuerpo?.data;
  if (!cuerpo?.success || !info) return null;

  return {
    legalName: info.nombre_o_razon_social || '',
    city: [info.departamento, info.provincia, info.distrito].filter(Boolean).join(', '),
    address: info.direccion_completa || info.direccion || '',
    status: info.estado || '',
    condition: info.condicion || '',
  };
};

module.exports = { consultarRuc };
