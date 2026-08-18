# Vault compromise hardening

## Task

- Outcome: close the first three security-audit findings—unauthenticated audit amplification, unbounded agent-owned state growth, and replayable agent mutations—while documenting the exact guarantee provided when the Vault runtime and storage are fully controlled by an attacker.
- Invariants: master keys, API credentials, secret descriptions and secret values never cross the Vault boundary in plaintext; Vault never gains a decryption oracle; recipient ciphertext remains bound to API identity, secret ID and revision; an allowed retrieval is returned only after its audit event is durably committed.
- Security guarantee: compromise of an initialized Vault runtime, its persistent snapshot and its retrieval log does not by itself reveal master/API credentials or plaintext secret descriptions/values. This is a confidentiality guarantee, not a guarantee of availability, freshness, metadata confidentiality or audit integrity.
- Explicit non-guarantees: a hostile Vault may deny service, replay or roll back valid ciphertext, hide records, forge/delete server-local audit events and alter unauthenticated operational metadata. It observes API identity names/IDs, secret IDs, recipient graph, revisions, ciphertext sizes, timing and retrieval reasons. A Vault-hosted admin application is outside this guarantee because hostile JavaScript can steal the master key and plaintext before encryption.
- Credential-loss boundary: loss of one API credential permits decryption of every recipient ciphertext that the attacker can obtain now or captured previously, and authorizes that identity's agent operations until revocation; captured ciphertext remains decryptable after revocation. Loss of the master key is a full control-plane and confidentiality compromise because it derives all API credentials and decrypts every master envelope.
- In scope: failed-retrieval audit policy, source/actor throttling, audit rotation/bounds, pending-secret quotas, total-state limits, stale agent-mutation rejection, protocol/OpenAPI changes, operational configuration, tests and normative security documentation.
- Out of scope: protection from a Vault attacker who can replace trusted client binaries or admin-web assets; availability or honest audit under full Vault control; transparency logs; multi-admin/threshold master keys; automatic rotation of external provider credentials; hiding protocol metadata from the Vault endpoint.
- Validation: abuse tests for unauthenticated retrieval floods and quota exhaustion; replay tests across delete/recreate cycles; concurrent mutation tests; normal/race Go tests; TypeScript and shell tests; generated-schema check; an end-to-end assertion that Vault traffic contains ciphertext and operational metadata but no master/API credential or plaintext secret description/value.

## Decisions

| Decision | Options | Choice | Rationale |
| --- | --- | --- | --- |
| Failed-attempt audit | Durable event for every request / bounded security telemetry | Durably append only authenticated retrieval outcomes; count or sample invalid signatures in bounded, rate-limited telemetry | An attacker must not obtain an unauthenticated `fsync` and disk-growth primitive. `actor_trusted=false` events cannot provide trustworthy actor attribution anyway. |
| Allowed retrieval audit | Batch asynchronously / durable before response | Preserve synchronous durable append before ciphertext response | This is the one audit event coupled to a security-relevant server action and is an existing protocol invariant. |
| Audit storage | Unlimited JSONL / bounded rotation | Size-bounded rotation with explicit retention and backpressure behavior | Prevents eventual disk exhaustion during legitimate operation while keeping operational history predictable. |
| Request throttling | Actor only / source only / both | Source limit before signature verification, actor limit after verification | Source throttling protects expensive unauthenticated paths; actor throttling contains a lost or abusive API credential. |
| Agent storage control | Request-body limit only / layered quotas | Per-envelope limit, per-owner pending count/byte quota and global serialized-state cap | A body limit does not prevent an identity from accumulating many individually valid records. Limits must be derived from the 1 MiB client plaintext contract and have documented defaults. |
| Over-quota recovery | Reject every mutation / allow shrink operations | Reject agent growth while allowing owner DELETE and master-signed state reductions | Operators must be able to recover through the protocol rather than edit state files manually. |
| Mutation freshness | Timestamp plus nonce cache / signed expected state revision | Include the expected global state revision in agent PUT/DELETE bodies and enforce it in the existing atomic CAS | It prevents stale create/delete replay and lost updates without clocks or a new nonce database. An immediate identical retry remains harmless and idempotent. |
| Full Vault compromise claim | “Nothing bad happens” / scoped guarantee | State only the E2EE confidentiality guarantee and enumerate non-guarantees | Full server control cannot preserve availability, freshness, metadata secrecy or server-local audit honesty. |
| Transport wording | “No unencrypted data crosses the network” / distinguish secrets from metadata | State that credential and secret plaintext never crosses; protocol metadata remains visible to Vault and needs TLS against network observers | Current requests expose actor/secret IDs, reasons, sizes and timing by design. |

## Acceptance Criteria

1. Invalid or unknown signatures cannot cause an unbounded durable append or one `fsync` per request.
2. Both unauthenticated sources and authenticated actors receive deterministic throttling, with `429` behavior documented and tested.
3. One API identity cannot make the snapshot exceed its configured pending-object or byte quota; no combination of identities can exceed the global state cap.
4. A state above a newly introduced limit can still be reduced through owner DELETE or a smaller master-signed replacement.
5. Replaying a captured agent PUT after delete, or DELETE against a later incarnation with the same secret revision, fails because the signed expected state revision is stale.
6. Existing idempotent retries against the same current state remain successful and do not create additional records.
7. Security documentation never implies that a hostile Vault is harmless: it gives the precise confidentiality guarantee, lists visible metadata and states the rollback/DoS/audit limitations.
8. Documentation identifies API credential loss as compromise of that identity’s historical and current grants, and master-key loss as total compromise requiring Vault and external-secret recovery procedures.

## Actual Decisions

| Reason for Revision | Before | After | Scope Impact |
| --- | --- | --- | --- |
