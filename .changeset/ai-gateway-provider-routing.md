---
"@rtorcato/cf-common": minor
---

feat(ai-gateway): add typed multi-provider routing options. `allowedProviders`, `providerOrder` and `providerSort: 'price'` on `AiGatewayOptions` map to the `cf-aig-allowed-providers`, `cf-aig-provider-order` and `cf-aig-provider-sort` headers. Invalid provider ids (a comma, a space, CR/LF), duplicates and empty lists throw `AI_GATEWAY_INVALID`. Existing callers are unchanged.
