import test from 'node:test';
import assert from 'node:assert/strict';
import { autenticarConCognito } from './cognitoAuth.js';

const jwt = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`;
const resp = (ok, body) => async () => ({ ok, json: async () => body });

test('login correcto: devuelve usuario, nombre y grupos del token', async () => {
  const f = resp(true, { AuthenticationResult: { IdToken: jwt({ 'cognito:username': 'miguel', name: 'Miguel Admin', 'cognito:groups': ['admin'] }) } });
  assert.deepEqual(await autenticarConCognito('miguel', 'p', { fetchFn: f }), { estado: 'ok', usuario: 'miguel', nombre: 'Miguel Admin', grupos: ['admin'] });
});

test('sin grupos: lista vacía', async () => {
  const f = resp(true, { AuthenticationResult: { IdToken: jwt({ 'cognito:username': 'x' }) } });
  assert.deepEqual((await autenticarConCognito('x', 'p', { fetchFn: f })).grupos, []);
});

test('contraseña mala o usuario inexistente: rechazado', async () => {
  assert.equal((await autenticarConCognito('x', 'p', { fetchFn: resp(false, { __type: 'NotAuthorizedException', message: 'Incorrect username or password.' }) })).estado, 'rechazado');
  assert.equal((await autenticarConCognito('x', 'p', { fetchFn: resp(false, { __type: 'com.amazon#UserNotFoundException' }) })).estado, 'rechazado');
});

test('cuenta desactivada: estado propio', async () => {
  const f = resp(false, { __type: 'NotAuthorizedException', message: 'User is disabled.' });
  assert.equal((await autenticarConCognito('x', 'p', { fetchFn: f })).estado, 'desactivado');
});

test('desafío (cambiar contraseña), fallo de red o error de Cognito: error', async () => {
  assert.equal((await autenticarConCognito('x', 'p', { fetchFn: resp(true, { ChallengeName: 'NEW_PASSWORD_REQUIRED' }) })).estado, 'error');
  assert.equal((await autenticarConCognito('x', 'p', { fetchFn: async () => { throw new Error('red'); } })).estado, 'error');
  assert.equal((await autenticarConCognito('x', 'p', { fetchFn: resp(false, { __type: 'InternalErrorException' }) })).estado, 'error');
});

test('manda la petición correcta a Cognito de producción', async () => {
  let visto;
  await autenticarConCognito('miguel', 'clave', { fetchFn: async (url, init) => { visto = { url, init }; return { ok: false, json: async () => ({}) }; } });
  assert.match(visto.url, /^https:\/\/cognito-idp\.us-east-1\.amazonaws\.com\/$/);
  assert.equal(visto.init.headers['x-amz-target'], 'AWSCognitoIdentityProviderService.InitiateAuth');
  const b = JSON.parse(visto.init.body);
  assert.equal(b.AuthFlow, 'USER_PASSWORD_AUTH');
  assert.equal(b.ClientId, '29rgiplrp6t3aq2b58ee91i54v');
  assert.deepEqual(b.AuthParameters, { USERNAME: 'miguel', PASSWORD: 'clave' });
});
