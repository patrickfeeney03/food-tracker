import { OAuthResourceServer, insufficientScope } from '@cloudflare/workers-oauth-provider';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { eq } from 'drizzle-orm';
import { createDatabase } from '$lib/server/db/connection';
import { users } from '$lib/server/db/schema';
import type { RequestLogger } from '$lib/server/logging';
import { READ_SCOPE, WRITE_SCOPE, authorizationServer, type McpProps } from './oauth';
import { MCP_PATH } from './paths';
import { createMcpServer } from './tools';

/** Serves discovery, the token endpoint and `/mcp` itself. */
export async function handleMcpProtocol(
  request: Request,
  env: Cloudflare.Env,
  ctx: App.Platform['ctx'],
  log: RequestLogger
): Promise<Response> {
  const { origin, pathname } = new URL(request.url);
  const auth = authorizationServer(origin);

  if (pathname !== MCP_PATH && !pathname.startsWith('/.well-known/oauth-protected-resource')) {
    return auth.fetch(request, env, ctx);
  }

  const resource = new OAuthResourceServer<Cloudflare.Env, McpProps>({
    resourceMetadata: { resource: origin + MCP_PATH, authorization_servers: [origin] },
    requiredScopes: [READ_SCOPE],
    validateToken: (env) => (resource, token) => auth.validateToken<McpProps>(resource, token, env),
    handler: {
      async fetch(request, env, ctx) {
        if (!ctx.auth.scope.includes(READ_SCOPE)) return insufficientScope(ctx.auth, [READ_SCOPE]);
        // Stateless: there is no session to stream to or to delete.
        if (request.method !== 'POST') {
          return new Response(null, { status: 405, headers: { allow: 'POST' } });
        }

        const { userId } = ctx.props;
        const { db } = createDatabase(env.DB);
        // A grant outlives the account it was made for.
        const user = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get();
        if (!user) return new Response('This account no longer exists', { status: 403 });

        const server = createMcpServer(db, userId, {
          canEdit: ctx.auth.scope.includes(WRITE_SCOPE),
          log
        });
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true
        });
        await server.connect(transport);
        return transport.handleRequest(request);
      }
    }
  });
  return resource.fetch(request, env, ctx);
}
