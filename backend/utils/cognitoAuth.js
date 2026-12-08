// Login unificado: valida usuario y contraseña contra el Cognito de PRODUCCIÓN
// (el mismo de la app y la web de BeeTracked). Beezy ya no es dueño de la contraseña.
//
// Se llama por HTTP directo a la API pública de Cognito (InitiateAuth con
// USER_PASSWORD_AUTH): no hace falta SDK, credenciales AWS ni IAM. El token que
// devuelve llega por TLS como respuesta a ESTA petición, así que solo se decodifica
// (no hay un token de un tercero que verificar).

const REGION = process.env.COGNITO_REGION || 'us-east-1';
const CLIENT_ID_PROD = process.env.COGNITO_CLIENT_ID_PROD || '29rgiplrp6t3aq2b58ee91i54v';

function decodificarPayload(jwtCrudo) {
  return JSON.parse(Buffer.from(jwtCrudo.split('.')[1], 'base64url').toString('utf8'));
}

/**
 * @returns {Promise<
 *   { estado: 'ok', usuario: string, nombre: string, grupos: string[] } |
 *   { estado: 'rechazado' }   // usuario inexistente o contraseña incorrecta
 *   { estado: 'desactivado' } // la cuenta está desactivada en Cognito
 *   { estado: 'error' }       // Cognito no respondió o pidió algo que Beezy no maneja
 * >}
 */
export async function autenticarConCognito(username, password, { fetchFn = fetch, timeoutMs = 6000 } = {}) {
  try {
    const resp = await fetchFn(`https://cognito-idp.${REGION}.amazonaws.com/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth',
      },
      body: JSON.stringify({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: CLIENT_ID_PROD,
        AuthParameters: { USERNAME: username, PASSWORD: password },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await resp.json();
    if (resp.ok) {
      const idToken = data?.AuthenticationResult?.IdToken;
      if (!idToken) return { estado: 'error' }; // p. ej. pide cambiar la contraseña
      const p = decodificarPayload(idToken);
      return {
        estado: 'ok',
        usuario: p['cognito:username'] ?? username,
        nombre: p.name ?? '',
        grupos: p['cognito:groups'] ?? [],
      };
    }
    const tipo = String(data?.__type ?? '').split('#').pop();
    if (tipo === 'UserNotFoundException') return { estado: 'rechazado' };
    if (tipo === 'NotAuthorizedException') {
      return /disabled/i.test(String(data?.message ?? '')) ? { estado: 'desactivado' } : { estado: 'rechazado' };
    }
    return { estado: 'error' };
  } catch {
    return { estado: 'error' };
  }
}
