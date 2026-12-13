import type { VercelRequest, VercelResponse } from "@vercel/node";
import { choosePlacement } from "./_lib/cost";
import { parseRequest } from "./_lib/validate";

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }

  let body: unknown;
  try {
    body = req.body; // Vercel throws here on malformed JSON
  } catch {
    return res.status(400).json({ error: "Invalid JSON" });
  }

  const parsed = parseRequest(body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });

  const placement = choosePlacement(parsed.file, parsed.exclude);
  if (!placement) return res.status(503).json({ error: "No eligible provider available" });

  return res.status(200).json(placement);
}
