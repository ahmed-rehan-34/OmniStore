# Implementation and demonstration

OmniStore implements Track B: a cloud-hosted application with three logical services. The working vault and both storage providers are deployed at https://omni-store-olive.vercel.app.

## System

~~~mermaid
flowchart LR
  Browser["Browser: encrypt / decrypt"] --> Auth["Supabase Auth"]
  Browser --> Vault["Vault API"]
  Vault --> Placement["Placement API"]
  Vault --> DB["Supabase PostgreSQL"]
  Browser --> Storage["B2 or R2: encrypted objects"]
  Lifecycle["Lifecycle API"] --> DB
  Lifecycle --> Storage
  Cron["Daily Vercel schedule"] --> Lifecycle
~~~

| Component | Implemented responsibility |
| --- | --- |
| Browser | Sign-in, vault setup/unlock, encryption, transfers, ZIP export, cost panel |
| Vault | Token and owner checks, metadata, presigned URLs, HEAD confirmation, deletion |
| Placement | Cost comparison by encrypted size, retention and expected total downloads |
| Lifecycle | Expiry, failed-deletion retry, interrupted-deletion recovery and abandoned-upload cleanup |
| Supabase | Authentication, vault records, file metadata and wrapped keys |
| B2 / R2 | One ciphertext copy per file; no plaintext filenames or encryption keys |

Vault calls Placement through its protected HTTP API. The three services use separate serverless handlers within one Vercel project. Functions are deployment/scaling units; this prototype does not use three independently managed projects.

## Cleanup policy

The API issues download URLs only while a file is available and before its retention deadline. Issued URLs last up to five minutes unless storage deletion invalidates them first. Lifecycle marks overdue files expired, recovers deleting rows unchanged for 15 minutes, and expires pending uploads created at least 24 hours ago. It deletes the object before removing metadata and the associated wrapped key. Failures preserve metadata as delete_failed for another pass.

The production allowlist is b2,r2. Local experiments explicitly use minio. Daily execution is at 03:00 UTC (08:00 Pakistan time), with Hobby allowing execution anywhere within that UTC hour. The batch cap is 50 candidates; the default start-work budget is 8 seconds. Larger queues can take multiple daily passes. Recent uploads and active deletions are excluded.

## Assignment 3 evidence

| Requirement | Evidence |
| --- | --- |
| Working workflow, communication, persistence | [Production workflow log](../evaluation/evidence/production-workflow.json), [vault screenshot](../evaluation/evidence/vault-live.png) |
| Real cloud resources | Vercel functions, Supabase, B2 and R2; [deployment instructions](deployment.md) |
| Low / Normal / Peak workload | [Measured local Placement results](../evaluation/load-results-paced-local.md) |
| Elasticity and release of resources | [Local manual 1 → 2 → 1 replica experiment](../evaluation/evidence/local-scaling.json) |
| Update and rollback | [Deployment operation records](../evaluation/evidence/deployment-operations.json) |
| Failure and recovery | [Stopped-container experiment](../evaluation/evidence/lifecycle-operations.json) |
| Cloud expiry and recovery | [Authenticated cleanup check](../evaluation/evidence/production-cleanup.json), [registered schedule](../evaluation/evidence/scheduler.json) |
| Economics and revenue | [Assignment 2 comparison and implementation validation](../evaluation/economics.md) |

All workload and scaling experiments are local to avoid paid cloud peak testing. Cloud checks use a few small disposable files. Local results demonstrate measured process behaviour; they do not establish cloud peak capacity or cloud autoscaling. The local-measurement substitution and its limits must be stated to the evaluator; acceptance remains the instructor's decision.

The daily schedule is registered and its authenticated endpoint has been exercised manually. A timer-fired daily run has not yet been observed in the recorded evidence.

## Demonstration order

1. Ahmed: sign in, unlock, upload a synthetic file, show storage choice, download it and export a ZIP. Explain browser encryption and the unencrypted ZIP notice.
2. Armaghan: explain Vault → Placement communication, Supabase metadata and root Vercel deployment. Show health and protected routes.
3. Murshad: show the daily schedule, cleanup policy, and the recorded outage/recovery and update/rollback operations.
4. Hamza: present local workload/scaling results, resource measurements, cost comparison and the revenue model. Explain why local latency and modelled bills are different kinds of evidence.
5. Finish with single-copy availability, daily cleanup delay, passphrase recovery limitations and differences from the original proposal.

## Submission handoff

Source, configuration, deployment instructions, measured results, logs and screenshots are in this repository. Rehearse the workflow together and keep the deployment accessible for evaluation. Use synthetic files and a demo account whose credentials are shared privately. Confirm the submission deadline, allowed duration and final upload format with the course instructor.

Compared with the proposal: two live storage providers are used; S3 is a cost baseline; migration is a small local copy/verification demo, not live metadata-aware migration; billing and replication remain outside scope. Workload elasticity is demonstrated manually on local processes rather than paid cloud peak experiments.
