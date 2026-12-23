---
title: artifacts
description: Use Cloudflare Artifacts repos with handles always released, list cursors followed and failures mapped to a CloudflareError.
---

`@rtorcato/cf-common/artifacts` wraps an
[Artifacts](https://developers.cloudflare.com/artifacts/) binding, Cloudflare's
versioned storage that speaks Git. It releases repo handles for you, follows
list cursors and turns binding failures into a `CloudflareError`.

This is for Worker code that calls the binding itself. To show a repo in a
browser (file tree, commit log, diffs), use Cloudflare's
[`@cloudflare/artifacts`](https://www.npmjs.com/package/@cloudflare/artifacts)
SDK.

```ts
import { createArtifactsStore } from '@rtorcato/cf-common/artifacts'
import { getBinding } from '@rtorcato/cf-common/env'

const artifacts = createArtifactsStore(getBinding<Artifacts>(env, 'ARTIFACTS'))
```

The types come from `@cloudflare/workers-types` 5.20261217.1 or later, or from
`wrangler types`.

## Bind it

```jsonc
{
  "artifacts": [{ "binding": "ARTIFACTS", "namespace": "default" }]
}
```

## Work with a repo

`withRepo` gets a handle, runs your function and always releases the handle. Don't
keep the handle or return it.

```ts
const readme = await artifacts.withRepo('docs', async (repo) => {
  const file = await repo.readFile({ ref: 'main', path: 'README.md' })
  return file?.text()
})
```

`create`, `import` and `delete` are on the store itself. The `token` in the
result of `create` and `import` is a secret: don't log it.

## List repos, refs and trees

Each of these yields every item and fetches the next page as you reach it. Break
out of the loop to stop early.

```ts
for await (const repo of artifacts.repos()) console.log(repo.name)

for await (const ref of artifacts.refs('docs', { prefix: 'refs/tags/' })) {
  console.log(ref.shortName, ref.hash)
}

for await (const entry of artifacts.tree('docs', { ref: 'main', recursive: true })) {
  console.log(entry.path, entry.type)
}
```

`tree` ends without an error when a listing is cut off at `maxDepth` or Artifacts
marks it `incomplete`. If that matters, call `repo.readTree()` inside `withRepo`
and check `truncated` and `incomplete`.

`refs` and `tree` need the deployed service. The local simulator has no
`listRefs` and only reads a tree by hash, so set `"remote": true` on the binding
to use them in `wrangler dev`.

## Errors

A binding failure becomes a `CloudflareError` with code
`ARTIFACTS_<ArtifactsError code>`, or `ARTIFACTS_FAILED` if it has none. The
message never carries the binding's text, and the original error is on `cause`.
An `ArtifactsError` thrown inside `withRepo` is mapped the same way; your own
errors pass through.

| `ArtifactsError` code | Status |
| --- | --- |
| `INVALID_INPUT`, `INVALID_REPO_NAME`, `INVALID_TTL`, `INVALID_URL` | 400 |
| `NOT_FOUND` | 404 |
| `ALREADY_EXISTS`, `CREATE_IN_PROGRESS`, `IMPORT_IN_PROGRESS`, `FORK_IN_PROGRESS` | 409 |
| `MEMORY_LIMIT` | 413 |
| `REMOTE_AUTH_REQUIRED` | 422 |
| `OPS_LIMIT_EXCEEDED`, `RATE_LIMITED` | 429 |
| Anything else | 502, not exposed |

`tree` also throws a `404` `ARTIFACTS_NOT_FOUND` for a ref or directory that
doesn't exist. See [errors](./errors.md) for how to catch these.

See the [`artifacts` API reference](/docs/api/artifacts) for the full signatures.
