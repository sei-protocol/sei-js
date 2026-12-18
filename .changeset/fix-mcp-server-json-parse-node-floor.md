---
'@sei-js/mcp-server': patch
---

Raise the Node.js 26 floor to 26.15.1, the release that fixes the `JSON.parse()` memory-corruption advisory CVE-2026-143945.

**This drops support for Node.js 26.12.1 through 26.15.0.** npm only warns about the engine mismatch, but Yarn 1, and npm with `engine-strict` set, refuse to install this release on them. Node.js 22 and 24 are not affected, so their floors stay at 22.23.4 and 24.22.1.

On Node.js 26.0.0 through 26.15.0, `JSON.parse()` can leave V8's memory corrupted when it rejects certain deeply nested, malformed documents. The call still throws a `SyntaxError`, so catching it does not help, and the Node.js security team reproduced remote code execution with a reported exploit. Node fixed it in [26.15.1](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability), released December 17, 2026.

The server parses JSON it does not control in several places: request bodies on the `streamable-http` and `http-sse` transports, which `express.json()` parses before routing, so the request needs no valid session; messages on stdio; contract ABIs passed as tool arguments; and responses from the configured RPC endpoints and from `https://docs.sei.io/mcp`.

`engines.node` moves from `^22.23.4 || ^24.22.1 || >=26.12.1` to `^22.23.4 || ^24.22.1 || >=26.15.1`, and the README's requirement matches.

No dependency or peer range changes.
