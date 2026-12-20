# Placement workload results (LOCAL laptop measurement, paced as in Assignment 2)

Run 2026-12-20T07:34:08.588Z, commit e381fe1, Node v24.11.1, Intel(R) Core(TM) i5-10210U CPU @ 1.60GHz.
Paced: each user sends one request every 10 s for 60 s, so Low/Normal/Peak = 1/10/50 requests/s. Placement service only: no sign-in, database or file transfer.
The load generator shares the same machine. CPU is the server process, as % of one core.

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances | Assignment 2 p95 target |
|---|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 60 | 0 | 3.0 | 20.0 | 1.0 | 1% | 77 MB | 1 process | 500 ms: met |
| Normal | 100 | 600 | 0 | 2.2 | 7.7 | 10.0 | 1% | 72 MB | 1 process | 800 ms: met |
| Peak | 500 | 3000 | 0 | 1.8 | 3.8 | 50.0 | 5% | 72 MB | 1 process | 1200 ms: met |
