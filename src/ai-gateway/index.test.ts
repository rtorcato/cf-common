import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAiGateway, gatewayHeaders, gatewayUrl } from './index'

const TOKEN = 'gw-token-123'
const BASE = 'https://gateway.ai.cloudflare.com/v1/acct/prod'

function stubFetch(respond: () => Response | Promise<Response>) {
	const calls: { url: string; init: RequestInit }[] = []
	vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
		calls.push({ url, init: init ?? {} })
		return respond()
	})
	return calls
}

const first = (calls: { url: string; init: RequestInit }[]) => {
	expect(calls).toHaveLength(1)
	return calls[0] as { url: string; init: RequestInit }
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
	try {
		await promise
	} catch (err) {
		return err
	}
	expect.unreachable()
}

afterEach(() => vi.unstubAllGlobals())

describe('ai-gateway module', () => {
	it('gatewayUrl builds the base and provider URLs, encoding each segment', () => {
		expect(gatewayUrl({ accountId: 'acct', gatewayId: 'prod' })).toBe(BASE)
		expect(gatewayUrl({ accountId: 'acct', gatewayId: 'prod' }, 'openai')).toBe(`${BASE}/openai`)
		expect(gatewayUrl({ accountId: 'acct', gatewayId: 'a/b' })).toBe(
			'https://gateway.ai.cloudflare.com/v1/acct/a%2Fb'
		)
	})

	it.each([
		['', 'prod', undefined],
		['acct', '..', undefined],
		['acct', 'prod', '.'],
		['acct', 'prod', '%2E%2e'],
	])('gatewayUrl rejects account %j, gateway %j, provider %j', (accountId, gatewayId, provider) => {
		expect(() => gatewayUrl({ accountId, gatewayId }, provider)).toThrow(
			expect.objectContaining({ status: 500, expose: false, code: 'AI_GATEWAY_INVALID' })
		)
	})

	it('gatewayHeaders maps every option to its cf-aig header and skips unset ones', () => {
		expect(gatewayHeaders()).toEqual({})
		expect(
			gatewayHeaders(
				{
					cacheKey: 'k',
					cacheTtl: 300,
					skipCache: false,
					collectLog: true,
					eventId: 'e1',
					requestTimeoutMs: 5000,
					retries: { maxAttempts: 3, retryDelayMs: 100, backoff: 'exponential' },
					metadata: { user: 'u_1', n: 10n },
				},
				TOKEN
			)
		).toEqual({
			'cf-aig-authorization': `Bearer ${TOKEN}`,
			'cf-aig-cache-key': 'k',
			'cf-aig-cache-ttl': '300',
			'cf-aig-skip-cache': 'false',
			'cf-aig-collect-log': 'true',
			'cf-aig-event-id': 'e1',
			'cf-aig-request-timeout': '5000',
			'cf-aig-max-attempts': '3',
			'cf-aig-retry-delay': '100',
			'cf-aig-backoff': 'exponential',
			'cf-aig-metadata': '{"user":"u_1","n":"10"}',
		})
	})

	it('gatewayHeaders maps the routing options to comma-separated cf-aig headers', () => {
		expect(
			gatewayHeaders({
				allowedProviders: ['groq', 'fireworks'],
				providerOrder: ['google-vertex-ai'],
				providerSort: 'price',
			})
		).toEqual({
			'cf-aig-allowed-providers': 'groq,fireworks',
			'cf-aig-provider-order': 'google-vertex-ai',
			'cf-aig-provider-sort': 'price',
		})
	})

	it.each([
		[{ allowedProviders: [] }],
		[{ allowedProviders: ['groq,openai'] }],
		[{ allowedProviders: ['groq\r\nx-evil: 1'] }],
		[{ allowedProviders: ['groq\n'] }],
		[{ providerOrder: ['groq', ' workers-ai'] }],
		[{ providerOrder: ['groq', 'groq'] }],
		[{ providerOrder: [''] }],
		[{ providerOrder: 'groq,openai' as unknown as string[] }],
		[{ providerOrder: [1] as unknown as string[] }],
		[{ providerSort: 'latency' as 'price' }],
	])('gatewayHeaders rejects unsafe routing options %j', (options) => {
		expect(() => gatewayHeaders(options)).toThrow(
			expect.objectContaining({ status: 500, expose: false, code: 'AI_GATEWAY_INVALID' })
		)
	})

	it('fetch rejects bad routing options before sending', async () => {
		const calls = stubFetch(() => new Response('ok'))
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod' })
		const err = await caught(gw.fetch('openai', '/x', {}, { providerOrder: ['a\r\nb'] }))
		expect(err).toMatchObject({ code: 'AI_GATEWAY_INVALID' })
		expect(calls).toHaveLength(0)
	})

	it('fetch sends to the provider path with init and gateway headers merged', async () => {
		const calls = stubFetch(() => new Response('ok'))
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod', token: TOKEN })
		const res = await gw.fetch(
			'anthropic',
			'/v1/messages',
			{ method: 'POST', headers: { 'x-api-key': 'sk', 'cf-aig-cache-ttl': '1' } },
			{ cacheTtl: 60 }
		)

		expect(await res.text()).toBe('ok')
		const call = first(calls)
		expect(call.url).toBe(`${BASE}/anthropic/v1/messages`)
		expect(call.init.method).toBe('POST')
		const headers = call.init.headers as Headers
		expect(headers.get('x-api-key')).toBe('sk')
		expect(headers.get('cf-aig-cache-ttl')).toBe('60')
		expect(headers.get('cf-aig-authorization')).toBe(`Bearer ${TOKEN}`)
	})

	it('json posts JSON and returns the parsed body', async () => {
		const calls = stubFetch(() => Response.json({ id: 'c1' }))
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod' })
		const out = await gw.json<{ id: string }>('openai', '/chat/completions', { model: 'm' })

		expect(out).toEqual({ id: 'c1' })
		const call = first(calls)
		expect(call.init.method).toBe('POST')
		expect(call.init.body).toBe('{"model":"m"}')
		expect((call.init.headers as Headers).get('content-type')).toBe('application/json')
		expect((call.init.headers as Headers).has('cf-aig-authorization')).toBe(false)
	})

	it('rejects a path that resolves outside the provider before sending', async () => {
		const calls = stubFetch(() => new Response('ok'))
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod' })
		for (const path of [
			'/../../other/prod/openai',
			'/%2e%2E/%2e%2e/other/prod/openai',
			'/..\\..\\other/prod/openai',
			'/.\t./.\t./other/prod/openai',
			'evil',
		]) {
			expect(await caught(gw.fetch('openai', path))).toMatchObject({ code: 'AI_GATEWAY_INVALID' })
		}
		expect(calls).toHaveLength(0)
	})

	it('maps a non-2xx response to AI_GATEWAY_FAILED with status and body on cause', async () => {
		stubFetch(() => new Response('rate limited', { status: 429 }))
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod', token: TOKEN })
		const err = (await caught(gw.json('openai', '/chat/completions', {}))) as Error & {
			cause: unknown
		}

		expect(err).toMatchObject({ status: 502, expose: false, code: 'AI_GATEWAY_FAILED' })
		expect(err.cause).toEqual({ status: 429, body: 'rate limited' })
		expect(err.message).not.toContain(TOKEN)
	})

	it('never follows a redirect, even when init asks to, and fails on a 3xx', async () => {
		const calls = stubFetch(
			() => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } })
		)
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod', token: TOKEN })
		const err = await caught(gw.fetch('openai', '/x', { redirect: 'follow' }))

		expect(first(calls).init.redirect).toBe('manual')
		expect(err).toMatchObject({ code: 'AI_GATEWAY_FAILED', cause: { status: 302 } })
	})

	it('maps a network error and a non-JSON body to AI_GATEWAY_FAILED', async () => {
		const gw = createAiGateway({ accountId: 'acct', gatewayId: 'prod' })
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('connect failed')
		})
		expect(await caught(gw.fetch('openai', '/x'))).toMatchObject({ code: 'AI_GATEWAY_FAILED' })

		stubFetch(() => new Response('<html>'))
		expect(await caught(gw.json('openai', '/x', {}))).toMatchObject({ code: 'AI_GATEWAY_FAILED' })
	})

	it('gatewayUrl builds URLs on a custom domain without the ids', () => {
		expect(gatewayUrl({ domain: 'ai.example.com' })).toBe('https://ai.example.com')
		expect(gatewayUrl({ domain: 'AI.Example.com' }, 'openai')).toBe('https://ai.example.com/openai')
		expect(gatewayUrl({ domain: 'ai.xn--p1ai' })).toBe('https://ai.xn--p1ai')
	})

	it.each([
		'',
		'localhost',
		'https://ai.example.com',
		'http://ai.example.com',
		'//ai.example.com',
		'ai.example.com/',
		'ai.example.com/path',
		'ai.example.com\\path',
		'ai.example.com:8443',
		'user@ai.example.com',
		'user:pass@ai.example.com',
		'ai.example.com?x=1',
		'ai.example.com#x',
		'ai.example.com.',
		'ai..example.com',
		'-ai.example.com',
		'ai-.example.com',
		'ai.example.com\n',
		' ai.example.com',
		'ai%2eexample.com',
		'ai.exam\tple.com',
		'ai。example.com',
		'ai.exämple.com',
		'127.0.0.1',
		'127.1',
		'0x7f.0.0.0x1',
		'[::1]',
		`${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.com`,
		`${'a'.repeat(64)}.com`,
		42 as unknown as string,
	])('rejects the custom domain %j before sending', async (domain) => {
		const calls = stubFetch(() => new Response('ok'))
		const invalidDomain = { status: 500, expose: false, code: 'AI_GATEWAY_INVALID' }
		expect(() => gatewayUrl({ domain })).toThrow(expect.objectContaining(invalidDomain))
		const gw = createAiGateway({ domain, token: TOKEN })
		expect(await caught(gw.fetch('openai', '/x'))).toMatchObject(invalidDomain)
		expect(calls).toHaveLength(0)
	})

	it('rejects a domain given together with an id', () => {
		for (const extra of [{ accountId: 'acct' }, { gatewayId: 'prod' }]) {
			const config = { domain: 'ai.example.com', ...extra } as unknown as { domain: string }
			expect(() => gatewayUrl(config)).toThrow(
				expect.objectContaining({ code: 'AI_GATEWAY_INVALID' })
			)
		}
	})

	it('fetch on a custom domain reaches provider and REST routes with the token', async () => {
		const calls = stubFetch(() => new Response('ok'))
		const gw = createAiGateway({ domain: 'ai.example.com', token: TOKEN })
		await gw.fetch('openai', '/v1/chat/completions')
		await gw.fetch('v1', '/messages')
		await gw.fetch('run', '')

		expect(calls.map((c) => c.url)).toEqual([
			'https://ai.example.com/openai/v1/chat/completions',
			'https://ai.example.com/v1/messages',
			'https://ai.example.com/run',
		])
		for (const { init } of calls) {
			expect((init.headers as Headers).get('cf-aig-authorization')).toBe(`Bearer ${TOKEN}`)
			expect(init.redirect).toBe('manual')
		}
	})

	it('keeps the path and redirect guards on a custom domain', async () => {
		const calls = stubFetch(
			() => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } })
		)
		const gw = createAiGateway({ domain: 'ai.example.com', token: TOKEN })
		for (const path of [
			'/../compat',
			'/%2e%2e/compat',
			'/..\\compat',
			'.evil.example/x',
			'@evil',
		]) {
			expect(await caught(gw.fetch('openai', path))).toMatchObject({ code: 'AI_GATEWAY_INVALID' })
		}
		expect(calls).toHaveLength(0)

		const err = await caught(gw.fetch('openai', '/x', { redirect: 'follow' }))
		expect(first(calls).init.redirect).toBe('manual')
		expect(err).toMatchObject({ code: 'AI_GATEWAY_FAILED', cause: { status: 302 } })
	})
})
