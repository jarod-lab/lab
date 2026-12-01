import { createRoute } from "@tanstack/react-router"

import { PageHeader } from "../components/page-header"
import { EmptyState } from "../components/states"
import { appRoute } from "./app"

// A placeholder: the Intent screen replaces it (Phase 6, V14). It reads nothing from hq.
function IntentPlaceholder() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Intent" />
      <EmptyState title="Coming next" />
    </div>
  )
}

/** Intent: the goals and the newest spec (`/intent`). */
export const intentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/intent",
  component: IntentPlaceholder,
})
