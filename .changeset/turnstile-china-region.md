---
"@rtorcato/cf-common": minor
---

feat(turnstile): add a `region` option (`'global'` | `'china'`) to `verifyTurnstile` and `assertTurnstile`, so China-region widgets are verified at `challenges.cloudflare-cn.com`. Defaults to `'global'`; existing callers are unchanged.
