import { createRoute } from "@tanstack/react-router"

import { PageHeader } from "../components/page-header"
import { EmptyState } from "../components/states"
import { appRoute } from "./app"

// A placeholder: the Intent screen replaces it (Phase 6, V14). It reads nothing from hq.
function IntentSpecPlaceholder() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Intent" />
      <EmptyState title="Coming next" />
    </div>
  )
}

/** One spec (`/intent/<slug>`). */
export const intentSpecRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/intent/$specSlug",
  component: IntentSpecPlaceholder,
})
