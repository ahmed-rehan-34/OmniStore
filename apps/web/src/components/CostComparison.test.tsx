import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CostComparison } from "./CostComparison";

const summary = { fileCount: 3, omnistoreUsd: 0.4, allB2Usd: 0.5, allR2Usd: 0.8, allS3Usd: 4, pricesDated: "2026-12-13" };

test("shows every row, the savings and the price date", () => {
  const html = renderToStaticMarkup(<CostComparison summary={summary} />);
  for (const text of ["OmniStore placement", "Backblaze B2", "Cloudflare R2", "AWS S3", "3 files", "2026-12-13"])
    assert.ok(html.includes(text), text);
  assert.ok(html.includes("Saves 20.0% compared with the cheapest single provider"));
  assert.ok(html.includes("Saves 90.0% compared with AWS S3"));
});

test("an empty vault shows a hint instead of numbers", () => {
  const html = renderToStaticMarkup(<CostComparison summary={{ ...summary, fileCount: 0 }} />);
  assert.ok(html.includes("Upload a file"));
});
