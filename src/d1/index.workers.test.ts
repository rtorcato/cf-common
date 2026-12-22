import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { query, runMigrations } from './index'

// Runs against a real Miniflare-backed D1, which the in-memory fake can't stand
// in for: D1 rejects some table names and splits `exec` input on newlines.
describe('d1 migrations (workers pool)', () => {
	it('applies multi-line, multi-statement migrations once', async () => {
		const migrations = [
			{
				name: '001_notes',
				sql: `
					CREATE TABLE notes (
						id TEXT PRIMARY KEY,
						body TEXT NOT NULL
					);
					INSERT INTO notes (id, body) VALUES ('1', 'a;b');
				`,
			},
		]

		expect(await runMigrations(env.TEST_D1, migrations)).toEqual(['001_notes'])
		expect(await runMigrations(env.TEST_D1, migrations)).toEqual([])
		expect(await query(env.TEST_D1, 'SELECT id, body FROM notes')).toEqual([
			{ id: '1', body: 'a;b' },
		])
	})
})
