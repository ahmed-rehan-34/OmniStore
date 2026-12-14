/// <reference types="node" />
// Checks that the key and URL in .env work against the Placement endpoint.
// Run from the repo root: npx tsx evaluation/smoke.ts
import assert from "node:assert/strict";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import handler from "../api/placement/recommend";

for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

// Minimal stand-in for Vercel's request and response helpers
function serve(req: IncomingMessage, res: ServerResponse) {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const reply = Object.assign(res, {
      status(code: number) {
        res.statusCode = code;
        return reply;
      },
      json(body: unknown) {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
        return reply;
      },
    });
    handler(Object.assign(req, { body: JSON.parse(raw || "null") }) as never, reply as never);
  });
}

async function main() {
  const url = process.env.PLACEMENT_SERVICE_URL;
  const key = process.env.PLACEMENT_SERVICE_KEY;
  if (!url || !key) throw new Error("Set PLACEMENT_SERVICE_URL and PLACEMENT_SERVICE_KEY in .env");

  const { hostname, port } = new URL(url);
  const server = hostname === "localhost" ? createServer(serve) : null;
  if (server) await new Promise<void>((done, fail) => server.once("error", fail).listen(Number(port), done));

  const call = (serviceKey: string) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-service-key": serviceKey },
      body: JSON.stringify({ sizeBytes: 5_000_000, retentionDays: 30, expectedReads: 2 }),
    });

  try {
    const good = await call(key);
    assert.equal(good.status, 200, `expected 200, got ${good.status}: ${await good.clone().text()}`);
    console.log("PASS correct key:", await good.json());
    const bad = await call("wrong-key");
    assert.equal(bad.status, 401);
    console.log("PASS wrong key rejected (401)");
  } finally {
    server?.close();
  }
}

main().catch((error) => {
  console.error("FAIL:", error.message);
  process.exitCode = 1;
});
