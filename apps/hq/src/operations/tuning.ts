// Tuning operations. `replay_policy_change` (I31): a policy dry run over past incidents. The operation
// is handed the shipped `FOUNDER_DECISIONS` and passes it in: no file under data/ or tuning/ imports it.
import { z } from "zod"

import { PolicyUnreadable } from "../data/policy"
import { REPLAY_CHANGES_MAX, REPLAY_DAYS_MAX, replayPolicyChange } from "../data/replay"
import { FOUNDER_DECISIONS } from "../policy/founder-decisions"
import type { FounderDecisions } from "../policy/types"
import { SIGNAL_CLASSES } from "../policy/constants"
import type { ReplayRow } from "../tuning/replay"
import { unreadable } from "./autonomy"
import { defineOperation, type HqDeps, isoDate } from "./shared"
import { UNTRUSTED } from "./work-read"

const label = z.object({ before: z.string(), after: z.string() })

const row = z.object({
  itemId: z.string(),
  displayId: z.string(),
  title: z.string().describe("Plain text"),
  cls: z.enum(SIGNAL_CLASSES),
  at: isoDate.describe("When the item's newest fix attempt was requested"),
  outcome: z.enum(["done", "reopened", "stopped", "open"]),
  start: label.describe("The agent's own start: allowed or the refusal reason"),
  dispatch: label.describe("A start by policy"),
  merge: z
    .object({
      before: z.enum(["founder", "policy"]),
      after: z.enum(["founder", "policy"]),
      tier: z.enum(["tier1", "tier2", "tier3"]),
      reasons: z.array(z.string()),
    })
    .nullable(),
  what: z.string(),
}) satisfies z.ZodType<Omit<ReplayRow, "at"> & { at: string }>

export function replayOperations(deps: HqDeps, decisions: FounderDecisions = FOUNDER_DECISIONS) {
  const { db, now } = deps

  const replay_policy_change = defineOperation({
    name: "replay_policy_change",
    method: "POST",
    path: "/v1/tuning/replay",
    summary: "Replay a proposed policy change on past incidents, as a dry run",
    description:
      "Runs the recorded items of the last `days` days through the policy's own start and merge " +
      "rules, as they are and with the change, and reports what would have differed: starts " +
      "refused, starts by policy and merges that would have gone by policy instead of a founder, " +
      "with at most 50 example rows. No agent runs and no model is asked. A change the founders' " +
      "decisions or readiness refuse is not an error: `blocked` says why and nothing would change. " +
      "Settings the engine does not enforce (turn limit, timeout, headroom reserve) are listed in " +
      "`cannotReplay`. A class that is not connected has nothing to replay. Reads only: it " +
      "changes nothing. " +
      UNTRUSTED,
    permissions: { hq_run: ["read"] },
    input: z.object({
      changes: z
        .array(
          z.object({
            path: z
              .string()
              .max(100)
              .describe(
                "A setting: autonomy.<class>, attempts.*, headroomReservePercent, autoMerge.maxDiffLines",
              ),
            after: z.unknown().describe("The value to try"),
          }),
        )
        .min(1)
        .max(REPLAY_CHANGES_MAX),
      days: z
        .number()
        .int()
        .min(1)
        .max(REPLAY_DAYS_MAX)
        .default(30)
        .describe("How many days back to replay (default 30)"),
    }),
    output: z.object({
      days: z.number().int(),
      from: isoDate,
      to: isoDate,
      baseVersion: z.number().int().describe("The stored policy version replayed against"),
      evaluated: z.number().int().describe("Items the changed settings could touch"),
      headline: z.string(),
      blocked: z
        .object({
          message: z.string(),
          violations: z.array(
            z.object({ path: z.string(), rule: z.string(), message: z.string() }),
          ),
        })
        .nullable(),
      notes: z.array(z.string()),
      changes: z.array(z.object({ path: z.string(), before: z.unknown(), after: z.unknown() })),
      cannotReplay: z.array(z.string()),
      limits: z.string(),
      startsRefused: z.number().int(),
      startsNewlyAllowed: z.number().int(),
      dispatch: z.object({ allowedBefore: z.number().int(), allowedAfter: z.number().int() }),
      mergeByPolicyBefore: z
        .number()
        .int()
        .describe("Re-evaluated under the current policy, not measured"),
      mergeByPolicy: z.number().int(),
      mergeByPolicyLaterReopened: z.number().int(),
      mergeStaysFounder: z
        .object({
          total: z.number().int(),
          tiers: z.record(z.string(), z.number().int()),
          reasons: z.record(z.string(), z.number().int()),
        })
        .describe("Merges that still need a founder under the change, by tier and by reason"),
      rowsTotal: z.number().int(),
      rows: z.array(row).max(50),
    }),
    hints: { readOnly: true, idempotent: true },
    examples: [{ input: { changes: [{ path: "attempts.perDay", after: 5 }] } }],
    handler: async (input) => {
      try {
        const r = await replayPolicyChange(db, {
          changes: input.changes,
          days: input.days,
          now: now(),
          decisions,
        })
        return {
          ...r,
          from: r.from.toISOString(),
          to: r.to.toISOString(),
          rows: r.rows.map((x) => ({ ...x, at: x.at.toISOString() })),
        }
      } catch (error) {
        if (error instanceof PolicyUnreadable) {
          throw unreadable(error, "A founder has to repair the stored policy on the Runner screen.")
        }
        throw error
      }
    },
  })

  return [replay_policy_change] as const
}
