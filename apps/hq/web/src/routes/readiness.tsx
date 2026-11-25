import { createRoute } from "@tanstack/react-router"

import { PageHeader } from "../components/page-header"
import { EmptyState } from "../components/states"
import { appRoute } from "./app"

/** A placeholder until the Readiness screen (Task 12): the nav entry and the route exist, nothing is read. */
function ReadinessPlaceholder() {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader title="Readiness" subtitle="can the factory safely work in this repo?" />
      <EmptyState
        title="Coming next"
        description="What each repo can reproduce, detect, verify and undo arrives with the next release."
      />
    </div>
  )
}

export const readinessRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/readiness",
  component: ReadinessPlaceholder,
})
