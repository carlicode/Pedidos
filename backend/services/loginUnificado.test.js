import test from 'node:test';
import assert from 'node:assert/strict';
import { resolverLogin, rolBeezyDeGrupos } from './loginUnificado.js';

const filas = {
  moico2102: { username: 'moico2102', id: 21, role: 'admin', active: true, password: 'H(clave)' },
  natalyterrazas: { username: 'natalyterrazas', id: 17, role: 'operador', active: true, password: 'H(clave)' },
  ale: { username: 'ale', id: 7, role: 'admin', active: true, cognitoUsername: 'alejandra', password: 'H(clave)' },
  ana: { username: 'ana', id: 1, role: 'operador', active: false, password: 'H(clave)' },
  rollingfruts: { username: 'rollingfruts', id: 30, role: 'cliente', active: true, password: 'H(clave)' },
};
const mk = (cog, { local = true } = {}) => ({
  cognito: async () => cog,
  getUser: async (u) => filas[u] ?? null,
  findByCognito: async (u) => Object.values(filas).find((f) => f.cognitoUsername === u) ?? null,
  compare: async (p, h) => h === `H(${p})`,
  localHabilitado: local,
});
const ok = (usuario, grupos) => ({ estado: 'ok', usuario, nombre: usuario, grupos });

test('rolBeezyDeGrupos: admin > operador, el resto no entra', () => {
  assert.equal(rolBeezyDeGrupos(['admin']), 'admin');
  assert.equal(rolBeezyDeGrupos(['operador', 'admin']), 'admin');
  assert.equal(rolBeezyDeGrupos(['operador']), 'operador');
  for (const g of ['beezero', 'ecodelivery', 'rrhh', 'admins']) assert.equal(rolBeezyDeGrupos([g]), null);
  assert.equal(rolBeezyDeGrupos([]), null);
});

test('admin de Cognito entra a Beezy como admin', async () => {
  const r = await resolverLogin({ username: 'MOICO2102', password: 'clave' }, mk(ok('moico2102', ['admin', 'operador'])));
  assert.equal(r.status, 200);
  assert.equal(r.user.role, 'admin');
  assert.equal(r.via, 'cognito');
});

test('operador de Cognito entra como operador', async () => {
  const r = await resolverLogin({ username: 'natalyterrazas', password: 'clave' }, mk(ok('natalyterrazas', ['operador'])));
  assert.equal(r.status, 200);
  assert.equal(r.user.role, 'operador');
});

test('el rol sale del grupo de Cognito, no de la fila vieja de Beezy', async () => {
  const r = await resolverLogin({ username: 'natalyterrazas', password: 'x' }, mk(ok('natalyterrazas', ['admin'])));
  assert.equal(r.user.role, 'admin');
});

test('beezero y ecodelivery NO entran a Beezy (regla B)', async () => {
  for (const g of ['beezero', 'ecodelivery']) {
    const r = await resolverLogin({ username: 'moico2102', password: 'clave' }, mk(ok('moico2102', [g])));
    assert.equal(r.status, 403);
    assert.match(r.error, /no tiene acceso a Beezy/);
  }
});

test('el usuario de Cognito distinto del de Beezy se vincula por cognitoUsername (alejandra → ale)', async () => {
  const r = await resolverLogin({ username: 'alejandra', password: 'clave' }, mk(ok('alejandra', ['admin'])));
  assert.equal(r.status, 200);
  assert.equal(r.user.username, 'ale'); // el JWT conserva el usuario de Beezy (inventario usa miguel/carli/ale)
});

test('Cognito ok pero sin perfil en Beezy: no entra', async () => {
  const r = await resolverLogin({ username: 'desconocida', password: 'x' }, mk(ok('desconocida', ['admin'])));
  assert.equal(r.status, 403);
  assert.match(r.error, /perfil en Beezy/);
});

test('perfil desactivado en Beezy: no entra aunque Cognito acepte', async () => {
  const r = await resolverLogin({ username: 'ana', password: 'x' }, mk(ok('ana', ['operador'])));
  assert.equal(r.status, 403);
  assert.match(r.error, /desactivado/);
});

test('cuenta desactivada en Cognito: sin acceso y SIN respaldo local', async () => {
  const r = await resolverLogin({ username: 'moico2102', password: 'clave' }, mk({ estado: 'desactivado' }));
  assert.equal(r.status, 403);
  assert.match(r.error, /desactivado/);
});

test('transición: Cognito la rechaza pero la contraseña propia de Beezy vale', async () => {
  const r = await resolverLogin({ username: 'moico2102', password: 'clave' }, mk({ estado: 'rechazado' }));
  assert.equal(r.status, 200);
  assert.equal(r.via, 'local');
});

test('transición: contraseña mala en ambos lados → credenciales inválidas', async () => {
  const r = await resolverLogin({ username: 'moico2102', password: 'mala' }, mk({ estado: 'rechazado' }));
  assert.equal(r.status, 401);
});

test('Cognito caído: el respaldo local mantiene Beezy funcionando', async () => {
  const r = await resolverLogin({ username: 'moico2102', password: 'clave' }, mk({ estado: 'error' }));
  assert.equal(r.status, 200);
  assert.equal(r.via, 'local');
});

test('BEEZY_LOGIN_LOCAL=false: sin Cognito no hay respaldo', async () => {
  for (const estado of ['rechazado', 'error']) {
    const r = await resolverLogin({ username: 'moico2102', password: 'clave' }, mk({ estado }, { local: false }));
    assert.equal(r.status, 401);
  }
});

test('respaldo local: usuario inexistente o desactivado no entra', async () => {
  assert.equal((await resolverLogin({ username: 'nadie', password: 'x' }, mk({ estado: 'rechazado' }))).status, 401);
  assert.equal((await resolverLogin({ username: 'ana', password: 'clave' }, mk({ estado: 'rechazado' }))).status, 403);
});

test('respaldo local: perfil sin contraseña propia → credenciales inválidas, no revienta', async () => {
  const deps = mk({ estado: 'rechazado' });
  deps.getUser = async () => ({ username: 'nuevo', id: 40, role: 'admin', active: true });
  const r = await resolverLogin({ username: 'nuevo', password: 'clave' }, deps);
  assert.equal(r.status, 401);
});
