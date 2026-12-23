import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { createArtifactsStore } from './index'

// The local simulator has no `listRefs` and no path `readTree`, so `refs` and
// `tree` are covered with mocks in index.test.ts.
describe('artifacts on the local simulator', () => {
	const store = createArtifactsStore(env.TEST_ARTIFACTS)

	it('creates, reads, lists and deletes a repo', async () => {
		await store.create('one')
		await store.create('two')

		const info = await store.withRepo('one', (repo) => repo.info())
		expect(info.name).toBe('one')

		const names: string[] = []
		for await (const repo of store.repos({ limit: 1 })) names.push(repo.name)
		expect(names.sort()).toEqual(['one', 'two'])

		expect(await store.delete('one')).toBe(true)
		expect(await store.delete('two')).toBe(true)
		expect(await store.delete('two')).toBe(false)
	})

	it('maps the errors the binding really throws', async () => {
		await expect(store.withRepo('missing', () => null)).rejects.toMatchObject({
			status: 404,
			expose: true,
			code: 'ARTIFACTS_NOT_FOUND',
		})
		await store.create('dup')
		await expect(store.create('dup')).rejects.toMatchObject({
			status: 409,
			code: 'ARTIFACTS_ALREADY_EXISTS',
		})
		// Thrown by a repo method inside `work`, not by the store's own call.
		await expect(
			store.withRepo('dup', (repo) => repo.createToken('read', -1))
		).rejects.toMatchObject({ status: 400, code: 'ARTIFACTS_INVALID_TTL' })
		await store.delete('dup')
	})
})
