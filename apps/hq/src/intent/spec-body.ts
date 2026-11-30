import { z } from "zod"

import {
  CHECK_METHODS,
  RISK_TIER_LABELS,
  SPEC_LIMITS,
  STEP_ROLES,
  type CheckMethod,
  type RiskTier,
  type StepRole,
} from "./constants"
import { checkMethodLabel } from "./progress"

export interface SpecCheck {
  key: string
  text: string
  method: CheckMethod
  detail?: string
}
export interface SpecStep {
  key: string
  text: string
  role: StepRole
  detail?: string
}
export interface SpecFields {
  outcome: string
  outOfScope: string[]
  riskTier: RiskTier
  riskNote: string
  checks: SpecCheck[]
  steps: SpecStep[]
}

const key = z
  .string()
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
// One line: the rendered layout is line based.
const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/)

const checkSchema = z
  .object({
    key,
    text: line(SPEC_LIMITS.line),
    method: z.enum(CHECK_METHODS),
    detail: line(SPEC_LIMITS.line).optional(),
  })
  .strict()
const stepSchema = z
  .object({
    key,
    text: line(SPEC_LIMITS.line),
    role: z.enum(STEP_ROLES),
    detail: line(SPEC_LIMITS.line).optional(),
  })
  .strict()

const unique = (items: { key: string }[]) => new Set(items.map((i) => i.key)).size === items.length

export const specFieldsSchema: z.ZodType<SpecFields> = z
  .object({
    outcome: z.string().min(1).max(SPEC_LIMITS.outcome),
    outOfScope: z.array(line(SPEC_LIMITS.line)).max(SPEC_LIMITS.outOfScope),
    riskTier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    riskNote: line(SPEC_LIMITS.note),
    checks: z
      .array(checkSchema)
      .min(1)
      .max(SPEC_LIMITS.checks)
      .refine(unique, "duplicate check keys"),
    steps: z.array(stepSchema).min(1).max(SPEC_LIMITS.steps).refine(unique, "duplicate step keys"),
  })
  .strict()

/** The pinned text layout: blocks separated by one blank line. */
export function renderSpecText(f: SpecFields): string {
  const blocks = [
    `Outcome: ${f.outcome}`,
    [
      "Acceptance checks:",
      ...f.checks.map((c, i) => `${i + 1}. ${c.text} (${checkMethodLabel(c.method, c.detail)})`),
    ].join("\n"),
    `Risk tier: ${RISK_TIER_LABELS[f.riskTier]}. ${f.riskNote}`,
  ]
  if (f.outOfScope.length > 0) blocks.push(`Out of scope: ${f.outOfScope.join("; ")}`)
  blocks.push(
    [
      "Planned steps:",
      ...f.steps.map((s, i) => `${i + 1}. ${s.text} (${s.role}${s.detail ? `, ${s.detail}` : ""})`),
    ].join("\n"),
  )
  return blocks.join("\n\n")
}

export function specBodyOf(f: SpecFields): { text: string } & SpecFields {
  return { text: renderSpecText(f), ...f }
}

/** Ok only when `body.text` is exactly the rendering of the fields it carries. */
export function parseSpecBody(
  body: unknown,
): { ok: true; fields: SpecFields } | { ok: false; reason: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, reason: "The spec body is not an object." }
  }
  const { text, ...rest } = body as Record<string, unknown>
  if (typeof text !== "string") return { ok: false, reason: "The spec body has no text." }
  const parsed = specFieldsSchema.safeParse(rest)
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues[0]?.message ?? "The spec fields are invalid." }
  }
  if (text !== renderSpecText(parsed.data)) {
    return { ok: false, reason: "The spec text does not match its fields." }
  }
  return { ok: true, fields: parsed.data }
}
