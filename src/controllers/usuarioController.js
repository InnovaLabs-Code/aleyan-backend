const { supabase } = require('../config/supabase');
const crypto = require('crypto');

// Obtener lista para la tabla
const obtenerUsuarios = async () => {
  const { data, error } = await supabase
    .from('users')
    .select(`
      id, username, full_name, email, phone, is_active, last_login_at, created_at,
      user_roles ( roles ( name ) )
    `);
    
  if (error) throw new Error(error.message);
  return data;
};

// Crear usuario desde el modal
const crearUsuario = async (datos) => {
  // 1. Crear en la bóveda secreta de Supabase (requiere Service Role Key)
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email: datos.email,
    password: datos.password, 
    email_confirm: true
  });

  if (authError) throw new Error(authError.message);

  // 2. Guardar el perfil público en tu tabla 'users'
  const { data: userData, error: userError } = await supabase
    .from('users')
    .insert([{
      username: datos.username,
      full_name: `${datos.name} ${datos.lastName}`, 
      email: datos.email,
      phone: datos.phone, 
      password_hash: 'ignorado_por_supabase', 
      is_active: datos.status === 'activo' 
    }])
    .select()
    .single();

  if (userError) throw new Error(userError.message);

  // 3. ASIGNACIÓN DE ROLES EN LA BASE DE DATOS
  if (datos.role) {
    const { data: roleData } = await supabase
      .from('roles')
      .select('id')
      .eq('name', datos.role) 
      .single();

    if (roleData) {
      await supabase
        .from('user_roles')
        .insert([{ user_id: userData.id, role_id: roleData.id }]);
    }
  }

  return userData;
};

// Alternar el estado (Activo/Inactivo) desde el Switch de la tabla
const alternarEstadoUsuario = async (datos, objetivo) => {
  const isActive = datos.status === 'activo';

  const { data, error } = await supabase
    .from('users')
    .update({ is_active: isActive })
    .eq('id', objetivo.id)
    .select()
    .single();

  if (error) throw new Error(error.message);
  
  return data;
};

// Busca el usuario de Supabase Auth usando coincidencia de email sin distinguir mayúsculas.
const buscarUsuarioAuthPorEmail = async (email) => {
  let pagina = 1;
  const normalizado = String(email || '').trim().toLowerCase();

  while (normalizado) {
    const { data: authData, error: authError } = await supabase.auth.admin.listUsers({
      page: pagina,
      perPage: 1000,
    });
    if (authError) throw new Error(authError.message);

    const usuariosAuth = authData?.users || [];
    const authUser = usuariosAuth.find(
      (usuario) => String(usuario.email || '').trim().toLowerCase() === normalizado,
    );
    if (authUser || usuariosAuth.length < 1000) return authUser || null;
    pagina += 1;
  }
  return null;
};

// Actualizar usuario completo (Perfil y Contraseña) desde el modal
const actualizarUsuario = async (datos, objetivo, rolResuelto) => {
  // 1. Actualizamos el perfil público en tu tabla 'users'
  const { data: userData, error: userError } = await supabase
    .from('users')
    .update({
      username: datos.username,
      full_name: `${datos.name} ${datos.lastName}`,
      phone: datos.phone,
      is_active: datos.status === 'activo'
    })
    .eq('id', objetivo.id)
    .select()
    .single();

  if (userError) throw new Error(userError.message);

  // 2. ACTUALIZACIÓN DE ROLES
  if (rolResuelto) {
    await supabase.from('user_roles').delete().eq('user_id', userData.id);
    await supabase.from('user_roles').insert([{ user_id: userData.id, role_id: rolResuelto.id }]);
  }

  if (datos.password && datos.password.trim() !== '') {
    const authUser = await buscarUsuarioAuthPorEmail(userData.email);
    if (!authUser) throw new Error('Usuario no encontrado en Supabase Auth');

    const { error: passError } = await supabase.auth.admin.updateUserById(authUser.id, {
      password: datos.password,
    });
    if (passError) throw new Error(passError.message);
  }

  return userData;
};

// Genera una contraseña temporal con mayúscula, minúscula, dígito y símbolo.
const generarPasswordTemporal = () => {
  const base = crypto.randomBytes(9).toString('base64url');
  const sufijo = `${crypto.randomInt(10)}Aa!`;
  return `${base}${sufijo}`;
};

// Restablece la contraseña en Supabase Auth. Los errores se propagan para que
// la ruta responda con un mensaje claro en lugar de silenciarlos.
const resetearPassword = async (datos, objetivo) => {
  const id = objetivo?.id;
  if (id === undefined || id === null || id === '') {
    throw new Error('Usuario no encontrado');
  }

  const perfil = objetivo;
  if (!perfil.email) throw new Error('El usuario no tiene correo registrado');

  const authUser = await buscarUsuarioAuthPorEmail(perfil.email);
  if (!authUser) throw new Error('Usuario no encontrado en Supabase Auth');

  const passwordTemporal = generarPasswordTemporal();
  const { error: updateError } = await supabase.auth.admin.updateUserById(authUser.id, {
    password: passwordTemporal,
  });
  if (updateError) throw new Error(updateError.message);

  return { email: perfil.email, temporaryPassword: passwordTemporal };
};

module.exports = {
  obtenerUsuarios,
  crearUsuario,
  alternarEstadoUsuario,
  actualizarUsuario,
  resetearPassword,
};
