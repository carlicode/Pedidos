// Decide quién entra a Beezy y con qué rol.
//
// Regla de acceso (la cuenta única vive en el Cognito de producción):
//   grupo admin    → rol admin de Beezy
//   grupo operador → rol operador de Beezy
//   cualquier otro grupo (beezero, ecodelivery…) → NO entra a Beezy
//
// Transición: si la persona no existe en Cognito (o Cognito no responde) se prueba la
// contraseña propia de Beezy (tabla pedidos-users), salvo que se apague con
// BEEZY_LOGIN_LOCAL=false. Todo con dependencias inyectadas para poder probarlo.

export function rolBeezyDeGrupos(grupos = []) {
  if (grupos.includes('admin')) return 'admin';
  if (grupos.includes('operador')) return 'operador';
  return null;
}

const NO_ENTRA = (error, status = 403) => ({ status, error });
const CREDENCIALES = NO_ENTRA('Credenciales inválidas', 401);
const DESACTIVADO = NO_ENTRA('Usuario desactivado. Contacte al administrador.');

/**
 * deps: { cognito(user, pass), getUser(username), findByCognito(usuarioCognito),
 *         compare(pass, hash), localHabilitado }
 * @returns {Promise<{status:200,user:object,via:string}|{status:number,error:string}>}
 */
export async function resolverLogin({ username, password }, deps) {
  const { cognito, getUser, findByCognito, compare, localHabilitado } = deps;
  const nombre = String(username).trim().toLowerCase();
  const c = await cognito(nombre, password);

  if (c.estado === 'ok') {
    const rol = rolBeezyDeGrupos(c.grupos);
    if (!rol) return NO_ENTRA('Tu cuenta no tiene acceso a Beezy. Consulta con el administrador.');
    // El perfil de Beezy (id, empresa…) se busca por el mismo usuario o, si el login
    // de Beezy es otro (ale ↔ alejandra), por el campo cognitoUsername de su fila.
    const perfil = (await getUser(c.usuario)) ?? (await findByCognito(c.usuario));
    if (!perfil) return NO_ENTRA('Tu cuenta aún no tiene perfil en Beezy. Avisa al administrador.');
    if (perfil.active === false) return DESACTIVADO;
    return { status: 200, user: { ...perfil, role: rol }, via: 'cognito' };
  }

  // Desactivada en Cognito = sin acceso en ningún sistema, sin respaldo.
  if (c.estado === 'desactivado') return DESACTIVADO;

  if (!localHabilitado) return CREDENCIALES;

  // Respaldo (transición): contraseña propia de Beezy, como antes.
  const user = await getUser(username);
  if (!user) return CREDENCIALES;
  if (user.active === false) return DESACTIVADO;
  if (!user.password || !(await compare(password, user.password))) return CREDENCIALES;
  return { status: 200, user, via: 'local' };
}
