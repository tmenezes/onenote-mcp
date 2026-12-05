import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import keytar from 'keytar';
import { createAuthentication } from '../auth.js';

const record = {
  authority: 'login.microsoftonline.com',
  homeAccountId: 'test-account',
  tenantId: 'test-tenant',
  username: 'test-user',
  clientId: '14d82eec-204b-4c2f-b7e8-296a70dab67e',
  version: '1.0',
};

function fakeStore(initial = null) {
  let value = initial && JSON.stringify(initial);
  return {
    async getPassword() { return value; },
    async setPassword(service, account, next) { value = next; },
  };
}

test('requires explicit sign-in and does not use a legacy token by default', async () => {
  let created = false;
  const auth = createAuthentication({
    env: { GRAPH_ACCESS_TOKEN: 'ignored' },
    recordStore: fakeStore(),
    credentialFactory: () => { created = true; },
  });
  await assert.rejects(auth.getAccessToken(), /npm run auth/);
  assert.equal(created, false);
});

test('uses the selected account for silent renewal and recovers after explicit sign-in', async () => {
  const store = fakeStore(record);
  const options = [];
  let expired = false;
  let token = 0;
  const auth = createAuthentication({
    env: {},
    recordStore: store,
    credentialFactory: config => {
      options.push(config);
      return {
        async getToken() {
          if (expired) {
            const error = new Error('interaction needed');
            error.name = 'AuthenticationRequiredError';
            throw error;
          }
          return { token: `token-${++token}` };
        },
        async authenticate() { expired = false; return record; },
      };
    },
  });

  assert.equal(await auth.getAccessToken(), 'token-1');
  assert.equal(await auth.getAccessToken(), 'token-2');
  assert.equal(options.length, 1);
  assert.equal(options[0].disableAutomaticAuthentication, true);
  assert.equal(options[0].authenticationRecord.homeAccountId, 'test-account');
  assert.deepEqual(options[0].tokenCachePersistenceOptions, { enabled: true, name: 'onenote-mcp' });

  expired = true;
  await assert.rejects(auth.getAccessToken(), /npm run auth/);
  await auth.authenticate();
  assert.equal(options[1].disableAutomaticAuthentication, false);
  assert.equal(await auth.getAccessToken(), 'token-3');
  assert.equal(options[2].disableAutomaticAuthentication, true);
});

test('reloads a changed selected account and surfaces storage and network failures', async () => {
  const store = fakeStore(record);
  const seen = [];
  const networkError = new Error('network unavailable');
  const auth = createAuthentication({
    env: {},
    recordStore: store,
    credentialFactory: config => ({
      async getToken() {
        seen.push(config.authenticationRecord.homeAccountId);
        if (seen.length === 3) throw networkError;
        return { token: 'synthetic' };
      },
    }),
  });
  await auth.getAccessToken();
  await store.setPassword('', '', JSON.stringify({ ...record, homeAccountId: 'other-account' }));
  await auth.getAccessToken();
  assert.deepEqual(seen, ['test-account', 'other-account']);
  await assert.rejects(auth.getAccessToken(), error => error === networkError);
  const storageError = new Error('secure storage unavailable');
  const unavailable = createAuthentication({
    env: {},
    recordStore: { async getPassword() { throw storageError; } },
  });
  await assert.rejects(unavailable.getAccessToken(), error => error === storageError);
  await assert.rejects(unavailable.authenticate(), error => error === storageError);
});

test('external sign-in restores a previously unauthenticated running instance', async () => {
  const store = fakeStore();
  const auth = createAuthentication({
    env: {},
    recordStore: store,
    credentialFactory: options => ({
      async getToken() { return { token: options.authenticationRecord.homeAccountId }; },
    }),
  });
  await assert.rejects(auth.getAccessToken(), /npm run auth/);
  await store.setPassword('', '', JSON.stringify(record));
  assert.equal(await auth.getAccessToken(), 'test-account');
});

test('interactive sign-in stores the record only after successful authentication', async () => {
  const store = fakeStore();
  const received = [];
  const auth = createAuthentication({
    env: {},
    recordStore: store,
    credentialFactory: options => ({
      async authenticate() {
        options.userPromptCallback({ message: 'synthetic device prompt' });
        return record;
      },
    }),
  });
  await auth.authenticate(info => received.push(info.message));
  assert.deepEqual(received, ['synthetic device prompt']);
  assert.equal(JSON.parse(await store.getPassword()).homeAccountId, 'test-account');
});

test('uses only explicitly selected legacy tokens, with file precedence', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'onenote-auth-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const tokenFile = path.join(directory, 'token.txt');
  const env = { ONENOTE_AUTH_MODE: 'legacy', GRAPH_ACCESS_TOKEN: 'env-token' };
  const auth = createAuthentication({ env, tokenFile, recordStore: fakeStore() });
  assert.equal(await auth.getAccessToken(), 'env-token');
  fs.writeFileSync(tokenFile, 'raw-token');
  assert.equal(await auth.getAccessToken(), 'raw-token');
  fs.writeFileSync(tokenFile, JSON.stringify({ token: 'json-token' }));
  assert.equal(await auth.getAccessToken(), 'json-token');
  fs.writeFileSync(tokenFile, '');
  await assert.rejects(auth.getAccessToken(), /does not contain a token/);
  fs.writeFileSync(tokenFile, '{"token":');
  await assert.rejects(auth.getAccessToken(), /Invalid JSON/);
  await assert.rejects(auth.authenticate(), /legacy mode/);
  env.ONENOTE_AUTH_MODE = 'invalid';
  await assert.rejects(auth.getAccessToken(), /Invalid ONENOTE_AUTH_MODE/);
});

test('Windows credential store shares a synthetic account record across processes', {
  skip: process.platform !== 'win32',
}, async t => {
  const service = `onenote-mcp-test-${randomUUID()}`;
  const account = 'test-record';
  t.after(async () => { await keytar.deletePassword(service, account); });
  const store = {
    getPassword: () => keytar.getPassword(service, account),
    setPassword: (ignoredService, ignoredAccount, value) => keytar.setPassword(service, account, value),
  };
  const auth = createAuthentication({
    env: {},
    recordStore: store,
    credentialFactory: () => ({ async authenticate() { return record; } }),
  });
  await auth.authenticate();
  const script = `
    import keytar from 'keytar';
    import { createAuthentication } from './auth.js';
    const store = { getPassword: () => keytar.getPassword(process.env.TEST_SERVICE, 'test-record') };
    const auth = createAuthentication({ env: {}, recordStore: store, credentialFactory: options => ({
      async getToken() { return { token: options.authenticationRecord.homeAccountId }; }
    }) });
    console.log(await auth.getAccessToken());
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TEST_SERVICE: service }, encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.trim(), 'test-account');
});

test('acquires a current token for Graph and each direct page request', async () => {
  const originalFetch = globalThis.fetch;
  const headers = [];
  let token = 0;
  const auth = createAuthentication({
    env: {},
    recordStore: fakeStore(record),
    credentialFactory: () => ({
      async getToken() { return { token: `token-${++token}` }; },
    }),
    fetchImpl: async (url, options) => {
      headers.push(options.headers.Authorization);
      return { ok: true };
    },
  });
  globalThis.fetch = async (url, options) => {
    headers.push(new Headers(options.headers).get('authorization'));
    return new Response(JSON.stringify({ value: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await auth.createGraphClient().api('/me/onenote/pages').get();
    await auth.fetchPageContent('https://graph.microsoft.com/v1.0/page-one');
    await auth.fetchPageContent('https://graph.microsoft.com/v1.0/page-two');
    assert.deepEqual(headers, ['Bearer token-1', 'Bearer token-2', 'Bearer token-3']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a fresh process can recover a record saved by another process', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'onenote-auth-process-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const recordFile = path.join(directory, 'record.json');
  const script = `
    import fs from 'node:fs';
    import { createAuthentication } from './auth.js';
    const file = process.env.TEST_RECORD_FILE;
    const record = JSON.parse(process.env.TEST_RECORD);
    const store = {
      async getPassword() { return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null; },
      async setPassword(service, account, value) { fs.writeFileSync(file, value); }
    };
    const auth = createAuthentication({ env: {}, recordStore: store, credentialFactory: options => ({
      async authenticate() { return record; },
      async getToken() {
        if (options.authenticationRecord?.homeAccountId !== record.homeAccountId) throw new Error('wrong account');
        return { token: 'synthetic-token' };
      }
    }) });
    if (process.env.TEST_ACTION === 'signin') await auth.authenticate();
    else console.log(await auth.getAccessToken());
  `;
  const env = { ...process.env, TEST_RECORD_FILE: recordFile, TEST_RECORD: JSON.stringify(record) };
  const signIn = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...env, TEST_ACTION: 'signin' }, encoding: 'utf8',
  });
  assert.equal(signIn.status, 0, signIn.stderr);
  const restart = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...env, TEST_ACTION: 'read' }, encoding: 'utf8',
  });
  assert.equal(restart.status, 0, restart.stderr);
  assert.equal(restart.stdout.trim(), 'synthetic-token');
});
