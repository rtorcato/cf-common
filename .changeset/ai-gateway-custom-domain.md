---
'@rtorcato/cf-common': minor
---

feat(ai-gateway): support AI Gateway custom domains. `createAiGateway` and `gatewayUrl` now take `{ domain: 'ai.example.com', token? }` in place of `accountId` and `gatewayId`. The domain must be a bare hostname, since the token and provider keys are sent to it.
