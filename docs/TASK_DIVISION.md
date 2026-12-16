# OmniStore task division

Responsibilities follow the module ownership established in the assignments. Implementation is underway; each member owns the integration and verification of their module.

## Member responsibilities

| Member | Main responsibility | Deliverables |
| --- | --- | --- |
| Ahmed Rehan Tauseef (531185) | Frontend and browser encryption | Sign-in/unlock screens, vault UI, file encryption/decryption, upload/download flow and verified export |
| Armaghan Mahmood Shams (510059) | Backend and cloud deployment | Project setup, authentication, metadata database, file APIs, provider integration and Vercel deployment |
| Muhammad Hamza Khalid (501587) | Placement service and evaluation | Dated pricing data, cost engine, comparison dashboard, workload experiments and economic analysis |
| Murshad Aziz Butt (508792) | Lifecycle and operations | Local MinIO setup, expiry/deletion service, monitoring, migration demo and failure/recovery evidence |

Ahmed and Armaghan work together on the upload/download integration. Hamza and Armaghan connect the placement service to the file API. Murshad and Armaghan coordinate storage deletion and monitoring. Everyone tests their own work and helps with integration.

## Where each member works

| Member | Works in | Branch prefix |
| --- | --- | --- |
| Ahmed | `apps/web/` | `frontend/` |
| Armaghan | `api/vault/`, Supabase schema, deployment config | `backend/` |
| Hamza | `api/placement/`, pricing data, evaluation scripts | `placement/` |
| Murshad | `api/lifecycle/`, `docker-compose.yaml`, monitoring | `lifecycle/` |

Shared (agree changes with the team before editing): `shared/` (API types), `.env.example`, root `package.json`, `tsconfig*.json`, `README.md`.

## Suggested milestones

| Stage | Team outcome |
| --- | --- |
| 1. Foundation | Project setup, local services, authentication and agreed service responsibilities |
| 2. Local workflow | Encrypt, upload to MinIO, download and decrypt through the UI |
| 3. Cloud integration | Two public providers, placement decisions and a deployed application |
| 4. Feature completion | Dashboard, expiry, export, migration and monitoring |
| 5. Evaluation | Workload results, operational demonstrations, cost comparison and final rehearsal |

Use these as development stages. The original five-week outline is a guide; adjust it to the confirmed submission date.

## Working together

- Work on a feature branch and have another member review before merging.
- Agree on shared API inputs/outputs before connecting modules.
- Integrate regularly instead of waiting until each module is finished.
- Keep credentials private and use synthetic test files.
- Mark a task complete when it works with the rest of the application and has been checked.

## Final demonstration roles

Ahmed leads the user workflow and encryption explanation. Armaghan leads deployment and service interaction. Hamza presents workload results and economics. Murshad presents monitoring, expiry and recovery.

All four members contribute evidence, rehearse together and understand the complete system. The required demonstrations and measurements are listed in the [implementation plan](implementation.md).
