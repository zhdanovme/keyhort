# Keyhort: стратегия полного тестирования системы

Статус: **проверенная целевая test strategy для Keyhort v1**, а не отчёт о
достигнутом покрытии.

## 1. Назначение и источники истины

Этот документ определяет, **как доказать качество и безопасность всей системы**:
какие уровни тестов нужны, где проходят границы каждого уровня, что запускать на
каждом этапе разработки и какие evidence обязательны для релиза.

Документы имеют разные роли:

1. [`control/spec/`](../../control/spec/) — нормативное поведение и security model.
2. Этот документ — полная стратегия, пирамида, окружения и release gates.
3. [`e2e-test-scenarios.md`](./e2e-test-scenarios.md) — версионируемый каталог
   сценариев верхнего, системного уровня. На дату baseline в разделе 7 каталог
   содержит `62` сценария.
4. [`docs/e2e-runs/`](../e2e-runs/) — redacted evidence конкретных прогонов.

Unit или component test не заменяет E2E; E2E не заменяет unit, property или fault
tests. Полная уверенность получается только из всех слоёв с разными failure oracles.

## 2. Система под тестом

```mermaid
flowchart LR
    subgraph Admin["Trusted admin clients"]
        BA["Browser Admin"]
        AM["Admin MCP"]
        AC["admin-core + master"]
        BA --> AC
        AM --> AC
    end

    subgraph VaultHost["Content-untrusted Vault host"]
        V["Vault HTTP"]
        S[("state.json")]
        A[("audit.jsonl")]
        P[("master-public.key")]
        V --> S
        V --> A
        V --> P
    end

    subgraph Agent["Agent host"]
        CC["Client CLI / MCP"]
        EI["inject-env / getkey"]
        CH["Child process"]
        CC --> V
        EI --> V
        EI -->|"secret only in selected env"| CH
    end

    AC -->|"signed encrypted snapshot"| V
    V -->|"ciphertexts only"| AC
```

Проверяемые deployable surfaces:

| Surface       | Публичный интерфейс                              | Главный риск                                                |
| ------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| Vault         | HTTP/OpenAPI, files, environment                 | auth bypass, lost update, plaintext leak, non-durable audit |
| `admin-core`  | TypeScript API через оба admin adapter           | неверная криптография, silent repair, stale write           |
| Browser Admin | реальный browser UI и network                    | потеря master boundary, CORS, расхождение с MCP             |
| Admin MCP     | JSON-RPC stdio                                   | authority leak, неверная tool schema, session leakage       |
| Agent client  | HTTP client, CLI и MCP stdio                     | чужой catalog, tampered ciphertext, value в output          |
| inject-env    | config, retrieve, OS process spawn               | partial launch, credential inheritance, неверный exit/I/O   |
| Persistence   | snapshot, public key, JSONL audit                | torn write, restart loss, permissions, corruption           |
| Build/docs    | npm workspaces, executable bins, OpenAPI/Swagger | неустанавливаемый artifact, schema drift                    |

### 2.1. Приоритеты риска

`P0` означает блокирующий security/data-integrity дефект, `P1` — блокирующий
основной пользовательский flow, `P2` — важное, но не критичное качество.

| Priority | Инвариант                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `P0`     | Master, API credential, description и value не попадают в Vault plaintext, недоверенные logs или штатный agent output. |
| `P0`     | Любая подпись связана с точными actor/method/path/body; retrieve дополнительно связан с reason.                        |
| `P0`     | AEAD, inner/outer identity, revision и recipient graph проверяются fail closed.                                        |
| `P0`     | Allowed value ciphertext возвращается только после durable audit append.                                               |
| `P0`     | CAS и atomic persistence исключают partial write и lost update в заявленной storage-ownership/durability model.        |
| `P0`     | inject-env получает весь набор до spawn и удаляет `KEYHORT_URL`/`KEYHORT_API_KEY` из child environment.                |
| `P0`     | Missing secret и missing grant неразличимы для agent; owner metadata не даёт grant.                                    |
| `P1`     | Browser и Admin MCP имеют одинаковый management result и независимые in-memory sessions.                               |
| `P1`     | Managed/pending lifecycle, revoke и recipient changes немедленно отражаются во всех agent clients.                     |
| `P1`     | Restart, backup/restore и recoverable faults не меняют валидное committed state.                                       |
| `P1`     | CLI/MCP schemas, input limits, CORS и OpenAPI соответствуют спецификации.                                              |
| `P2`     | UI accessibility, usability, browser compatibility и performance не регрессируют.                                      |

### 2.2. Результат ревью: решения и открытые допущения

Стратегия не должна превращать желаемое свойство в доказанный факт. Следующие
вопросы отслеживаются явно; строки со статусом `OPEN` являются release blockers:

| Статус   | Вопрос                | Текущее решение/evidence                                                                                                                                                | Что ещё требуется                                                                                                                                                                                                                       |
| -------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPEN`   | Владение storage path | Lock/lease сознательно убран (крашнутый lease требовал ручного вмешательства оператора); Vault больше не детектирует и не предотвращает несколько process на одном path | Single-instance-per-path — не гарантия Vault, а требование к оператору (supervisor/orchestration); нужен explicit operator-facing warning в README/deploy docs, т.к. конкурентная запись может молча потерять mutation (включая revoke) |
| `OPEN`   | Crash durability      | State-файл fsync-ится до `rename`, но durability записи каталога после `rename` не доказана                                                                             | Определить гарантию: process crash или host/power loss; добавить directory fsync и fault/power-loss tests на заявленных filesystems либо явно сузить гарантию                                                                           |
| `CLOSED` | Actor/route status    | Нормативный `404` для authenticated actor/route mismatch синхронизирован в runtime и OpenAPI; `OBS-03` проходит на production process                                   | Не допускать drift через contract/system suite                                                                                                                                                                                          |
| `OPEN`   | Поддерживаемая среда  | Chromium parity smoke работает, но полная OS/filesystem/TLS/origin matrix не зафиксирована                                                                              | Зафиксировать release matrix и проверить каждый заявленный профиль production artifact-ами                                                                                                                                              |

## 3. Пирамида тестирования

Проценты — ориентир по числу поведенческих проверок, а не обязательное покрытие строк.
Security, resilience и performance проходят вертикально через несколько уровней.

```mermaid
flowchart BT
    Static["Основание: static/build/generated/dependencies"]
    Unit["55% — unit + property + focused fuzz"]
    Component["25% — component + protocol/adapter contracts"]
    Integration["15% — HTTP/files/process/browser integrations"]
    E2E["5% — production system E2E через public interfaces"]

    Static --> Unit --> Component --> Integration --> E2E
```

| Уровень            | Изоляция                                        | Что доказывает                                         | Типичный runtime | Когда                  |
| ------------------ | ----------------------------------------------- | ------------------------------------------------------ | ---------------- | ---------------------- |
| Static foundation  | без запуска продукта                            | checkout собирается, generated/schema/deps согласованы | секунды–минуты   | каждый commit          |
| Unit/property      | одна функция/модуль, без сети и диска           | полные boundary matrices и математические свойства     | миллисекунды     | каждый commit          |
| Component/contract | один компонент с controlled doubles или temp FS | adapter и protocol semantics                           | секунды          | каждый PR              |
| Integration        | несколько реальных компонентов                  | HTTP, filesystem, stdio, spawn, concurrency            | секунды–минуты   | PR/nightly             |
| System E2E         | production artifacts и публичные интерфейсы     | пользовательский flow и trust boundaries целиком       | минуты           | smoke PR, full release |

Почему нельзя перенести всё в E2E:

- криптографические и validation boundary combinations там слишком дороги;
- E2E хуже локализует defect и чаще нестабилен;
- редкие race/fault состояния проще детерминированно создать ниже;
- browser happy path не доказывает canonical bytes, filesystem durability или parser
  completeness.

Почему нельзя остановиться на unit/component:

- symlinked npm bins, shebang/permissions, stdio framing и real browser fetch
  проявляются только в production artifacts;
- process environment, CORS, restart и wire leakage пересекают границы компонентов;
- одинаковый core ещё не гарантирует parity двух adapter interfaces.

## 4. План по уровням

### 4.1. Static, build и supply-chain foundation

Обязательные проверки clean checkout:

1. `npm ci` использует committed lockfile и не меняет рабочее дерево.
2. `npm run build` собирает все workspaces и production artifacts.
3. `npm run check:generated` доказывает соответствие OpenAPI generated types.
4. `npm run format:check` проверяет форматирование без записи в checkout и запускается
   committed CI workflow.
5. TypeScript strict build проходит для каждого package.
6. `npm audit` не содержит необработанных critical/high findings; accepted finding
   имеет owner, rationale и срок пересмотра.
7. Secret scanner проверяет tracked files, generated bundles и test reports.
8. Собранные `keyhort-vault`, `keyhort-admin-mcp`, `keyhort-client-mcp` и
   `keyhort-client-inject-env` реально исполняются из упакованного artifact после
   чистой установки: проверяются `bin` links, executable bit, shebang и запуск не
   зависит от workspace symlinks.
9. Для release artifacts генерируются SBOM и provenance; проверяются lockfile,
   состав пакета и отсутствие source maps/test fixtures с sensitive data.

Не следует вводить lint rules ради style duplication с Prettier. Linter нужен для
конкретных defect classes: floating promises, accidental `any`, unsafe process/env,
необработанных streams и unreachable branches.

### 4.2. Unit, property и focused fuzz tests

#### Crypto и protocol bytes

Обязательные unit/property families:

- стабильные vectors для HKDF domains, credential encoding, Ed25519 public keys,
  обычной и reason-bound signatures, canonical JSON и XChaCha envelopes;
- round-trip для master, credential, managed/pending payloads и Unicode;
- изменение каждого signed field или одного ciphertext/nonce bit всегда отклоняется;
- canonical base64url принимает только допустимый alphabet/length;
- AAD domains не взаимозаменяемы между master/catalog/value, identity и revision;
- одинаковый plaintext с новыми nonces даёт разные ciphertexts;
- credential одного API ID не decrypt-ит envelope другого.

Property tests должны генерировать валидные payloads и проверять
`decrypt(encrypt(x)) == normalized(x)`. Mutation/fuzz input не должен приводить к
crash, hang, partial plaintext или permissive fallback.

#### Validation и state graph

Сгенерировать как минимум следующие classes:

- duplicate/missing API IDs, names, secret IDs и recipients;
- unknown recipients/owners, invalid pending ownership и managed/pending boundary;
- zero, negative, fractional, unsafe и stale revisions;
- missing/extra fields на каждом уровне JSON;
- malformed nonce/ciphertext/public key, inner/outer identity mismatch;
- пустые и максимальные коллекции, Unicode descriptions/values;
- корректный graph с `0`, `1`, несколькими identities и secrets.

Oracle: валидный graph принимается без mutation; любой invalid graph отвергается
целиком и не нормализуется молча.

#### Clients, CLI, MCP и process environment

- URL/credential/env-name parsers: valid boundary и invalid equivalence classes;
- reason: trim, `1/140/141` Unicode characters, multibyte Unicode и control characters;
- stdin: empty, LF, CRLF, invalid UTF-8, `1 MiB` и `1 MiB + 1`;
- CLI grammar: missing/duplicate flags, separator, unknown arguments;
- MCP JSON-RPC: parse errors, notifications, null/string/number IDs, unknown methods,
  closed schemas, oversized line и recovery после invalid request;
- child environment: replacement, removal of both Keyhort variables, duplicate names,
  parent immutability;
- all-or-nothing retrieve order и no-spawn oracle при любой ошибке.

#### Persistence helpers

- revision/hash state transitions и byte-identical retry;
- newest-first audit ring/window для `0`, `1`, `200`, `201+` events;
- first-only master public key initialization;
- exact JSON body preservation и clone isolation;
- permissions и cleanup temporary file после каждой injected filesystem error.

### 4.3. Component и contract tests

#### Vault HTTP component

Запускать реальный `VaultHandler` с memory store/audit и HTTP server на OS-assigned
port. Таблично покрыть каждый route × method × actor × initialization state:

- documented success и все `400/401/403/404/409/413/503` branches;
- master/API route separation;
- missing grant/existence redaction;
- signed reason tampering и audit result;
- bootstrap race, state CAS, pending CAS и byte-identical retries;
- body limit, trailing JSON, unknown fields, path/query/percent variants;
- CORS allowed, wildcard, denied и requests без `Origin`;
- audit-before-response и best-effort audit для denied attempts.

Каждый negative mutation test сравнивает snapshot bytes/hash/revision до и после.

#### OpenAPI contract

OpenAPI является contract, а не только source для TypeScript types. Нужен
автоматический runtime conformance suite:

- все documented operations доступны, лишние management routes отсутствуют;
- request/response bodies и required headers валидируются по schema;
- runtime status codes входят в OpenAPI;
- generated `schema.ts` byte-stable после generation;
- Swagger показывает актуальные operations и не включает `Try it out`.

#### Admin core и adapters

- `AdminSession` тестируется с deterministic fake Vault: bootstrap, unlock, полный
  lifecycle, lost response, CAS conflict, corruption, lock clearing;
- Browser component test проверяет формы, one-time outputs, redaction, localStorage
  только для Vault origins и отображение audit;
- Admin MCP contract проверяет точный tool list, annotations, closed inputs,
  JSON-RPC recovery, stdout purity и отсутствие authority во второй session;
- одинаковая таблица commands/inputs прогоняется через Browser adapter и MCP adapter,
  а normalized state result сравнивается.

#### Agent components

- HTTP client использует controlled fetch для exact signed bytes, response limits,
  timeouts/abort, malformed JSON, unknown fields и tampering;
- client MCP сравнивается с CLI semantics для list/save;
- inject-env использует fake retriever для no-spawn paths и реальный harmless child
  для I/O/exit/signal semantics;
- file storage использует temp directory и реальные reopen/permission checks.

### 4.4. Integration и process tests

Integration test импортирует public package API либо запускает несколько процессов,
но не управляет UI как пользователь. Обязательные suites:

| Suite               | Реальные границы                  | Основные проверки                                         |
| ------------------- | --------------------------------- | --------------------------------------------------------- |
| Admin ↔ Vault       | HTTP + crypto + temp files        | bootstrap, full lifecycle, CAS, corruption                |
| Agent ↔ Vault       | HTTP + crypto                     | catalog, pending save, retrieve, revoke, tamper           |
| inject-env          | HTTP + OS child                   | all-or-nothing, env scrub, stdin/out/err, exit/signal     |
| MCP process         | stdio + real executable           | initialize, framing, recovery, output redaction           |
| Persistence restart | Vault process + same files        | state/master/audit survive restart                        |
| Concurrency         | two admin sessions + agent writer | no lost update, deterministic conflict                    |
| Fault proxy         | HTTP interception                 | lost response, changed body/reason/ciphertext             |
| Filesystem faults   | temp FS/fault adapter             | read-only, append failure, rename/fsync failure           |
| Storage ownership   | два Vault + одинаковые paths      | второй owner отвергнут либо locking исключает lost update |

Integration tests используют `mktemp`, port `0` либо проверенный свободный port,
новый Vault на suite и bounded timeout. Они никогда не читают и не очищают repository
`data/`. Два Vault используют одинаковые paths только в отдельном negative test
выбранной storage-ownership policy.

### 4.5. System E2E

System E2E запускает только production artifacts и публичные интерфейсы. Полный
каталог находится в [`e2e-test-scenarios.md`](./e2e-test-scenarios.md):

| Группа           | Scenario IDs                      | Что доказывает                         |
| ---------------- | --------------------------------- | -------------------------------------- |
| Build/docs       | `RUN-*`, `DOC-*`                  | deployability и public contract        |
| Admin/session    | `ADM-*`                           | bootstrap, unlock, authority lifetime  |
| Identities       | `ID-*`                            | one-time credential, rename/revoke     |
| Managed secrets  | `SEC-*`                           | CRUD и recipient matrix                |
| Pending          | `PEN-*`                           | agent create/update и admin adoption   |
| Agent            | `AGT-*`                           | catalog, MCP, getkey и child execution |
| Cross-client     | `PAR-*`, `CON-*`                  | parity, CAS и concurrency              |
| Recovery         | `RES-*`                           | restart и durable audit failure        |
| Security/browser | `BR-*`, `MCP-*`, `COR-*`, `OBS-*` | trust boundaries, tampering, leakage   |
| Raw protocol     | `API-*`                           | operations без отдельного CLI surface  |

Два режима E2E:

- **Smoke** на PR: production build, Admin MCP vertical slice, real client list,
  inject-env child hash check, restart и canary scan. Browser smoke обязательно
  использует реальный Chromium, а не jsdom. Дополнительные сценарии выбираются по
  change-impact matrix; каждый happy path не дублируется во всех adapters.
- **Full** перед release: все применимые сценарии актуальной версии каталога для
  заявленной client matrix, включая concurrency и disposable fault fixtures.

Applicability определяется до запуска из versioned scenario metadata и заявленного
release profile. `N/A` требует причины, ссылки на явно неподдерживаемую surface и
reviewer approval; `SKIP`/`BLOCKED` не равны `PASS`, а исключённую surface нельзя
заявлять поддерживаемой.

Browser и Admin MCP используют общую behavior matrix на component/contract уровне.
На E2E уровне через каждый adapter остаются только критические trust-boundary и
packaging flows плюс несколько parity canaries; это сохраняет реальную проверку
adapter-ов без квадратичного размножения одинаковых сценариев.

Исторические отчёты в `docs/e2e-runs/2026-08-15-*.md` относятся к более ранней
реализации с Go-компонентами. Они полезны как пример evidence, но **не подтверждают
текущую TypeScript-систему**. После миграции требуется новый полный report.

## 5. Сквозные направления

### 5.1. Security verification

Security checks не выделяются в одну верхушку — они присутствуют на каждом уровне.

| Attack/failure                    | Проверка                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------- |
| Stolen Vault files                | canary scan и попытка найти plaintext без master/API credential                              |
| Malicious/tampered Vault response | bit flips, identity/revision/graph changes, no child/no repair                               |
| Wrong/revoked API credential      | одинаковые redacted auth failures, немедленный revoke                                        |
| Replay/stale write                | identical retry succeeds, changed/stale body conflicts                                       |
| Reason substitution               | signature verification fails, event остаётся untrusted                                       |
| Browser origin attack             | real-browser CORS; никаких cookies/credentials headers                                       |
| Transcript/output leak            | scans stdout/stderr/MCP errors/reports; sensitive admin MCP явно исключён из public evidence |
| Partial secret acquisition        | child sentinel отсутствует, successful partial value не печатается                           |
| Dependency compromise             | audit/SBOM review и lockfile-only install                                                    |

Для каждого security run генерируются уникальные canaries. После flow выполняется
точный поиск master, credentials, descriptions и values в:

- Vault HTTP capture;
- `state.json`, `audit.jsonl`, `master-public.key`;
- Vault/client stdout и stderr;
- child argv и безопасном test output;
- screenshots, traces, videos и итоговом report;
- собранных static artifacts и OpenAPI examples.

Допустимые plaintext locations: trusted admin input/memory, sensitive Admin MCP
transcript, agent save input и environment целевого child. Эти locations не
публикуются как evidence.

Дополнительно перед значимым release выполняется ручной review изменений в crypto,
auth, validation, persistence и process-spawn коде. Coverage или green E2E не
заменяют такой review.

### 5.2. Resilience, crash consistency и recovery

Обычный graceful restart доказывает reopen persisted data, но не crash consistency.
Crash suite завершает процесс в контролируемых точках `write → file fsync → rename →
directory fsync`; power-loss guarantee дополнительно проверяется на каждом заявленном
filesystem или явно исключается из product contract.

Fault matrix:

| Fault point                                               | Требуемый oracle                                                                                                                                    |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| PUT не дошёл до Vault                                     | client error, state неизменён                                                                                                                       |
| Commit выполнен, `200` потерян                            | исход считается неопределённым; refresh видит не более одной mutation                                                                               |
| Audit append/write/fsync падает                           | allowed response `503`, child не запускается; проверяется отсутствие либо явно обработанный truncated tail                                          |
| State temp write/file-fsync/rename/directory-fsync падает | после reopen доступен old или complete new snapshot согласно выбранной durability guarantee; malformed/torn state никогда не принимается            |
| `SIGKILL` в каждой write-фазе                             | restart fail closed либо возвращает согласованный committed snapshot; ожидание подтверждается точными bytes/hash                                    |
| State/public-key file malformed                           | startup fail closed без overwrite                                                                                                                   |
| Audit содержит truncated/invalid line                     | определённая policy recovery или fail-closed; ни одна повреждённая запись не принимается молча и allowed retrieve не выдаёт value без durable event |
| Network stalls                                            | bounded timeout/abort, no retry mutation без explicit policy                                                                                        |
| Старый backup восстановлен                                | admin видит revision regression при наличии remembered newer revision; plaintext не раскрывается                                                    |

Текущая реализация `writeAtomic` fsync-ит temporary file и выполняет `rename`, но не
показывает directory fsync. Поэтому утверждение «torn JSON невозможен после power
loss» пока не является доказанной гарантией. Аналогично append в JSONL может оставить
обрезанную последнюю строку при kill до успешного fsync; тест обязан проверять
задокументированное recovery/fail-closed поведение, а не только happy-path restart.

Backup/restore test сохраняет и восстанавливает отдельно snapshot, master-public key
и audit. Проверяются file permissions, hash, revision, agent grants и возможность
append нового audit event после restore.

### 5.3. Performance и resource limits

Сначала фиксируются baselines, затем согласуются SLO. До появления продуктового SLO
release gate — отсутствие выраженной регрессии и соблюдение hard limits.

Dataset profiles:

| Profile | Identities | Secrets | Recipients/secret | Назначение                                 |
| ------- | ---------: | ------: | ----------------: | ------------------------------------------ |
| Tiny    |          1 |       1 |                 1 | fast tests                                 |
| Normal  |         10 |     100 |                 3 | обычный admin/list/retrieve baseline       |
| Large   |        100 |   1,000 |                10 | serialization, full validation, audit/load |

Измерять p50/p95 и memory для startup, signed state GET/PUT, admin full validation,
catalog list, retrieve+audit fsync и child startup. Сравнивать с сохранённым baseline
на одинаковом runner; регрессия более `2×` требует объяснения. Отдельно проверять:

- request/response limit `16 MiB`;
- save input limit `1 MiB`;
- MCP line limit `8 MiB`;
- audit response не более `200` events;
- отсутствие descriptor/process/listener leaks после повторных операций.

Load test не должен использовать production credentials или публиковать ciphertexts
и canaries.

### 5.4. Compatibility matrix

| Dimension  | PR                          | Nightly/release                                                     |
| ---------- | --------------------------- | ------------------------------------------------------------------- |
| Node.js    | минимальная заявленная `22` | `22` + текущая поддерживаемая LTS/current                           |
| OS         | Linux                       | Linux + macOS; Windows для Node CLI, Bash wrapper только Unix       |
| Browser    | Chromium smoke              | Chromium + Firefox + WebKit                                         |
| Filesystem | runner default              | Linux FS + macOS/Windows representative FS при заявленной поддержке |
| Transport  | direct HTTP                 | HTTP + выбранный TLS/reverse-proxy deployment profile               |

TLS termination и hostile child runtime не являются гарантией протокола v1, но
конкретный deployment profile должен иметь собственный smoke test.

### 5.5. Upgrade и persisted-format compatibility

Переход Go → TypeScript считается совместимым только после отдельного upgrade suite.
Golden fixture содержит не-production `state.json`, audit JSONL и
`master-public.key`, созданные бинарником последнего поддерживаемого Go release, а
также тестовые master/API credentials вне release artifacts. Fixture должен быть
детерминированно воспроизводим из зафиксированного Go artifact; TypeScript-код не
может сам генерировать единственный oracle для собственной совместимости.

На копии fixture Node release должен без migration-by-overwrite:

1. стартовать и не менять persisted bytes только из-за чтения;
2. unlock-нуть Vault старым master, list/retrieve все fixture secrets и прочитать audit;
3. добавить/update/revoke данные, append audit и корректно пережить restart;
4. сохранить decryptability старых envelopes, IDs, revisions, timestamps и ordering;
5. не выполнять скрытую re-encryption/normalization и не создавать format drift;
6. fail closed на несовместимом fixture с понятной backup-first ошибкой, не
   перезаписывая оригинал.

Перед upgrade test создаёт byte-identical backup всех трёх artifacts. Направление
совместимости — последний поддерживаемый Go release → текущий Node release;
обратимость Node → Go не предполагается без отдельного продуктового требования.

### 5.6. UI quality

Real-browser suite дополнительно проверяет:

- keyboard-only bootstrap/unlock/CRUD;
- label/name/role для forms, dialogs, one-time credentials и audit table;
- focus и error announcement после failure;
- отсутствие master/value в URL, DOM после disconnect, storage, screenshot и trace;
- responsive layout на согласованных viewport;
- browser reload и independent context session semantics.

Автоматизацию дополняет ручная exploratory-проверка keyboard/usability и проверка
Trusted Browser Admin origin в реальном deployment profile. Для заявленного
TLS/reverse-proxy профиля отдельно подтверждаются origin, CORS, headers, body limits
и отсутствие credential injection посредником.

## 6. Test data, isolation и oracles

### 6.1. Data matrix

Каждый suite использует generated, run-unique values:

- два независимых master;
- минимум три identities с разными grants;
- managed, pending, owner-revoked и zero-recipient secrets;
- ASCII, multibyte Unicode, newline, empty и maximum-size values;
- IDs/names на min/max boundaries и invalid соседние значения;
- canaries длиной не менее 32 random bytes, сравниваемые внутри child по SHA-256.

Secrets не помещаются в test title, command argv, snapshot, fixture filenames или
report. Deterministic protocol vectors — единственное исключение; они не являются
реальными credentials.

### 6.2. Isolation

- отдельный temp directory и Vault process на независимый сценарий либо явно
  документированную последовательность;
- OS-assigned/free ports, bounded startup wait и гарантированный process cleanup;
- явные `KEYHORT_VAULT_*_PATH`; repository `data/` запрещён;
- новый browser context для session-lifetime checks;
- никакого общего mutable Vault между параллельными CI jobs;
- fault fixtures disposable и не используются следующим scenario.

### 6.3. Oracles

Тест не считается доказательством без явного oracle:

| Класс           | Oracle                                                                 |
| --------------- | ---------------------------------------------------------------------- |
| Mutation        | revision/hash/exact bytes до и после                                   |
| Authorization   | HTTP status + одинаковая redacted error surface + audit trusted/result |
| Confidentiality | exact canary scan по всем недоверенным artifacts                       |
| Crypto          | independent standard vector, round-trip и tamper rejection             |
| Process         | spawn sentinel, env hash, I/O markers, exit/signal status              |
| Durability      | syscall fault point, fsync/response ordering, reopen и exact file hash |
| UI              | visible state + network trace + browser storage inspection             |
| Contract        | OpenAPI schema validation и exact MCP tool schemas                     |

### 6.4. Test doubles и независимость oracle

- Controlled Vault/fetch/clock/random doubles допустимы в unit/component tests для
  точного воспроизведения branches, но не заменяют соответствующий integration test.
- Production crypto не mock-ается в component, integration или E2E. Для HKDF и
  Ed25519 используются независимые RFC 5869/RFC 8032 vectors, для
  XChaCha20-Poly1305 — опубликованные reference vectors, для JCS — RFC 8785 corpus.
- Round-trip, построенный одной и той же реализацией с обеих сторон, не является
  достаточным oracle: correlated encode/decode bug должен ловиться independent
  vector либо второй reference implementation в test tooling.
- Контролируемая randomness разрешена для воспроизводимых vectors/property tests.
  E2E использует реальный CSPRNG и проверяет uniqueness, length/encoding и отсутствие
  совпадений, а не конкретное значение.
- Mock не должен ослаблять production validation, auth, crypto или filesystem
  ordering. Если double реализует protocol, для него обязателен общий contract suite
  с production adapter.

### 6.5. Детерминированное окружение

- CI фиксирует timezone (`UTC`), locale/encoding и явно задаёт clock там, где время
  является входом нижнего слоя; real-process/E2E проверяет допустимые интервалы.
- Property/fuzz suite печатает seed до запуска и сохраняет seed плюс минимизированный
  input при failure. Повторный запуск принимает этот seed явно.
- Сеть, process startup и shutdown имеют bounded timeouts и readiness probes. Fixed
  sleeps запрещены; timeout сам по себе не используется как доказательство события.
- Параллельность не зависит от порядка test discovery: paths, ports, IDs, browser
  profiles и random seeds уникальны для job/scenario.
- Locale-sensitive sorting, Unicode normalization и timestamp serialization
  проверяются явными expected bytes, а не окружением developer machine.

## 7. Traceability и текущий baseline

### 7.1. Requirement и change-impact coverage

Каждое нормативное MUST/acceptance criterion получает стабильный requirement или
scenario ID и ссылки минимум на один lower-level test, а для пересечения deployable
границ — ещё на один system E2E. Автоматические test names/metadata и reports должны
содержать эти IDs. Наличие строкового покрытия без assertion на требование не
считается traceability.

PR обязан приложить машинно проверяемый список затронутых surfaces и выбранных suites:

| Изменённая поверхность         | Минимально обязательные проверки сверх fast loop                                  |
| ------------------------------ | --------------------------------------------------------------------------------- |
| Crypto/protocol/validation     | independent vectors, property/tamper corpus, Admin ↔ Vault и leakage smoke        |
| Vault auth/state/audit/storage | полная route/actor table, process restart, fault/concurrency и agent smoke        |
| Browser/MCP/client adapter     | общий adapter contract + настоящий E2E только затронутого adapter и parity canary |
| inject-env/process             | no-spawn matrix, real child I/O/exit/env scrub и canary scan                      |
| Build/package/config           | clean packed install, bin/shebang/mode, production startup и deployment smoke     |
| Normative spec/OpenAPI         | schema/runtime conformance и проверка ссылок/покрытия scenario IDs                |

Изменение critical path (`crypto`, auth, authorization, persistence, audit-before-
response или process spawn) всегда запускает security/integration smoke независимо
от эвристики changed files. Если impact analyzer не может классифицировать diff, он
выбирает более широкий безопасный набор, а не пропускает suite.

### 7.2. Текущий baseline

Условные обозначения: `✓` — автоматизировано сейчас, `△` — есть только часть,
`○` — требуется.

| Область                       | Unit | Component | Integration | Current E2E | Full target |
| ----------------------------- | :--: | :-------: | :---------: | :---------: | :---------: |
| Crypto/signatures/envelopes   |  ✓   |     △     |      ✓      |      △      |      ○      |
| State graph/admin lifecycle   |  ✓   |     ✓     |      ✓      |      △      |      ○      |
| Vault auth/routes/CAS/CORS    |  △   |     ✓     |      ✓      |      △      |      ○      |
| Persistence/audit/restart     |  ✓   |     △     |      △      |      △      |      ○      |
| Agent HTTP/list/save/retrieve |  △   |     ✓     |      ✓      |      ✓      |      ○      |
| inject-env/getkey process     |  ✓   |     △     |      ✓      |      ✓      |      ○      |
| Agent/Admin MCP contracts     |  ✓   |     ✓     |      ✓      |      △      |      ○      |
| Real Browser Admin            |  △   |     △     |      △      |      △      |      ○      |
| OpenAPI/Swagger conformance   |  △   |     ✓     |      △      |      ✓      |      ○      |
| Fault/recovery/concurrency    |  △   |     △     |      △      |      ○      |      ○      |
| Leakage/security scans        |  ○   |     △     |      △      |      △      |      ○      |
| Compatibility/performance     |  ○   |     ○     |      ○      |      ○      |      ○      |

Фактический baseline репозитория на `2026-08-16`:

- `57` Vitest tests: `33` colocated и `24` cross-package в `/tests/`;
- `3` real-Chromium Playwright contract/parity/security tests;
- `2` shell suites;
- production-process suites для restart, auth/status, audit, admin/secret/pending
  lifecycle, CLI stdin, corruption, storage ownership и Browser/Admin-MCP parity;
- versioned manifest всех `62` E2E scenarios: `6 covered`, `56 partial`, `0 missing`;
- committed CI выполняет clean install, Chromium setup, formatting, generated drift,
  dependency audit и полный `npm test`;
- есть deterministic protocol/property corpus, но отсутствуют coverage thresholds,
  generative fuzz framework и compatibility/performance jobs; полного TS-era release
  report пока нет.
- не доказаны Go → Node persisted-format upgrade, directory durability и
  power-loss recovery.

Эта таблица не помечает исторический ручной прогон как текущую автоматизацию.

### 7.3. Инвентарь существующих suites

| Suite                                      | Фактический уровень    | Уже доказано                                           | Главный пробел                                 |
| ------------------------------------------ | ---------------------- | ------------------------------------------------------ | ---------------------------------------------- |
| `packages/admin-core/src/crypto.test.ts`   | unit/vector            | KDF, signatures, envelopes, pending round-trip         | generated properties и широкий tamper corpus   |
| `packages/admin-core/src/session.test.ts`  | component              | admin lifecycle, audit, validation, stale mutation     | fault matrix и оба real adapters               |
| `packages/client/src/index.test.ts`        | unit/contract          | URL/credential/env validation, malformed catalog       | exact wire bytes, timeout/body-limit matrix    |
| `apps/vault/src/storage.test.ts`           | component/temp FS      | snapshot reopen, audit ordering, master init           | injected fsync/rename/crash faults             |
| `apps/vault/src/handler.test.ts`           | component/integration  | vertical slice, audit fail-closed, CORS, grants, retry | полная route/status table и body boundaries    |
| `apps/client-inject-env/src/core.test.ts`  | unit/process component | config, scrub, no-spawn, injection, conflict warning   | stdin/I/O/exit/signal matrix                   |
| `apps/client-mcp/src/server.test.ts`       | contract               | list/save tools, redaction, invalid arguments          | framing/oversize/recovery corpus               |
| `apps/admin-mcp/src/server.test.ts`        | contract               | tool surface и dispatch                                | полный lifecycle и process isolation           |
| `tests/ui/admin-web/App.test.ts`           | jsdom component        | bootstrap UI, recent origins, unlock prompt            | real browser/network/storage/security          |
| `tests/shell/getkey_test.sh`               | shell adapter          | argument delegation                                    | реальный retrieve/child/error matrix           |
| `tests/shell/admin_mcp_integration.sh`     | process E2E smoke      | Admin MCP → Vault → list/inject → audit                | Browser, concurrency, corruption и full matrix |
| `tests/integration/*.test.ts`              | process integration    | restart, protocol, lifecycle, races, CLI, corruption   | crash faults, upgrade и полная adapter matrix  |
| `tests/e2e/admin-browser-parity.spec.ts`   | real-browser E2E       | Browser ↔ Admin MCP parity и отсутствие local backend  | полная Browser acceptance/browser matrix       |
| `tests/contract/scenario-coverage.test.ts` | traceability contract  | все catalog IDs имеют честный status/evidence/target   | requirement-level MUST mapping                 |

Название файла не определяет уровень: например, handler test с настоящим HTTP server
является component/integration test, а jsdom UI test не является browser E2E.

## 8. Execution tiers и release gates

### 8.1. Local fast loop

Цель — быстрый feedback по изменённому package:

1. package-level Vitest;
2. package TypeScript build;
3. связанный component test;
4. перед handoff — `npm run build` и `npm test`.

### 8.2. Каждый PR

Обязательные jobs на clean checkout:

1. install/lockfile/static/generated checks;
2. все unit/property/component tests;
3. integration suites с temp HTTP/files/process;
4. production build и executable-bin smoke;
5. E2E smoke через Admin MCP и реальный Chromium;
6. dependency и exact-canary scans;
7. change-impact suites и coverage для затронутых critical modules.

Следующие coverage thresholds — цель rollout после подключения V8 coverage,
фиксации baseline и проверки корректности source maps; они не являются уже
действующим gate текущего репозитория:

- crypto/auth/validation/Vault authorization/env scrubbing: не менее `95%` line и
  branch;
- остальные core modules: не менее `85%` line и branch;
- UI adapters: не менее `75%` branch;
- changed lines: не менее `90%`.

Generated schema/types, declarations и доказанно тонкие executable entrypoints
исключаются только явным списком в committed config; core logic исключать нельзя.
Coverage — диагностический floor. Приоритет имеют requirement, branch и risk
coverage, mutation survival и meaningful assertions, а не максимизация line rate.
Threshold активируется по module family после зелёного baseline и не понижается для
маскировки gap без owner, rationale и срока.

### 8.3. Nightly

- full property/fuzz corpus с сохранением минимальных seeds;
- Node/OS/browser compatibility matrix;
- concurrency и deterministic fault injection;
- large dataset/load/resource-leak baseline;
- backup/restore и corruption matrix;
- selective mutation testing crypto/auth/validation pure functions.

### 8.4. Release candidate

1. clean tagged checkout и `npm ci`;
2. полный build/static/dependency/SBOM/provenance gate;
3. весь unit/component/integration pipeline;
4. все применимые сценарии актуального E2E-каталога на production artifacts;
5. критическая Browser/Admin MCP parity matrix на независимых Vault;
6. fault/recovery/concurrency и canary leakage scan;
7. compatibility matrix заявленных platforms;
8. Go → Node persisted-format upgrade suite;
9. закрыты все `OPEN` decisions из 2.2;
10. manual security review critical diff и exploratory accessibility/usability check;
11. smoke Trusted Browser Admin origin и заявленного TLS/reverse-proxy profile;
12. redacted report в `docs/e2e-runs/<date>-<commit>.md`;
13. уничтожение sensitive fixtures и проверка, что они не попали в git/artifacts.

## 9. Defect, flake и evidence policy

### 9.1. Defect policy

| Severity | Пример                                                                                 | Release                     |
| -------- | -------------------------------------------------------------------------------------- | --------------------------- |
| `P0`     | plaintext leak, auth bypass, wrong recipient, spawn после partial failure, lost update | всегда block                |
| `P1`     | основной admin/agent flow не работает, restart loss, contract incompatibility          | block                       |
| `P2`     | некритичный UI/docs/compatibility defect                                               | решение и owner обязательны |

Expected failure не считается pass без проверки отсутствия mutation и leakage.

### 9.2. Flake policy

- retry допустим только для сбора diagnostics, не для превращения красного job в
  зелёный;
- любой flaky `P0` test блокирует release до исправления test или продукта;
- timing waits заменяются readiness probes/events; fixed sleeps запрещены;
- random/property failure сохраняет seed и минимизированный input;
- flaky test получает owner и deadline, а не бессрочный quarantine.

### 9.3. Evidence

Report для каждого E2E/fault scenario содержит:

| Field              | Содержание                                       |
| ------------------ | ------------------------------------------------ |
| Commit/environment | commit, Node/OS/browser versions                 |
| Scenario           | стабильный ID и client matrix                    |
| Result             | `PASS`, `FAIL`, `BLOCKED`; пропуск не равен pass |
| Evidence           | status/exit, revisions/hashes, redacted markers  |
| Artifacts          | путь только к несекретному screenshot/log/trace  |
| Deviation          | expected, actual, severity, defect link/owner    |

Запрещено прикладывать master, credentials, plaintext values, полный sensitive MCP
transcript или raw environment dump.

CI публикует только redacted artifacts. Для них задаются owner и конечный retention
window; provenance/SBOM хранятся по release policy. Sensitive traces и временные
fixtures по умолчанию не загружаются, удаляются при завершении job и имеют отдельный
короткий retention только при явно одобренной защищённой диагностике. Cleanup
проверяется test harness и не полагается лишь на истечение срока CI artifact.

## 10. Итоговый критерий полной приёмки

Система полностью протестирована для release только если одновременно выполнено:

1. clean build/static/generated/dependency gates зелёные;
2. unit/property/component/integration suites зелёные на обязательных platforms;
3. активированные coverage gates выполнены и нет необъяснённых critical branches;
4. все применимые сценарии актуального E2E-каталога имеют `PASS` для заявленной
   client/platform matrix;
5. Browser и Admin MCP дают одинаковую management model;
6. каждый grant/revoke подтверждён реальным agent behavior;
7. upgrade fixture прочитан без format drift, а fault tests подтверждают выбранную
   durability и storage-ownership policy без silent partial/torn/lost state;
8. canary scans не обнаружили secrets/credentials в недоверенных locations;
9. нет открытых `P0/P1`, flaky security tests или непроверенных critical changes;
10. runtime/OpenAPI/E2E не расходятся по protocol status semantics;
11. release report redacted, review пройден, sensitive fixtures уничтожены.

Green `npm test` является обязательным baseline, но само по себе не означает, что
вся система прошла полную приёмку.

## 11. Приоритет автоматизации

Минимальный Pareto-efficient порядок закрытия пробелов:

1. **P0:** автоматический exact-canary scan всех недоверенных artifacts и fault-proxy
   mutation oracle.
2. **P0:** coverage gates для critical modules и расширение deterministic corpus до
   generative property/fuzz tests с сохранением seeds.
3. **P1:** directory-fsync, crash/power-loss и backup/restore suites в заявленной
   filesystem matrix.
4. **P1:** расширить real-browser canaries до полной Browser/Admin-MCP lifecycle и
   error-presentation matrix.
5. **P1:** Go → Node upgrade fixtures и автоматизация полной release matrix.
6. **P2:** полная Browser/OS matrix, performance, accessibility и selective mutation
   jobs.

Добавлять новый test framework следует только когда он закрывает конкретный gap:
Vitest остаётся для нижних слоёв; real-browser automation требует Playwright;
property/fuzz library выбирается отдельно и используется прежде всего для pure
protocol/validation code. Не нужно дублировать одни и те же happy paths во всех
frameworks.
