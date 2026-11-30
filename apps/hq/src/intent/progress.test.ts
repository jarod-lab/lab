import { describe, expect, it } from "vitest"

import { checkMethodLabel, goalProgress, stepItemBody, stepItemRef } from "./progress"

describe("goalProgress", () => {
  it("reproduces the mock's three cards", () => {
    expect(goalProgress({ baseline: 38, target: 50, current: 41 })).toBe(25)
    expect(goalProgress({ baseline: 93.5, target: 96, current: 94.2 })).toBe(28)
    expect(goalProgress({ baseline: 14, target: 5, current: 12 })).toBe(22)
  })

  it("rounds to the nearest integer", () => {
    expect(goalProgress({ baseline: 0, target: 100, current: 25.6 })).toBe(26)
    expect(goalProgress({ baseline: 0, target: 100, current: 25.4 })).toBe(25)
  })

  it("is clamped to 0 and 100 and null without a current value or with baseline equal to target", () => {
    expect(goalProgress({ baseline: 38, target: 50, current: 60 })).toBe(100)
    expect(goalProgress({ baseline: 38, target: 50, current: 30 })).toBe(0)
    expect(goalProgress({ baseline: 38, target: 50, current: null })).toBeNull()
    expect(goalProgress({ baseline: 40, target: 40, current: 40 })).toBeNull()
  })
})

describe("checkMethodLabel", () => {
  it("names each method", () => {
    expect(checkMethodLabel("e2e")).toBe("e2e")
    expect(checkMethodLabel("ci")).toBe("ci")
    expect(checkMethodLabel("reviewer")).toBe("reviewer")
    expect(checkMethodLabel("metric", "14 days")).toBe("verifier · goal metric · 14 days")
    expect(checkMethodLabel("manual")).toBe("founder check")
  })
})

describe("step items", () => {
  it("stepItemRef is stable, 36 characters of [0-9a-f-], and differs by step and by spec", () => {
    const ref = stepItemRef("spec-1", "build-it")
    expect(ref).toBe(stepItemRef("spec-1", "build-it"))
    expect(ref).toMatch(/^[0-9a-f-]{36}$/)
    expect(ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(stepItemRef("spec-1", "test-it")).not.toBe(ref)
    expect(stepItemRef("spec-2", "build-it")).not.toBe(ref)
  })

  it("stepItemBody is at most 300 characters even with a 200 character title", () => {
    const step = {
      key: "build-it",
      text: "x".repeat(200),
      role: "builder" as const,
      detail: "y".repeat(200),
    }
    const body = stepItemBody({ title: "t".repeat(200), slug: "s".repeat(40) }, step, 2, 5)
    expect(body.length).toBeLessThanOrEqual(300)
    expect(body).toContain("2 of 5")
    const short = stepItemBody(
      { title: "Onboarding checklist", slug: "onboarding-checklist" },
      { key: "k", text: "Build the checklist component", role: "builder" },
      2,
      5,
    )
    expect(short).toContain("Build the checklist component")
    expect(short).toContain("Onboarding checklist")
  })
})
