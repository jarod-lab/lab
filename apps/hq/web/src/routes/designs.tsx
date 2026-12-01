import { createRoute } from "@tanstack/react-router"

import { PageHeader } from "../components/page-header"
import { EmptyState } from "../components/states"
import { appRoute } from "./app"

// A placeholder: the Designs screen replaces it (Phase 6, V15). It reads nothing from hq.
function DesignsPlaceholder() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Designs" />
      <EmptyState title="Coming next" />
    </div>
  )
}

/** Designs: replaces itself with the first design in review (`/designs`). */
export const designsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/designs",
  component: DesignsPlaceholder,
})
