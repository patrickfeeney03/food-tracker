import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { request as http, expect, test, type APIRequestContext } from 'playwright/test';
import { BASE_URL, D1_DIRECTORY, withSessionUser } from './fixtures';

const CALLBACK = 'https://ai.example.com/callback';
const clientId = randomUUID();

let api: APIRequestContext;

test.beforeAll(async () => {
  // Real clients are described by a document on their own domain, which a local test cannot serve.
  const result = spawnSync(resolve('node_modules/.bin/wrangler'), [
    'kv', 'key', 'put', `client:${clientId}`,
    JSON.stringify({
      clientId,
      clientName: 'Test <b>AI</b>',
      redirectUris: [CALLBACK],
      tokenEndpointAuthMethod: 'none',
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      registrationDate: Math.floor(Date.now() / 1000)
    }),
    '--binding', 'OAUTH_KV', '--local', '--persist-to', D1_DIRECTORY
  ], { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  api = await http.newContext({ baseURL: BASE_URL, maxRedirects: 0 });
});

test.afterAll(async () => { await api.dispose(); });

/** Cookies are passed by hand: `__Host-` cookies are not stored for plain HTTP. */
async function openConsent(sessionToken: string) {
  const verifier = 'v'.repeat(64);
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CALLBACK,
    scope: 'food:read food:write',
    state: 'xyz',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource: `${BASE_URL}/mcp`
  });
  const session = `session=${sessionToken}`;
  const page = await api.get(`/authorize?${query}`, { headers: { cookie: session } });
  const html = await page.text();
  expect(page.status(), html).toBe(200);
  const binding = page.headersArray()
    .filter(({ name }) => name.toLowerCase() === 'set-cookie')
    .map(({ value }) => value.split(';')[0])
    .filter((cookie) => !cookie.startsWith('session=') && !cookie.startsWith('theme='));
  const handle = /name="handle" value="([^"]+)"/.exec(html)![1];
  return { html, handle, verifier, cookie: [session, ...binding].join('; ') };
}

async function connect(sessionToken: string, canEdit: boolean): Promise<string> {
  const consent = await openConsent(sessionToken);
  const allowed = await api.post('/authorize', {
    headers: { cookie: consent.cookie, origin: BASE_URL },
    form: { handle: consent.handle, decision: 'allow', ...(canEdit ? { edit: 'yes' } : {}) }
  });
  expect(allowed.status(), await allowed.text()).toBe(302);
  const target = new URL(allowed.headers().location);
  expect(target.origin + target.pathname).toBe(CALLBACK);
  expect(target.searchParams.get('state')).toBe('xyz');

  // No Origin header, as when an AI app's servers call it.
  const tokens = await api.post('/oauth/token', {
    form: {
      grant_type: 'authorization_code',
      code: target.searchParams.get('code')!,
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_verifier: consent.verifier
    }
  });
  expect(tokens.status(), await tokens.text()).toBe(200);
  const body = await tokens.json();
  expect(body.refresh_token).toBeTruthy();
  return body.access_token;
}

function rpc(token: string | null, method: string, params: unknown = {}) {
  return api.post('/mcp', {
    headers: {
      accept: 'application/json, text/event-stream',
      ...(token === null ? {} : { authorization: `Bearer ${token}` })
    },
    data: { jsonrpc: '2.0', id: 1, method, params }
  });
}

async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
  const response = await rpc(token, 'tools/call', { name, arguments: args });
  expect(response.status()).toBe(200);
  return (await response.json()).result;
}

test('publishes discovery metadata and challenges requests without a valid token', async () => {
  for (const token of [null, 'made:up:token']) {
    const response = await rpc(token, 'tools/list');
    expect(response.status()).toBe(401);
    expect(response.headers()['www-authenticate']).toContain('/.well-known/oauth-protected-resource/mcp');
  }
  const resource = await (await api.get('/.well-known/oauth-protected-resource/mcp')).json();
  expect(resource).toMatchObject({ resource: `${BASE_URL}/mcp`, authorization_servers: [BASE_URL] });
  const server = await (await api.get('/.well-known/oauth-authorization-server')).json();
  expect(server).toMatchObject({ client_id_metadata_document_supported: true });
});

test('connects an app, logs food through it, and stops when disconnected', async () => {
  await withSessionUser(async ({ sessionToken }) => {
    const token = await connect(sessionToken, true);
    const init = await rpc(token, 'initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' }
    });
    expect((await init.json()).result.instructions).toContain('nutrition label');

    const created = await callTool(token, 'create_food', {
      name: 'MCP oats', unit: 'g', nutrition_per: 100, kcal: 370, protein_g: 13, carbs_g: 60, fat_g: 7,
      log: { meal: 'breakfast', amount: 50 }
    });
    expect(created.isError, created.content[0].text).toBeFalsy();
    await callTool(token, 'log_estimated_meal', {
      meal: 'lunch',
      items: [{ name: 'Photo burrito', amount: 400, kcal: 800, protein_g: 40, carbs_g: 90, fat_g: 30 }]
    });

    // The app itself shows both.
    const cookie = `session=${sessionToken}`;
    const diary = await (await api.get('/', { headers: { cookie } })).text();
    expect(diary).toContain('MCP oats');
    expect(diary).toContain('Photo burrito');

    const settings = await (await api.get('/settings/connections', { headers: { cookie } })).text();
    expect(settings).toContain('Can edit');
    expect(settings).not.toContain('<b>AI</b>');
    const connectionId = /name="connectionId" value="([^"]+)"/.exec(settings)![1];
    await api.post('/settings/connections?/disconnect', {
      headers: { cookie, origin: BASE_URL }, form: { connectionId }
    });
    expect((await rpc(token, 'tools/list')).status()).toBe(401);
  });
});

test('gives no edit tools when editing is not allowed', async () => {
  await withSessionUser(async ({ sessionToken }) => {
    const token = await connect(sessionToken, false);
    const { tools } = (await (await rpc(token, 'tools/list')).json()).result;
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint))
      .toBe(true);
    expect((await callTool(token, 'log_untracked', { name: 'Cake', meal: 'snacks' })).isError).toBe(true);
  });
});

test('protects the consent page and other writes from forged requests', async () => {
  await withSessionUser(async ({ sessionToken }) => {
    const consent = await openConsent(sessionToken);
    expect(consent.html).not.toContain('<b>AI</b>');
    const form = { handle: consent.handle, decision: 'allow' };

    const forged = await api.post('/authorize', {
      headers: { cookie: consent.cookie, origin: 'https://evil.example' }, form
    });
    expect(forged.status()).toBe(403);
    const otherBrowser = await api.post('/authorize', {
      headers: { cookie: `session=${sessionToken}`, origin: BASE_URL }, form
    });
    expect(otherBrowser.status()).toBe(400);
    const crossSite = await api.post('/logout', {
      headers: { cookie: `session=${sessionToken}`, origin: 'https://evil.example' }, form: {}
    });
    expect(crossSite.status()).toBe(403);
  });
});

test('remembers the consent page while the user signs in', async () => {
  const response = await api.get('/authorize?client_id=x&state=y');
  expect(response.status()).toBe(303);
  expect(response.headers().location).toBe('/sign-in');
  const cookie = response.headersArray().find(({ value }) => value.startsWith('return_to='));
  expect(decodeURIComponent(cookie!.value)).toContain('return_to=/authorize?client_id=x&state=y;');
});
