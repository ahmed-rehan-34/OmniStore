# OmniStore implementation plan

This is the practical build plan for the approved design. Detailed API and database decisions can be agreed as the relevant features are developed.

## 1. Application structure

The final instructions require at least three logically independent application services.

| Service | Responsibility | Lead |
| --- | --- | --- |
| Vault service | Authorize users, manage file metadata and issue upload/download URLs | Armaghan |
| Placement service | Compare eligible providers and return the estimated cheapest target | Hamza |
| Lifecycle service | Find expired files, delete stored objects and report failures | Murshad |

Ahmed builds the browser application that uses these services. Keep separate serverless entry points and demonstrate communication between the Vault and Placement services through an API. Explain the actual deployment/scaling boundaries during the demo.

The normal file flow is:

1. The user signs in and unlocks the vault in the browser.
2. The browser encrypts the file and filename.
3. The Vault service asks Placement for a provider and returns an upload URL.
4. The browser uploads encrypted bytes directly to storage; the backend confirms the upload and saves metadata.
5. For download, the backend authorizes access and the browser retrieves and decrypts the file.
6. Lifecycle removes expired objects and their live key records, retrying failed deletions.

Keep vault secrets in the browser and provider credentials on the backend. A file should only appear as available after its upload is confirmed.

## 2. Build order

| Stage | Work | Completion check |
| --- | --- | --- |
| Foundation | Set up React/TypeScript, backend functions, Supabase, local MinIO and environment configuration | Every member can run the initial project locally |
| Local workflow | Add sign-in, vault encryption, metadata and upload/download | A test file can be encrypted, uploaded, downloaded and decrypted correctly |
| Cloud integration | Connect B2 and R2, add the Placement API and deploy to Vercel | Both providers work and the selected provider/cost is visible |
| Remaining features | Add expiry, dashboard, export, a small migration demo and monitoring | Features work together; failed operations are visible and recoverable |
| Evaluation | Run workload experiments, operational scenarios and economic comparison | Results and demonstration evidence are ready |

Start small and integrate early. If time becomes tight, defer a third live provider and advanced storage tiers before cutting encryption, placement, expiry or the dashboard. Keep export and migration demonstrations small.

## 3. Checks during development

- Verify that downloaded plaintext matches the original, including files near the size limit.
- Reject modified encrypted files and incorrect vault passphrases.
- Ensure one user cannot access another user's files.
- Test uploads/downloads on each real provider, not just local storage.
- Confirm expired objects are removed; retry failed cleanup and account for stored versions.
- Verify exported files can be decrypted and migration preserves their contents.
- Keep prices dated and compare against both all-S3 and the cheapest eligible single provider. Report negative savings where they occur.
- Record differences between the submitted design and the implemented prototype.

## 4. Final-project requirements

The supplied Deliverable 3 instructions require a working, accessible application, source/configuration, deployment instructions and experimental evidence.

### Workload experiment

Run Low, Normal and Peak demand experiments. The assignment's proposed 10, 100 and 500 virtual users are a starting point. Record actual results rather than copying estimates from Assignment 2.

| Required measurement | Low | Normal | Peak |
| --- | --- | --- | --- |
| Users and requests processed | Pending | Pending | Pending |
| CPU utilization | Pending | Pending | Pending |
| Memory utilization | Pending | Pending | Pending |
| Instances or concurrent executions | Pending | Pending | Pending |
| Response time | Pending | Pending | Pending |
| Throughput | Pending | Pending | Pending |
| Estimated operating cost | Pending | Pending | Pending |

Save test settings, measurement sources, screenshots/logs and results. Explain scaling as load rises and falls, bottlenecks and resources that remain allocated. If hosted metrics are unavailable, use a clearly labelled local measurement supplement and explain the limitation. Controlled manual scaling is allowed by the instructions.

### Operational demonstrations

Demonstrate at least two scenarios:

1. Deploy a software update, verify the existing workflow still works and explain rollback.
2. Simulate a provider/service failure, show monitoring and safe error handling, then restore service.

For each, explain the effects on availability, reliability, security and cost. With one copy per file, rerouting a new upload does not recover an existing file at an unavailable provider.

### Economic validation

Compare Assignment 2 estimates with implemented resource usage and dated provider prices. Show Low/Normal/Peak costs, customer charges, proposed revenue and profitability assumptions. Separate infrastructure-provider charges, OmniStore revenue and end-user costs.

Published commercial pricing can support estimates when free tiers or local infrastructure are used. Keep modelled costs distinct from actual bills and distinguish storage-placement savings from total application operating cost.

## 5. Before submission

- Confirm the deadline, demonstration duration, provider access and spending limit.
- Keep the deployed application accessible and prepare test accounts/data.
- Add verified installation, configuration and deployment commands to the README.
- Prepare source/configuration, architecture explanation, workload results, two operational demonstrations and economic comparison.
- Save evidence with the tested commit and environment; use synthetic data and redact secrets.
- Rehearse with all four members, disclose remaining limitations and plan cloud-resource cleanup after evaluation.
