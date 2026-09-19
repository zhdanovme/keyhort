# Keyhort v1 — Vault

Vault — простой ciphertext store, signature gate и retrieval auditor. Он не имеет
master/private keys, не расшифровывает metadata/value и не принимает access decisions
на основе plaintext.

## 1. Bootstrap и storage

Required config:

- listen address;
- persistent snapshot storage;
- persistent append-only retrieval log;
- persistent master public key path;
- explicit size/rate limits.

Master public key отсутствует при первом запуске и устанавливается ровно один раз
bootstrap-запросом. Vault не требует заранее передавать public key через environment.
`KEYHORT_MASTER_PUBLIC_KEY` допустим как bootstrap seed для автоматизированных
deployments.

Первый запуск хранит логический пустой state:

```json
{ "format": "keyhort-state-v1", "revision": 0, "api_keys": [], "secrets": [] }
```

Минимальная persistence model:

```text
state: revision, exact_body, body_sha256
retrieval_events: timestamp, request_id, actor_id, actor_name, actor_trusted,
                  secret_id, reason, state_revision, secret_revision?, result
```

Snapshot — один blob, заменяемый transaction/CAS. Retrieval log — отдельная
append-only collection. Нормализованные secret/access tables не требуются.

Vault не проверяет single-owner на configured state/audit/master path и не создаёт
lock/lease файлы. Запуск нескольких Vault process с одним и тем же path — ошибка
эксплуатации, которую Vault не детектирует и не предотвращает: concurrency-контроль
`FileStore.replace` (revision compare) — исключительно in-process state, поэтому два
процесса с независимыми snapshot в памяти могут конкурентно записать `state.json` и
потерять чужую mutation без ошибки и без `409` (например, `revoke` API-ключа,
выполненный в одном процессе, может быть молча отменён записью другого процесса,
основанной на устаревшем snapshot). Гарантия single-instance-per-path — ответственность
оператора (process supervisor, systemd/pid-файл вне Vault, orchestration-level
exclusivity), а не Vault.

## 2. Request pipeline

```mermaid
flowchart LR
    HTTP[HTTP request] --> PARSE[limits + canonical path]
    PARSE --> AUTH[Ed25519 verify]
    AUTH --> ROUTE{actor + endpoint}
    ROUTE --> STATE[read/CAS snapshot]
    ROUTE --> FILTER[filter recipient ciphertexts]
    FILTER --> LOG[append retrieval event]
    LOG --> RESPONSE[response]
```

Vault проверяет signature до авторизации actor type. `master` может обращаться только
к state и audit endpoints; API identity — только к secret endpoints.

## 3. Endpoint contract

### `GET /v1/state`

- После инициализации требует master signature, возвращает exact current snapshot и
  `Keyhort-Vault-Initialized: true`.
- До инициализации unsigned probe возвращает пустой revision-0 snapshot,
  `Keyhort-Vault-Initialized: false` и `200`.
- Не decrypt-ит и не переподписывает state.

### `PUT /v1/state`

- Обычно требует master signature; body — полный snapshot.
- Единственный bootstrap PUT допускается только на неинициализированном Vault: body
  обязан быть пустым revision-0 snapshot, header `Keyhort-Master-Public-Key` содержит
  public key, а подпись обязана проверяться этим же public key. Vault атомарно
  сохраняет public key один раз и отклоняет повторную инициализацию.
- Проверяет JSON/format, configured limits, ID syntax/uniqueness, recipient references,
  nonce/ciphertext encoding и outer revisions. Криптографическое содержимое opaque.
- Принимает `revision == current + 1` и атомарно заменяет blob.
- Если revision и body hash равны current, возвращает `200` как idempotent retry.
- Иной revision/hash возвращает `409`; state не меняется.

### `GET /v1/audit`

- Требует master signature и недоступен API identities.
- Возвращает последние 200 retrieval events в newest-first порядке.
- Содержит только timestamp/request ID, actor ID/name/trust, secret ID, authenticated
  reason, revisions и result; values, ciphertexts, credentials и signatures исключены.
- Ошибка чтения audit sink возвращает `503`; state не меняется.

### `GET /v1/secrets`

- Требует signature существующего API identity.
- Читает один consistent snapshot и выбирает entries этого `api_key_id`.
- Возвращает только catalog ciphertext; value/master payloads не сериализуются.
- Не создаёт retrieval event, поскольку value ciphertext не выдаётся.

```json
{
  "state_revision": 7,
  "items": [
    {
      "secret_id": "github",
      "secret_revision": 3,
      "nonce": "base64url...",
      "ciphertext": "base64url..."
    }
  ]
}
```

Порядок items лексикографический по `secret_id` для стабильного client UX.

### `GET /v1/secrets/{secretId}`

- Требует signature существующего API identity.
- Требует `Keyhort-Retrieve-Reason`: 1–140 символов без control characters; reason
  должен объяснять конкретную операцию, для которой нужен plaintext.
  Reason входит в retrieve-specific signature и не может быть заменён прокси.
- Из одного consistent snapshot ищет secret и recipient entry.
- Missing secret и missing grant оба возвращают `404`.
- Для allowed response сначала persist-ит audit event, затем возвращает ciphertexts.

```json
{
  "state_revision": 7,
  "secret_id": "github",
  "secret_revision": 3,
  "catalog": { "nonce": "base64url...", "ciphertext": "base64url..." },
  "value": { "nonce": "base64url...", "ciphertext": "base64url..." }
}
```

### `PUT /v1/secrets/{secretId}`

- Требует signature существующего API identity.
- Body содержит только новую secret revision и catalog/value envelopes:

```json
{
  "revision": 1,
  "catalog": { "nonce": "base64url...", "ciphertext": "base64url..." },
  "value": { "nonce": "base64url...", "ciphertext": "base64url..." }
}
```

- Vault сам устанавливает `owner_api_key_id` и единственного recipient из
  authenticated actor; передать owner, recipient ID, master envelope или plaintext
  этим endpoint невозможно.
- Новый ID требует secret revision `1`. Обновлять можно только pending record,
  принадлежащий actor; revision должна быть `current + 1`. Managed record изменить
  API identity не может.
- Повтор byte-identical encrypted record с той же revision идемпотентен. Collision,
  stale revision или попытка изменить managed record возвращает `409`.

### `DELETE /v1/secrets/{secretId}`

- Требует API signature и body `{"revision": <current-secret-revision>}`.
- Удаляет только pending record, owner которого совпадает с actor. Managed или чужой
  record выглядит как `404`; stale revision возвращает `409`.
- Owner metadata не участвует в GET authorization: выдача по-прежнему определяется
  только наличием actor в `recipients`.

```mermaid
sequenceDiagram
    participant C as Agent client
    participant S as Vault
    participant D as Snapshot
    participant L as Audit log

    C->>S: signed GET /v1/secrets/github
    S->>S: verify identity/signature
    S->>D: consistent lookup actor + secret
    D-->>S: recipient catalog/value ciphertexts
    S->>L: append allowed event
    alt append committed
        S-->>C: 200 encrypted response
    else append failed
        S-->>C: 503 without ciphertext
    end
```

## 4. Retrieval audit

Vault пытается записать каждую retrieve attempt с result `allowed`, `denied`,
`not_found`, `invalid_reason` или `invalid_signature`. Event всегда содержит
`actor_name` (с fallback на technical ID для legacy identity) и `reason`. Actor
header помечается `actor_trusted=false`,
пока signature не проверена. Log не содержит signature, API credential, ciphertext,
plaintext, environment или command arguments.

Для `200` durability event — строгий precondition. Если append для allowed event не
подтверждён, Vault возвращает `503` и не сериализует ciphertext. Для failed attempt
audit выполняется best effort: исходный `401/404` важнее доступности audit. Это не
создаёт ложной гарантии: event означает выдачу ciphertext сервером, а не успешный
decrypt или использование клиентом.

## 5. Status codes

| Code  | Meaning                                                                  |
| ----- | ------------------------------------------------------------------------ |
| `200` | Successful GET, committed PUT или identical PUT retry                    |
| `400` | Invalid path encoding, JSON, format, IDs, references или retrieve reason |
| `401` | Unknown identity либо invalid signature                                  |
| `404` | Secret/grant отсутствует или endpoint не доступен actor type             |
| `409` | Snapshot revision/body conflict                                          |
| `413` | Request body превышает configured limit                                  |
| `429` | Configured actor/source rate limit                                       |
| `503` | Allowed retrieval audit нельзя надёжно сохранить                         |

Error body не отражает secret existence и никогда не включает request signature.

## 6. Transport и operations

HTTP listener не различает, пришёл ли трафик напрямую или через TLS proxy. В Vault
нет mandatory redirect, certificate или HSTS logic. Operator сам выбирает transport.

Для direct browser admin Vault принимает unsigned `OPTIONS /v1/*`. Если `Origin`
точно входит в comma-separated `KEYHORT_VAULT_CORS_ORIGINS`, preflight разрешает
`GET`, `PUT`, `DELETE`, protocol signature headers и `Content-Type`, а обычный
response exposes `Keyhort-Vault-Initialized`. Origin вне allowlist получает `403`.
Non-browser requests без `Origin` не зависят от CORS. CORS не является authentication:
все non-bootstrap protocol requests по-прежнему требуют Ed25519 signature.

Machine-readable HTTP/schema contract находится в `packages/openapi/vault.yaml`.

Vault должен fsync/commit state до ответа на PUT и audit event до allowed retrieve
response. Backup/restore обязаны сохранять snapshot и audit отдельно; восстановление
старого snapshot снижает freshness и является видимым по revision только честному
admin client. Logs/metrics могут содержать opaque IDs и status, но не bodies.

## 7. Acceptance criteria

1. Vault стартует пустым без master public key и сообщает это только специальным
   header на unsigned revision-0 state probe.
2. Bootstrap принимает proof-of-possession и сохраняет master public key ровно один
   раз; private master никогда не получает.
3. State update атомарен и защищён CAS; identical retry идемпотентен.
4. Vault нигде не вызывает decrypt и не получает private credential/plaintext.
5. Catalog serialization не может включить value/master fields.
6. Retrieve фильтруется по authenticated API ID; missing и denied неразличимы.
7. Ни один allowed ciphertext response не отправляется до durable audit append.
8. Audit и operational logs исключают secret material и request signatures.
9. Plain HTTP поддерживается без обходных флагов.
10. Agent PUT принимает только envelopes, сам фиксирует owner/recipient и не может
    изменить managed/чужой secret.
11. Configured browser origin проходит preflight, неизвестный origin отклоняется.
12. OpenAPI schemas проходят generation и используются shared TypeScript transport.
