import type { SdlcRange } from "../../../src/metrics/constants"
import type { SdlcView } from "../api/schemas"

const BAR = 24
const GAP = 12
const HEIGHT = 96

/** The title and caption of the chart for a range: hourly buckets for 24 h, daily otherwise. */
export const chartTitle = (range: SdlcRange) =>
  range === "24h" ? "Items resolved per hour" : "Items resolved per day"

/**
 * Items resolved per bucket as inline SVG bars (one per bucket, the fill from a class), each with
 * its value as an aria-label, and a table with the same counts for a screen reader.
 */
export function ResolvedChart({ range, series }: { range: SdlcRange; series: SdlcView["series"] }) {
  const max = Math.max(1, ...series.map((b) => b.count))
  const width = Math.max(1, series.length) * (BAR + GAP) - GAP
  const title = chartTitle(range)
  return (
    <div className="flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        aria-label={`${title}: ${series.map((b) => `${b.label} ${b.count}`).join(", ")}`}
        className="h-28 w-full max-w-full"
        preserveAspectRatio="none"
      >
        <line className="stroke-border" x1={0} x2={width} y1={HEIGHT} y2={HEIGHT} strokeWidth={1} />
        {series.map((bucket, i) => {
          // Height is the count over the largest count: a bucket with none draws no bar at all.
          const h = (bucket.count / max) * HEIGHT
          return (
            <g
              key={bucket.start}
              role="graphics-symbol"
              aria-label={`${bucket.label}: ${bucket.count} resolved`}
            >
              {bucket.count === 0 ? null : (
                <rect
                  className="fill-primary"
                  x={i * (BAR + GAP)}
                  y={HEIGHT - h}
                  width={BAR}
                  height={h}
                  rx={2}
                />
              )}
            </g>
          )
        })}
      </svg>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Resolved</th>
          </tr>
        </thead>
        <tbody>
          {series.map((bucket) => (
            <tr key={bucket.start}>
              <th scope="row">{bucket.label}</th>
              <td>{bucket.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
