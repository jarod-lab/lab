import { describe, expect, it } from "vitest"

import { TIER_IDS } from "../policy/constants"
import { RISK_TIER_LABELS, RISK_TIERS } from "./constants"
import { parseSpecBody, renderSpecText, specBodyOf, type SpecFields } from "./spec-body"

const mock: SpecFields = {
  outcome: "A new workspace sees a short checklist on first load and finishes setup without help.",
  outOfScope: ["Email nudges", "Admin-configurable steps"],
  riskTier: 2,
  riskNote: "Core journey. Merge stays a founder approval.",
  checks: [
    { key: "first-load", text: "A new workspace sees the checklist on first load", method: "e2e" },
    {
      key: "progress-bar",
      text: "Completing a step updates the progress bar without a reload",
      method: "e2e",
    },
    {
      key: "dismiss",
      text: "The checklist can be dismissed and does not come back",
      method: "e2e",
    },
    {
      key: "activation",
      text: "Activation within 7 days reaches 50%",
      method: "metric",
      detail: "14 days",
    },
  ],
  steps: [
    { key: "design", text: "Finish the checklist design (v4)", role: "design agent" },
    {
      key: "component",
      text: "Build the checklist component",
      role: "builder",
      detail: "about 2 attempts",
    },
    { key: "e2e", text: "Add e2e tests for the three acceptance checks", role: "builder" },
    { key: "event", text: "Add an activation event", role: "builder" },
    { key: "verify", text: "Check activation after 14 days", role: "verifier" },
  ],
}

const MOCK_TEXT = [
  "Outcome: A new workspace sees a short checklist on first load and finishes setup without help.",
  "",
  "Acceptance checks:",
  "1. A new workspace sees the checklist on first load (e2e)",
  "2. Completing a step updates the progress bar without a reload (e2e)",
  "3. The checklist can be dismissed and does not come back (e2e)",
  "4. Activation within 7 days reaches 50% (verifier · goal metric · 14 days)",
  "",
  "Risk tier: Tier 2 · Core journeys. Core journey. Merge stays a founder approval.",
  "",
  "Out of scope: Email nudges; Admin-configurable steps",
  "",
  "Planned steps:",
  "1. Finish the checklist design (v4) (design agent)",
  "2. Build the checklist component (builder, about 2 attempts)",
  "3. Add e2e tests for the three acceptance checks (builder)",
  "4. Add an activation event (builder)",
  "5. Check activation after 14 days (verifier)",
].join("\n")

describe("renderSpecText", () => {
  it("renders the mock's spec exactly", () => {
    expect(renderSpecText(mock)).toBe(MOCK_TEXT)
  })

  it("omits the out of scope line when there is none", () => {
    const text = renderSpecText({ ...mock, outOfScope: [] })
    expect(text).not.toContain("Out of scope")
    expect(text).toContain("Core journey. Merge stays a founder approval.\n\nPlanned steps:")
  })
})

describe("parseSpecBody", () => {
  it("accepts the rendered body and refuses a body whose text differs by one character", () => {
    const body = specBodyOf(mock)
    expect(body.text).toBe(MOCK_TEXT)
    const ok = parseSpecBody(body)
    expect(ok).toEqual({ ok: true, fields: mock })
    const bad = parseSpecBody({ ...body, text: `${body.text}.` })
    expect(bad.ok).toBe(false)
    expect(parseSpecBody({ ...body, text: body.text.replace("Tier 2", "Tier 1") }).ok).toBe(false)
  })

  it("refuses what is not a body", () => {
    expect(parseSpecBody(null).ok).toBe(false)
    expect(parseSpecBody("text").ok).toBe(false)
    expect(parseSpecBody({ text: MOCK_TEXT }).ok).toBe(false)
  })

  it("duplicate step keys, 13 steps, 0 checks, a tier of 4, a role of 'janitor' and a key 'Not Kebab' are each refused", () => {
    const step = (key: string) => ({ key, text: "t", role: "builder" as const })
    const base = { ...mock }
    const parses = (f: SpecFields) => parseSpecBody(specBodyOf(f)).ok
    expect(parses(base)).toBe(true)
    expect(parses({ ...base, steps: [step("a"), step("a")] })).toBe(false)
    const thirteen = Array.from({ length: 13 }, (_, i) => step(`s-${i}`))
    expect(parses({ ...base, steps: thirteen })).toBe(false)
    expect(parses({ ...base, steps: thirteen.slice(0, 12) })).toBe(true)
    expect(parses({ ...base, checks: [] })).toBe(false)
    expect(parses({ ...base, riskTier: 4 as never })).toBe(false)
    expect(parses({ ...base, steps: [{ ...step("a"), role: "janitor" as never }] })).toBe(false)
    expect(parses({ ...base, steps: [step("Not Kebab")] })).toBe(false)
    expect(parses({ ...base, steps: [] })).toBe(false)
  })

  it("unknown extra keys in fields are refused", () => {
    const body = specBodyOf(mock)
    expect(parseSpecBody({ ...body, extra: 1 }).ok).toBe(false)
    const withStepExtra = {
      ...mock,
      steps: [{ ...mock.steps[0], sneaky: true }, ...mock.steps.slice(1)],
    }
    expect(parseSpecBody({ ...specBodyOf(mock), steps: withStepExtra.steps }).ok).toBe(false)
  })

  it("refuses a line that would break the layout", () => {
    const f = { ...mock, riskNote: "one\ntwo" }
    expect(parseSpecBody(specBodyOf(f)).ok).toBe(false)
  })
})

describe("risk tiers", () => {
  it("RISK_TIERS map to Phase 5's TIER_IDS (tier1 to tier3) and the labels are Tier 1 · Irreversible, Tier 2 · Core journeys, Tier 3 · Everything else", () => {
    expect(RISK_TIERS.map((n) => `tier${n}`)).toEqual([...TIER_IDS])
    expect(RISK_TIER_LABELS).toEqual({
      1: "Tier 1 · Irreversible",
      2: "Tier 2 · Core journeys",
      3: "Tier 3 · Everything else",
    })
  })
})
