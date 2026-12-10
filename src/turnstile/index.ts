import { CloudflareError } from '../errors/index.js'

/**
 * Turnstile widget region. A widget's region is fixed when it is created:
 * `'china'` widgets (Turnstile Enterprise) are verified on Cloudflare's
 * in-China endpoint, everything else on the global one.
 */
export type TurnstileRegion = 'global' | 'china'

/**
 * Cloudflare's Turnstile server-side verification endpoints. A closed set on
 * purpose: callers pick a region, never a URL, so the secret can't be sent to
 * another host.
 */
const SITEVERIFY_URLS: Readonly<Record<TurnstileRegion, string>> = {
	global: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
	china: 'https://challenges.cloudflare-cn.com/turnstile/v0/siteverify',
}

/** Options for {@link verifyTurnstile} and {@link assertTurnstile}. */
export interface TurnstileOptions {
	/** The visitor's IP, for Cloudflare to compare with the one that solved the challenge. */
	remoteip?: string
	/**
	 * The widget's region. Defaults to `'global'`. Use `'china'` for a widget
	 * created with `"region": "china"`; Cloudflare only accepts those checks
	 * from a Mainland China source IP.
	 */
	region?: TurnstileRegion
}

/** The `siteverify` response. See Cloudflare's Turnstile docs for `error-codes`. */
export interface TurnstileResult {
	success: boolean
	/** ISO timestamp of the challenge, when `success`. */
	challenge_ts?: string
	hostname?: string
	action?: string
	cdata?: string
	'error-codes'?: string[]
}

/**
 * Verify a Turnstile token server-side. Returns the raw `siteverify` result —
 * inspect `.success`. Throws a {@link CloudflareError} only if the HTTP call
 * itself fails (not on a failed challenge, which is a normal `success: false`).
 *
 * @example
 * const result = await verifyTurnstile(token, env.TURNSTILE_SECRET, { remoteip })
 * if (!result.success) return error(403, 'Failed challenge')
 *
 * @example
 * // A China-region widget (Turnstile Enterprise)
 * await verifyTurnstile(token, env.TURNSTILE_SECRET, { region: 'china' })
 */
export async function verifyTurnstile(
	token: string,
	secret: string,
	options: TurnstileOptions = {}
): Promise<TurnstileResult> {
	const region = options.region ?? 'global'
	// Guard untyped callers: only a known region maps to a Cloudflare host.
	if (!Object.hasOwn(SITEVERIFY_URLS, region)) {
		throw new TypeError(`Unknown Turnstile region: ${String(region)}`)
	}
	const url = SITEVERIFY_URLS[region]
	const body = new FormData()
	body.append('secret', secret)
	body.append('response', token)
	if (options.remoteip) body.append('remoteip', options.remoteip)

	const res = await fetch(url, { method: 'POST', body })
	if (!res.ok) {
		throw new CloudflareError(`Turnstile siteverify returned ${res.status}`, {
			status: 502,
			code: 'TURNSTILE_HTTP_ERROR',
		})
	}
	return res.json<TurnstileResult>()
}

/**
 * Like {@link verifyTurnstile} but throws a `403` {@link CloudflareError} on a
 * failed challenge, so callers can rely on the token being valid past this point.
 * The `code` carries Turnstile's first `error-code` for branching.
 */
export async function assertTurnstile(
	token: string,
	secret: string,
	options: TurnstileOptions = {}
): Promise<TurnstileResult> {
	const result = await verifyTurnstile(token, secret, options)
	if (!result.success) {
		throw new CloudflareError('Turnstile challenge failed', {
			status: 403,
			code: result['error-codes']?.[0] ?? 'TURNSTILE_FAILED',
		})
	}
	return result
}
