# Evaluation: workload, scaling and economics

All performance and scaling tests run locally. Cloud checks are limited to small functional tests, because a paid cloud peak experiment is outside the team's budget. These results cannot be presented as measured cloud capacity.

## Local workload

The [paced run](../evaluation/load-results-paced-local.md) tests the real Placement handler at 10, 100 and 500 virtual users. Each sends one request every ten seconds, giving 1, 10 and 50 requests/second for 60 seconds per level.

The 20 December run processed 60, 600 and 3,000 requests with no errors. It records latency, throughput, CPU, memory and process count on the measured machine. The generator shares the host; CPU and RSS cover the server process. Authentication, database and file transfer are excluded.

Repeat from the repository root:

~~~powershell
$env:PLACEMENT_SERVICE_URL = "http://localhost:3107/api/placement/recommend"
$env:PLACEMENT_SERVICE_KEY = "local-evaluation-only"
npx tsx evaluation/load.ts --paced
~~~

The key above is a local fixture shared only by the generator and its child server. Do not replace the URL with production or add --remote. [Earlier back-to-back stress results](../evaluation/load-results-local.md) remain historical results from a different machine and commit; do not combine their measurements with the new paced run.

## Local elasticity

~~~powershell
npx tsx evaluation/scaling.ts
~~~

The [manual scaling experiment](../evaluation/evidence/local-scaling.json) starts with one Placement process, starts a second at Peak, distributes requests through a local round-robin proxy, and terminates the second process on cooldown. Each level lasts ten seconds. It records users, processed requests, errors, replica count, latency, throughput, CPU, memory and per-replica request distribution.

Scaling is controlled manually by the experiment. Releasing a replica is confirmed by process exit. This demonstrates manual resource allocation and release on one machine; it does not measure Vercel autoscaling, additional physical capacity or availability across hosts. Proxy and generator usage are excluded from replica resource totals.

## Interpreting the results

At the paced load, requests are small and CPU is low. Variation between scenarios can reflect warm-up, scheduling and other work on the same host; a lower Peak latency does not prove better performance under arbitrary load. Doubling replicas also consumes more memory. This is an elasticity demonstration, not proof that two replicas improve latency or save money.

All local workload phases have zero additional cloud service usage. The required operating-cost estimate is provided separately by the commercial [economic model](../evaluation/economics.md): $60.44, $159.14 and $650.28 per month under the stated customer assumptions. These are hypothetical 40/300/1,500 customer populations, distinct from 10/100/500 virtual users. They are not costs incurred by these tests.

## Economics and evidence

The economic model compares Assignment 2 with the implemented Placement engine and separates infrastructure charges, OmniStore revenue, customer charges and labour. Its final section validates the assumptions against the actual deployment and published pricing.

The [live cost-panel screenshot](../evaluation/evidence/cost-comparison-live.png) shows modelled file-retention costs from actual file metadata. It is not a cloud invoice. [Integration evidence](../evaluation/evidence/production-workflow.json) records real encrypted transfers on B2/R2.

Do not claim a measured cloud instance count, cloud Peak latency, zero total bills or production availability guarantees. Explain the local substitution and obtain the evaluator's acceptance of that scope during the demonstration.
