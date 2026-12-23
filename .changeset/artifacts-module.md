---
'@rtorcato/cf-common': minor
---

feat(artifacts): add the `@rtorcato/cf-common/artifacts` module. `createArtifactsStore` releases repo handles, follows the cursors of `repos`, `refs` and `tree`, and maps binding failures to `CloudflareError` codes (`ARTIFACTS_*`). Its types need `@cloudflare/workers-types` 5.20261217.1 or later.
