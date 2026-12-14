/// <reference types="node" />
// Runs the Placement endpoint locally, standing in for Vercel. Used by smoke.ts and load.ts.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import handler from "../api/placement/recommend";

export function loadEnv() {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

export function createPlacementServer() {
  return createServer((req, res) => {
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
  });
}
