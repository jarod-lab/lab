import { z } from "zod"
import type { MintDependencies, mintScopedToken } from "../github/lease.js"

/**
 * The read-only GitHub the readiness probes look through.
 *
 * @remarks
 * Three questions and no more: a file's text, a directory's names, a workflow's runs. Every request
 * is a GET (the method is a literal in {@link createReadinessGitHub}; nothing here can write), made
 * from the runtime process with an installation token for the narrow `repo-probe` scope, minted
 * `strict` (never wider than the scope, whatever `FACTORY_TOKEN_FALLBACK` says), so it can
 * never be the app's full permission set. This file is the one place that leases that scope.
 *
 * The reply schemas below are the ones the tests' fake builds its replies with and parse recorded
 * REAL replies with (`tests/readiness/fixtures/real-replies.json`), so the fake cannot be looser
 * than GitHub. The workflows list is not used: it carries a name and a path and no text, so a
 * `schedule:` trigger is found by listing `.github/workflows` and reading each file.
 */

/** A GitHub call that did not give an answer: its HTTP status, or 0 for no usable answer at all. */
export class ReadinessGitHubError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "ReadinessGitHubError"
    this.status = status
  }
}

export interface WorkflowRun {
  /** When the run started (or was created), ISO 8601. */
  at: string
  /** `success`, `failure`, ... and null while it has not finished. */
  conclusion: string | null
}

export interface ReadinessGitHub {
  /** A file's text on the default branch; null when GitHub has no such file (404) or it is not a file. */
  getFile(path: string): Promise<string | null>
  /** The names in a directory; empty when there is no such directory (404) or the path is a file. */
  listDir(path: string): Promise<string[]>
  /** The newest runs of a workflow file (a name such as `e2e.yml`), optionally of one event. A 404 throws. */
  listWorkflowRuns(file: string, event?: string): Promise<WorkflowRun[]>
}

/** GET contents/<file>: the keys read here; GitHub sends more and they are ignored. */
export const contentsFileReply = z
  .object({
    type: z.literal("file"),
    encoding: z.literal("base64"),
    name: z.string(),
    path: z.string(),
    content: z.string(),
  })
  .passthrough()

/** GET contents/<directory>: an array of entries. */
export const contentsDirReply = z.array(
  z.object({ name: z.string(), path: z.string(), type: z.string() }).passthrough(),
)

/** GET actions/workflows/<file>/runs. */
export const workflowRunsReply = z
  .object({
    total_count: z.number(),
    workflow_runs: z.array(
      z
        .object({
          created_at: z.string(),
          run_started_at: z.string().nullish(),
          conclusion: z.string().nullable(),
          event: z.string(),
        })
        .passthrough(),
    ),
  })
  .passthrough()

export interface ReadinessGitHubDeps {
  fetch: typeof fetch
  mint: typeof mintScopedToken
  /** `owner/name` as the factory names it. */
  repo: string
  /** The lease's own minting seams (the test suite's; unset in the app). */
  mintDependencies?: MintDependencies
}

const REQUEST_TIMEOUT_MS = 15_000
const RUNS_PER_PAGE = 10

/** Each segment of a path percent-encoded, slashes kept: a name cannot add a segment or a query. */
const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/")

/**
 * The real {@link ReadinessGitHub} over GitHub's REST API.
 *
 * One token is minted lazily and kept for the life of the client (a probe run lasts seconds; the
 * token lives an hour). A mint that fails is remembered too, so a run fails every read at once
 * instead of asking the App again for each one.
 */
export function createReadinessGitHub(deps: ReadinessGitHubDeps): ReadinessGitHub {
  const base = `https://api.github.com/repos/${deps.repo}`
  let token: Promise<string> | undefined

  const bearer = (): Promise<string> => {
    token ??= deps.mint("repo-probe", deps.mintDependencies ?? {}, { strict: true })
    return token
  }

  const get = async <T>(path: string, schema: z.ZodType<T>, onMissing: () => T): Promise<T> => {
    let authorization: string
    try {
      authorization = `Bearer ${await bearer()}`
    } catch {
      // The reason can name the App's configuration; the status of a refusal is 0.
      throw new ReadinessGitHubError("a GitHub token for the probes could not be minted", 0)
    }
    let response: Response
    try {
      response = await deps.fetch(`${base}${path}`, {
        method: "GET",
        headers: {
          accept: "application/vnd.github+json",
          authorization,
          "user-agent": "factory-readiness-probe",
          "x-github-api-version": "2022-11-28",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new ReadinessGitHubError("GitHub could not be reached", 0)
    }
    if (response.status === 404) {
      return onMissing()
    }
    if (!response.ok) {
      throw new ReadinessGitHubError(`GitHub answered ${response.status}`, response.status)
    }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw new ReadinessGitHubError("GitHub's answer was not JSON", 0)
    }
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      throw new ReadinessGitHubError("GitHub's answer was not the shape asked for", 0)
    }
    return parsed.data
  }

  const notFound = (): never => {
    throw new ReadinessGitHubError("GitHub answered 404", 404)
  }

  return {
    getFile: async (path) => {
      const reply = await get(
        `/contents/${encodePath(path)}`,
        z.union([
          contentsFileReply,
          z.array(z.unknown()),
          z.object({ type: z.string() }).passthrough(),
        ]),
        () => null,
      )
      if (reply === null || Array.isArray(reply)) {
        return null
      }
      const file = contentsFileReply.safeParse(reply)
      // A symlink, a submodule or a file over 1 MB (no inline content): not a file the probes read.
      return file.success ? Buffer.from(file.data.content, "base64").toString("utf8") : null
    },
    listDir: async (path) => {
      const reply = await get(
        `/contents/${encodePath(path)}`,
        z.union([contentsDirReply, z.object({ type: z.string() }).passthrough()]),
        () => [] as never[],
      )
      return Array.isArray(reply) ? reply.map((entry) => entry.name) : []
    },
    listWorkflowRuns: async (file, event) => {
      const query = `?per_page=${RUNS_PER_PAGE}${event === undefined ? "" : `&event=${encodeURIComponent(event)}`}`
      const reply = await get(
        `/actions/workflows/${encodeURIComponent(file)}/runs${query}`,
        workflowRunsReply,
        notFound,
      )
      return reply.workflow_runs.map((run) => ({
        at: run.run_started_at ?? run.created_at,
        conclusion: run.conclusion,
      }))
    },
  }
}
