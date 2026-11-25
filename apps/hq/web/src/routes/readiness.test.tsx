// @vitest-environment jsdom
import { expectNoA11yViolations } from "@lab/ui/a11y"
import { within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { createFakeHq } from "../test/fake-hq"
import { renderApp } from "../test/render"

describe("the readiness route (a placeholder until Task 12)", () => {
  it("/app/readiness says Coming next, sends nothing but the sidebar's read, and the nav marks it", async () => {
    const hq = createFakeHq()
    const app = await renderApp({ path: "/app/readiness", hq })
    expect(await app.findByRole("heading", { level: 1, name: "Readiness" })).toBeTruthy()
    expect(app.getByText("Coming next")).toBeTruthy()
    const nav = await app.findByRole("navigation", { name: "Primary" })
    const link = within(nav).getByRole("link", { name: /Readiness/ })
    expect(link.getAttribute("aria-current")).toBe("page")
    expect(link.getAttribute("href")).toBe("/app/readiness")
    // Not the not-found state, and no data of its own is asked for.
    expect(app.queryByText("Page not found")).toBeNull()
    await app.findByRole("progressbar", { name: "Eve spend cap left" })
    expect(hq.sent.every((s) => s.method === "GET")).toBe(true)
    expect(hq.sent.some((s) => s.path.startsWith("/v1/readiness"))).toBe(false)
    await expectNoA11yViolations(app.container.innerHTML)
  })
})
