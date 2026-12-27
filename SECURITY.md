# Security Policy

## Supported versions

The CAVS SDKs are pre-1.0. Security fixes are applied to the latest release of
each SDK and to `main`.

| Version | Supported |
|---|---|
| latest release / `main` | ✅ |
| older | ❌ |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Report privately using GitHub's private vulnerability reporting:
<https://github.com/Bit-Lake-Lab/cavs-sdks/security/advisories/new>

Or email **admin@bitlakelab.com** with:

- a description of the issue and its impact,
- steps to reproduce (a minimal proof of concept if possible),
- affected SDK, version or commit, and your environment.

You can expect an acknowledgement within a few days. Once a fix is ready we will
coordinate a disclosure timeline with you and credit you in the release notes
unless you prefer to remain anonymous.

## Scope

These SDKs handle credentials (`cavs_ci_…` and `cavs_repo_…` machine tokens, `cavs_pat_…`
personal tokens) and stream artifacts to and from object storage over presigned
URLs. Of particular interest:

- **Credential handling** — tokens must never appear in `repr`/`toString`, logs,
  exceptions, or telemetry; presigned URLs and full request headers must never be
  logged.
- **Transport** — TLS validation, custom CA bundles (`CAVS_CA_BUNDLE`), bounded
  redirects, and enforced timeouts.
- **Integrity** — every downloaded object is verified (`sha256 == oid`) before it
  is written; a mismatch must fail, never silently accept.
- **Filesystem safety** — path-traversal protection when expanding directories or
  archive members, and cleanup of temporary files on failure.

Reports of ways to defeat any of the above are especially welcome. See
[`CONTRACT.md`](CONTRACT.md) §2 for the full security contract every SDK must
satisfy.
