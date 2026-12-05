const { supabase } = require('../config/supabase');

// Escapa los comodines de LIKE para que el email se compare como texto literal.
const escaparPatronLike = (valor) => String(valor).replace(/([%_\\])/g, '\\$1');

const normalizarEmail = (email) => String(email || '').trim().toLowerCase();

// Valida el JWT contra Supabase Auth. Lanza el error original para que el
// middleware decida entre 401 (token inválido/expirado) y 5xx (infraestructura).
const verificarToken = async (token) => {
  const { data, error } = await supabase.auth.getUser(token);
  if (error) throw error;
  if (!data || !data.user) throw new Error('Token sin usuario');
  return data.user;
};

// Busca el perfil en core.users por email sin distinguir mayúsculas.
// Devuelve null si no existe; lanza si hay duplicados que impidan identificar
// un único perfil (la unicidad case-insensitive se formaliza en el SQL 001).
const buscarPerfilPorEmail = async (email) => {
  const objetivo = normalizarEmail(email);
  if (!objetivo) return null;

  const { data, error } = await supabase
    .from('users')
    .select('id, full_name, email, is_active')
    .ilike('email', escaparPatronLike(objetivo))
    .limit(10);

  if (error) throw error;

  const coincidencias = (data || []).filter((fila) => normalizarEmail(fila.email) === objetivo);
  if (coincidencias.length === 0) return null;
  if (coincidencias.length > 1) {
    const errorDuplicado = new Error('Perfil duplicado en core.users');
    errorDuplicado.tipo = 'PERFIL_DUPLICADO';
    throw errorDuplicado;
  }

  return coincidencias[0];
};

// Carga roles activos y permisos activos del usuario desde la base de datos.
const cargarRolesYPermisos = async (usuarioId) => {
  const { data, error } = await supabase
    .from('user_roles')
    .select(
      `
      roles (
        id, code, name, is_active,
        role_permissions ( permissions ( code, is_active ) )
      )
    `,
    )
    .eq('user_id', usuarioId);

  if (error) throw error;

  const roles = [];
  const permisos = new Set();

  (data || []).forEach((fila) => {
    const rol = fila.roles;
    if (!rol || rol.is_active === false) return;

    roles.push({ id: rol.id, code: rol.code, name: rol.name });

    (rol.role_permissions || []).forEach((rolPermiso) => {
      const permiso = rolPermiso.permissions;
      if (permiso && permiso.is_active !== false && permiso.code) {
        permisos.add(permiso.code);
      }
    });
  });

  return { roles, permisos: [...permisos] };
};

// Resuelve un rol por código o por nombre, siempre desde la BD.
const obtenerRolPorNombreOCode = async (valor) => {
  if (valor === undefined || valor === null || valor === '') return null;

  const { data: porCodigo, error: errorCodigo } = await supabase
    .from('roles')
    .select('id, code, name, is_active')
    .eq('code', valor)
    .limit(1);

  if (errorCodigo) throw errorCodigo;
  if (porCodigo && porCodigo[0]) return porCodigo[0];

  const { data: porNombre, error: errorNombre } = await supabase
    .from('roles')
    .select('id, code, name, is_active')
    .eq('name', valor)
    .limit(1);

  if (errorNombre) throw errorNombre;
  return (porNombre && porNombre[0]) || null;
};

// Obtiene perfil y roles de una cuenta por su id para autorizar operaciones sensibles.
const obtenerUsuarioPorId = async (usuarioId) => {
  const { data, error } = await supabase
    .from('users')
    .select('id, email, is_active, user_roles ( roles ( id, code, name ) )')
    .eq('id', usuarioId)
    .single();

  if (error) throw error;
  return data;
};

const contarAdministradoresActivos = async () => {
  const { data, error } = await supabase
    .from('users')
    .select('id, user_roles!inner ( roles!inner ( code, is_active ) )')
    .eq('is_active', true)
    .eq('user_roles.roles.code', 'ADMIN')
    .eq('user_roles.roles.is_active', true);

  if (error) throw error;
  return (data || []).length;
};

// Indica si un usuario tiene el rol ADMIN, consultando la BD por su id.
const usuarioTieneRolAdmin = async (usuarioId) => {
  if (usuarioId === undefined || usuarioId === null || usuarioId === '') return false;

  const { data, error } = await supabase
    .from('user_roles')
    .select('roles ( code )')
    .eq('user_id', usuarioId);

  if (error) throw error;

  return (data || []).some((fila) => fila.roles && fila.roles.code === 'ADMIN');
};

module.exports = {
  verificarToken,
  buscarPerfilPorEmail,
  cargarRolesYPermisos,
  obtenerRolPorNombreOCode,
  obtenerUsuarioPorId,
  contarAdministradoresActivos,
  usuarioTieneRolAdmin,
};
