import { agentEnv } from "@lab/env/agent"
import { postToSlack } from "../digest/nightly.js"
import { log } from "../log.js"
import { escapeMrkdwn } from "../slack/proposal-card.js"

/**
 * The one alert a tripped guardrail has: what `guardPushedBranch` sends when a push moved a refused
 * path, a tag, the default branch, or left a credential on the sandbox.
 *
 * @remarks
 * A log line first, always, so a finding is never silent; then a Slack post to the channel the
 * nightly digest already reads (`SLACK_DIGEST_CHANNEL_ID`, `postToSlack`, offline-safe through
 * `offlineMode`). No new environment variable and no new Slack permission. This is a fixed alert on
 * a tripped guardrail, not the notification rules of the policy (those stay "Recorded, not
 * enforced"). The detail is escaped for Slack mrkdwn (`escapeMrkdwn`): it names refs and paths an
 * attacker chooses. It never throws: a missing channel or a failed post is logged and returned from.
 */

interface Logger {
  error(message: unknown, ...details: unknown[]): void
  warn(message: unknown, ...details: unknown[]): void
}

export interface NotifyDeps {
  post?: typeof postToSlack
  channel?: () => string | undefined
  log?: Logger
}

/** A detail is cut so one alert is a message and not a wall of text. */
const DETAIL_CAP = 2500

const safely = (run: () => void): void => {
  try {
    run()
  } catch {
    // A logger that fails must not stop the alert.
  }
}

export async function notifyFounders(
  event: "guardrail_tripped",
  detail: string,
  deps: NotifyDeps = {},
): Promise<void> {
  const out = deps.log ?? log
  const post = deps.post ?? postToSlack
  // The detail carries names a hijacked implementer chooses (a branch, a tag, a path): Git allows
  // `<`, `>`, `&` and `|` in them, and Slack reads `<!channel>` and `<https://x|label>` as markup.
  // Cut it, then escape it, for the message and for its block; the log keeps the raw text.
  const text = `${event}: ${escapeMrkdwn(String(detail).slice(0, DETAIL_CAP))}`
  safely(() => out.error(`policy: ${event}`, detail))
  try {
    const channel = (
      deps.channel ?? (() => agentEnv("SLACK_DIGEST_CHANNEL_ID")?.trim() || undefined)
    )()
    if (channel === undefined || channel === "") {
      safely(() => out.warn("policy: the alert could not be sent (no digest channel)", event))
      return
    }
    await post({
      channel,
      text,
      blocks: [{ type: "section", text: { type: "mrkdwn", text } }],
    })
  } catch (error) {
    safely(() => out.warn("policy: the alert could not be sent", error))
  }
}
