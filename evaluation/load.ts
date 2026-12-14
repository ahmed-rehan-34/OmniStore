/// <reference types="node" />
// Low / Normal / Peak workload against the Placement endpoint.
// Local:    npx tsx evaluation/load.ts
// Deployed: set PLACEMENT_SERVICE_URL, then npx tsx evaluation/load.ts --remote
import { execSync, fork } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { createPlacementServer, loadEnv } from "./local-server";

const LOADS = { Low: 10, Normal: 100, Peak: 500 }; // concurrent virtual users
const REQUESTS_PER_USER = 20;

interface Stats {
  cpuMs: number;
  peakRssMb: number;
}

// Child process: the server alone, so its CPU and memory exclude the load generator
function runServer(port: number) {
  let peak = 0;
  let start = process.cpuUsage();
  setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 50);
  process.on("message", (message) => {
    if (message === "reset") {
      start = process.cpuUsage();
      peak = process.memoryUsage().rss;
      process.send!("ready");
    } else if (message === "stats") {
      const used = process.cpuUsage(start);
      const rss = Math.max(peak, process.memoryUsage().rss);
      process.send!({ cpuMs: (used.user + used.system) / 1000, peakRssMb: rss / 1e6 });
    }
  });
  process.on("disconnect", () => process.exit(0));
  createPlacementServer().listen(port, () => process.send!("listening"));
}

async function main() {
  loadEnv();
  const url = process.env.PLACEMENT_SERVICE_URL;
  const key = process.env.PLACEMENT_SERVICE_KEY;
  if (!url || !key) throw new Error("Set PLACEMENT_SERVICE_URL and PLACEMENT_SERVICE_KEY in .env");

  const { hostname, port } = new URL(url);
  const local = hostname === "localhost";
  if (!local && !process.argv.includes("--remote"))
    throw new Error("This URL is not local. Agree with your team, then add --remote");

  const child = local ? fork(__filename, ["--server", port]) : null;
  const next = <T>() =>
    new Promise<T>((done, fail) => {
      child!.once("message", (m) => done(m as T));
      child!.once("exit", () => fail(new Error("Local server stopped. Is the port already in use?")));
    });
  const ask = <T>(message: string) => {
    const reply = next<T>();
    child!.send(message);
    return reply;
  };
  if (child) await next();

  const send = async (i: number) => {
    const started = performance.now();
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-service-key": key },
        body: JSON.stringify({ sizeBytes: 100_000 + (i % 100) * 1_000_000, retentionDays: 30, expectedReads: i % 10 }),
        signal: AbortSignal.timeout(30_000),
      });
      await response.arrayBuffer();
      return { ms: performance.now() - started, ok: response.ok };
    } catch {
      return { ms: performance.now() - started, ok: false };
    }
  };

  const rows: string[] = [];
  try {
    if (!(await send(0)).ok) throw new Error("Warm-up request failed. Run smoke.ts first");

    for (const [name, users] of Object.entries(LOADS)) {
      if (child) await ask("reset");
      const times: number[] = [];
      let errors = 0;
      const started = performance.now();
      await Promise.all(
        Array.from({ length: users }, async (_, user) => {
          for (let n = 0; n < REQUESTS_PER_USER; n++) {
            const result = await send(user * REQUESTS_PER_USER + n);
            times.push(result.ms);
            if (!result.ok) errors++;
          }
        }),
      );
      const seconds = (performance.now() - started) / 1000;
      const stats = child ? await ask<Stats>("stats") : null;
      times.sort((a, b) => a - b);
      const percentile = (p: number) => times[Math.ceil(times.length * p) - 1].toFixed(1);

      rows.push(
        `| ${name} | ${users} | ${times.length} | ${errors} | ${percentile(0.5)} | ${percentile(0.95)} | ${(times.length / seconds).toFixed(0)} | ${stats ? ((stats.cpuMs / 10 / seconds).toFixed(0)) + "%" : "from Vercel"} | ${stats ? stats.peakRssMb.toFixed(0) + " MB" : "from Vercel"} | ${local ? "1 process" : "from Vercel"} |`,
      );
    }
  } finally {
    child?.kill();
  }

  let commit = "unknown";
  try {
    commit = execSync("git rev-parse --short HEAD").toString().trim();
  } catch {}

  const report = [
    `# Placement workload results (${local ? "LOCAL laptop measurement" : "deployed"})`,
    "",
    `Run ${new Date().toISOString()}, commit ${commit}, Node ${process.version}, ${cpus()[0].model}.`,
    `Each user sends ${REQUESTS_PER_USER} requests one after another. Placement service only: no sign-in, database or file transfer.`,
    ...(local ? ["The load generator shares the same machine. CPU is the server process, as % of one core."] : []),
    "",
    "| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...rows,
  ].join("\n");
  writeFileSync(`evaluation/load-results-${local ? "local" : "deployed"}.md`, report + "\n");
  console.log(report);
}

if (process.argv[2] === "--server") runServer(Number(process.argv[3]));
else
  main().catch((error) => {
    console.error("FAIL:", error.message);
    process.exitCode = 1;
  });
