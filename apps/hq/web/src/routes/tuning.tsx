import { createRoute } from "@tanstack/react-router"

import { PageHeader } from "../components/page-header"
import { appRoute } from "./app"

// A placeholder: Task 15 replaces it with the Tuning screen (containers/tuning.tsx). It reads and
// writes nothing, so the route and its nav entry can land first.
function TuningStub() {
  return <PageHeader title="Tuning" subtitle="Every knob is versioned config" />
}

/** Tuning (`/tuning`). */
export const tuningRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/tuning",
  component: TuningStub,
})
