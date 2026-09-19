# Keyhort: обзор системы

> Пятиминутная карта архитектуры, границ доверия и основных runtime-потоков.
> Документ объясняет систему, но не заменяет нормативный
> [`control/SPEC.md`](../../control/SPEC.md). При расхождении приоритет имеют
> контракты из [`control/spec/`](../../control/spec/README.md).

## Модель за 30 секунд

Keyhort доставляет credentials coding-агентам так, чтобы центральный Vault не
получал master key, API credentials, descriptions или values в plaintext.

Система состоит из трёх принципиально разных зон:

1. **Admin host** владеет `master_key`, локально расшифровывает полный state и
   управляет identities, secrets и grants.
2. **Vault** проверяет подписи, атомарно хранит encrypted snapshot, фильтрует
   recipient ciphertexts и пишет metadata-only retrieval audit.
3. **Agent host** владеет одним API credential, локально расшифровывает только свои
   grants и передаёт value выбранному child process через environment.

```mermaid
flowchart LR
    subgraph AdminHost["Trusted admin host"]
        AdminWeb["Browser Admin"]
        AdminMCP["Admin MCP"]
        AdminCore["admin-core"]
        Master[("master_key")]
        AdminWeb --> AdminCore
        AdminMCP --> AdminCore
        AdminCore --- Master
    end

    subgraph VaultHost["Vault host — content-untrusted"]
        Vault["Vault HTTP service"]
        Snapshot[("Encrypted snapshot")]
        Audit[("Retrieval audit")]
        Vault --- Snapshot
        Vault --> Audit
    end

    subgraph AgentHost["Agent host — trusted for granted values"]
        AgentMCP["Client MCP"]
        Inject["inject-env / getkey"]
        Client["Shared client"]
        Credential[("API credential")]
        Child["Child process"]
        AgentMCP --> Client
        Inject --> Client
        Client --- Credential
        Inject -->|"plaintext in selected env vars"| Child
    end

    AdminCore <-->|"signed state + ciphertexts"| Vault
    Client <-->|"signed catalog, retrieve, pending write"| Vault

    classDef sensitive fill:#ffd8dc,stroke:#c33,color:#111
    classDef encrypted fill:#dce7ff,stroke:#4675d8,color:#111
    class Master,Credential sensitive
    class Snapshot encrypted
```

Короткая формула системы:

```text
Admin encrypts and grants → Vault stores and filters → Agent decrypts and executes
```

## Что здесь является чем

| Компонент           | Интерфейс             | Ответственность                                          | Чего он намеренно не делает                              |
| ------------------- | --------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| `admin-web`         | Vue browser UI        | Bootstrap, unlock, identities, grants, audit             | Не имеет privileged backend и persistent master storage  |
| `admin-mcp`         | Local stdio MCP       | Полная parity с Browser Admin                            | Не скрывает риск sensitive MCP transcripts               |
| `admin-swagger`     | Static Swagger UI     | Показывает raw Vault HTTP contract                       | Не выводит keys, не encrypt-ит и не подписывает requests |
| `vault`             | HTTP service          | Signature gate, snapshot CAS, recipient filtering, audit | Не имеет private keys и не decrypt-ит payloads           |
| `client-mcp`        | CLI + local stdio MCP | Catalog и создание pending secrets                       | Не выдаёт существующие values модели                     |
| `client-inject-env` | CLI                   | Retrieve и запуск child с injected env                   | Не печатает value и не кэширует его                      |
| `getkey`            | Bash wrapper          | Короткий UX поверх `inject-env exec`                     | Не является отдельным protocol client                    |

## Главные security-инварианты

- `master_key` не покидает admin trust boundary: приложение держит его в session
  memory, а за долговременное хранение отвечает оператор.
- API credential показывается admin один раз, затем provision-ится на agent host и
  **не отправляется Vault как bearer token**: из него локально выводятся signing и
  data keys.
- Vault получает public keys, IDs, signatures, revisions и ciphertexts, но не secret
  descriptions/values в plaintext.
- Grant задаётся только наличием API identity в `secret.recipients`;
  `owner_api_key_id` — provenance, а не право доступа.
- Admin mutation всегда заменяет целый проверенный snapshot через revision CAS.
- Allowed retrieve сначала фиксируется в audit и только затем возвращает ciphertext.
- Любая ошибка signature, AEAD, identity, revision или graph validation закрывает
  операцию без частичного результата.
- Existing secret value нельзя получить через MCP tool или stdout-команду Keyhort;
  штатный путь использования — environment конкретного child process.

Vault всё же видит metadata: API identity names, actor/secret IDs, recipient graph,
revisions, ciphertext sizes, timing, retrieval result и обязательный reason. Keyhort
уменьшает раскрытие, но не скрывает traffic/access patterns и не делает
скомпрометированный admin или agent runtime безопасным.

HTTP и HTTPS одинаково допустимы на protocol level; TLS — deployment concern. CORS
только разрешает browser transport и не заменяет signatures. Browser Admin нужно
отдавать с trusted static origin: подменённый JavaScript сможет прочитать master.

## State и ключи

Vault хранит один versioned snapshot и отдельный append-only audit log.

```mermaid
classDiagram
    class State {
        format = keyhort-state-v1
        revision
    }
    class APIKey {
        api_key_id
        name
        signing_public_key
    }
    class Secret {
        secret_id
        revision
        owner_api_key_id?
        master envelope or null
    }
    class Recipient {
        api_key_id
        catalog envelope
        value envelope
    }
    class RetrievalEvent {
        actor_id and actor_name
        secret_id and reason
        revisions and result
    }

    State "1" *-- "many" APIKey
    State "1" *-- "many" Secret
    Secret "1" *-- "many" Recipient
    State "1" --> "many" RetrievalEvent : revision metadata
```

Ключевая иерархия:

```mermaid
flowchart TD
    Master["Random 32-byte master_key"]
    Master -->|"HKDF-SHA-256"| MasterSign["Master Ed25519 signing seed"]
    Master -->|"HKDF-SHA-256"| MasterData["Master data key"]
    Master -->|"HKDF with random api_key_id"| APIKey["API credential key"]
    APIKey -->|"HKDF-SHA-256"| APISign["API Ed25519 signing seed"]
    APIKey -->|"HKDF-SHA-256"| APIData["API data key"]
    MasterData --> MasterEnvelope["One master envelope per managed secret"]
    APIData --> CatalogEnvelope["Catalog envelope per recipient"]
    APIData --> ValueEnvelope["Value envelope per recipient"]
```

Для шифрования используется XChaCha20-Poly1305 с отдельным nonce и domain-separated
AAD. Подробные KDF, credential format, canonical JSON и payload shapes определены в
[`control/spec/README.md`](../../control/spec/README.md).

### Managed и pending secret

- **Managed:** есть master envelope; admin может восстановить plaintext, менять
  metadata/value и пересобирать recipient envelopes.
- **Pending:** `master === null`, owner является единственным recipient. Так agent
  может безопасно сохранить созданный credential до решения администратора.
- **Adopted:** admin локально выводит owner API key из master, decrypt-ит pending
  payload, создаёт master envelope и новые recipient envelopes. Owner сохраняется
  только как provenance.

## Поток 1: bootstrap и admin mutation

```mermaid
sequenceDiagram
    actor Operator
    participant Admin as Browser Admin or Admin MCP
    participant Core as admin-core
    participant Vault

    Operator->>Admin: Connect to Vault origin
    Admin->>Vault: unsigned GET /v1/state
    alt Empty Vault
        Vault-->>Admin: revision 0 + initialized=false
        Operator->>Admin: Bootstrap
        Core->>Core: generate master_key locally
        Core->>Vault: signed empty PUT + master public key
        Vault-->>Core: initialized, revision 0
        Core-->>Operator: show master_key once
    else Initialized Vault
        Vault-->>Admin: 401, master proof required
        Operator->>Admin: Enter encoded master_key
        Core->>Vault: master-signed GET /v1/state
        Vault-->>Core: encrypted snapshot
        Core->>Core: validate and decrypt complete graph
    end

    Operator->>Admin: Create, rename, revoke, grant, upsert, or delete
    Core->>Vault: master-signed GET snapshot revision N
    Vault-->>Core: exact encrypted state
    Core->>Core: validate, decrypt, mutate, re-encrypt as revision N+1
    Core->>Vault: master-signed PUT full snapshot
    alt Vault is still at revision N
        Vault-->>Core: 200 revision N+1
    else Concurrent write won
        Vault-->>Core: 409 conflict, no automatic merge
    end
```

Browser Admin и Admin MCP имеют независимые in-memory sessions, но используют один
[`packages/admin-core`](../../packages/admin-core/src/index.ts). Поэтому crypto,
validation и conflict semantics у них одинаковые.

## Поток 2: catalog, retrieve и child execution

```mermaid
sequenceDiagram
    actor Agent
    participant Exec as inject-env / getkey
    participant Client as shared client
    participant Vault
    participant Child as target child process

    Agent->>Exec: secret IDs + reason + command
    Exec->>Client: retrieve each requested ID
    Client->>Vault: API-signed GET /v1/secrets/id + signed reason
    Vault->>Vault: verify actor and current grant
    Vault->>Vault: append retrieval audit event
    Vault-->>Client: recipient catalog + value ciphertexts
    Client->>Client: verify identity/revision and decrypt locally
    alt Every requested secret succeeded
        Exec->>Child: spawn with mapped secret env vars
        Note over Exec,Child: KEYHORT_URL and KEYHORT_API_KEY are removed
    else Any request or decrypt failed
        Exec-->>Agent: error, child is not started
    end
```

`client-mcp` использует тот же client для `list_keys` и `save_key`, но не предоставляет
raw-value retrieval tool и не читает `agent.toml`. `list_keys` расшифровывает только
catalog metadata; `save_key` принимает sensitive input, локально шифрует pending
record и возвращает только ID/revision/status. Поставляемый рядом Bash helper
`getkey` делегирует выполнение отдельному `client-inject-env`.

## Поток 3: agent-created pending secret

```mermaid
sequenceDiagram
    participant Producer as Secret-producing command or MCP input
    participant AgentClient
    participant Vault
    participant AdminCore as admin-core + master

    Producer->>AgentClient: value through env, stdin, or sensitive save_key
    AgentClient->>AgentClient: encrypt catalog and value with API data key
    AgentClient->>Vault: signed PUT pending ciphertext
    Vault->>Vault: fix owner and sole recipient to authenticated actor
    Vault-->>AgentClient: saved revision
    AdminCore->>Vault: master-signed GET full snapshot
    Vault-->>AdminCore: pending ciphertext
    AdminCore->>AdminCore: derive owner API key, decrypt, review, choose grants
    AdminCore->>Vault: PUT managed master + recipient envelopes
```

## HTTP protocol: короткая карта

| Actor            | Method/path               | Результат                                    |
| ---------------- | ------------------------- | -------------------------------------------- |
| bootstrap/master | `GET /v1/state`           | Probe или полный encrypted snapshot          |
| bootstrap/master | `PUT /v1/state`           | Однократная инициализация или snapshot CAS   |
| master           | `GET /v1/audit`           | Последние 200 metadata-only retrieval events |
| API identity     | `GET /v1/secrets`         | Catalog ciphertexts только своих grants      |
| API identity     | `GET /v1/secrets/{id}`    | Catalog + value ciphertexts своего grant     |
| API identity     | `PUT /v1/secrets/{id}`    | Создать/обновить собственный pending secret  |
| API identity     | `DELETE /v1/secrets/{id}` | Удалить собственный pending secret           |

Query strings и percent-encoded secret IDs запрещены. Master не может использовать
agent endpoints, а API identity — management endpoints. Нормативный wire contract:
[`packages/openapi/vault.yaml`](../../packages/openapi/vault.yaml); TypeScript types
генерируются в [`packages/vault-api`](../../packages/vault-api/src/index.ts).

## Карта кода

```mermaid
flowchart TB
    OpenAPI["packages/openapi/vault.yaml"] -->|"generate"| VaultAPI["packages/vault-api"]
    TestVectors["packages/testvectors"] --> AdminCore["packages/admin-core"]
    VaultAPI --> AdminCore
    VaultAPI --> SharedClient["packages/client"]
    AdminCore --> SharedClient

    AdminWeb["apps/admin-web"] --> AdminCore
    AdminMCP["apps/admin-mcp"] --> AdminCore
    Vault["apps/vault"] --> AdminCore
    Vault --> VaultAPI
    ClientMCP["apps/client-mcp"] --> SharedClient
    InjectEnv["apps/client-inject-env"] --> SharedClient
    OpenAPI --> Swagger["apps/admin-swagger"]

    Tests["tests: contract → integration → browser"] --> AdminWeb
    Tests --> AdminMCP
    Tests --> Vault
    Tests --> ClientMCP
    Tests --> InjectEnv
```

| Если нужно понять…                        | Начать здесь                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Нормативные security и protocol decisions | [`control/SPEC.md`](../../control/SPEC.md) → [`control/spec/README.md`](../../control/spec/README.md) |
| Wire schemas и endpoints                  | [`packages/openapi/vault.yaml`](../../packages/openapi/vault.yaml)                                    |
| Key derivation, signing и encryption      | [`packages/admin-core/src/crypto.ts`](../../packages/admin-core/src/crypto.ts)                        |
| Admin session и full-state mutations      | [`packages/admin-core/src/session.ts`](../../packages/admin-core/src/session.ts)                      |
| Agent HTTP/decrypt client                 | [`packages/client/src/client.ts`](../../packages/client/src/client.ts)                                |
| Vault routing и authorization             | [`apps/vault/src/handler.ts`](../../apps/vault/src/handler.ts)                                        |
| Vault persistence и audit                 | [`apps/vault/src/storage.ts`](../../apps/vault/src/storage.ts)                                        |
| Browser UI orchestration                  | [`apps/admin-web/src/App.vue`](../../apps/admin-web/src/App.vue)                                      |
| Admin MCP tools                           | [`apps/admin-mcp/src/tools.ts`](../../apps/admin-mcp/src/tools.ts)                                    |
| Agent MCP tools                           | [`apps/client-mcp/src/server.ts`](../../apps/client-mcp/src/server.ts)                                |
| Child environment injection               | [`apps/client-inject-env/src/core.ts`](../../apps/client-inject-env/src/core.ts)                      |
| Test pyramid и release gates              | [`test-strategy.md`](./test-strategy.md)                                                              |
| Полный acceptance catalog                 | [`e2e-test-scenarios.md`](./e2e-test-scenarios.md)                                                    |

## Консистентность и отказоустойчивость

- `state.revision` растёт при любом snapshot mutation; `secret.revision` — при
  изменении конкретного secret.
- PUT принимает `current + 1`; byte-identical retry той же revision идемпотентен.
- Конкурентное изменение возвращает `409`; admin обязан refresh-нуть state и явно
  повторить намерение, silent merge запрещён.
- Snapshot пишется atomic replace + fsync; retrieval audit хранится отдельно.
- Vault не гарантирует single-owner на configured state/audit/master-public-key paths:
  lock/lease отсутствует. Несколько Vault process на одном path могут конкурентно
  потерять чужую mutation (in-process revision compare, не CAS на уровне файла);
  single-instance — ответственность оператора.
- Для allowed retrieve audit append является precondition ответа. Ошибка audit даёт
  `503` без выдачи ciphertext.
- Для нескольких secrets `inject-env` работает all-or-nothing: child стартует только
  после успешного retrieve/decrypt каждого value.
- Если имя из `[env]` уже есть в inherited environment, injector пишет value-free
  warning и перезаписывает его значением соответствующего secret.

## Что находится где

| Данные                      | Где находятся                                     | Видит ли Vault plaintext           |
| --------------------------- | ------------------------------------------------- | ---------------------------------- |
| `master_key`                | Operator storage и Admin session memory           | Нет                                |
| API credential              | One-time Admin output и Agent environment/runtime | Нет                                |
| Signing public keys         | Vault snapshot/master-public-key file             | Да, это public data                |
| Description и value         | Admin/authorized agent memory; encrypted snapshot | Нет                                |
| Recipient graph и revisions | Vault snapshot                                    | Да                                 |
| Retrieve reason/result      | Vault audit                                       | Да, без value/ciphertext/signature |
| Injected value              | Environment выбранного child process              | Vault не видит; child видит        |

## Быстрый запуск и проверка

```bash
npm install
npm run build
keyhort-vault
npm run dev --workspace @keyhort/admin-web
```

Agent host получает `KEYHORT_URL`, `KEYHORT_API_KEY` и локальный `agent.toml`, который
мапит secret IDs в environment variable names. Полный walkthrough и configuration
table находятся в [`README.md`](../../README.md).

Проверка всей системы одной командой:

```bash
npm test
```

Она включает package-local tests, production build/type-check, contract/integration
suites, real-Chromium E2E и shell process tests. Покрытие acceptance-сценариев
зафиксировано в [`tests/scenario-coverage.json`](../../tests/scenario-coverage.json).

## Источники истины

```mermaid
flowchart TD
    Normative["control/spec — normative behavior and security"]
    OpenAPI["packages/openapi — machine-readable HTTP contract"]
    Vectors["packages/testvectors — crypto compatibility examples"]
    Code["apps + packages — implementation"]
    Evidence["tests + scenario coverage — executable evidence"]
    Overview["README + this overview — explanation and navigation"]

    Normative --> OpenAPI
    Normative --> Vectors
    OpenAPI --> Code
    Vectors --> Code
    Code --> Evidence
    Normative --> Evidence
    Evidence --> Overview
```

Если explanatory documentation расходится с normative contract, исправлять нужно
документацию или реализацию, но не переопределять поведение через этот overview.
