// @vitest-environment jsdom
import { expectNoA11yViolations } from "@lab/ui/a11y"
import { fireEvent, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { HqError } from "../api/errors"
import { experimentFixture, promotionProposalFixture } from "../test/fixtures"
import { renderInRouter } from "../test/render"
import { TuningDecisionsSection, type TuningDecisionsProps } from "./tuning-decisions-section"

const HOSTILE = '<img src=x onerror="alert(1)">'

function props(over: Partial<TuningDecisionsProps> = {}): TuningDecisionsProps {
  return {
    experiments: [
      experimentFixture({ status: "awaiting_founder", awaitingFounder: true, widening: true }),
    ],
    proposals: [promotionProposalFixture({ evidence: "20 clean merges, 0 reopens" })],
    onKeep: vi.fn(),
    onRevert: vi.fn(),
    onApprove: vi.fn(),
    onDecline: vi.fn(),
    pending: null,
    ...over,
  }
}

describe("TuningDecisionsSection", () => {
  it("shows a keep-or-revert card and an earned-autonomy card with the amber count", async () => {
    const view = await renderInRouter(<TuningDecisionsSection {...props()} />)
    const region = view.getByRole("region", { name: /Tuning decisions/ })
    expect(region.querySelector("h2")?.textContent).toBe("Tuning decisions2")
    expect(region.querySelector("h2 span")?.className).toContain("bg-solar")
    const trial = within(region).getByRole("article", {
      name: "Fewer attempts a day · keep or revert",
    })
    expect(trial.textContent).toContain(
      "Trial finished, guardrails held, this widens what agents may do without you",
    )
    expect(within(trial).getByRole("button", { name: "Keep" })).toBeTruthy()
    expect(within(trial).getByRole("button", { name: "Revert" })).toBeTruthy()
    const promo = within(region).getByRole("article", { name: "GitHub issues · earned autonomy" })
    expect(promo.textContent).toContain("20 clean merges, 0 reopens")
    expect(within(promo).getByRole("button", { name: "Approve promotion" })).toBeTruthy()
    expect(within(promo).getByRole("button", { name: "Decline" })).toBeTruthy()
    await expectNoA11yViolations(view.container.innerHTML)
  })

  it("a revert_failed trial offers Revert only", async () => {
    const view = await renderInRouter(
      <TuningDecisionsSection
        {...props({ experiments: [experimentFixture({ status: "revert_failed" })], proposals: [] })}
      />,
    )
    expect(view.queryByRole("button", { name: "Keep" })).toBeNull()
    expect(view.getByRole("button", { name: "Revert" })).toBeTruthy()
  })

  it("each control calls up once with the card's id", async () => {
    const p = props()
    const view = await renderInRouter(<TuningDecisionsSection {...p} />)
    fireEvent.click(view.getByRole("button", { name: "Keep" }))
    fireEvent.click(view.getByRole("button", { name: "Revert" }))
    fireEvent.click(view.getByRole("button", { name: "Approve promotion" }))
    fireEvent.click(view.getByRole("button", { name: "Decline" }))
    expect(p.onKeep).toHaveBeenCalledExactlyOnceWith("exp-1")
    expect(p.onRevert).toHaveBeenCalledExactlyOnceWith("exp-1")
    expect(p.onApprove).toHaveBeenCalledExactlyOnceWith("proposal-promo-1")
    expect(p.onDecline).toHaveBeenCalledExactlyOnceWith("proposal-promo-1")
  })

  it("disables every control while a write is on its way", async () => {
    const view = await renderInRouter(<TuningDecisionsSection {...props({ pending: "exp-1" })} />)
    for (const b of view.getAllByRole("button"))
      expect((b as HTMLButtonElement).disabled).toBe(true)
  })

  it("says Nothing from Tuning waits for you, with no count", async () => {
    const view = await renderInRouter(
      <TuningDecisionsSection {...props({ experiments: [], proposals: [] })} />,
    )
    const region = view.getByRole("region", { name: "Tuning decisions" })
    expect(within(region).getByText("Nothing from Tuning waits for you")).toBeTruthy()
    expect(region.querySelector("h2 span")).toBeNull()
  })

  it("has its own loading and error states", async () => {
    const loading = await renderInRouter(
      <TuningDecisionsSection {...props({ load: { status: "loading" } })} />,
    )
    expect(loading.getByText(/Loading/)).toBeTruthy()
    expect(loading.queryAllByRole("article")).toEqual([])
    loading.unmount()
    const onRetry = vi.fn()
    const error = new HqError({ kind: "server", status: 500, message: "boom" })
    const failed = await renderInRouter(
      <TuningDecisionsSection {...props({ load: { status: "error", error, onRetry } })} />,
    )
    fireEvent.click(failed.getByRole("button", { name: /Try again|Retry/ }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("renders hostile text as text, shows a card's error, and uses no inline style", async () => {
    const view = await renderInRouter(
      <TuningDecisionsSection
        {...props({
          experiments: [experimentFixture({ status: "awaiting_founder", title: HOSTILE })],
          errors: { "exp-1": "Already decided." },
        })}
      />,
    )
    expect(view.container.querySelector("img")).toBeNull()
    expect(view.container.textContent).toContain(HOSTILE)
    expect(view.getByRole("alert").textContent).toBe("Already decided.")
    expect(view.container.querySelector("[style]")).toBeNull()
  })
})
