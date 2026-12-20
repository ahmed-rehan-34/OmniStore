// Manual 1 -> 2 -> 1 replica experiment. All traffic is hardcoded to loopback.
import assert from "node:assert/strict";
import { fork, execFileSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createPlacementServer } from "./local-server";

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
const key = "local-scaling-fixture";
interface Stats { cpuMs: number; peakMb: number; handled: number }

if (process.argv[2] === "--worker") {
  process.env.PLACEMENT_SERVICE_KEY = key;
  let start = process.cpuUsage(), peakMb = 0, handled = 0;
  const timer = setInterval(() => { peakMb = Math.max(peakMb, process.memoryUsage().rss / 1e6); }, 25);
  const server = createPlacementServer();
  server.on("request", () => { handled++; });
  server.listen(Number(process.argv[3]), "127.0.0.1", () => process.send!("ready"));
  process.on("message", message => {
    if (message === "reset") { start = process.cpuUsage(); handled = 0; peakMb = process.memoryUsage().rss / 1e6; process.send!("reset"); }
    if (message === "stats") { const cpu = process.cpuUsage(start); process.send!({ cpuMs: (cpu.user + cpu.system) / 1000, peakMb, handled }); }
  });
  process.on("disconnect", () => { clearInterval(timer); server.close(); process.exit(0); });
} else {
  main().catch(err => { console.error("Local scaling failed:", err instanceof Error ? err.name : "UnknownError"); process.exitCode = 1; });
}

async function main() {
  const replicas: { child: ChildProcess; port: number }[] = [];
  const results: object[] = [];
  let passed = false, released = false, cursor = 0;
  const ask = async <T>(child: ChildProcess, message: string): Promise<T> => {
    const result = once(child, "message"); child.send(message); return (await result)[0] as T;
  };
  const startReplica = async (port: number) => {
    const child = fork(__filename, ["--worker", String(port)], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
    child.stderr?.resume();
    await once(child, "message"); replicas.push({ child, port });
  };
  const stopReplica = async () => { const replica = replicas.pop()!; const exited = once(replica.child, "exit"); replica.child.kill(); await exited; };
  const proxy = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const replica = replicas[cursor++ % replicas.length];
      const response = await fetch(`http://127.0.0.1:${replica.port}/api/placement/recommend`, {
        method: "POST", headers: { "content-type": "application/json", "x-service-key": key }, body: Buffer.concat(chunks), signal: AbortSignal.timeout(5000),
      });
      res.writeHead(response.status, { "content-type": "application/json" }); res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.writeHead(502); res.end(); }
  });
  try {
    await startReplica(3109);
    proxy.listen(3108, "127.0.0.1"); await once(proxy, "listening");
    for (const [name, users, count] of [["Low", 10, 1], ["Normal", 100, 1], ["Peak", 500, 2], ["Cooldown", 10, 1]] as const) {
      while (replicas.length < count) await startReplica(3110);
      while (replicas.length > count) { await stopReplica(); released = true; }
      for (const replica of replicas) await ask(replica.child, "reset");
      const started = performance.now(), times: number[] = []; let errors = 0;
      await Promise.all(Array.from({ length: users }, async (_, index) => {
        await sleep(started + index / users * 10000 - performance.now());
        const begin = performance.now();
        try {
          const response = await fetch("http://127.0.0.1:3108", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sizeBytes: 1048576, retentionDays: 30, expectedReads: 5 }), signal: AbortSignal.timeout(5000) });
          await response.arrayBuffer(); if (!response.ok) errors++;
        } catch { errors++; }
        times.push(performance.now() - begin);
      }));
      await sleep(10000 - (performance.now() - started));
      const seconds = (performance.now() - started) / 1000;
      const stats = await Promise.all(replicas.map(r => ask<Stats>(r.child, "stats")));
      times.sort((a, b) => a - b);
      const row = { name, users, processed: users, errors, instances: replicas.length, durationSeconds: Number(seconds.toFixed(2)), throughput: Number((users / seconds).toFixed(1)), p95Ms: Number(times[Math.ceil(times.length * .95) - 1].toFixed(1)), cpuPercentOfOneCore: Number((stats.reduce((n, s) => n + s.cpuMs, 0) / (seconds * 10)).toFixed(1)), peakMemoryMb: Number(stats.reduce((n, s) => n + s.peakMb, 0).toFixed(1)), requestsPerReplica: stats.map(s => s.handled) };
      assert.equal(errors, 0); assert.equal(stats.reduce((n, s) => n + s.handled, 0), users);
      results.push(row); console.log(JSON.stringify(row));
    }
    assert(released && replicas.length === 1); passed = true;
  } finally {
    proxy.close(); proxy.closeAllConnections();
    while (replicas.length) await stopReplica();
    mkdirSync("evaluation/evidence", { recursive: true });
    writeFileSync("evaluation/evidence/local-scaling.json", JSON.stringify({ at: new Date().toISOString(), commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), passed, environment: "localhost only; manual scaling; Placement only; 10 seconds per level", cpuAndMemoryScope: "replica processes only; proxy and generator excluded; same machine", peakReplicaReleasedDuringCooldown: released, results }, null, 2) + "\n");
  }
}
