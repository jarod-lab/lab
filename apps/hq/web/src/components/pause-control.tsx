import { Button } from "@lab/ui/components/ui/button"
import { Input } from "@lab/ui/components/ui/input"
import { Label } from "@lab/ui/components/ui/label"
import { useId, useState } from "react"

import { ConfirmInline } from "./confirm-inline"

export interface PauseControlProps {
  paused: boolean
  /** When the pause that holds began (hq's time). */
  since: string | null
  /** hq's own clock, so "5m ago" never depends on the browser's; null names the time itself. */
  now?: string | null
  /** The pause's note, shown as text. */
  note?: string | null
  onPause(note?: string): void
  onResume(): void
  /** A write is on its way: nothing here can be clicked. */
  pending: boolean
  /** hq's refusal of the last write, in its own words. */
  error: string | null
}

export const PAUSE_EXPLANATION =
  "Stops new attempts and the next station of a running one. A station already running finishes. Resume from Runner and policy."
const NOTE_MAX = 500

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** `5m ago` against hq's clock; with no clock, the time itself in a fixed zone. */
function whenText(since: string, now: string | null | undefined): string {
  if (!now) return `${since.slice(0, 16).replace("T", " ")} UTC`
  const ms = Math.max(0, Date.parse(now) - Date.parse(since))
  if (ms < MINUTE) return "just now"
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m ago`
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ago`
  return `${Math.floor(ms / DAY)}d ago`
}

/**
 * The kill switch. Running: a coral `Pause all agents` that asks first (the first click sends
 * nothing). Paused: `Resume agents` and who and when. It sends only what its owner's callbacks
 * send, once per click; hq's refusal is shown in its own words and leaves the state alone.
 */
export function PauseControl({
  paused,
  since,
  now,
  note,
  onPause,
  onResume,
  pending,
  error,
}: PauseControlProps) {
  const id = useId()
  const [draft, setDraft] = useState("")

  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {paused ? (
        <>
          <Button type="button" className="min-h-touch px-4" disabled={pending} onClick={onResume}>
            Resume agents
          </Button>
          <p className="m-0 text-xs text-soft wrap-anywhere">
            {since ? `Paused ${whenText(since, now)} by a founder` : "Paused by a founder"}
          </p>
          {note ? <p className="m-0 text-xs text-muted-foreground wrap-anywhere">{note}</p> : null}
        </>
      ) : (
        <div className="flex min-w-0 max-w-full flex-col [&>button]:border-destructive [&>button]:text-destructive">
          <ConfirmInline
            label="Pause all agents"
            confirmLabel="Pause now"
            pending={pending}
            onConfirm={() => {
              const text = draft.trim()
              setDraft("")
              onPause(text === "" ? undefined : text)
            }}
          >
            <span className="mb-2 block">{PAUSE_EXPLANATION}</span>
            <Label htmlFor={`${id}-note`} className="mb-1 block">
              Note (optional)
            </Label>
            <Input
              id={`${id}-note`}
              className="min-h-touch"
              maxLength={NOTE_MAX}
              value={draft}
              disabled={pending}
              onChange={(event) => setDraft(event.target.value)}
            />
          </ConfirmInline>
        </div>
      )}
      {error ? (
        <p role="alert" className="m-0 text-xs text-destructive wrap-anywhere">
          {error}
        </p>
      ) : null}
    </div>
  )
}
