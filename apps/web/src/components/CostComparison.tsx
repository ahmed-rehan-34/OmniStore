import type { CostSummary } from "shared";
import { costRows, formatUsd, savingPercent } from "../lib/costs";

/** Modelled storage cost of the user's files against single-provider alternatives. */
export function CostComparison({ summary }: { summary: CostSummary }) {
  if (summary.fileCount === 0)
    return <p>Upload a file to see how placement compares with a single provider.</p>;

  const rows = costRows(summary);
  const widest = Math.max(...rows.map((row) => row.usd), Number.MIN_VALUE);
  const bestSingle = Math.min(summary.allB2Usd, summary.allR2Usd);
  const savings = [
    { label: "the cheapest single provider", value: savingPercent(bestSingle, summary.omnistoreUsd) },
    { label: "AWS S3", value: savingPercent(summary.allS3Usd, summary.omnistoreUsd) },
  ];

  return (
    <section aria-label="Estimated storage cost">
      <h3>Estimated storage cost</h3>
      <p>
        Across {summary.fileCount} {summary.fileCount === 1 ? "file" : "files"}, for each file's
        whole retention period.
      </p>
      {rows.map((row) => (
        <div key={row.key} style={{ margin: "10px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontWeight: row.key === "omnistore" ? 700 : 400 }}>{row.label}</span>
            <span>{formatUsd(row.usd)}</span>
          </div>
          <div
            role="presentation"
            style={{
              height: 8,
              borderRadius: 4,
              background: "currentColor",
              opacity: row.key === "omnistore" ? 0.9 : 0.3,
              width: `${Math.max(2, (row.usd / widest) * 100)}%`,
            }}
          />
        </div>
      ))}
      {savings.map(
        (item) =>
          item.value !== null && (
            <p key={item.label}>
              {item.value >= 0
                ? `Saves ${item.value.toFixed(1)}% compared with ${item.label}.`
                : `Costs ${Math.abs(item.value).toFixed(1)}% more than ${item.label}.`}
            </p>
          ),
      )}
      <p>
        Modelled from list prices dated {summary.pricesDated}. Free tiers are ignored. This is an
        estimate, not an invoice.
      </p>
    </section>
  );
}
