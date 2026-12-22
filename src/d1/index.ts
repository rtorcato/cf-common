import { getErrorMessage } from '@rtorcato/js-common/errors'
import { CloudflareError } from '../errors/index.js'

/** A SQL statement plus its bound parameters, for `batch`. */
export interface D1Statement {
	sql: string
	params?: unknown[]
}

// D1 reports the free-tier daily cap as a plain error whose text names the limit.
const FREE_TIER_LIMIT = /free tier daily row (read|write) limit/i

/** The `CloudflareError` for a free-tier daily limit, or `null` for any other error. */
function limitError(cause: unknown): CloudflareError | null {
	const message = getErrorMessage(cause)
	if (!FREE_TIER_LIMIT.test(message)) return null
	// 429: the cap resets at midnight UTC, so callers should wait rather than retry at once.
	return new CloudflareError(message, { status: 429, code: 'D1_FREE_TIER_LIMIT', cause })
}

async function guard<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work()
	} catch (cause) {
		throw limitError(cause) ?? cause
	}
}

/** Run a query and return all rows, typed as `T`. */
export async function query<T = Record<string, unknown>>(
	db: D1Database,
	sql: string,
	...params: unknown[]
): Promise<T[]> {
	return guard(async () => {
		const { results } = await db
			.prepare(sql)
			.bind(...params)
			.all<T>()
		return results
	})
}

/** Run a query and return the first row, or `null` if there are none. */
export function queryFirst<T = Record<string, unknown>>(
	db: D1Database,
	sql: string,
	...params: unknown[]
): Promise<T | null> {
	return guard(() =>
		db
			.prepare(sql)
			.bind(...params)
			.first<T>()
	)
}

/** Run a write (INSERT/UPDATE/DELETE) and return D1's result/metadata. */
export function execute(db: D1Database, sql: string, ...params: unknown[]): Promise<D1Result> {
	return guard(() =>
		db
			.prepare(sql)
			.bind(...params)
			.run()
	)
}

/** Execute many statements atomically in one D1 batch. */
export function batch<T = unknown>(
	db: D1Database,
	statements: D1Statement[]
): Promise<D1Result<T>[]> {
	return guard(() =>
		db.batch<T>(statements.map((s) => db.prepare(s.sql).bind(...(s.params ?? []))))
	)
}

/**
 * A named, forward-only migration. `sql` may hold several statements over several
 * lines, separated by `;`. D1 rejects a comment after the last statement.
 */
export interface Migration {
	name: string
	sql: string
}

/**
 * Apply any migrations not yet recorded, in array order, tracking applied names
 * in a `cf_migrations` table (D1 refuses names starting `_cf_`). Forward-only and
 * idempotent — already-applied migrations are skipped. Returns the names that ran
 * this time.
 *
 * A migration and its `cf_migrations` row are written in one batch, so both
 * apply or neither does. A concurrent call that loses the race throws
 * `D1_MIGRATION_FAILED`; calling again is safe.
 */
export async function runMigrations(db: D1Database, migrations: Migration[]): Promise<string[]> {
	await execute(
		db,
		"CREATE TABLE IF NOT EXISTS cf_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))"
	)

	const applied = new Set(
		(await query<{ name: string }>(db, 'SELECT name FROM cf_migrations')).map((r) => r.name)
	)

	const ran: string[] = []
	for (const migration of migrations) {
		if (applied.has(migration.name)) continue
		try {
			// Not `exec`: it treats every line as a separate statement.
			// One batch is one transaction: a concurrent call that loses rolls back.
			await batch(db, [
				{ sql: migration.sql },
				{ sql: 'INSERT INTO cf_migrations (name) VALUES (?)', params: [migration.name] },
			])
			ran.push(migration.name)
		} catch (cause) {
			throw (
				limitError(cause) ??
				new CloudflareError(`Migration "${migration.name}" failed`, {
					code: 'D1_MIGRATION_FAILED',
					cause,
				})
			)
		}
	}
	return ran
}
