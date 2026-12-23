<!-- brand-kit:banner:start -->
<picture>
  <source media="(max-width: 640px)" srcset="./brand/banner-mobile.png">
  <img src="./brand/banner.png" alt="cf-common banner" width="1600">
</picture>
<!-- brand-kit:banner:end -->

# cf-common

[![CI](https://github.com/rtorcato/cf-common/actions/workflows/ci.yml/badge.svg)](https://github.com/rtorcato/cf-common/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@rtorcato/cf-common.svg)](https://www.npmjs.com/package/@rtorcato/cf-common)
[![npm downloads](https://img.shields.io/npm/dm/@rtorcato/cf-common.svg)](https://www.npmjs.com/package/@rtorcato/cf-common)
[![Bundle size](https://img.shields.io/bundlephobia/minzip/@rtorcato/cf-common)](https://bundlephobia.com/package/@rtorcato/cf-common)
[![docs](https://img.shields.io/badge/docs-docs.torcato.dev-f38020)](https://docs.torcato.dev/cf-common/)
[![license](https://img.shields.io/npm/l/@rtorcato/cf-common.svg)](./LICENSE)

[<img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy me a coffee" height="40">](https://buymeacoffee.com/rtorcato)

Typed TypeScript wrappers and helpers for working with Cloudflare bindings and
APIs — in the spirit of [`js-common`](https://docs.torcato.dev/js-common/) and
[`browser-common`](https://docs.torcato.dev/browser-common/).

Each module is a **thin, well-typed convenience layer** over a Cloudflare
service — not a framework. Tree-shakeable subpath exports, one runtime dependency
([`@rtorcato/js-common`](https://docs.torcato.dev/js-common/)), built for the Workers
(workerd) runtime. [`@cloudflare/puppeteer`](https://www.npmjs.com/package/@cloudflare/puppeteer)
is an optional peer dependency, needed only for `browser`.

## Install

```sh
pnpm add @rtorcato/cf-common
```

**Requirements:** Node >= 24 and a Cloudflare Workers project (Wrangler).
The types are tested against TypeScript 7, the version CI builds with. Every
public API ships with strict types and JSDoc. On older Node, npm quietly installs the last 1.x release instead of the
current major, with no warning.

## Quick start

```ts
import { getBinding } from '@rtorcato/cf-common/env'
import { CloudflareError } from '@rtorcato/cf-common/errors'
import { defineFetch } from '@rtorcato/cf-common/http'
import { createKvStore } from '@rtorcato/cf-common/kv'

interface User {
  id: number
  name: string
}

// defineFetch maps anything thrown to a JSON `{ error, code }` response with
// the right status. A 5xx never leaks its message.
export default defineFetch(async (_req, env: Record<string, unknown>) => {
  // Throws a non-exposed 500 if the binding is missing — a deploy
  // misconfiguration, not a client error.
  const users = createKvStore<User>(getBinding(env, 'USERS'))

  const user = await users.get('u:42') // User | null, JSON-parsed
  if (!user) throw new CloudflareError('Not found', { status: 404 })

  return Response.json(user)
})
```

## Modules

Each module is a separate subpath import, so you ship only what you use.

| Subpath | Description | Status |
| --- | --- | --- |
| [`@rtorcato/cf-common/errors`](https://docs.torcato.dev/cf-common/docs/api/errors) | `CloudflareError` (HTTP `status` + `expose` + `code`), `isCloudflareError`, `toCloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/env`](https://docs.torcato.dev/cf-common/docs/api/env) | `getBinding`, `requireEnv`, `getEnv` — typed access to Worker bindings and vars | ✅ Shipped |
| [`@rtorcato/cf-common/http`](https://docs.torcato.dev/cf-common/docs/api/http) | `defineFetch` + `errorResponse` + `error` + `corsHeaders` + `withCors` + `preflight` — a `fetch` wrapper that maps a thrown `CloudflareError` to a JSON error response, plus CORS helpers | ✅ Shipped |
| [`@rtorcato/cf-common/request`](https://docs.torcato.dev/cf-common/docs/api/request) | `cf` + `parseJson` + `bearerToken` + `clientIp` + `tlsKeyExchange` — the request's `cf` properties, a schema-validated JSON body, the bearer token, the client IP and whether the TLS key exchange was post-quantum | ✅ Shipped |
| [`@rtorcato/cf-common/kv`](https://docs.torcato.dev/cf-common/docs/api/kv) | `createKvStore` — typed JSON get/put/delete/list with TTL + metadata | ✅ Shipped |
| [`@rtorcato/cf-common/ratelimit`](https://docs.torcato.dev/cf-common/docs/api/ratelimit) | `rateLimit` — typed Rate Limiting binding wrapper with IP / identifier keys | ✅ Shipped |
| [`@rtorcato/cf-common/access`](https://docs.torcato.dev/cf-common/docs/api/access) | `verifyAccessJwt` + `accessJwt` — verify the Cloudflare Access JWT assertion against the team JWKS | ✅ Shipped |
| [`@rtorcato/cf-common/turnstile`](https://docs.torcato.dev/cf-common/docs/api/turnstile) | `verifyTurnstile` + `assertTurnstile` — verify a Turnstile token server-side; `assertTurnstile` throws a 403 `CloudflareError` on failure | ✅ Shipped |
| [`@rtorcato/cf-common/cron`](https://docs.torcato.dev/cf-common/docs/api/cron) | `defineScheduled` — map each cron trigger to a job; an unmatched trigger throws `CRON_NO_MATCH` | ✅ Shipped |
| [`@rtorcato/cf-common/ai`](https://docs.torcato.dev/cf-common/docs/api/ai) | `runAi` — typed Workers AI `run()`, input and output types picked by model name | ✅ Shipped |
| [`@rtorcato/cf-common/ai-gateway`](https://docs.torcato.dev/cf-common/docs/api/ai-gateway) | `createAiGateway` + `gatewayUrl` + `gatewayHeaders` — route provider calls through AI Gateway with typed `cf-aig-*` cache, metadata and retry options | ✅ Shipped |
| [`@rtorcato/cf-common/browser`](https://docs.torcato.dev/cf-common/docs/api/browser) | `withBrowser` + `screenshot` + `pdf` — Browser Rendering with the browser always closed, and one-call screenshots and PDFs of a URL or HTML (peer dependency `@cloudflare/puppeteer`) | ✅ Shipped |
| [`@rtorcato/cf-common/vectorize`](https://docs.torcato.dev/cf-common/docs/api/vectorize) | `createVectorStore` — typed metadata, upserts chunked at 1000, and failures mapped to `CloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/hyperdrive`](https://docs.torcato.dev/cf-common/docs/api/hyperdrive) | `withHyperdrive` — per-request client over a Hyperdrive binding, always closed; driver-agnostic | ✅ Shipped |
| [`@rtorcato/cf-common/r2`](https://docs.torcato.dev/cf-common/docs/api/r2) | `createR2Store` + `multipartUpload` — object helpers and a multipart driver | ✅ Shipped |
| [`@rtorcato/cf-common/r2-presign`](https://docs.torcato.dev/cf-common/docs/api/r2-presign) | `presignR2Url` — presigned `GET`/`PUT` URLs over R2's S3 API (SigV4, Web Crypto) | ✅ Shipped |
| [`@rtorcato/cf-common/cache`](https://docs.torcato.dev/cf-common/docs/api/cache) | `createCache` + `buildCacheKey` — Cache API `match`/`put`/`delete` with key-builder and TTL | ✅ Shipped |
| [`@rtorcato/cf-common/assets`](https://docs.torcato.dev/cf-common/docs/api/assets) | `serveAssets` + `fetchAsset` — serve from the Static Assets binding with a per-route SPA or 404-page fallback, or fetch an asset at another path | ✅ Shipped |
| [`@rtorcato/cf-common/queues`](https://docs.torcato.dev/cf-common/docs/api/queues) | `createProducer` + `defineQueue` — typed Queue producer with 100-message chunking, and a consumer that acks or retries each message | ✅ Shipped |
| [`@rtorcato/cf-common/do`](https://docs.torcato.dev/cf-common/docs/api/do) | `BaseDurableObject` + `typedStorage` — Durable Object base class with key-checked `get`/`put`/`delete` | ✅ Shipped |
| [`@rtorcato/cf-common/api`](https://docs.torcato.dev/cf-common/docs/api/api) | `createCloudflareApi` — token-authenticated REST client for zones, DNS records and cache purge, plus raw `request`/`requestPage` | ✅ Shipped |
| [`@rtorcato/cf-common/rpc`](https://docs.torcato.dev/cf-common/docs/api/rpc) | `getService` + `callService` — typed Service Binding / `WorkerEntrypoint` accessor, and RPC failures mapped to a `CloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/ws`](https://docs.torcato.dev/cf-common/docs/api/ws) | `acceptWebSocket` + `broadcast` + `parseMessage` — Hibernatable WebSockets on a Durable Object: upgrade, typed attachments, validated JSON messages | ✅ Shipped |
| [`@rtorcato/cf-common/workflows`](https://docs.torcato.dev/cf-common/docs/api/workflows) | `createWorkflow` — typed client over a Workflow binding: `create` with typed params, `get`, and `status` with a typed `output` | ✅ Shipped |
| [`@rtorcato/cf-common/secrets`](https://docs.torcato.dev/cf-common/docs/api/secrets) | `getSecret` — read a Secrets Store secret by binding name, failures mapped to a `CloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/email`](https://docs.torcato.dev/cf-common/docs/api/email) | `sendEmail` — send over a `send_email` binding from fields or raw MIME, failures mapped to a `CloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/analytics`](https://docs.torcato.dev/cf-common/docs/api/analytics) | `writeDataPoint` + `createDataset` — Analytics Engine writes with named columns instead of `blob1`/`double1` positions | ✅ Shipped |
| [`@rtorcato/cf-common/pipelines`](https://docs.torcato.dev/cf-common/docs/api/pipelines) | `createPipelineProducer` — typed `send` and chunked `sendBatch` over a Pipeline binding, with failures mapped to `CloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/artifacts`](https://docs.torcato.dev/cf-common/docs/api/artifacts) | `createArtifactsStore` — Artifacts repo handles always released, repo, ref and tree cursors followed, and failures mapped to `CloudflareError` | ✅ Shipped |
| [`@rtorcato/cf-common/images`](https://docs.torcato.dev/cf-common/docs/api/images) | `createImagesApi` + `imageUrl` + `transformUrl` + `signImageUrl` — Cloudflare Images uploads (direct creator URLs too), typed variant and transform URLs, and signed delivery URLs | ✅ Shipped |
| [`@rtorcato/cf-common/d1`](https://docs.torcato.dev/cf-common/docs/api/d1) | `query`/`queryFirst`/`execute`/`batch` + idempotent `runMigrations` | ✅ Shipped |

Missing a Cloudflare service? [Open an issue](https://github.com/rtorcato/cf-common/issues).

## Use with AI

A skill ships with the package so AI coding tools use cf-common the way it's
meant to be used: subpath imports, the `CloudflareError` / `defineFetch` error
contract, and each module's API.

**Any agent with the [`skills`](https://www.npmjs.com/package/skills) CLI**: install it
straight from GitHub, no clone, no package install:

```sh
npx skills add https://github.com/rtorcato/cf-common --skill cf-common
```

**[Claude Code](https://claude.com/claude-code)**: register the marketplace once, then
install the plugin:

```sh
/plugin marketplace add rtorcato/cf-common
/plugin install cf-common@cf-common
```

**Other tools (Cursor, Copilot, Codex)**: the package ships an [`AGENTS.md`](AGENTS.md)
with the same rules. Agents that read `AGENTS.md` pick it up from `node_modules`, or
copy the rules into your project's agent config.

## Documentation

Full docs and the per-module API reference live at
**[docs.torcato.dev/cf-common](https://docs.torcato.dev/cf-common/)**.

## Development

```sh
pnpm install
pnpm verify        # typecheck + biome + tests
pnpm build         # tsup → dist/ (ESM, per-module subpaths)
pnpm test:watch    # vitest in watch mode
```

Commits follow [Conventional Commits](https://conventionalcommits.org/).
Releases use [Changesets](https://github.com/changesets/changesets): add one with
`pnpm changeset` for any user-facing change. Merging to `main` opens a "Version
Packages" PR, and merging that PR publishes after one approval in the `release`
environment.

## License

[MIT](./LICENSE) © Richard Torcato
