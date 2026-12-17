# Placement workload results (LOCAL laptop measurement, paced as in Assignment 2)

Run 2026-12-17T23:00:22.983Z, commit 12beb29, Node v24.14.1, 12th Gen Intel(R) Core(TM) i5-1245U.
Paced: each user sends one request every 10 s for 60 s, so Low/Normal/Peak = 1/10/50 requests/s. Placement service only: no sign-in, database or file transfer.
The load generator shares the same machine. CPU is the server process, as % of one core.

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances | Assignment 2 p95 target |
|---|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 60 | 0 | 3.5 | 7.6 | 1.0 | 0% | 74 MB | 1 process | 500 ms: met |
| Normal | 100 | 600 | 0 | 2.6 | 4.3 | 10.0 | 0% | 73 MB | 1 process | 800 ms: met |
| Peak | 500 | 3000 | 0 | 1.8 | 3.7 | 50.0 | 1% | 70 MB | 1 process | 1200 ms: met |
