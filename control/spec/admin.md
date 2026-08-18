# Keyhort v1 — browser admin и admin MCP

Admin clients — единственные management-компоненты, которые получают `master_key`.
Они выполняют crypto и state transformations локально и отправляют в Vault только
public keys, IDs, signatures и ciphertexts.

## 1. Компоненты и общий core

Обязательные admin interfaces:

- `admin-web`: статический Vite + Vue browser client;
- `keyhort-admin-mcp`: full-authority local stdio MCP server;
- `admin-swagger`: raw Vault OpenAPI explorer с инструкцией, но без crypto workflow.

`admin-web` и `admin-mcp` используют одну portable TypeScript-реализацию
`packages/admin-core`. Отдельного admin daemon и `/local/*` API нет.

```mermaid
flowchart LR
    UI["admin-web"] --> CORE["shared admin-core"]
    MCP["admin-mcp"] --> CORE
    CORE --- MASTER["master_key in client memory"]
    CORE -->|"signed encrypted Vault API"| VAULT["Keyhort Vault"]
    SWAGGER["admin-swagger"] -.->|"documents raw protocol"| VAULT

    classDef private fill:#ffd8dc,stroke:#c33,color:#111
    class MASTER private
```

Browser и MCP имеют независимые in-memory sessions. Master очищается best effort
при disconnect и теряется при reload/завершении процесса; JavaScript runtime не даёт
гарантии физического zeroization всех копий в GC memory.

Browser Admin хранит до 10 последних успешно подключённых Vault origins в browser
`localStorage`, подставляет самый свежий при следующем открытии и помечает его как
`latest`. Master keys и API credentials в persistent browser storage не пишутся.

## 2. Connect, bootstrap и unlock

Admin client начинает с Vault HTTP(S) origin и делает unsigned `GET /v1/state`:

- `200` с `Keyhort-Vault-Initialized: false` означает пустой Vault;
- `401` означает инициализированный Vault, который требует master signature;
- остальные ответы считаются ошибкой подключения.

Bootstrap локально создаёт random 32-byte `master_key`, выводит signing/data keys и
отправляет первый signed empty-state PUT с единственным private-derived значением —
master public key. Master возвращается admin interface один раз.

Unlock принимает encoded master локально, делает master-signed state GET, полностью
валидирует public identities, decrypt-ит все payloads и проверяет recipient graph.
Неудачная подпись, decrypt или validation не открывает session.

Online master rotation не входит в v1: это новый Vault и полная re-encryption.

## 3. Admin operations

| Core operation | Browser UI | MCP tool |
| --- | --- | --- |
| status | Session screen | `admin_status` |
| connect/disconnect | Vault URL/change Vault | `admin_connect`, `admin_disconnect` |
| bootstrap | Initialize Vault | `admin_bootstrap` |
| unlock | Master form | `admin_unlock` |
| view | Identity names/IDs, descriptions, recipients, pending | `admin_get_state` |
| create API key | Create named identity | `admin_create_api_key` |
| rename API key | Rename identity | `admin_rename_api_key` |
| revoke API key | Revoke identity | `admin_revoke_api_key` |
| upsert secret | Secret form | `admin_upsert_secret` |
| delete secret | Delete action | `admin_delete_secret` |

- API key creation requires a unique short purpose name, generates a random ID,
  deterministically derives its credential, adds the name/signing public key and
  returns the credential once. UI and MCP show name as the primary label; technical
  ID remains visible for cryptographic addressing.
- Revocation removes the identity and rebuilds every affected recipient envelope.
- Existing secret update without `value` preserves its current plaintext value;
  creation requires `value`, including when the desired value is an empty string.
- Pending secret is decrypted locally through the master-derived owner API key and
  adopted into the normal master/recipient graph. Owner metadata grants no access.
- State reads return descriptions and access metadata, but never return an existing
  secret value. Full parity does not add a `get_secret_value` operation.
- Browser Admin reads the latest bounded audit page through master-signed
  `GET /v1/audit` and shows identity name, secret ID, result and reason. This
  observability view is read-only and contains no secret value or ciphertext.
- Every mutation fetches, validates, decrypts, edits, re-encrypts and atomically PUTs
  the full snapshot. Partial master management endpoints do not exist.

## 4. Read–modify–write

```mermaid
sequenceDiagram
    participant A as admin-core + master
    participant V as Vault

    A->>V: master-signed GET /v1/state
    V-->>A: encrypted snapshot revision N
    A->>A: validate + decrypt complete graph
    A->>A: edit + fresh nonces + revision N+1
    A->>V: master-signed PUT /v1/state
    alt current revision is N
        V-->>A: 200 revision N+1
    else concurrent update
        V-->>A: 409
        A->>A: stop; do not merge automatically
    end
```

Before mutation admin-core checks format, revisions, uniqueness, references, derived
public keys, all master/catalog/value payloads and recipient equality. An untrusted
snapshot is never repaired silently.

## 5. Browser and transport boundary

`admin-web` is a trusted static artifact. It must not be served by a Vault that is
treated as capable of serving malicious JavaScript: substituted code could read the
master before encryption. Deployment supplies the bundle from a trusted local or
remote origin.

Direct browser access is cross-origin whenever scheme, host or port differs. Vault
therefore handles unsigned `OPTIONS` preflight and allows origins configured through
`KEYHORT_VAULT_CORS_ORIGINS`. CORS only enables browser transport; Ed25519 signatures
remain authorization.

HTTP and HTTPS are both protocol-valid. Without TLS a network observer sees metadata
and an active intermediary can block/replay traffic, but master, API credentials,
descriptions and values still do not cross the Vault boundary in plaintext.

## 6. Full-authority MCP risk

Admin MCP intentionally has complete UI parity. Consequently master keys, issued API
credentials and plaintext values supplied to `admin_upsert_secret` can appear in MCP
requests, results, client logs and transcripts. Enabling the server grants the model
administrator authority; this is an explicit accepted risk, not a confidentiality
guarantee.

MCP stdout contains only JSON-RPC. Diagnostics go to stderr. Tool schemas reject
unknown fields and destructive operations carry MCP destructive annotations.

## 7. Failure rules

- Probe/signature/decrypt/validation failure changes neither local unlock state nor Vault.
- Failed Vault update does not return a newly generated API credential as successful.
- Any recipient re-encryption failure cancels the complete mutation.
- `409` is surfaced without automatic merge or retry against changed state.
- Losing master means losing management and recovery of encrypted contents.

## 8. Acceptance criteria

1. Browser UI and admin MCP consume the same `admin-core`; no admin daemon is required.
2. Both clients distinguish empty/initialized Vault and support full operation parity.
3. Bootstrap sends only master public key and encrypted state to Vault.
4. Unlock requires signed read plus complete local validation.
5. Master/API credentials/plaintext values never appear in Vault requests, state or logs.
6. Admin MCP deliberately accepts/returns sensitive admin material and documents that risk.
7. Every mutation is a validated full-snapshot replacement with no automatic merge.
8. Browser preflight permits only configured origins and all real authorization is signed.
9. Admin accepts pending secrets without granting access through owner metadata.
10. Stable protocol vectors prove KDF, signing, canonical JSON and XChaCha compatibility.
