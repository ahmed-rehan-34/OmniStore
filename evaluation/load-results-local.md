# Placement workload results (LOCAL laptop measurement)

Run 2026-12-14T19:56:22.637Z, commit 27dcd8b, Node v24.14.1, 12th Gen Intel(R) Core(TM) i5-1245U.
Each user sends 50 requests one after another. Placement service only: no sign-in, database or file transfer.
The load generator shares the same machine. CPU is the server process, as % of one core.

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances |
|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 500 | 0 | 5.9 | 16.6 | 1267 | 4% | 63 MB | 1 process |
| Normal | 100 | 5000 | 0 | 31.3 | 55.9 | 2783 | 3% | 67 MB | 1 process |
| Peak | 500 | 25000 | 0 | 141.2 | 470.1 | 2366 | 8% | 80 MB | 1 process |
