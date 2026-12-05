import {
  DeviceCodeCredential,
  deserializeAuthenticationRecord,
  serializeAuthenticationRecord,
  useIdentityPlugin,
} from '@azure/identity';
import { cachePersistencePlugin } from '@azure/identity-cache-persistence';
import { Client } from '@microsoft/microsoft-graph-client';
import fetch from 'node-fetch';
import keytar from 'keytar';
import fs from 'fs';
import { fileURLToPath } from 'url';

useIdentityPlugin(cachePersistencePlugin);

const clientId = '14d82eec-204b-4c2f-b7e8-296a70dab67e';
const scopes = ['Notes.ReadWrite', 'User.Read'];
const defaultTokenFile = fileURLToPath(new URL('.access-token.txt', import.meta.url));
const recordService = 'onenote-mcp';
const recordAccount = 'authentication-record';
const signInMessage = 'Microsoft sign-in is required. Run "npm run auth" in the OneNote server directory or use the authenticate tool.';
const renewalMessage = 'Silent token acquisition failed. Check connectivity and account permissions; if sign-in is required, run "npm run auth" or use the authenticate tool.';

export function createAuthentication({
  env = process.env,
  tokenFile = defaultTokenFile,
  credentialFactory = options => new DeviceCodeCredential(options),
  recordStore = keytar,
  fetchImpl = fetch,
} = {}) {
  let credential;
  let credentialRecord;

  function mode() {
    const value = env.ONENOTE_AUTH_MODE || 'device';
    if (value !== 'device' && value !== 'legacy') {
      throw new Error('Invalid ONENOTE_AUTH_MODE. Use "device" or "legacy".');
    }
    return value;
  }

  function createCredential(interactive, prompt, serializedRecord) {
    return credentialFactory({
      clientId,
      tokenCachePersistenceOptions: { enabled: true, name: 'onenote-mcp' },
      disableAutomaticAuthentication: !interactive,
      userPromptCallback: prompt,
      authenticationRecord: serializedRecord ? deserializeAuthenticationRecord(serializedRecord) : undefined,
    });
  }

  function legacyToken() {
    let data;
    try {
      data = fs.readFileSync(tokenFile, 'utf8').trim();
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    if (data !== undefined) {
      let token = data;
      if (data.startsWith('{')) {
        try {
          token = JSON.parse(data).token;
        } catch (error) {
          throw new Error('Invalid JSON in the legacy access-token file.', { cause: error });
        }
      }
      if (typeof token !== 'string' || !token.trim()) {
        throw new Error('The legacy access-token file does not contain a token.');
      }
      return token.trim();
    }
    if (env.GRAPH_ACCESS_TOKEN && env.GRAPH_ACCESS_TOKEN.trim()) {
      return env.GRAPH_ACCESS_TOKEN.trim();
    }
    throw new Error('Legacy mode requires .access-token.txt or GRAPH_ACCESS_TOKEN.');
  }

  async function getAccessToken() {
    if (mode() === 'legacy') {
      return legacyToken();
    }

    const record = await recordStore.getPassword(recordService, recordAccount);
    if (!record) {
      credential = undefined;
      credentialRecord = undefined;
      throw new Error(signInMessage);
    }
    if (!credential || credentialRecord !== record) {
      credential = createCredential(false, undefined, record);
      credentialRecord = record;
    }
    try {
      const result = await credential.getToken(scopes);
      if (!result || !result.token) {
        throw new Error('Azure Identity did not return an access token.');
      }
      return result.token;
    } catch (error) {
      if (error.name === 'AuthenticationRequiredError') {
        credential = undefined;
        credentialRecord = undefined;
        throw new Error(renewalMessage, { cause: error });
      }
      throw error;
    }
  }

  async function authenticate(prompt = info => console.error(`\n${info.message}`)) {
    if (mode() === 'legacy') {
      throw new Error('Device-code sign-in is unavailable in legacy mode. Unset ONENOTE_AUTH_MODE to use renewable authentication.');
    }
    const existingRecord = await recordStore.getPassword(recordService, recordAccount);
    const interactiveCredential = createCredential(true, prompt, existingRecord);
    const record = await interactiveCredential.authenticate(scopes);
    if (!record) {
      throw new Error('Azure Identity did not return an authentication record.');
    }
    await recordStore.setPassword(recordService, recordAccount, serializeAuthenticationRecord(record));
    credential = undefined;
    credentialRecord = undefined;
  }

  function createGraphClient() {
    return Client.initWithMiddleware({
      authProvider: { getAccessToken },
    });
  }

  async function fetchPageContent(url) {
    return fetchImpl(url, {
      headers: { Authorization: `Bearer ${await getAccessToken()}` },
    });
  }

  return { getAccessToken, authenticate, createGraphClient, fetchPageContent, mode };
}

export const authentication = createAuthentication();
