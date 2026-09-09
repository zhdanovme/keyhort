# Keyhort Protocol v1 — общий контракт

Статус: **final review**.

Keyhort доставляет секреты агентам, не раскрывая plaintext и private keys Vault.
Deployable interfaces разделены по назначению:

- browser admin и full-authority admin MCP с одним shared client-side core;
- недоверенный по отношению к содержимому Keyhort Vault;
- локальный catalog/save client со stdio MCP adapter;
- отдельный local client для запуска child process с env injection.

## 1. Зафиксированные решения v1

| Вопрос | Решение |
| --- | --- |
| Корневой credential | Один случайный 32-byte `master_key`, создаваемый при bootstrap пустого Vault |
| Agent credentials | API keys, локально и детерминированно выводимые из master + случайного ID |
| Управление | Только master-signed `GET/PUT /v1/state` |
| Хранение Vault | Один atomic versioned snapshot + append-only retrieval log |
| Раздача | Отдельный ciphertext на каждую пару `API key × secret` |
| Agent UX | Каталог плюс запуск child process с env injection; plaintext не печатается клиентом |
| MCP | Agent MCP — catalog + sensitive pending save; admin MCP — полная осознанно sensitive admin parity |
| Transport | HTTP и HTTPS одинаково допустимы; TLS — внешний deployment concern |
| Cache value | В v1 отсутствует |

## 2. Границы доверия

```mermaid
flowchart LR
    subgraph A[Admin clients — trusted]
        WEB[admin-web]
        ADMINMCP[admin-mcp]
        ADMINCORE[shared admin-core]
        MASTER[(master_key)]
        WEB --> ADMINCORE
        ADMINMCP --> ADMINCORE
        ADMINCORE --- MASTER
    end

    subgraph S[Vault — content-untrusted]
        HTTP[Vault HTTP protocol]
        STATE[(encrypted snapshot)]
        AUDIT[(retrieval log)]
        HTTP --- STATE
        HTTP --> AUDIT
    end

    subgraph C[Agent host — trusted for granted values]
        MCPCLIENT[keyhort-client-mcp]
        ENVCLIENT[keyhort-client-inject-env]
        APIKEY[(API key)]
        CHILD[child process]
        MCPCLIENT --- APIKEY
        ENVCLIENT --- APIKEY
        ENVCLIENT -->|plaintext in child env| CHILD
    end

    ADMINCORE -->|signed state read/replace| HTTP
    HTTP -->|ciphertexts| ADMINCORE
    MCPCLIENT -->|signed catalog/write| HTTP
    ENVCLIENT -->|signed retrieve| HTTP
    HTTP -->|recipient ciphertexts| MCPCLIENT
    HTTP -->|recipient ciphertexts| ENVCLIENT

    classDef private fill:#ffd8dc,stroke:#c33,color:#111
    classDef encrypted fill:#dce7ff,stroke:#4675d8,color:#111
    class MASTER,APIKEY private
    class STATE encrypted
```

В Vault никогда не передаются и не сохраняются:

- `master_key`, API key или любой signing private key;
- secret description или value в plaintext;
- расшифрованное process environment.

Vault неизбежно видит public keys, API identity names, actor/secret IDs, access graph,
revisions, ciphertext sizes, timing и retrieval reasons/events.

## 3. Ключи и credential format

Все KDF используют HKDF-SHA-256. `DeriveEd25519(ikm, info)` означает HKDF с
указанным `info`, пустым salt, длиной 32 bytes, затем Ed25519 keypair из полученного
seed.

```text
master_key = CSPRNG(32 bytes)

master_sign_seed = HKDF(master_key, salt="", info="keyhort/master/sign/v1", 32)
master_data_key  = HKDF(master_key, salt="", info="keyhort/master/data/v1", 32)

api_key_id = "api_" + base64url(CSPRNG(16 bytes))
api_key    = HKDF(master_key, salt=UTF8(api_key_id), info="keyhort/api-key/v1", 32)

api_sign_seed = HKDF(api_key, salt="", info="keyhort/api/sign/v1", 32)
api_data_key  = HKDF(api_key, salt="", info="keyhort/api/data/v1", 32)
```

Credential, выдаваемый агенту один раз:

```text
keyhort1.<api_key_id>.<base64url-no-padding(api_key)>
```

Agent-side clients получают credential только из environment variable
`KEYHORT_API_KEY`.
Способ безопасно provision-ить это environment — responsibility deployment system и
не часть протокола. Это не Bearer token: credential не отправляется в request, а
доказывает владение через Ed25519 signature. Master owner может восстановить API key
по `master_key + api_key_id`; компрометация одного API key не раскрывает master или
другие API keys.

## 4. Snapshot и encrypted payloads

Vault хранит один snapshot:

```json
{
  "format": "keyhort-state-v1",
  "revision": 7,
  "api_keys": [
    {
      "api_key_id": "api_AbCd...",
      "name": "codex-ci",
      "signing_public_key": "base64url..."
    }
  ],
  "secrets": [
    {
      "secret_id": "github",
      "revision": 3,
      "owner_api_key_id": "api_AbCd...",
      "master": { "nonce": "...", "ciphertext": "..." },
      "recipients": [
        {
          "api_key_id": "api_AbCd...",
          "catalog": { "nonce": "...", "ciphertext": "..." },
          "value": { "nonce": "...", "ciphertext": "..." }
        }
      ]
    }
  ]
}
```

Agent-created secret до принятия администратором находится в том же snapshot:

```json
{
  "secret_id": "stripe",
  "revision": 1,
  "owner_api_key_id": "api_AbCd...",
  "master": null,
  "recipients": [{
    "api_key_id": "api_AbCd...",
    "catalog": { "nonce": "...", "ciphertext": "..." },
    "value": { "nonce": "...", "ciphertext": "..." }
  }]
}
```

Такое состояние называется `pending`: master envelope отсутствует, а единственный
recipient совпадает с authenticated creator. Поле `owner_api_key_id` — только
информационное; доступ всегда определяется `recipients`. После локального принятия
admin добавляет master envelope и строит recipients по матрице, сохраняя owner как
provenance metadata. Отдельного типа записи или crypto domain нет.

`secret_id` соответствует `[a-z][a-z0-9_-]{0,63}`. Все IDs уникальны в своей
области. Snapshot revision увеличивается при любом изменении; secret revision — при
изменении metadata, value или recipient set этого secret.

AEAD: XChaCha20-Poly1305 с новым CSPRNG 24-byte nonce на каждую encryption. AAD —
UTF-8 строки ниже, разделённые LF и завершённые LF:

```text
keyhort/master/v1\n<secret_id>\n<secret_revision>\n
keyhort/catalog/v1\n<api_key_id>\n<secret_id>\n<secret_revision>\n
keyhort/value/v1\n<api_key_id>\n<secret_id>\n<secret_revision>\n
```

Payloads до encryption кодируются canonical JSON (UTF-8, RFC 8785):

```json
{"secret_id":"github","revision":3,"description":"GitHub token for read-only repositories","value":"github_pat_...","recipients":["api_AbCd..."]}
```

```json
{"secret_id":"github","revision":3,"description":"GitHub token for read-only repositories"}
```

```json
{"secret_id":"github","revision":3,"value":"github_pat_..."}
```

Первая форма — одна canonical master copy; вторая и третья — catalog/value copy для
каждого recipient. Decryptor обязан проверить AEAD и равенство inner/outer ID и
revision. Несовпадение означает fail closed.

## 5. Request authentication

Каждый request содержит:

```http
Keyhort-Actor: master
Keyhort-Signature: <base64url-no-padding Ed25519 signature>
```

Для agent request actor равен `api_key_id`. Подписываются точные UTF-8 bytes:

```text
KEYHORT1\n
<actor-id>\n
<uppercase-method>\n
<request-path>\n
<lowercase-hex-sha256-of-exact-body>\n
```

Query string в v1 запрещён. Path должен быть одним из четырёх canonical paths;
percent-encoded secret IDs запрещены. GET body пуст, его SHA-256 стандартный.
Master signature проверяется public key, однократно установленным при bootstrap
Vault; API signature — public key из текущего snapshot.

Value retrieval дополнительно требует `Keyhort-Retrieve-Reason`: reason должен
объяснять конкретную операцию, для которой нужен plaintext, и быть длиной 1–140
символов. Для него client подписывает отдельный domain-separated message
`KEYHORT-RETRIEVE1`, включающий hash reason после hash body. Audit сохраняет
обязательные `actor_name` и `reason`.

Два bootstrap-состояния переиспользуют те же state endpoints: пустой Vault отвечает
на unsigned `GET /v1/state` revision-0 snapshot с
`Keyhort-Vault-Initialized: false`; первый `PUT /v1/state` передаёт master public key
в `Keyhort-Master-Public-Key` и доказывает владение соответствующим private key
обычной signature. После этого исключения закрываются навсегда.

Timestamp/nonce отсутствуют. Replay GET принят моделью. PUT защищён revision CAS и
идемпотентным повтором того же body.

## 6. Protocol HTTP operations

| Actor | Method/path | Назначение |
| --- | --- | --- |
| master | `GET /v1/state` | Probe пустого Vault или получить полный encrypted snapshot |
| master | `PUT /v1/state` | Bootstrap пустого Vault или атомарно заменить snapshot |
| master | `GET /v1/audit` | Получить последние 200 metadata-only retrieval events |
| API key | `GET /v1/secrets` | Получить только свои catalog ciphertexts |
| API key | `GET /v1/secrets/{secretId}` | Получить свои catalog + value ciphertexts |
| API key | `PUT /v1/secrets/{secretId}` | Создать/обновить собственный pending ciphertext |
| API key | `DELETE /v1/secrets/{secretId}` | Удалить собственный pending ciphertext |

Других management, decrypt, auth, health или MCP endpoints протокол v1 не определяет.
Deployment может иметь отдельный health endpoint, но он не часть Keyhort Protocol.
Нормативная machine-readable форма этого wire contract находится в
`packages/openapi/vault.yaml`; admin-web и admin-mcp вызывают эти endpoints напрямую.

## 7. Transport и честная security guarantee

Протокол не проверяет scheme, не перенаправляет HTTP в HTTPS и не требует
certificate/HSTS. TLS можно завершить reverse proxy без изменения Keyhort.
Для direct browser client Vault отвечает на CORS preflight только configured admin
origins; CORS не меняет signature authorization.

Без TLS пассивный наблюдатель видит metadata и ciphertexts. Активный посредник или
скомпрометированный Vault способен блокировать и replay-ить старые валидные
responses. v1 обеспечивает confidentiality и ciphertext integrity, но не freshness,
availability или честность Vault-side audit при полном захвате Vault.

Утечка Vault disk/DB/root сама по себе не раскрывает plaintext. Утечка API key
раскрывает все доступные этому API identity значения, включая ранее сохранённые
ciphertexts. Утечка master раскрывает всё хранилище и позволяет восстановить все API
keys. После выдачи plaintext agent runtime может его прочитать или напечатать — это
неустранимо криптографией.

## 8. Общая приёмка

1. Реализованы все protocol operations из таблицы и shared OpenAPI.
2. HTTP работает без специальных флагов; HTTPS может добавляться снаружи.
3. Private credentials и plaintext отсутствуют в Vault requests, state и logs.
4. Catalog response физически не содержит value ciphertext.
5. У каждой пары recipient/secret собственные catalog и value ciphertexts.
6. Modified ciphertext, AAD или inner identity отклоняются клиентом.
7. Успешная выдача value ciphertext происходит только после persisted audit event.
8. Agent MCP возвращает только каталог или save status; `save_key` принимает
   sensitive plaintext и явно документирует transcript risk, но raw-secret retrieval
   operation отсутствует.
9. Новая API identity имеет уникальное short name; UI/MCP/audit показывают name как
   primary label при сохранении technical ID для протокола.
10. Каждый value retrieval содержит signed reason длиной 1–140 символов с описанием
    конкретной операции; durable audit сохраняет его вместе с identity name до
    allowed response.

Компонентные критерии находятся в [admin](admin.md), [Vault](vault.md) и
[agent](agent.md).
