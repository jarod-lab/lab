// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"

import { createFakeHq, fakeViolations } from "../test/fake-hq"
import {
  emptyTuningFixture,
  proposalViewFixture,
  tuningFixture,
  tuningWorldFixture,
} from "../test/fixtures"
import { createHqClient } from "./client"
import { HqError } from "./errors"
import { createQueryClient } from "./query-client"
import { hqKeys, invalidateAfterTuningMutation } from "./query-keys"
import { replayReportSchema, tuningViewSchema } from "./schemas"

const draft = {
  title: "Fewer attempts a day",
  hypothesis: "A tighter daily cap loses no merged work",
  changes: [{ path: "attempts.perDay", after: 20 }],
  primaryMetric: "changeFailRate" as const,
  guardrails: [{ id: "changeFailRate" as const }],
  window: { kind: "items" as const, n: 15 },
}

describe("the Tuning methods of the hq client", () => {
  it("getTuning sends one GET /v1/tuning and parses hq's shape", async () => {
    const hq = createFakeHq({ tuning: tuningFixture(), ...worldWithoutTuning() })
    const client = createHqClient({ fetch: hq.fetch })
    const view = await client.getTuning()
    expect(hq.sent.map((s) => [s.method, s.path])).toEqual([["GET", "/v1/tuning"]])
    expect(view).toEqual(tuningFixture())
    expect(tuningViewSchema.safeParse(view).success).toBe(true)
  })

  it("each write is one POST to its own path with the id in the path and the input in the body", async () => {
    const hq = createFakeHq({ ...tuningWorld(), tuning: tuningWorld().tuning })
    const client = createHqClient({ fetch: hq.fetch })
    await client.replayPolicyChange({ changes: [{ path: "attempts.perItem", after: 2 }] })
    await client.createExperiment({
      ...draft,
      changes: [{ path: "attempts.perItem", after: 2 }],
    })
    await client.decideExperiment({ experimentId: "exp-1", decision: "revert", note: "no" })
    await client.decideTuningProposal({ proposalId: "proposal-promo-1", decision: "decline" })
    expect(hq.sent.map((s) => [s.method, s.path])).toEqual([
      ["POST", "/v1/tuning/replay"],
      ["POST", "/v1/experiments"],
      ["POST", "/v1/experiments/exp-1/decision"],
      ["POST", "/v1/tuning/proposals/proposal-promo-1/decision"],
    ])
    expect(hq.sent[2]?.body).toEqual({ experimentId: "exp-1", decision: "revert", note: "no" })
    expect(hq.sent[3]?.body).toEqual({ proposalId: "proposal-promo-1", decision: "decline" })
  })

  it("a reply hq never sends is a server error, not a screen", async () => {
    const client = createHqClient({
      fetch: (async () =>
        new Response(JSON.stringify({ ...emptyTuningFixture(), experiments: [{}] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    })
    const error = await client.getTuning().then(
      () => null,
      (e: unknown) => e,
    )
    expect((error as HqError).kind).toBe("server")
  })

  it("the app has no method for run_tuner or the sweep, and the fake answers neither as a founder action", () => {
    const client = createHqClient({ fetch: createFakeHq().fetch }) as unknown as Record<
      string,
      unknown
    >
    for (const name of ["runTuner", "runExperimentSweep", "sweep"]) {
      expect(client[name], name).toBeUndefined()
    }
  })
})

describe("hqKeys.tuning", () => {
  it("hqKeys.tuning() has the prefix ['tuning']", () => {
    expect(hqKeys.tuning()).toEqual(["tuning"])
    // every Tuning key a screen adds starts with it, so one invalidation refreshes them all
    expect(hqKeys.tuning()[0]).toBe("tuning")
    // and it collides with no other prefix
    const others = [
      hqKeys.autonomy(),
      hqKeys.work(),
      hqKeys.intent(),
      hqKeys.designsAll(),
      hqKeys.sdlcAll(),
      hqKeys.factoryStatus(),
    ]
    expect(others.map((k) => k[0])).not.toContain("tuning")
  })
})

describe("a Tuning write and the screens that show what it changed", () => {
  it("a Tuning mutation invalidates tuning, autonomy and factoryStatus, and nothing else", async () => {
    const hq = createFakeHq({ ...tuningWorld() })
    const client = createHqClient({ fetch: hq.fetch })
    const queryClient = new QueryClient()
    const fetches: Record<string, number> = {}
    const read = (key: readonly unknown[], name: string, fn: () => Promise<unknown>) =>
      queryClient.fetchQuery({
        queryKey: key,
        staleTime: Infinity,
        queryFn: () => {
          fetches[name] = (fetches[name] ?? 0) + 1
          return fn()
        },
      })
    await read(hqKeys.tuning(), "tuning", () => client.getTuning())
    await read(hqKeys.autonomyPolicy(), "autonomy", () => client.getAutonomyPolicy())
    await read(hqKeys.policyChanges(), "changes", () => client.listPolicyChanges())
    await read(hqKeys.factoryStatus(), "status", () => client.getFactoryStatus())
    await read(hqKeys.workBoard(), "work", () => client.getWorkBoard())
    await read(hqKeys.sdlc("7d"), "sdlc", () => client.getSdlc({ range: "7d" }))

    await client.decideExperiment({ experimentId: "exp-1", decision: "revert" })
    await invalidateAfterTuningMutation(queryClient)
    // An observer-less query is marked stale and refetched on its next use; ask each again.
    const stale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated
    expect(stale(hqKeys.tuning())).toBe(true)
    expect(stale(hqKeys.autonomyPolicy())).toBe(true)
    expect(stale(hqKeys.policyChanges())).toBe(true)
    expect(stale(hqKeys.factoryStatus())).toBe(true)
    expect(stale(hqKeys.workBoard())).toBe(false)
    expect(stale(hqKeys.sdlc("7d"))).toBe(false)
    // The gate's probe is not the status counts: it stays.
    expect(hqKeys.status()).not.toEqual(hqKeys.factoryStatus())
  })

  it("mutations are never retried: the app's query client says retry false, and a 500 is one POST", async () => {
    expect(createQueryClient().getDefaultOptions().mutations?.retry).toBe(false)
    const hq = createFakeHq({ ...tuningWorld() })
    const client = createHqClient({ fetch: hq.fetch })
    const writes: [string, () => Promise<unknown>][] = [
      ["create", () => client.createExperiment(draft)],
      [
        "decideExperiment",
        () => client.decideExperiment({ experimentId: "exp-1", decision: "revert" }),
      ],
      [
        "decideProposal",
        () => client.decideTuningProposal({ proposalId: "proposal-promo-1", decision: "decline" }),
      ],
      [
        "replay",
        () => client.replayPolicyChange({ changes: [{ path: "attempts.perDay", after: 5 }] }),
      ],
    ]
    for (const [name, call] of writes) {
      hq.sent.length = 0
      hq.state.nextError = { status: 500, body: { error: { code: "INTERNAL", message: "boom" } } }
      const error = await call().then(
        () => null,
        (e: unknown) => e,
      )
      expect((error as HqError).kind, name).toBe("server")
      expect(
        hq.sent.filter((s) => s.method === "POST"),
        name,
      ).toHaveLength(1)
    }
  })

  it("the fake refuses an experiment a founder-less caller would send: signed out 401, non-founder 403, refused boot 503", async () => {
    for (const [caller, kind] of [
      ["signed-out", "unauthorized"],
      ["non-founder", "forbidden"],
      ["refused", "refused"],
    ] as const) {
      const hq = createFakeHq({ caller })
      const client = createHqClient({ fetch: hq.fetch })
      const error = await client.createExperiment(draft).then(
        () => null,
        (e: unknown) => e,
      )
      expect((error as HqError).kind, caller).toBe(kind)
    }
  })

  it("a replay report parses with the web's schema and is labelled by the fake like hq's", async () => {
    const hq = createFakeHq()
    const client = createHqClient({ fetch: hq.fetch })
    const report = await client.replayPolicyChange({
      changes: [{ path: "attempts.perDay", after: 5 }],
    })
    expect(replayReportSchema.safeParse(report).success).toBe(true)
    expect(report.headline).toContain("Nothing to replay")
    expect(proposalViewFixture().kind).toBe("experiment")
  })
})

describe("the fake refuses a tuning state hq would never hold", () => {
  /** The message createFakeHq throws for a state hq would never hold ("" when it takes it). */
  const refusal = (state: Partial<ReturnType<typeof tuningWorldFixture>>): string => {
    try {
      createFakeHq({ ...tuningWorldFixture(), ...state })
      return ""
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  it("an extra key, a running experiment the policy does not hold, and a proposal order hq never lists", () => {
    const world = tuningWorldFixture()
    expect(refusal({ tuning: { ...world.tuning, extra: 1 } as never })).toContain(
      "tuning is not what hq returns",
    )

    const drift = refusal({
      tuning: {
        ...world.tuning,
        experiments: [
          { ...world.tuning.experiments[0], changeText: "attempts.perDay 40 to 20" } as never,
        ],
      },
      tuningExperiments: {
        "exp-1": {
          changes: [{ path: "attempts.perDay", before: 40, after: 15 }],
          appliedVersion: 1,
          endedVersion: null,
        },
      },
    })
    expect(drift).toContain("is running but attempts.perDay is not 15")

    const unrecorded = refusal({ tuningExperiments: {} })
    expect(unrecorded).toContain("has no record of its changes")

    expect(
      refusal({ tuning: { ...world.tuning, proposals: [...world.tuning.proposals].reverse() } }),
    ).toContain("newest first")
    expect(refusal({})).toBe("")
  })

  it("an agent's call: run_tuner and the sweep have no route, and calling one is a violation", async () => {
    const hq = createFakeHq()
    for (const path of ["/v1/tuning/proposals/run", "/v1/experiments/sweep"]) {
      const res = await hq.fetch(`http://localhost:3100${path}`, { method: "POST", body: "{}" })
      expect(res.status).toBe(404)
    }
    expect(fakeViolations.splice(0).map((e) => e.message)).toEqual([
      "the app called POST /v1/tuning/proposals/run, a tuning path the fake has no route for",
      "the app called POST /v1/experiments/sweep, a tuning path the fake has no route for",
    ])
  })
})

function tuningWorld() {
  return tuningWorldFixture()
}
function worldWithoutTuning() {
  const { tuning: _tuning, ...rest } = tuningWorldFixture()
  return rest
}
