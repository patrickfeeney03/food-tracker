import { fail, redirect } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/require-user';
import { MCP_PATH } from '$lib/server/mcp/paths';
import type { Actions, PageServerLoad } from './$types';

/** The OAuth library only loads inside workerd, so connections are unavailable in `vite dev`. */
async function connectionStore() {
  return import.meta.env.DEV ? null : import('$lib/server/mcp/connections');
}

export const load: PageServerLoad = async ({ locals, url, platform }) => {
  const user = requireUser(locals);
  const store = await connectionStore();

  return {
    connectorUrl: url.origin + MCP_PATH,
    connections:
      store && platform ? await store.listConnections(platform.env, url.origin, user.id) : null,
    disconnected: url.searchParams.get('disconnected') === 'true'
  };
};

export const actions: Actions = {
  disconnect: async ({ locals, request, url, platform }) => {
    const user = requireUser(locals);
    const connectionId = (await request.formData()).get('connectionId');

    if (typeof connectionId !== 'string' || connectionId.length === 0) {
      return fail(400, { disconnectError: 'Choose an app to disconnect.' });
    }

    const store = await connectionStore();
    if (!store || !platform) {
      return fail(503, { disconnectError: 'AI connections are unavailable here.' });
    }

    await store.revokeConnection(platform.env, url.origin, user.id, connectionId);
    locals.log.info('mcp.disconnected', { connectionId });

    return redirect(303, '/settings/connections?disconnected=true');
  }
};
