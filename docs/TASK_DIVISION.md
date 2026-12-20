# OmniStore responsibilities

## Implementation ownership

| Member | Responsibility |
| --- | --- |
| Ahmed Rehan Tauseef (531185) | Frontend, browser encryption, export, integration verification and Vercel deployment |
| Armaghan Mahmood Shams (510059) | Vault APIs, authentication/metadata integration, schema and storage provider integration |
| Muhammad Hamza Khalid (501587) | Placement, dated prices, cost comparison, local workload results and economics |
| Murshad Aziz Butt (508792) | Lifecycle cleanup/recovery, local storage, monitoring and operational demonstrations |

Deployment is assigned to Ahmed. Module ownership describes responsibility, not exclusive authorship; members review and integrate one another's changes.

## Final handoff

| Member | Prepare and present |
| --- | --- |
| Ahmed | Live vault workflow, encrypted transfers, ZIP export and deployment access |
| Armaghan | API communication, owner isolation, database and cloud storage configuration |
| Hamza | Local Low/Normal/Peak and manual-scaling results; measured versus modelled cost |
| Murshad | Daily cleanup, stopped-container recovery and update/rollback evidence |
| Everyone | Review the final documents, rehearse, understand the complete system and confirm submission details |

The application is implemented. Cleanup, integration and operational evidence are recorded in the [implementation guide](implementation.md). Workload tests stay local; no paid peak-cloud experiment is planned.

Work on feature branches, keep credentials outside Git, and obtain another member's review before merging. Ahmed does not need to merge other members' PRs on their behalf. Shared API changes should be checked with the affected module owners.
