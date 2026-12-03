// Time metrics (I26): lead time, signal to merged, signal to first action and failed recovery.
// Pure: every function reads only its arguments, never a clock.
import { REWORK_DAYS } from "./constants"
import { medianOf, roundTo } from "./stats"
import { inWindow } from "./range"
import type { SdlcFacts, SignalClass } from "./types"

type Event = SdlcFacts["events"][number]
type Item = SdlcFacts["items"][number]

export interface TimeValue {
  state: "value" | "no_data"
  value: number | null
  n: number
}

export interface TimeMetrics {
  leadTime: TimeValue
  signalToMerged: TimeValue
  signalToFirstAction: TimeValue
  failedRecovery: TimeValue
}

export type Scope = { signalClass: SignalClass }

const MINUTE = 60_000
const DAY = 24 * 3_600_000

const isMerge = (e: Event) => e.kind === "transition" && e.reason === "pull_request_merged"

/** The items a scope keeps: all, or those whose signal source is the class. */
export function scopedItems(facts: SdlcFacts, scope?: Scope): Item[] {
  return scope ? facts.items.filter((i) => i.source === scope.signalClass) : facts.items
}

/**
 * An item's events in time order. Input order never matters: ties break on the state an event
 * enters, then its kind and reason, so equal times sort the same way for any input order.
 */
export function eventsByItem(facts: SdlcFacts): Map<string, Event[]> {
  const by = new Map<string, Event[]>()
  for (const e of facts.events) {
    const list = by.get(e.itemId)
    if (list) list.push(e)
    else by.set(e.itemId, [e])
  }
  const key = (e: Event) => `${e.toState ?? ""}|${e.kind}|${e.fromState ?? ""}|${e.reason ?? ""}`
  for (const list of by.values()) {
    list.sort(
      (a, b) => a.at.getTime() - b.at.getTime() || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0),
    )
  }
  return by
}

/** The item's first merge ever, or null. */
export function firstMerge(events: Event[] | undefined): Event | null {
  return events?.find(isMerge) ?? null
}

function summarize(minutes: number[]): TimeValue {
  const m = medianOf(minutes)
  return m === null
    ? { state: "no_data", value: null, n: 0 }
    : { state: "value", value: roundTo(m, 1), n: minutes.length }
}

const NO_FACTS = { state: "no_data", value: null, n: 0 } as const

export function computeTimeMetrics(
  facts: SdlcFacts,
  window: { from: Date; to: Date },
  scope?: Scope,
): TimeMetrics {
  const events = eventsByItem(facts)
  const items = scopedItems(facts, scope)

  const firstFixStart = new Map<string, number>()
  const firstAttemptStart = new Map<string, number>()
  for (const a of facts.attempts) {
    if (!a.startedAt) continue
    const t = a.startedAt.getTime()
    if (t < (firstAttemptStart.get(a.itemId) ?? Infinity)) firstAttemptStart.set(a.itemId, t)
    if (a.kind === "fix" && t < (firstFixStart.get(a.itemId) ?? Infinity)) {
      firstFixStart.set(a.itemId, t)
    }
  }

  const lead: number[] = []
  const signal: number[] = []
  const firstAction: number[] = []
  const recovery: number[] = []

  for (const item of items) {
    const list = events.get(item.id)
    // Only the FIRST merge counts: a later re-merge is a recovery, never a second lead time.
    const merge = firstMerge(list)
    if (merge && inWindow(merge.at, window)) {
      signal.push((merge.at.getTime() - item.createdAt.getTime()) / MINUTE)
      const fix = firstFixStart.get(item.id)
      if (fix !== undefined && fix <= merge.at.getTime()) {
        lead.push((merge.at.getTime() - fix) / MINUTE)
      }
    }

    if (inWindow(item.createdAt, window)) {
      const first = firstAttemptStart.get(item.id)
      if (first !== undefined) firstAction.push((first - item.createdAt.getTime()) / MINUTE)
    }

    // A change failure: a revert request or a contract failure within REWORK_DAYS of a merge.
    // Its recovery is the item's next merge after it; an unrecovered one adds no minutes.
    if (!list) continue
    for (const e of list) {
      const failed =
        e.kind === "revert_requested" ||
        (e.kind === "transition" && e.toState === "reopened" && e.reason === "contract_failed")
      if (!failed || !inWindow(e.at, window)) continue
      const prior = list.filter((m) => isMerge(m) && m.at.getTime() <= e.at.getTime())
      const last = prior[prior.length - 1]
      if (!last || e.at.getTime() - last.at.getTime() > REWORK_DAYS * DAY) continue
      const next = list.find((m) => isMerge(m) && m.at.getTime() > e.at.getTime())
      if (next) recovery.push((next.at.getTime() - e.at.getTime()) / MINUTE)
    }
  }

  return {
    leadTime: lead.length ? summarize(lead) : NO_FACTS,
    signalToMerged: signal.length ? summarize(signal) : NO_FACTS,
    signalToFirstAction: firstAction.length ? summarize(firstAction) : NO_FACTS,
    failedRecovery: recovery.length ? summarize(recovery) : NO_FACTS,
  }
}
