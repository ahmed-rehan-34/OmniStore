/// <reference types="node" />
// Workload experiment for the Placement service: Low (10), Normal (100), Peak (500) virtual users.
// Run from the repo root:  npx tsx evaluation/workload.ts
// Reads PLACEMENT_SERVICE_URL and PLACEMENT_SERVICE_KEY from .env.
//  - URL on localhost: starts the handler in this process (local supplement; CPU and memory
//    include the load generator, so they are an upper bound).
//  - Any other URL: measures the deployed endpoint. Client-side numbers only; copy CPU, memory
//    and concurrent executions from the Vercel dashboard for the same time window.
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import handler from "../api/placement/recommend";

for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const LEVELS = [
  { name: "Low", users: 10 },
  { name: "Normal", users: 100 },
  { name: "Peak", users: 500 },
];
const REQUESTS_PER_USER = 10;

function serve(req: IncomingMessage, res: ServerResponse) {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const reply = Object.assign(res, {
      status(code: number) { res.statusCode = code; return reply; },
      json(body: unknown) {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
        return reply;
      },
    });
    handler(Object.assign(req, { body: JSON.parse(raw || "null") }) as never, reply as never);
  });
}

function pct(sorted: number[], p: number) {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function randomFile() {
  const mb = [1, 5, 20, 50, 100][Math.floor(Math.random() * 5)];
  return {
    sizeBytes: mb * 1_048_576,
    retentionDays: [7, 30, 90, 365][Math.floor(Math.random() * 4)],
    expectedReads: Math.floor(Math.random() * 20),
  };
}

async function main() {
  const url = process.env.PLACEMENT_SERVICE_URL;
  const key = process.env.PLACEMENT_SERVICE_KEY;
  if (!url || !key) throw new Error("Set PLACEMENT_SERVICE_URL and PLACEMENT_SERVICE_KEY in .env");

  const { hostname, port } = new URL(url);
  const local = hostname === "localhost";
  const server = local ? createServer(serve) : null;
  if (server) await new Promise<void>((ok, bad) => server.once("error", bad).listen(Number(port), ok));

  const rows: string[] = [];
  try {
    for (const level of LEVELS) {
      const latencies: number[] = [];
      let errors = 0;
      let peakRss = 0;
      const cpu0 = process.cpuUsage();
      const sampler = setInterval(() => (peakRss = Math.max(peakRss, process.memoryUsage().rss)), 50);
      const start = performance.now();

      await Promise.all(
        Array.from({ length: level.users }, async () => {
          for (let i = 0; i < REQUESTS_PER_USER; i++) {
            const t0 = performance.now();
            try {
              const r = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-service-key": key },
                body: JSON.stringify(randomFile()),
              });
              await r.arrayBuffer();
              if (r.status !== 200) errors++;
            } catch {
              errors++;
            }
            latencies.push(performance.now() - t0);
          }
        }),
      );

      const seconds = (performance.now() - start) / 1000;
      clearInterval(sampler);
      const cpu = process.cpuUsage(cpu0);
      const cpuPct = ((cpu.user + cpu.system) / 1e6 / seconds / cpus().length) * 100;
      latencies.sort((a, b) => a - b);
      const total = level.users * REQUESTS_PER_USER;
      const row = {
        level: level.name,
        users: level.users,
        requests: total,
        errors,
        seconds: seconds.toFixed(2),
        throughput: (total / seconds).toFixed(0),
        p50: pct(latencies, 50).toFixed(1),
        p95: pct(latencies, 95).toFixed(1),
        p99: pct(latencies, 99).toFixed(1),
        cpu: local ? cpuPct.toFixed(1) : "see Vercel",
        mem: local ? `${(peakRss / 1048576).toFixed(0)} MB (${((peakRss / totalmem()) * 100).toFixed(1)}%)` : "see Vercel",
      };
      console.log(row);
      rows.push(
        `| ${row.level} | ${row.users} | ${row.requests} | ${row.errors} | ${row.throughput} | ${row.p50} | ${row.p95} | ${row.p99} | ${row.cpu} | ${row.mem} |`,
      );
    }
  } finally {
    server?.close();
  }

  const md = [
    "# Placement workload results",
    "",
    `Target: ${local ? "local in-process handler (supplement; CPU/memory include the load generator)" : url}`,
    `Run: ${new Date().toISOString()}. Each virtual user sends ${REQUESTS_PER_USER} requests one after another; file size, retention and reads are random.`,
    "",
    "| Load | Users | Requests | Errors | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | CPU % (all cores) | Peak memory |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    local
      ? "Limitation: this measures the cost engine only, on one machine. It says nothing about Vercel scaling, cold starts or concurrent executions."
      : "Add CPU, memory and concurrent executions from the Vercel dashboard for this run's time window.",
    "",
  ].join("\n");
  writeFileSync("evaluation/workload.md", md);
  console.log("\nWrote evaluation/workload.md");
}

main().catch((e) => {
  console.error("FAIL:", e.message);
  process.exitCode = 1;
});
