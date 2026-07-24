/**
 * Token resolution and redaction (CONTRACT.md §2).
 *
 * Resolution order: explicit argument → `$CAVS_TOKEN` → (no config file in this
 * SDK). Tokens are opaque; only the prefix (`cavs_sk_`, `cavs_pat_`, …) is
 * meaningful. The token is NEVER printed in full — {@link redactToken} produces a
 * safe form such as `cavs_sk_…abcd`.
 */

import { AuthenticationError } from "./errors.js";

const KNOWN_PREFIX = /^(cavs_[a-z]+_)/;

/**
 * Resolve the auth token from an explicit value or the environment.
 *
 * @throws {AuthenticationError} when no token can be found.
 */
export function resolveToken(
  explicit?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const token = explicit ?? env.CAVS_TOKEN;
  if (!token || token.trim() === "") {
    throw new AuthenticationError(
      "No CAVS token provided. Pass { token } or set the CAVS_TOKEN environment variable.",
    );
  }
  return token.trim();
}

/**
 * Redact a token to a form safe for logs and error messages, e.g.
 * `cavs_sk_…abcd`. Returns `…` for empty input. The full token is never
 * exposed. Any short/unknown token is redacted to its last four characters.
 */
export function redactToken(token: string | undefined | null): string {
  if (!token) {
    return "…";
  }
  const last4 = token.length >= 4 ? token.slice(-4) : token;
  const prefixMatch = KNOWN_PREFIX.exec(token);
  if (prefixMatch) {
    return `${prefixMatch[1]}…${last4}`;
  }
  return `…${last4}`;
}
