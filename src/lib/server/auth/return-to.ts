import { AUTHORIZE_PATH } from '$lib/server/mcp/paths';

/** Where to go after signing in. Only the MCP consent page needs to survive the Google round trip. */
export const RETURN_TO_COOKIE_NAME = 'return_to';

/** Browsers drop cookies over about 4 KB, name and attributes included. */
const MAX_ENCODED_LENGTH = 3800;

/** The value if it is a consent page on this origin that fits in a cookie, so never an open redirect. */
export function parseReturnTo(value: string | undefined, requestUrl: URL): string | null {
  if (
    value === undefined ||
    !value.startsWith(`${AUTHORIZE_PATH}?`) ||
    encodeURIComponent(value).length > MAX_ENCODED_LENGTH
  ) {
    return null;
  }

  const target = new URL(value, requestUrl.origin);
  return target.origin === requestUrl.origin && target.pathname === AUTHORIZE_PATH ? value : null;
}
