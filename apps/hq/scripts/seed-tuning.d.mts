export { cookieHeaderFrom, isLoopback } from "./seed-work.mjs"

export interface TuningItem {
  issue: number
  title: string
  file: string
  daysAgo: number
  hour: number
  triage: number
  plan: number
  attempt: number
  review: number
  sendBacks: number
  cost: number
}
/** The extra items, spread over the last six days. */
export const TUNING_ITEMS: readonly TuningItem[]
/** Copies of the hq constants the settle time derives from. */
export const HQ_DEPLOY_GRACE_MINUTES: number
export const HQ_VERIFY_WINDOW_HOURS: number
/** Minutes after a merge by which the verification sweep finishes the item. */
export const SETTLED_AFTER_MINUTES: number
/** The issue numbers of the extra items (seed-work.mjs uses 101 to 110). */
export const TUNING_ISSUES: readonly number[]

export interface TuningSeedResult {
  /** The issue numbers of the extra items this run built, and the ones it found. */
  built: string[]
  found: string[]
  /** What `seedWork` did for the base board. */
  base: { built: string[]; found: string[] }
  warnings: string[]
  /** Every `METHOD /path` the script sent (not the base board's). */
  touched: string[]
  now: string
}

export function seedTuning(input: {
  baseUrl: string
  /** The Cookie header value of a founder's session. */
  cookie: string
  fetch?: typeof fetch
  repo?: string
  /** Seed a base url that is not this machine (work history is forever). */
  allowRemote?: boolean
  /** Sets hq's clock (an ISO time) so the rows spread over days; without it every row is at real time. */
  setClock?: (iso: string) => Promise<void>
}): Promise<TuningSeedResult>
