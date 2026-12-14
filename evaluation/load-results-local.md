# Placement workload results (LOCAL laptop measurement)

Run 2026-12-14T19:51:05.909Z, commit 19065a1, Node v24.14.1, 12th Gen Intel(R) Core(TM) i5-1245U.
Each user sends 20 requests one after another. Placement service only: no sign-in, database or file transfer.
The load generator shares the same machine. CPU is the server process, as % of one core.

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances |
|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 200 | 0 | 5.1 | 13.3 | 1617 | 13% | 61 MB | 1 process |
| Normal | 100 | 2000 | 0 | 24.0 | 71.3 | 3264 | 20% | 66 MB | 1 process |
| Peak | 500 | 10000 | 0 | 110.1 | 152.5 | 4355 | 18% | 79 MB | 1 process |
