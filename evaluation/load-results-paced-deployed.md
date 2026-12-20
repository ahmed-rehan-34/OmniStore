# Placement workload results (deployed, paced as in Assignment 2)

Run 2026-12-20T10:45:46.304Z, commit a6a2333, Node v24.18.0, Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz.
Paced: each user sends one request every 10 s for 30 s, so Low/Normal/Peak = 1/10/50 requests/s. Placement service only: no sign-in, database or file transfer.

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances | Assignment 2 p95 target |
|---|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 30 | 0 | 215.9 | 324.1 | 1.0 | from Vercel | from Vercel | from Vercel | 500 ms: met |
| Normal | 100 | 300 | 0 | 207.5 | 240.3 | 9.9 | from Vercel | from Vercel | from Vercel | 800 ms: met |
| Peak | 500 | 1500 | 0 | 203.1 | 229.8 | 49.7 | from Vercel | from Vercel | from Vercel | 1200 ms: met |
