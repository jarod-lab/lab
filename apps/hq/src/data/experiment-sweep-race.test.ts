import { createDb } from "@lab/db"
import { AppError } from "@lab/errors"
import { eq, inArray, max } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import {
  autonomyPolicies,
  experimentEvents,
  experiments,
  workItemEvents,
  workItems,
} from "../db/schema"
import { FOUNDER_DECISIONS } from "../policy/founder-decisions"
import { LIVE_EXPERIMENT_STATUSES } from "../tuning/constants"
import { runExperimentSweep } from "./experiment-sweep"
import { decideExperiment, startExperiment } from "./experiments"
import { buildEnforcement, readPolicy } from "./policy"
import { RACE_LOCK_TIMEOUT_MS, takeRaceFileLock } from "./race-lock.test.helpers"

// Two sweeps on one tripped experiment, or a founder's revert and a sweep, must make ONE revert.
// That is decided inside Postgres (the advisory lock `hq.experiment:<id>`, taken before the policy
// lock, and the status re-read inside it), and PGlite has one connection and cannot show two
// transactions interleaving: on it removing the lock or the re-read passes the race. So this needs
// real Postgres and real, separate connections: a worktree's database (`pnpm wt new` makes
// `lab_wt_<name>`; run it through `mise exec` so DATABASE_URL is the worktree's) or
// HQ_TEST_DATABASE_URL, and only one named `*_wt_*` or `*_test`. Anywhere else it is skipped. The
// policy tables are append-only, so every run leaves its versions in the throwaway database:
// nothing here assumes the store is empty, and every experiment a test leaves is ended.
const dbName = (url: string | undefined) => (url ? new URL(url).pathname.slice(1) : "")
const explicitUrl = process.env.HQ_TEST_DATABASE_URL
const ambientUrl = process.env.DATABASE_URL
const realUrl = /(_wt_|_test$)/.test(dbName(explicitUrl))
  ? explicitUrl
  : /_wt_/.test(dbName(ambientUrl))
    ? ambientUrl
    : undefined
const REAL = realUrl !== undefined

const CLIENTS = 3
const DAY = 86_400_000
const HOUR = 3_600_000

describe.skipIf(!REAL)(
  `the experiment sweep under real concurrency (real Postgres: ${dbName(realUrl)})`,
  () => {
    const clients = REAL && realUrl ? Array.from({ length: CLIENTS }, () => createDb(realUrl)) : []
    const [admin] = clients as [ReturnType<typeof createDb>]
    const client = (i: number) => clients[i % CLIENTS] as typeof admin
    const run = crypto.randomUUID().slice(0, 8)
    const founder = `race-sweep-${run}`
    const ENFORCEMENT = buildEnforcement(true)

    let releaseRaceLock: () => Promise<void> = async () => {}
    const endEverything = () =>
      admin
        .update(experiments)
        .set({ status: "superseded" })
        .where(inArray(experiments.status, [...LIVE_EXPERIMENT_STATUSES]))
    beforeAll(async () => {
      releaseRaceLock = await takeRaceFileLock(admin.$client)
      await endEverything() // a throwaway database may hold an earlier run's live rows
    }, RACE_LOCK_TIMEOUT_MS)
    afterAll(async () => {
      await endEverything()
      await releaseRaceLock()
      await Promise.all(clients.map((c) => c.$client.end()))
    })

    const settle = <T>(p: Promise<T>) =>
      p.then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      )
    const newestVersion = async () =>
      (await admin.select({ v: max(autonomyPolicies.version) }).from(autonomyPolicies))[0]?.v ?? 0
    const eventKinds = async (id: string) =>
      (
        await admin.select().from(experimentEvents).where(eq(experimentEvents.experimentId, id))
      ).map((e) => e.kind)

    /**
     * A day nobody else's rows touch (items and events stay in a throwaway database for good, and
     * the sweep measures every item with an event in its window): a random year in a far century.
     */
    const dayOfRound = () =>
      new Date(Date.UTC(2200, 0, 1) + Math.floor(Math.random() * 36_500) * DAY + 12 * HOUR)

    /** A narrowing of attempts.perDay that stays inside its bounds whatever an earlier run left. */
    const changeOf = async () => {
      const cur = (await readPolicy(admin)).policy.attempts.perDay
      return cur > 3 ? cur - 1 : cur + 1
    }

    /** A running experiment on attempts.perDay whose guardrail is tripped at `sweepAt`. */
    async function tripped(startedAt: Date) {
      await endEverything()
      const started = await startExperiment(client(0), {
        founderId: founder,
        draft: {
          title: "Race the sweep",
          hypothesis: "a race",
          changes: [{ path: "attempts.perDay", after: await changeOf() }],
          primaryMetric: "changeFailRate",
          guardrails: [{ id: "changeFailRate" }],
          window: { kind: "days", n: 7 },
        },
        now: startedAt,
        decisions: FOUNDER_DECISIONS,
        enforcement: ENFORCEMENT,
      })
      // three merges and one revert since the start: changeFailRate 33.3 over a limit of 10
      for (let i = 0; i < 3; i += 1) {
        const mergedAt = new Date(startedAt.getTime() + HOUR + i * 60_000)
        const id = crypto.randomUUID()
        const created = new Date(mergedAt.getTime() - 2 * HOUR)
        await admin.insert(workItems).values({
          id,
          title: `Race ${run} ${i}`,
          repo: "acme/web",
          source: "github_issue",
          state: "deploy",
          cycle: 1,
          createdByType: "system",
          createdById: "test",
          createdAt: created,
          updatedAt: created,
          stateChangedAt: created,
        })
        await admin.insert(workItemEvents).values({
          id: crypto.randomUUID(),
          itemId: id,
          at: mergedAt,
          kind: "transition",
          fromState: null,
          toState: "deploy",
          actorType: "system",
          actorId: "test",
          reason: "pull_request_merged",
          cycle: 1,
        })
        if (i === 0) {
          await admin.insert(workItemEvents).values({
            id: crypto.randomUUID(),
            itemId: id,
            at: new Date(mergedAt.getTime() + HOUR),
            kind: "revert_requested",
            fromState: null,
            toState: null,
            actorType: "founder",
            actorId: founder,
            reason: null,
            cycle: 1,
          })
        }
      }
      return { ...started, sweepAt: new Date(startedAt.getTime() + DAY) }
    }
    const sweepOn = (i: number, now: Date) =>
      runExperimentSweep(client(i), { now, decisions: FOUNDER_DECISIONS })

    it("two sweeps on one tripped experiment make one revert and one policy version", async () => {
      for (let round = 0; round < 6; round += 1) {
        const t = await tripped(dayOfRound())
        const before = await newestVersion()
        const [a, b] = await Promise.all([
          settle(sweepOn(0, t.sweepAt)),
          settle(sweepOn(1, t.sweepAt)),
        ])
        expect(a.ok && b.ok, `round ${round}`).toBe(true)
        const reverted = [a, b].flatMap((r) => (r.ok ? r.value.reverted : []))
        expect(reverted, `round ${round}`).toEqual([t.experimentId])
        const [row] = await admin
          .select()
          .from(experiments)
          .where(eq(experiments.id, t.experimentId))
        expect(row, `round ${round}`).toMatchObject({
          status: "reverted",
          decision: "reverted_guardrail",
        })
        expect(await newestVersion(), `round ${round}`).toBe(before + 1)
        const kinds = await eventKinds(t.experimentId)
        expect(
          kinds.filter((k) => k === "reverted"),
          `round ${round}`,
        ).toHaveLength(1)
        expect(
          kinds.filter((k) => k === "guardrail_tripped"),
          `round ${round}`,
        ).toHaveLength(1)
        expect(kinds, `round ${round}`).not.toContain("revert_failed")
      }
    })

    it("a founder's revert racing a sweep on one tripped experiment leaves one terminal status and one restoring version, and the founder's reverted_founder is never overwritten", async () => {
      for (let round = 0; round < 8; round += 1) {
        const t = await tripped(dayOfRound())
        const before = await newestVersion()
        const [swept, decided] = await Promise.all([
          settle(sweepOn(0, t.sweepAt)),
          settle(
            decideExperiment(client(1), {
              experimentId: t.experimentId,
              decision: "revert",
              founderId: founder,
              now: t.sweepAt,
              decisions: FOUNDER_DECISIONS,
            }),
          ),
        ])
        expect(swept.ok, `round ${round}`).toBe(true)
        const [row] = await admin
          .select()
          .from(experiments)
          .where(eq(experiments.id, t.experimentId))
        expect(row?.status, `round ${round}`).toBe("reverted")
        expect(await newestVersion(), `round ${round}`).toBe(before + 1)
        if (decided.ok) {
          // the founder got there first: the sweep stood aside and the founder's decision stands
          expect(row?.decision, `round ${round}`).toBe("reverted_founder")
          expect(row?.decidedBy, `round ${round}`).toBe(founder)
        } else {
          // the sweep got there first: the founder is told so, and the sweep's decision stands
          expect((decided.error as AppError).code, `round ${round}`).toBe("CONFLICT")
          expect(row?.decision, `round ${round}`).toBe("reverted_guardrail")
        }
        const kinds = await eventKinds(t.experimentId)
        expect(
          kinds.filter((k) => k === "reverted"),
          `round ${round}`,
        ).toHaveLength(1)
        expect(kinds, `round ${round}`).not.toContain("revert_failed")
      }
    })
  },
)
