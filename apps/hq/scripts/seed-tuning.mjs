// Seeds the SDLC screen's state (and, from Task 14, the Tuning screen's) into a running hq so every
// screenshot of them starts from the same place: eight items spread over the last six days, each
// triaged, planned, fixed (the reviewer sent three of them back once or twice first), reviewed,
// merged and finished by the verification sweep, with a box run and its spend on every fix; then the
// Phase 4 board of `seed-work.mjs` (ten items, one merged and done, one reopened, one exhausted).
//
// TIMES. hq stamps every row with its own clock, so the spread over days and the minutes in each
// stage exist only on a stack whose clock the script may set: pass `--clock-url <url>` (the script
// POSTs `{ "set": "<iso>" }` before each step) or, from code, `setClock`. hq itself has no such
// endpoint and never will: what answers it is a throwaway proof server that wraps hq's app with a
// settable `now` (the screen proof of Task 6 used one; the test of this script moves its own
// harness clock). The url must name this machine unless `--allow-remote` is passed.
// Without one the script writes the same rows at hq's real time, so every duration reads 0 minutes
// and every item resolves today. The clock is set back to real time when the extras are done, and
// the base board is seeded then.
//
// It writes only through hq's public `/v1` operations, as a signed-in founder: it takes a cookie
// file (the `Cookie` header value of a founder's session, or a curl/Netscape cookie jar), signs
// nothing in and touches no database. The agent-side operations it calls (record_signal,
// start_attempt, record_pull_request, ...) act as `agent` whoever calls them, so a founder session
// may use them; every write sends the trusted Origin of the base url, as the app does. Metrics are
// computed by hq from what it recorded: nothing here writes a metric, and no number of the mock is
// in this file (the times are the real, small times of a seeded run; the merge is backdated so the
// verification sweep can finish the items).
//
// Work history can never be deleted, so a wrong base url would leave well over 100 rows in a real
// organization: the script refuses a base url that is not this machine (localhost, a *.localhost
// name, 127.0.0.0/8 or ::1) unless `--allow-remote` is passed.
//
// Idempotent: each extra item is found again by its dedupe key (`github-issue:<repo>#<n>`) and the
// base board by `seed-work.mjs`'s own rule; a second run on a clean first one writes nothing.
//
// Usage: node scripts/seed-tuning.mjs <baseUrl> <cookieFile> [owner/name] [--allow-remote]
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

import { cookieHeaderFrom, isLoopback, seedWork } from "./seed-work.mjs"

export { cookieHeaderFrom, isLoopback }

/** The extra items: the day (back from today), the hour, the minutes in each stage, and how many
 * times the reviewer sent the fix back. Durations differ so the bars and the days differ. */
export const TUNING_ITEMS = [
  {
    issue: 201,
    title: "Coupon codes are case sensitive",
    file: "src/billing/coupon.ts",
    daysAgo: 6,
    hour: 9,
    triage: 4,
    plan: 7,
    attempt: 22,
    review: 11,
    sendBacks: 0,
    cost: 1.35,
  },
  {
    issue: 202,
    title: "Timezone shifts the report day",
    file: "src/reports/day.ts",
    daysAgo: 5,
    hour: 2,
    triage: 3,
    plan: 9,
    attempt: 31,
    review: 16,
    sendBacks: 1,
    cost: 2.1,
  },
  {
    issue: 203,
    title: "Pagination skips a row",
    file: "src/lists/page.ts",
    daysAgo: 5,
    hour: 14,
    triage: 6,
    plan: 5,
    attempt: 18,
    review: 9,
    sendBacks: 0,
    cost: 0.9,
  },
  {
    issue: 204,
    title: "Export drops the header row",
    file: "src/export/header.ts",
    daysAgo: 4,
    hour: 10,
    triage: 5,
    plan: 12,
    attempt: 44,
    review: 21,
    sendBacks: 2,
    cost: 3.4,
  },
  {
    issue: 205,
    title: "Dark mode flashes on load",
    file: "src/theme/boot.ts",
    daysAgo: 3,
    hour: 8,
    triage: 2,
    plan: 6,
    attempt: 27,
    review: 14,
    sendBacks: 0,
    cost: 1.1,
  },
  {
    issue: 206,
    title: "Invite link expires early",
    file: "src/team/invite.ts",
    daysAgo: 2,
    hour: 3,
    triage: 7,
    plan: 8,
    attempt: 36,
    review: 19,
    sendBacks: 1,
    cost: 2.6,
  },
  {
    issue: 207,
    title: "Search box loses focus",
    file: "src/search/box.ts",
    daysAgo: 2,
    hour: 15,
    triage: 4,
    plan: 10,
    attempt: 25,
    review: 12,
    sendBacks: 0,
    cost: 1.7,
  },
  {
    issue: 208,
    title: "Receipts print the wrong total",
    file: "src/billing/receipt.ts",
    daysAgo: 1,
    hour: 11,
    triage: 5,
    plan: 7,
    attempt: 38,
    review: 17,
    sendBacks: 1,
    cost: 2.2,
  },
]
/** The issue numbers of the extra items (seed-work.mjs uses 101 to 110). */
export const TUNING_ISSUES = TUNING_ITEMS.map((item) => item.issue)
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** The grace and the verification window after a merge, plus 15 minutes of slack. */
/** Copies of apps/hq/src/work/constants.ts (a .mjs cannot import it); seed-tuning.test.ts pins them. */
export const HQ_DEPLOY_GRACE_MINUTES = 15
export const HQ_VERIFY_WINDOW_HOURS = 6
export const SETTLED_AFTER_MINUTES = HQ_DEPLOY_GRACE_MINUTES + HQ_VERIFY_WINDOW_HOURS * 60 + 15
const SHA = (seed) => seed.toString(16).padStart(40, "b")

export async function seedTuning({
  baseUrl,
  cookie,
  fetch = globalThis.fetch,
  repo = "acme/web",
  allowRemote = false,
  setClock,
}) {
  const base = new URL(baseUrl)
  if (!allowRemote && !isLoopback(baseUrl)) {
    throw new Error(
      `${base.origin} is not this machine. Work history can never be deleted, so seeding a real ` +
        "organization would leave well over 100 rows in it for good. Pass --allow-remote if you mean it.",
    )
  }
  const origin = base.origin
  const prefix = base.pathname.replace(/\/$/, "")
  const touched = []

  async function api(method, path, body) {
    touched.push(`${method} ${path}`)
    const headers = { cookie, origin }
    if (method !== "GET") headers["content-type"] = "application/json"
    const init = { method, headers }
    if (method !== "GET") init.body = JSON.stringify(body ?? {})
    const res = await fetch(`${origin}${prefix}${path}`, init)
    const text = await res.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    if (!res.ok) {
      throw new Error(
        `${method} ${path} answered ${res.status}: ${json?.error?.message ?? text.slice(0, 200)}`,
      )
    }
    return json
  }
  const post = (path, body) => api("POST", path, body)

  const startedAt = Date.now()
  const start = new Date((await api("GET", "/v1/work/board")).now)
  const key = (n) => `github-issue:${repo}#${n}`
  const built = []
  const found = []

  const pullRequest = (itemId, n, extra) =>
    post("/v1/pull-requests", {
      itemId,
      branch: `factory/fix-${n}`,
      number: n,
      url: `https://github.com/${repo}/pull/${n}`,
      base: "main",
      headSha: SHA(n),
      isDraft: false,
      state: "open",
      additions: 18,
      deletions: 4,
      files: 2,
      checks: [
        { name: "build", state: "passed" },
        { name: "test", state: "passed" },
      ],
      ...extra,
    })

  /** One item, start to finish, on the clock the spec gives it. Returns the time it merged. */
  async function build(spec) {
    const n = spec.issue
    const existing = await api("GET", `/v1/work-items?dedupeKey=${encodeURIComponent(key(n))}`)
    if (existing.items[0]) {
      found.push(String(n))
      return null
    }
    const day0 = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
    const t0 = day0 - spec.daysAgo * DAY + spec.hour * 60 * MINUTE
    // Each step moves the clock to its own minute; with no setClock the steps run at hq's time.
    let at = t0
    const tick = async (minutes) => {
      at += minutes * MINUTE
      if (setClock) await setClock(new Date(at).toISOString())
    }
    await tick(0)
    const made = await post("/v1/signals", {
      source: "github_issue",
      externalId: `${key(n)}:opened`,
      dedupeKey: key(n),
      repo,
      title: spec.title,
      summary: `${spec.title}.`,
      url: `https://github.com/${repo}/issues/${n}`,
      occurredAt: new Date(at).toISOString(),
      payload: { body: `${spec.title}. Reported by a customer.` },
    })
    await tick(spec.triage)
    const investigate = await post(`/v1/work-items/${made.itemId}/attempts`, {
      kind: "investigate",
      externalRef: `seed-${n}-investigate`,
    })
    await post(`/v1/attempts/${investigate.id}/finish`, {
      result: "investigated",
      note: "Reproduced it and found the cause.",
      files: [spec.file],
    })
    await tick(spec.plan)
    await post(`/v1/work-items/${made.itemId}/contract`, {
      items: [
        { text: "The reported flow works again", verifier: { kind: "reviewer" } },
        { text: "The checks of the pull request pass", verifier: { kind: "ci" } },
      ],
    })
    const rounds = spec.sendBacks + 1
    for (let k = 1; k <= rounds; k++) {
      const last = k === rounds
      const run = await post("/v1/runs", {
        task: `Fix ${spec.title}`,
        trigger: "seed",
        runner: "box",
      })
      const fix = await post(`/v1/work-items/${made.itemId}/attempts`, {
        kind: "fix",
        attemptLimit: rounds + 1,
        externalRef: `seed-${n}-fix-${k}`,
        runId: run.id,
      })
      await post(`/v1/attempts/${fix.id}/heartbeat`, {
        branch: `factory/fix-${n}`,
        files: [spec.file, spec.file.replace(/\.ts$/, ".test.ts")],
        note: "The change and a test for it are on the branch.",
      })
      await tick(spec.attempt / rounds)
      await pullRequest(made.itemId, n, {})
      // The pull request is in review until the reviewer's verdict.
      await tick(spec.review / rounds)
      await post("/v1/spend", {
        runId: run.id,
        source: "box",
        amountUsd: Math.round((spec.cost / rounds) * 100) / 100,
        model: "opus",
      })
      await post(`/v1/runs/${run.id}/finish`, {
        outcome: "succeeded",
        summary: { worked: [], failed: [], stop: [] },
      })
      await post(`/v1/attempts/${fix.id}/finish`, {
        result: last ? "approved" : "rejected",
        note: last ? "The fix is in the pull request." : "The reviewer asked for changes.",
        reviewer: {
          verdict: last ? "approve" : "request_changes",
          summary: last ? "The guard is right and tested." : "The edge case is not covered yet.",
          headSha: SHA(n),
        },
      })
    }
    await tick(2)
    await pullRequest(made.itemId, n, {
      state: "merged",
      mergedBy: "founder-login",
      mergedAt: new Date(at).toISOString(),
    })
    // The sweep closes the verification window, so the item is finished that many hours later.
    await tick(SETTLED_AFTER_MINUTES)
    await post("/v1/work/verification-sweep", {})
    built.push(String(n))
  }

  for (const spec of TUNING_ITEMS) await build(spec)
  // Back to real time (the script's own clock since it started), for the base board.
  if (setClock && built.length > 0) {
    await setClock(new Date(start.getTime() + (Date.now() - startedAt)).toISOString())
  }
  const baseBoard = await seedWork({ baseUrl, cookie, fetch, repo, allowRemote })
  return {
    built,
    found,
    base: baseBoard,
    warnings: baseBoard.warnings,
    touched,
    now: start.toISOString(),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const allowRemote = args.includes("--allow-remote")
  const clockAt = args.indexOf("--clock-url")
  const clockUrl = clockAt === -1 ? undefined : args[clockAt + 1]
  const positional = args.filter(
    (arg, i) => arg !== "--allow-remote" && arg !== "--clock-url" && i !== clockAt + 1,
  )
  const [baseUrl, cookieFile, repo] = positional
  if (!baseUrl || !cookieFile) {
    process.stderr.write(
      "usage: node scripts/seed-tuning.mjs <baseUrl> <cookieFile> [owner/name] [--clock-url <url>] [--allow-remote]\n",
    )
    process.exit(2)
  }
  if (clockUrl && !allowRemote && !isLoopback(clockUrl)) {
    process.stderr.write(
      `${new URL(clockUrl).origin} is not this machine: a clock url is set on a stack you own. Pass --allow-remote if you mean it.\n`,
    )
    process.exit(2)
  }
  const cookie = cookieHeaderFrom(readFileSync(cookieFile, "utf8"))
  const setClock = clockUrl
    ? async (iso) => {
        const res = await globalThis.fetch(clockUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ set: iso }),
        })
        if (!res.ok) throw new Error(`the clock at ${clockUrl} answered ${res.status}`)
      }
    : undefined
  const result = await seedTuning({ baseUrl, cookie, repo, allowRemote, setClock })
  for (const warning of result.warnings) process.stderr.write(`warning: ${warning}\n`)
  const { touched: _touched, ...summary } = result
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
}
