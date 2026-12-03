import { describe, expect, it } from "vitest"

import { sdlcFixture } from "./fixture"
import { computeTimeMetrics } from "./time"
import type { SdlcFacts } from "./types"

const WINDOW = {
  from: new Date("2032-01-02T00:00:00.000Z"),
  to: new Date("2032-01-08T12:30:00.000Z"),
}

// Deterministic Fisher-Yates so the shuffle test is repeatable.
function shuffled<T>(xs: T[], seed: number): T[] {
  const out = [...xs]
  let s = seed
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648
    const j = s % (i + 1)
    ;[out[i], out[j]] = [out[j] as T, out[i] as T]
  }
  return out
}

function withMergeAt(facts: SdlcFacts, itemId: string, when: Date): SdlcFacts {
  return {
    ...facts,
    events: facts.events.map((e) =>
      e.itemId === itemId && e.kind === "transition" && e.reason === "pull_request_merged"
        ? { ...e, at: when }
        : e,
    ),
  }
}

describe("computeTimeMetrics on the fixed fixture", () => {
  const { facts } = sdlcFixture()

  it("signalToMerged is the median of createdAt to first merge", () => {
    // FAC-3's re-merge is not a first merge: 47, 40, 90, 100.
    expect(computeTimeMetrics(facts, WINDOW).signalToMerged).toEqual({
      state: "value",
      value: 68.5,
      n: 4,
    })
  })

  it("leadTime is the median of first fix attempt start to first merge", () => {
    expect(computeTimeMetrics(facts, WINDOW).leadTime).toEqual({
      state: "value",
      value: 53.5,
      n: 4,
    })
  })

  it("signalToFirstAction skips items without an attempt", () => {
    // 4, 6, 6, 12, 10; FAC-5 (manual, no attempt) is excluded.
    expect(computeTimeMetrics(facts, WINDOW).signalToFirstAction).toEqual({
      state: "value",
      value: 6,
      n: 5,
    })
  })

  it("failedRecovery is failure to the next merge", () => {
    // FAC-3: 14:00 contract_failed to 15:30 re-merge.
    expect(computeTimeMetrics(facts, WINDOW).failedRecovery).toEqual({
      state: "value",
      value: 90,
      n: 1,
    })
  })

  it("scopes to a signal class", () => {
    const m = computeTimeMetrics(facts, WINDOW, { signalClass: "ci_failure" })
    expect(m.signalToMerged).toEqual({ state: "value", value: 70, n: 2 })
  })

  it("excludes an item whose first merge is before the window, even if it merges again inside", () => {
    // FAC-1 merges first on 01-01 (outside), then again inside the window: still excluded.
    const early = withMergeAt(facts, "FAC-1", new Date("2032-01-01T09:47:00.000Z"))
    const again: SdlcFacts = {
      ...early,
      events: [
        ...early.events,
        {
          itemId: "FAC-1",
          at: new Date("2032-01-04T09:00:00.000Z"),
          kind: "transition",
          fromState: "review",
          toState: "deploy",
          actor: "agent",
          reason: "pull_request_merged",
        },
      ],
    }
    const m = computeTimeMetrics(again, WINDOW)
    expect(m.signalToMerged.n).toBe(3)
    expect(m.signalToMerged.value).toBe(90)
  })

  it("a merge exactly at from is included and exactly at to is excluded", () => {
    const atFrom = withMergeAt(facts, "FAC-1", WINDOW.from)
    expect(computeTimeMetrics(atFrom, WINDOW).signalToMerged.n).toBe(4)
    const atTo = withMergeAt(facts, "FAC-1", WINDOW.to)
    expect(computeTimeMetrics(atTo, WINDOW).signalToMerged.n).toBe(3)
  })

  it("no merges in the window is no_data, not 0", () => {
    const empty = computeTimeMetrics(facts, {
      from: new Date("2031-12-01T00:00:00.000Z"),
      to: new Date("2031-12-02T00:00:00.000Z"),
    })
    for (const m of [empty.leadTime, empty.signalToMerged, empty.failedRecovery]) {
      expect(m.state).toBe("no_data")
      expect(m.value).toBeNull()
    }
  })

  it("input order does not matter", () => {
    const base = computeTimeMetrics(facts, WINDOW)
    for (const seed of [1, 7, 42, 99]) {
      const s: SdlcFacts = {
        ...facts,
        items: shuffled(facts.items, seed),
        events: shuffled(facts.events, seed),
        attempts: shuffled(facts.attempts, seed),
      }
      expect(computeTimeMetrics(s, WINDOW)).toEqual(base)
    }
  })

  it("equal event times give the same result in any order", () => {
    const same = new Date("2032-01-03T09:47:00.000Z")
    const tied: SdlcFacts = {
      ...facts,
      events: [
        ...facts.events,
        {
          itemId: "FAC-1",
          at: same,
          kind: "merge_approved",
          fromState: null,
          toState: null,
          actor: "founder",
          reason: null,
        },
      ],
    }
    const a = computeTimeMetrics(tied, WINDOW)
    const b = computeTimeMetrics({ ...tied, events: [...tied.events].reverse() }, WINDOW)
    expect(b).toEqual(a)
  })
})
