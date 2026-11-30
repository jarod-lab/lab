import { createHash } from "node:crypto"

import type { CheckMethod } from "./constants"
import type { SpecStep } from "./spec-body"

/** Integer 0..100 toward the target, clamped; null without a current value or a distance to cover. */
export function goalProgress(m: {
  baseline: number
  target: number
  current: number | null
}): number | null {
  if (m.current === null || m.baseline === m.target) return null
  const pct = ((m.current - m.baseline) / (m.target - m.baseline)) * 100
  return Math.min(100, Math.max(0, Math.round(pct)))
}

export function checkMethodLabel(method: CheckMethod, detail?: string): string {
  switch (method) {
    case "metric":
      return detail ? `verifier · goal metric · ${detail}` : "verifier · goal metric"
    case "manual":
      return "founder check"
    default:
      return method
  }
}

/** A stable uuid-shaped ref (8-4-4-4-12) for the work item a spec step becomes. */
export function stepItemRef(specId: string, stepKey: string): string {
  const h = createHash("sha256").update(`${specId}:${stepKey}`).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

const BODY_MAX = 300
const TITLE_MAX = 60

function cut(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`
}

/** The text of a work item made from a spec step; at most 300 characters. */
export function stepItemBody(
  spec: { title: string; slug: string },
  step: SpecStep,
  n: number,
  of: number,
): string {
  const owner = step.detail ? `${step.role}, ${step.detail}` : step.role
  const head = `Step ${n} of ${of} of spec "${cut(spec.title, TITLE_MAX)}" (${spec.slug}).`
  const body = `${head}\n\n${step.text}\n\nOwner: ${owner}.`
  return cut(body, BODY_MAX)
}
