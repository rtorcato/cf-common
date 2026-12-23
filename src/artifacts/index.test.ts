import { describe, expect, it, vi } from 'vitest'
import { createArtifactsStore } from './index'

const binding = (overrides: Record<string, unknown>) =>
	createArtifactsStore(overrides as unknown as Artifacts)

function fakeRepo(methods: Record<string, unknown> = {}) {
	const dispose = vi.fn()
	const repo = { ...methods, [Symbol.dispose]: dispose }
	return { repo: repo as unknown as ArtifactsRepo, dispose }
}

const artifactsError = (code: string, extra: object = { numericCode: 1 }) =>
	Object.assign(new Error('binding detail https://user:secret@host'), { code, ...extra })

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
	const out: T[] = []
	for await (const item of items) out.push(item)
	return out
}

describe('artifacts module', () => {
	it.each([
		['NOT_FOUND', 404, true],
		['ALREADY_EXISTS', 409, true],
		['INVALID_URL', 400, true],
		['REMOTE_AUTH_REQUIRED', 422, true],
		['RATE_LIMITED', 429, true],
		['STORAGE_LIMIT_EXCEEDED', 502, false],
		['INTERNAL_ERROR', 502, false],
	])('maps %s to %i', async (code, status, expose) => {
		const cause = artifactsError(code)
		const store = binding({ create: () => Promise.reject(cause) })
		await expect(store.create('a')).rejects.toMatchObject({
			status,
			expose,
			code: `ARTIFACTS_${code}`,
			message: 'Artifacts create failed',
			cause,
		})
	})

	it.each([new Error('boom'), artifactsError('SOMETHING_NEW'), artifactsError('toString'), null])(
		'maps the unknown failure %s to ARTIFACTS_FAILED',
		async (cause) => {
			const store = binding({ delete: () => Promise.reject(cause) })
			await expect(store.delete('a')).rejects.toMatchObject({
				status: 502,
				expose: false,
				code: 'ARTIFACTS_FAILED',
			})
		}
	)

	it('passes create, import and delete arguments and results through', async () => {
		const create = vi.fn(async () => ({ name: 'a' }))
		const importRepo = vi.fn(async () => ({ name: 'b' }))
		const del = vi.fn(async () => false)
		const store = binding({ create, import: importRepo, delete: del })
		const params = { source: { url: 'https://example.com/r.git' }, target: { name: 'b' } }

		expect(await store.create('a', { readOnly: true })).toEqual({ name: 'a' })
		expect(await store.import(params)).toEqual({ name: 'b' })
		expect(await store.delete('a')).toBe(false)
		expect(create).toHaveBeenCalledWith('a', { readOnly: true })
		expect(importRepo).toHaveBeenCalledWith(params)
		expect(del).toHaveBeenCalledWith('a')
	})

	it('withRepo releases the handle after success and after a failure', async () => {
		const ok = fakeRepo()
		expect(await binding({ get: async () => ok.repo }).withRepo('a', () => 7)).toBe(7)
		expect(ok.dispose).toHaveBeenCalledTimes(1)

		for (const extra of [{ numericCode: 10200 }, { name: 'ArtifactsError' }]) {
			const bad = fakeRepo()
			const store = binding({ get: async () => bad.repo })
			await expect(
				store.withRepo('a', () => Promise.reject(artifactsError('NOT_FOUND', extra)))
			).rejects.toMatchObject({ code: 'ARTIFACTS_NOT_FOUND', status: 404 })
			expect(bad.dispose).toHaveBeenCalledTimes(1)
		}
	})

	it("withRepo passes the caller's own error through, known code or not", async () => {
		const { repo, dispose } = fakeRepo()
		const store = binding({ get: async () => repo })
		for (const own of [new Error('mine'), artifactsError('NOT_FOUND', {})]) {
			await expect(store.withRepo('a', () => Promise.reject(own))).rejects.toBe(own)
		}
		expect(dispose).toHaveBeenCalledTimes(2)
	})

	it('repos follows the cursor, past an empty page too', async () => {
		const list = vi
			.fn()
			.mockResolvedValueOnce({ repos: [{ name: 'a' }], cursor: 'c1' })
			.mockResolvedValueOnce({ repos: [], cursor: 'c2' })
			.mockResolvedValueOnce({ repos: [{ name: 'b' }] })
		const out = await collect(binding({ list }).repos({ limit: 1 }))

		expect(out.map((r) => r.name)).toEqual(['a', 'b'])
		expect(list.mock.calls.map(([o]) => o)).toEqual([
			{ limit: 1, cursor: undefined },
			{ limit: 1, cursor: 'c1' },
			{ limit: 1, cursor: 'c2' },
		])
	})

	it('refs follows the cursor with the same prefix and releases the handle', async () => {
		const listRefs = vi
			.fn()
			.mockResolvedValueOnce({ refs: [{ shortName: 'v1' }], cursor: 'c1' })
			.mockResolvedValueOnce({ refs: [{ shortName: 'v2' }] })
		const { repo, dispose } = fakeRepo({ listRefs })
		const out = await collect(
			binding({ get: async () => repo }).refs('a', { prefix: 'refs/tags/' })
		)

		expect(out.map((r) => r.shortName)).toEqual(['v1', 'v2'])
		expect(listRefs.mock.calls[1]).toEqual([{ prefix: 'refs/tags/', cursor: 'c1' }])
		expect(dispose).toHaveBeenCalledTimes(1)
	})

	it('releases the handle when the loop breaks early or a page fails', async () => {
		const first = fakeRepo({ listRefs: async () => ({ refs: [1, 2], cursor: 'c1' }) })
		for await (const _ of binding({ get: async () => first.repo }).refs('a')) break
		expect(first.dispose).toHaveBeenCalledTimes(1)

		const second = fakeRepo({
			listRefs: () => Promise.reject(artifactsError('OPS_LIMIT_EXCEEDED')),
		})
		await expect(
			collect(binding({ get: async () => second.repo }).refs('a'))
		).rejects.toMatchObject({ code: 'ARTIFACTS_OPS_LIMIT_EXCEEDED' })
		expect(second.dispose).toHaveBeenCalledTimes(1)
	})

	it('tree repeats the lookup with each cursor', async () => {
		const readTree = vi
			.fn()
			.mockResolvedValueOnce({ entries: [{ path: 'a' }], cursor: 'c1' })
			.mockResolvedValueOnce({ entries: [{ path: 'b' }] })
		const { repo, dispose } = fakeRepo({ readTree })
		const options = { ref: 'main', path: 'src', recursive: true }
		const out = await collect(binding({ get: async () => repo }).tree('a', options))

		expect(out.map((e) => e.path)).toEqual(['a', 'b'])
		expect(readTree.mock.calls).toEqual([
			[{ ...options, cursor: undefined }],
			[{ ...options, cursor: 'c1' }],
		])
		expect(dispose).toHaveBeenCalledTimes(1)
	})

	it('tree throws an exposed 404 for a missing directory', async () => {
		const { repo, dispose } = fakeRepo({ readTree: async () => null })
		await expect(
			collect(binding({ get: async () => repo }).tree('a', { path: 'nope' }))
		).rejects.toMatchObject({ status: 404, expose: true, code: 'ARTIFACTS_NOT_FOUND' })
		expect(dispose).toHaveBeenCalledTimes(1)
	})
})
