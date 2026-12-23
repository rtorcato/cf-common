import { CloudflareError } from '../errors/index.js'

/** HTTP status for each `ArtifactsError.code`. Under 500, the error is exposed. */
const STATUS: Record<ArtifactsErrorCode, number> = {
	INVALID_INPUT: 400,
	INVALID_REPO_NAME: 400,
	INVALID_TTL: 400,
	INVALID_URL: 400,
	NOT_FOUND: 404,
	ALREADY_EXISTS: 409,
	CREATE_IN_PROGRESS: 409,
	IMPORT_IN_PROGRESS: 409,
	FORK_IN_PROGRESS: 409,
	MEMORY_LIMIT: 413,
	REMOTE_AUTH_REQUIRED: 422,
	OPS_LIMIT_EXCEEDED: 429,
	RATE_LIMITED: 429,
	// Account limits and service faults are not the client's doing.
	STORAGE_LIMIT_EXCEEDED: 502,
	REPO_COUNT_LIMIT_EXCEEDED: 502,
	UPSTREAM_UNAVAILABLE: 502,
	INTERNAL_ERROR: 502,
}

/** A typed wrapper over one Artifacts namespace binding. */
export interface ArtifactsStore {
	/** The result holds the repo's first token in `token`. Treat it as a secret. */
	create(
		name: string,
		options?: Parameters<Artifacts['create']>[1]
	): Promise<ArtifactsCreateRepoResult>
	/** Import from an external git remote. The result holds a secret `token`, as with `create`. */
	import(params: Parameters<Artifacts['import']>[0]): Promise<ArtifactsCreateRepoResult>
	/** Resolves `false` when there was no such repo. */
	delete(name: string): Promise<boolean>
	/**
	 * Run `work` with a handle to the repo and always release the handle
	 * afterwards, so don't keep it or return it. An `ArtifactsError` thrown inside
	 * `work` is mapped like every other one. Any other error passes through.
	 */
	withRepo<R>(name: string, work: (repo: ArtifactsRepo) => R | Promise<R>): Promise<R>
	/** Every repo in the namespace, following the cursor page by page. `limit` is the page size. */
	repos(options?: { limit?: number }): AsyncGenerator<ArtifactsRepoListResult['repos'][number]>
	/**
	 * Every ref of the repo, following the cursor. `limit` is the page size (1–100).
	 * The handle is released when the loop ends or breaks.
	 */
	refs(
		name: string,
		options?: Omit<ArtifactsListRefsOptions, 'cursor'>
	): AsyncGenerator<ArtifactsGitRefEntry>
	/**
	 * Every entry of a directory, following the cursor over one snapshot. A
	 * missing ref or directory throws an exposed 404 `ARTIFACTS_NOT_FOUND`.
	 * A listing cut off at `maxDepth`, or marked `incomplete` by Artifacts, ends
	 * without an error: call `readTree` inside `withRepo` to see those flags.
	 */
	tree(
		name: string,
		options?: Omit<ArtifactsTreeLookup, 'cursor'>
	): AsyncGenerator<ArtifactsTreePathEntry>
}

/**
 * Wrap an Artifacts binding: repo handles are always released, list cursors are
 * followed for you, and binding failures become a {@link CloudflareError} with
 * code `ARTIFACTS_<ArtifactsError code>` (`ARTIFACTS_FAILED` if it has none),
 * the original on `cause`. Missing, duplicate, busy, invalid and rate-limited
 * calls keep an exposed 4xx status. The rest are non-exposed 502s.
 *
 * `refs` and a path `readTree` need the deployed service: the local simulator
 * has no `listRefs` and only reads trees by hash.
 *
 * @example
 * const artifacts = createArtifactsStore(getBinding<Artifacts>(env, 'ARTIFACTS'))
 * const readme = await artifacts.withRepo('docs', async (repo) =>
 *   (await repo.readFile({ ref: 'main', path: 'README.md' }))?.text()
 * )
 * for await (const ref of artifacts.refs('docs', { prefix: 'refs/tags/' })) console.log(ref.shortName)
 */
export function createArtifactsStore(artifacts: Artifacts): ArtifactsStore {
	const call = async <R>(method: string, run: () => Promise<R>): Promise<R> => {
		try {
			return await run()
		} catch (cause) {
			throw failed(method, cause)
		}
	}

	const open = (name: string) => call('get', () => artifacts.get(name))

	return {
		create: (name, options) => call('create', () => artifacts.create(name, options)),
		import: (params) => call('import', () => artifacts.import(params)),
		delete: (name) => call('delete', () => artifacts.delete(name)),

		async withRepo(name, work) {
			const repo = await open(name)
			try {
				return await work(repo)
			} catch (err) {
				throw isArtifactsError(err) ? failed('repo call', err) : err
			} finally {
				release(repo)
			}
		},

		async *repos(options) {
			let cursor: string | undefined
			do {
				const page = await call('list', () => artifacts.list({ ...options, cursor }))
				yield* page.repos
				cursor = page.cursor
			} while (cursor)
		},

		async *refs(name, options) {
			const repo = await open(name)
			try {
				let cursor: string | undefined
				do {
					const page = await call('listRefs', () => repo.listRefs({ ...options, cursor }))
					yield* page.refs
					cursor = page.cursor
				} while (cursor)
			} finally {
				release(repo)
			}
		},

		async *tree(name, options) {
			const repo = await open(name)
			try {
				let cursor: string | undefined
				do {
					const page = await call('readTree', () => repo.readTree({ ...options, cursor }))
					if (!page) {
						throw new CloudflareError('Artifacts tree not found', {
							status: 404,
							code: 'ARTIFACTS_NOT_FOUND',
						})
					}
					yield* page.entries
					cursor = page.cursor
				} while (cursor)
			} finally {
				release(repo)
			}
		},
	}
}

// The handle is an RPC stub, held until disposed.
function release(repo: ArtifactsRepo): void {
	repo[Symbol.dispose]?.()
}

function codeOf(error: unknown): ArtifactsErrorCode | undefined {
	const code = (error as { code?: unknown } | null | undefined)?.code
	return typeof code === 'string' && Object.hasOwn(STATUS, code)
		? (code as ArtifactsErrorCode)
		: undefined
}

// A known `code` alone could be the caller's own error, so also ask for one of
// the two other marks of an `ArtifactsError`.
function isArtifactsError(error: unknown): boolean {
	if (codeOf(error) === undefined) return false
	const { name, numericCode } = error as { name?: unknown; numericCode?: unknown }
	return name === 'ArtifactsError' || typeof numericCode === 'number'
}

// The message is fixed, so nothing from the binding (names, URLs, tokens) reaches a client.
function failed(method: string, cause: unknown): CloudflareError {
	const code = codeOf(cause)
	return new CloudflareError(`Artifacts ${method} failed`, {
		status: code ? STATUS[code] : 502,
		code: code ? `ARTIFACTS_${code}` : 'ARTIFACTS_FAILED',
		cause,
	})
}
