/**
 * The page an AI client sends the user to: sign in as usual, then allow or deny access. Plain HTML
 * rather than a Svelte page because the OAuth library supplies the response headers and cookies
 * that protect the form from forgery and framing.
 */

import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/require-user';
import type { Theme } from '$lib/server/db/schema';
import { AUTHORIZE_PATH } from '$lib/server/mcp/paths';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, request, platform }) => {
  const user = requireUser(locals);
  return withOAuth(locals.theme, async ({ authorizationServer }) => {
    const oauth = authorizationServer(url.origin).getOAuthApi(requireEnv(platform));
    const authRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);

    const name = escapeHtml(details.clientName);
    const publisher = details.clientDomain
      ? `Published by <strong>${escapeHtml(details.clientDomain)}</strong>.`
      : 'The name of this app is not verified.';
    const local = details.redirectIsLoopback
      ? '<p class="warn">This gives access to an app on your computer. Continue only if you just started connecting it.</p>'
      : '';
    return page(
      locals.theme,
      `Connect ${name}?`,
      `<p>${name} will be able to <strong>read</strong> your foods, diary, goals, shortcuts and batches.</p>
<p class="muted">${publisher} Access goes to <strong>${escapeHtml(details.redirectHost)}</strong>. You are signed in as ${escapeHtml(user.email)}.</p>
${local}
<form method="post" action="${AUTHORIZE_PATH}">
  <input type="hidden" name="handle" value="${escapeHtml(consent.handle)}">
  <label><input type="checkbox" name="edit" value="yes" checked> <span>Also allow <strong>editing</strong>: create and edit foods, log and edit diary entries, and change daily targets</span></label>
  <button class="primary" name="decision" value="allow">Allow</button>
  <button name="decision" value="deny">Deny</button>
</form>`,
      200,
      consent.headers
    );
  });
};

export const POST: RequestHandler = async ({ locals, url, request, platform }) => {
  const user = requireUser(locals);
  return withOAuth(locals.theme, async ({ authorizationServer, READ_SCOPE, WRITE_SCOPE }) => {
    const oauth = authorizationServer(url.origin).getOAuthApi(requireEnv(platform));
    const form = await request.formData();
    const handle = String(form.get('handle') ?? '');

    if (form.get('decision') !== 'allow') {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }

    const scope = form.get('edit') === 'yes' ? [READ_SCOPE, WRITE_SCOPE] : [READ_SCOPE];
    const approved = await oauth.approveConsent(request, handle, { scope });
    const details = await oauth.describeConsent(approved.request);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: user.id,
      metadata: { clientName: details.clientName },
      scope: approved.request.scope,
      props: { userId: user.id }
    });
    locals.log.info('mcp.connected', { scope: approved.request.scope });
    approved.headers.set('location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  });
};

function requireEnv(platform: App.Platform | undefined) {
  if (platform === undefined) return error(503, 'Authorization is unavailable');
  return platform.env;
}

/** Loads the library (workerd only) and turns its expected failures into a redirect or a page. */
async function withOAuth(
  theme: Theme,
  run: (oauth: typeof import('$lib/server/mcp/oauth')) => Promise<Response>
): Promise<Response> {
  if (import.meta.env.DEV) {
    return new Response('Run `npm run build && npm run cf:dev` to use MCP locally', { status: 501 });
  }
  const { AuthorizationError, CimdFetchError } = await import('@cloudflare/workers-oauth-provider');
  try {
    return await run(await import('$lib/server/mcp/oauth'));
  } catch (caught) {
    // Set only once the client and its redirect address have been validated.
    if (caught instanceof AuthorizationError && caught.redirectTo) {
      return new Response(null, { status: 302, headers: { location: caught.redirectTo } });
    }
    if (caught instanceof AuthorizationError || caught instanceof CimdFetchError) {
      const reason =
        caught instanceof AuthorizationError ? caught.description : 'The app could not be verified.';
      return page(
        theme,
        'Could not connect',
        `<p>${escapeHtml(reason ?? 'The request was not valid.')}</p><p class="muted">Go back to your AI app and start connecting again.</p>`,
        400
      );
    }
    throw caught;
  }
}

/** Client names and addresses come from outside and must never reach the page unescaped. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** `title` and `body` are HTML: escape anything that is not a literal. */
function page(
  theme: Theme,
  title: string,
  body: string,
  status: number,
  headers = new Headers()
): Response {
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Calorie Tracker</title>
<style>
:root { color-scheme: ${theme === 'system' ? 'light dark' : theme}; }
body { margin: 0; background: light-dark(#f6f7f9, #0f172a); color: light-dark(#182230, #e8eef7); font: 16px/1.5 ui-sans-serif, system-ui, sans-serif; }
main { max-width: 26rem; margin: 10vh auto 0; padding: 0 1rem; overflow-wrap: anywhere; }
h1 { font-size: 1.5rem; }
.muted { color: light-dark(#738096, #9aa8bc); font-size: 0.9rem; }
.warn { color: light-dark(#8f5200, #fbbf24); }
label { display: flex; gap: 0.6rem; align-items: flex-start; margin: 1rem 0; }
input { width: 1.2rem; height: 1.2rem; margin: 0.15rem 0 0; flex: none; accent-color: light-dark(#2865e8, #60a5fa); }
button { width: 100%; min-height: 2.75rem; margin-top: 0.6rem; border: 1px solid light-dark(#bfc9d8, #526179); border-radius: 12px; background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
.primary { background: light-dark(#2865e8, #60a5fa); border-color: transparent; color: light-dark(#ffffff, #0f172a); }
</style>
</head>
<body><main><h1>${title}</h1>${body}</main></body>
</html>`,
    { status, headers }
  );
}
