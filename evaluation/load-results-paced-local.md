# Placement workload results (LOCAL laptop measurement, paced as in Assignment 2)

Run 2026-12-20T09:49:48.221Z, commit a6a2333, Node v24.18.0, Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz.
Paced: each user sends one request every 10 s for 30 s, so Low/Normal/Peak = 1/10/50 requests/s. Placement service only: no sign-in, database or file transfer.
The load generator shares the same machine. CPU is the server process, as % of one core.

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances | Assignment 2 p95 target |
|---|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 30 | 0 | 20.1 | 22.6 | 1.0 | 2% | 76 MB | 1 process | 500 ms: met |
| Normal | 100 | 300 | 0 | 19.0 | 20.3 | 10.0 | 2% | 71 MB | 1 process | 800 ms: met |
| Peak | 500 | 1500 | 0 | 17.4 | 18.9 | 50.0 | 6% | 73 MB | 1 process | 1200 ms: met |
