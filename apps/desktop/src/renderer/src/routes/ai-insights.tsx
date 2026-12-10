/**
 * @purpose Register the AI interpretation page in the desktop shell.
 * @role    TanStack file route for previews and historical reports.
 * @deps    The renderer insight feature.
 * @gotcha  App data flows through the existing typed tRPC link.
 */

import { createFileRoute } from "@tanstack/react-router"
import { InsightsPage } from "../insights/InsightsPage"

export const Route = createFileRoute("/ai-insights")({
  component: InsightsPage,
})
