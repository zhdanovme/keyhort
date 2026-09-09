# Keyhort: функциональные E2E-сценарии

> Это каталог верхнего уровня пирамиды. Полная структура unit, property, component,
> integration, security, resilience и release gates описана в
> [`test-strategy.md`](./test-strategy.md).

## 1. Назначение

Этот документ — исполняемая спецификация для тестового агента, который проверяет
собранный продукт через его публичные интерфейсы. Цель — доказать, что оба
admin-клиента дают одинаковый результат, а созданные ими identities, secrets и
grants реально работают в agent-клиентах.

Ключевые слова **MUST**, **MUST NOT** и **SHOULD** задают обязательность AC
(Acceptance Criteria). Сценарий считается пройденным только при выполнении всех его
AC.

## 2. Охват и границы

Проверяются реальные процессы и production build:

| Обозначение | Клиент/компонент                                   | Роль в тестах                                   |
| ----------- | -------------------------------------------------- | ----------------------------------------------- |
| `BA`        | Browser Admin                                      | Полное управление Vault напрямую из браузера    |
| `AM`        | `keyhort-admin-mcp`                                | Полное управление Vault через MCP tools         |
| `CC`        | `keyhort-client-mcp list/save`                     | Catalog CLI и создание pending secret           |
| `CM`        | stdio MCP из `keyhort-client-mcp mcp`              | Discovery и создание pending secret             |
| `EI`        | `keyhort-client-inject-env exec`                   | Получение values и запуск child с env injection |
| `GK`        | Bash wrapper `getkey`                              | Безопасный запуск одной команды с secret        |
| `V`         | Vault                                              | Хранение ciphertext state и retrieval audit     |
| `OA`        | OpenAPI/Swagger                                    | Документация Vault protocol, не admin-клиент    |

`BA` и `AM` — единственные admin-клиенты. Swagger не выполняет локальную
криптографию и не считается третьим admin-клиентом. Устаревший privileged local
admin daemon и `/local/*` не входят в целевую архитектуру.

Не входят в E2E-приёмку: TLS termination, online master rotation, защита
скомпрометированного agent runtime, rate limiting конкретного ingress и способ
безопасного provisioning credentials на host. Они не должны молча добавляться как
обязательные требования v1.

## 3. Правила выполнения

### 3.1. Проверка именно публичных интерфейсов

1. Собрать код текущего checkout и запускать полученные production artifacts.
2. Admin-операции выполнять через видимый UI `BA` или tools `AM`, а agent-операции —
   через реальные бинарники/MCP stdio. Импорт application core из теста запрещён.
3. Прямой Vault HTTP допустим только в сценариях `DOC`, `API`, `COR`, `OBS` и `RES`,
   где он явно нужен для проверки протокола, повреждения fixture или fault
   injection.
4. `AM` MUST объявлять ровно публичные tools `admin_status`, `admin_connect`,
   `admin_disconnect`, `admin_bootstrap`, `admin_unlock`, `admin_get_state`,
   `admin_create_api_key`, `admin_rename_api_key`, `admin_revoke_api_key`,
   `admin_upsert_secret` и `admin_delete_secret`. Тестовый агент MUST получить их
   через `tools/list` и использовать по именам; отсутствующий/дополнительный tool —
   failure, а не повод вызвать Vault напрямую.
5. Все сценарии, где `BA` и `AM` перечислены через запятую, выполнить дважды на
   независимых чистых Vault: один раз через `BA`, второй — через `AM`. Остальные
   перечисленные в заголовке клиенты участвуют в обоих прогонах.
6. Сценарии `BA + AM` используют два одновременно живых, независимых admin session
   одного Vault.
7. После каждого ожидаемо неуспешного изменения повторно прочитать state через
   admin-клиент и подтвердить, что global revision и содержимое не изменились.

### 3.2. Изолированное окружение

Для каждого независимого прогона использовать новый временный каталог и свободные
порты. Явно задать как минимум пути Vault state, audit и master public key, а также
allowed browser origin. Нельзя использовать или очищать repository `./data`.

Каждый Vault должен стартовать как отдельный OS process. Для persistence-сценария он
перезапускается с теми же файлами; для остальных — с новыми.

### 3.3. Тестовые данные

Создать во время прогона, не коммитить и не копировать в итоговый отчёт:

| Alias                                              | Значение/назначение                                    |
| -------------------------------------------------- | ------------------------------------------------------ |
| `MASTER_A`, `MASTER_B`                             | Master двух независимых Vault                          |
| `ALICE`, `BOB`, `CAROL`                            | Три API identities в сценариях                          |
| `alice-ci`, `bob-dev`, `carol-ops`                 | Их уникальные short purpose names                       |
| `ALICE_ID`, `BOB_ID`, `CAROL_ID`                   | Их opaque protocol IDs                                  |
| `ALICE_CRED`, `BOB_CRED`, `CAROL_CRED`             | Их one-time credentials                                 |
| `alpha`, `beta`, `orphan`, `pending`               | Валидные secret IDs                                    |
| `VALUE_A1`, `VALUE_A2`, `VALUE_B`, `VALUE_PENDING` | Разные случайные UTF-8 canary длиной не менее 32 bytes |
| `DESC_A`, `DESC_PENDING`                           | Уникальные description canary                          |

Сравнивать secret внутри child process по заранее вычисленному SHA-256, не печатая
значение. Child command, argv, stdout и stderr не должны содержать plaintext canary.

### 3.4. Наблюдаемость без утечек

Сохранить для каждого сценария: ID, client, команды или MCP tool names, HTTP status/
process exit status, state revision до/после и краткое redacted evidence. Для `BA`
добавлять screenshot только если на нём нет master, API credential, description
canary или secret value.

Полный stdio transcript `AM` считается чувствительным: tool input может содержать
master/value, а one-time result — master/API credential. Его можно временно хранить
только как secret evidence, нельзя прикладывать к отчёту; после извлечения redacted
status/revision его нужно удалить.

Для security-сценариев использовать локальный recording proxy и отдельные process
logs. После прогона искать точные canary во всех недоверенных артефактах: HTTP
request/response bodies Vault, state, master-public file, audit, Vault logs и report.
Master/API credentials также искать там целиком. Секретные evidence-файлы после
проверки удалить.

Допустимые места plaintext ограничены trusted client memory/input, одноразовым
выводом созданного credential его администратору, расшифрованным catalog view и
environment целевого child process.

## 4. Общие инварианты AC

Эти AC применяются ко всем сценариям без повторения:

- `V` MUST NOT получать или сохранять master, API credentials, description либо
  secret value в plaintext. Он может видеть public keys, IDs, access graph,
  revisions, ciphertext sizes и audit metadata.
- Admin mutation MUST быть validated full-state replacement с CAS. При ошибке не
  допускаются partial write, silent repair, automatic merge или выдача credential.
- `BA` и `AM` MUST хранить master только в памяти своей session. Новая browser page/
  новый MCP process не должны быть автоматически unlocked.
- Admin state view MUST показывать short identity names как основные labels, а IDs —
  только как secondary protocol identifiers; также descriptions, recipients, pending
  status и owner provenance, но MUST NOT возвращать сохранённые secret values.
- Agent grant определяется только recipient matrix. `owner_api_key_id` не даёт
  доступа сам по себе.
- `CC`, `CM`, `EI` и `GK` MUST NOT иметь штатную операцию, печатающую raw secret.
- Любая выдача allowed value ciphertext MUST происходить только после durable audit
  append. Catalog listing audit event не создаёт.
- Любая ошибка signature, decrypt, identity/revision check или graph validation MUST
  завершаться fail closed.

## 5. Матрица функционального паритета admin-клиентов

| Capability                    | `BA` | `AM` | Обязательные сценарии |
| ----------------------------- | :--: | :--: | --------------------- |
| Probe empty/initialized Vault |  ✓   |  ✓   | `ADM-01`, `ADM-04`    |
| Bootstrap и one-time master   |  ✓   |  ✓   | `ADM-02`, `ADM-03`    |
| Unlock/refresh state          |  ✓   |  ✓   | `ADM-04`–`ADM-07`     |
| Create/rename/revoke identity |  ✓   |  ✓   | `ID-01`–`ID-07`       |
| Create/update/delete secret   |  ✓   |  ✓   | `SEC-01`–`SEC-09`     |
| Изменить recipient matrix     |  ✓   |  ✓   | `SEC-04`, `SEC-06`    |
| Review/adopt pending secret   |  ✓   |  ✓   | `PEN-01`–`PEN-07`     |
| Обработать CAS conflict       |  ✓   |  ✓   | `CON-01`, `CON-02`    |

## 6. Сценарии

### 6.1. Сборка, запуск и публичная документация

#### `RUN-01` — production build и запуск компонентов (`BA`, `AM`, `CC`, `CM`, `EI`, `GK`, `V`)

**Предусловия:** чистое окружение с заявленной в README версией Node.js.

**Действия:** выполнить документированный production build; запустить Vault, Browser
Admin и оба stdio MCP; вызвать оба agent binaries с поддерживаемыми командами и
подключить `getkey`.

**AC:**

- build MUST завершиться без ручного редактирования generated files;
- MUST существовать запускаемые artifacts для `V`, `AM`, `CC`, `EI` и deployable
  `BA`;
- `AM` и `CM` MUST успешно отвечать на MCP `initialize` и `tools/list` по stdio;
- `BA` MUST загружаться как static/browser app без privileged crypto daemon;
- startup output MUST NOT содержать credentials или secret material.

#### `DOC-01` — OpenAPI и Swagger соответствуют runtime (`OA`, `V`)

**Действия:** открыть Swagger, получить OpenAPI document и сопоставить его с
фактическими запросами к Vault.

**AC:**

- документ MUST быть валидным OpenAPI и Swagger UI MUST его отображать;
- MUST быть описаны `GET/PUT /v1/state`, `GET /v1/audit`, `GET /v1/secrets` и
  `GET/PUT/DELETE /v1/secrets/{secretId}` со headers, bodies, status codes и schemas;
- bootstrap, CAS/idempotent retry, CORS, audit-before-response и отсутствие plaintext
  MUST быть объяснены;
- Swagger MUST явно сообщать, что он документирует ciphertext protocol и не заменяет
  `BA`/`AM`;
- интерактивный `Try it out` MUST быть отключён, чтобы generic explorer не выглядел
  как безопасный admin workflow;
- фактический неизвестный route MUST вернуть `404`, а не скрытый management API.

#### `RUN-02` — Vault стартует пустым и переживает обычный restart (`V`)

**Действия:** запустить Vault на новых путях, выполнить unsigned probe, остановить и
запустить с теми же путями.

**AC:**

- оба probe до bootstrap MUST вернуть revision `0`, пустые arrays и initialized
  header `false`;
- state/master/audit paths MUST быть созданы только в явно заданном test directory;
- restart MUST NOT сам генерировать master identity или менять revision.

### 6.2. Admin session, bootstrap и unlock

#### `ADM-01` — подключение к empty и initialized Vault (`BA`, `AM`)

**Действия:** подключиться сначала к fresh Vault, затем к уже initialized Vault.

**AC:** client MUST различить состояния `empty` и `initialized`; для empty MUST
предлагаться bootstrap, для initialized — unlock; unsigned probe initialized Vault
MUST NOT раскрыть snapshot.

#### `ADM-02` — bootstrap fresh Vault (`BA`, `AM`)

**Действия:** выполнить bootstrap и сохранить возвращённый `MASTER_A` во временное
trusted storage теста.

**AC:**

- MUST быть создан ровно один новый master и установлена только соответствующая
  public key;
- state MUST остаться логически пустым с revision `0`;
- master MUST быть возвращён администратору ровно в результате bootstrap и client
  session MUST стать unlocked;
- повторное чтение state/status MUST NOT возвращать master;
- Vault artifacts и wire capture MUST NOT содержать `MASTER_A`.

#### `ADM-03` — повторный и конкурентный bootstrap запрещён (`BA`, `AM`)

**Действия:** после `ADM-02` повторить bootstrap тем же и другим admin client; отдельно
запустить два bootstrap почти одновременно на clean Vault.

**AC:** ровно один запрос MUST победить; остальные MUST получить conflict/указание,
что Vault уже initialized; master public key MUST остаться одной; state MUST остаться
валидным revision `0`; проигравший client MUST NOT показать новый master как успешно
принятый Vault.

#### `ADM-04` — unlock корректным и неверным master (`BA`, `AM`)

**Действия:** в новой session сначала ввести malformed master, затем `MASTER_B` от
другого Vault, затем правильный `MASTER_A`.

**AC:** первые две попытки MUST оставить client locked и не менять Vault; сообщение
не должно содержать key material; правильный master MUST пройти signed state read,
полную decrypt/graph validation и открыть revision `0`.

#### `ADM-05` — master исчезает при завершении session (`BA`, `AM`)

**Действия:** после unlock перезагрузить/закрыть browser context либо завершить MCP
process; открыть новую session того же клиента.

**AC:** новая session MUST требовать master заново; master MUST отсутствовать в
cookies, local/session storage, IndexedDB, browser cache, files/config/env MCP
process и последующих client outputs.

#### `ADM-06` — переключение Vault очищает authority (`BA`, `AM`)

**Действия:** unlocked client для Vault A переключить на Vault B.

**AC:** session MUST немедленно перестать быть unlocked для A; операции над B MUST
требовать `MASTER_B`; `MASTER_A` MUST NOT использоваться автоматически; ни один
Vault не меняется от одной операции connect/switch.

#### `ADM-07` — недоступный/невалидный Vault (`BA`, `AM`)

**Действия:** подключиться к URL с path/query, неподдерживаемой scheme, закрытому
порту и HTTP endpoint с неожиданным ответом.

**AC:** client MUST показать безопасную actionable error, не перейти в connected/
unlocked state и не сохранить master; повтор с валидным origin MUST работать без
перезапуска клиента.

#### `ADM-08` — независимые admin sessions одного Vault (`BA + AM`)

**Действия:** bootstrap через один client, unlock тем же master во втором, сравнить
state views; закрыть один client.

**AC:** обе session MUST независимо видеть одну revision и одинаковую management
model; закрытие/lock одной MUST NOT lock другую и MUST NOT менять Vault.

### 6.3. API identities

#### `ID-01` — создание identity и one-time credential (`BA`, `AM`)

**Действия:** создать `ALICE` с short purpose name `alice-ci`, сохранить credential
только в secret test fixture, затем refresh/get state.

**AC:** global revision MUST увеличиться на `1`; state view MUST показать новый
short name как основной label и opaque API ID как secondary identifier; credential
MUST быть возвращён только результатом успешного create и MUST NOT появиться при
refresh/list; public state MUST содержать name, ID и signing public key, но не
credential/private key. Create без name, с invalid или duplicate name MUST быть
отклонён без mutation.

#### `ID-02` — несколько identities уникальны (`BA`, `AM`)

**Действия:** создать `BOB` и `CAROL` с short names `bob-dev` и `carol-ops`.

**AC:** все IDs и credentials MUST быть различны и parseable штатными `CC`/`EI`;
каждый create MUST дать ровно `+1` global revision; state view MUST содержать три
identity names и IDs без secret credentials.

#### `ID-03` — ошибка persistence не выдаёт credential (`BA`, `AM`)

**Действия:** (a) fault proxy отклоняет admin PUT до commit; (b) на отдельном clean
state proxy пропускает commit, но теряет успешный ответ.

**AC:** в варианте (a) операция MUST завершиться ошибкой, client MUST NOT показать
credential, revision и identity list MUST остаться прежними. В варианте (b) client
MUST сообщить ошибку/неопределённый исход и MUST NOT показать неподтверждённый
credential; refresh MAY обнаружить ровно одну committed identity и один revision
increment. Client MUST NOT молча создать вторую identity при обработке ошибки;
orphan identity следует отозвать перед продолжением прогона.

#### `ID-04` — revoke identity удаляет все её grants (`BA`, `AM`)

**Предусловия:** `alpha` выдан `ALICE` и `BOB`, `beta` — только `ALICE`.

**Действия:** revoke `ALICE`.

**AC:** identity MUST исчезнуть; global revision MUST вырасти на `1`; каждая
затронутая secret revision MUST увеличиться; recipient envelopes `ALICE` MUST
исчезнуть, доступ `BOB` к `alpha` сохраниться; старый credential `ALICE` MUST получать
authentication failure и не видеть catalog.

#### `ID-05` — revoke неизвестной/already revoked identity (`BA`, `AM`)

**Действия:** повторить revoke `ALICE` и передать syntactically invalid/unknown ID.

**AC:** обе операции MUST быть отклонены без изменения revision, identities, secrets
и grants; ошибка MUST NOT раскрывать credential data.

#### `ID-06` — revoke owner identity не теряет pending value (`BA`, `AM`, `CC`)

**Предусловия:** `ALICE` создала отдельный pending secret, который admin ещё не
принял.

**Действия:** revoke `ALICE`, затем выдать сохранённый secret новой identity `BOB`.

**AC:** `ALICE` и её единственный recipient envelope MUST исчезнуть; запись MUST быть
локально принята admin-клиентом как managed secret с master envelope, пустой recipient
matrix и сохранённым owner provenance; plaintext MUST не потеряться и после grant
`BOB` MUST получить exact original value. `ALICE` MUST не иметь доступа после revoke;
mutation MUST остаться одним атомарным full-state replacement.

#### `ID-07` — rename identity обновляет operational label (`BA`, `AM`)

**Действия:** переименовать `BOB` в новый валидный уникальный purpose name и сделать
refresh; отдельно попробовать invalid и уже занятый name.

**AC:** успешный rename MUST дать ровно `+1` global revision, сохранить opaque ID,
credential и grants, а UI/MCP state, recipients и owner labels MUST показывать новое
имя как основное. Invalid/duplicate rename MUST быть отклонён без mutation.

### 6.4. Managed secrets и recipient matrix

#### `SEC-01` — создать secret с одним recipient (`BA`, `AM`)

**Действия:** создать `alpha` с `DESC_A`, `VALUE_A1` и recipient `ALICE`.

**AC:** global revision MUST дать `+1`; secret revision MUST быть `1`; admin view
MUST показать ID, description, `ALICE`, `pending=false`, но не value; `ALICE` MUST
увидеть ID/description через `CC list` и успешно использовать exact value через
`EI exec`; `BOB` MUST не видеть и не получать secret.

#### `SEC-02` — валидные граничные IDs и Unicode payload (`BA`, `AM`)

**Действия:** создать IDs `a`, `a-0_b` и ID длиной 64 символа; использовать Unicode,
переводы строк и shell metacharacters в description/value.

**AC:** value MUST round-trip в child environment без нормализации или интерпретации
shell; Unicode description MUST round-trip в catalog; admin/client MUST не напечатать
value; catalog ordering MUST быть лексикографическим по ID.

#### `SEC-03` — невалидный create отклоняется атомарно (`BA`, `AM`)

**Действия:** по отдельности проверить uppercase/leading digit/65-char/path-like ID,
unknown recipient и отсутствие value у нового secret.

**AC:** UI/tool MUST валидировать либо безопасно отобразить Vault validation error;
ни один вариант MUST NOT изменить revision/state или создать partial recipient
envelopes.

#### `SEC-04` — добавить и убрать recipients (`BA`, `AM`)

**Действия:** добавить `BOB` к `alpha`, затем убрать `ALICE`.

**AC:** каждая успешная mutation MUST дать `+1` global и `+1` secret revision;
после add оба catalog/exec работают с exact value; после remove `ALICE` не видит и
не получает `alpha`, а `BOB` продолжает получать; owner metadata не влияет.

#### `SEC-05` — изменить description, сохранив value (`BA`, `AM`)

**Действия:** отредактировать `alpha`, изменить только description, оставить value
пустым/в режиме keep current.

**AC:** revisions MUST увеличиться на `1`; новый description MUST появиться в admin
view и catalog всех recipients; child MUST получить прежний `VALUE_A1`; ни один
read response MUST не раскрыть прежний value администратору.

#### `SEC-06` — заменить value, сохранив metadata/grants (`BA`, `AM`)

**Действия:** изменить только value `alpha` на `VALUE_A2`.

**AC:** revisions MUST увеличиться; ID, description и recipients MUST сохраниться;
все текущие recipients MUST получить `VALUE_A2`, а не `VALUE_A1`; old ciphertext
MUST не выдаваться текущим catalog/retrieve.

#### `SEC-07` — secret без recipients (`BA`, `AM`)

**Действия:** создать `orphan` с пустой recipient matrix, затем добавить `CAROL`.

**AC:** managed secret MUST быть виден admin и невидим всем agent catalogs при пустой
matrix; после grant `CAROL` MUST получить original exact value; отсутствие recipient
MUST не превращать managed secret в pending.

#### `SEC-08` — отмена редактирования и duplicate recipients (`BA`, `AM`)

**Действия:** начать edit и отменить; через доступный интерфейс попытаться передать
один recipient дважды.

**AC:** cancel MUST не отправлять mutation; duplicate MUST быть дедуплицирован до
валидной matrix либо отклонён; никогда не должно появиться два envelopes одной пары
identity/secret; revision меняется только при реальном успешном update.

#### `SEC-09` — удалить managed secret (`BA`, `AM`)

**Действия:** удалить `alpha`, затем повторить delete.

**AC:** первый delete MUST дать `+1` global revision и полностью убрать record из
admin/catalog/retrieve; второй MUST завершиться ошибкой/no-op без revision change;
другие identities/secrets MUST сохраниться.

### 6.5. Pending secrets от agent

#### `PEN-01` — agent создаёт pending через `--env`, admin его видит (`CC`, `BA`, `AM`)

**Действия:** от имени `ALICE` выполнить `keyhort-client-mcp save pending
--description DESC_PENDING --env <name>` с `VALUE_PENDING`, затем refresh admin.

**AC:** `CC` stdout MUST содержать только `{id, revision:1, saved:true}`; value MUST
не попасть в argv/stdout/stderr/wire; admin MUST показать `pending=true`, owner
`ALICE`, description и единственного текущего recipient `ALICE`, но не value.

#### `PEN-02` — owner обновляет свой pending (`CC`)

**Действия:** `ALICE` повторяет save того же ID с новым description/value.

**AC:** secret revision MUST стать `2`, global revision дать `+1`; `ALICE` MUST
получить новое значение; admin MUST видеть новое description и прежний owner;
managed envelope всё ещё MUST отсутствовать.

#### `PEN-03` — stdin semantics и unsafe input (`CC`)

**Действия:** создать разные pending secrets из stdin с LF и CRLF; проверить empty
UTF-8, invalid UTF-8, payload `1 MiB + 1`, unset `--env`, одновременные/отсутствующие
input modes и `--value`.

**AC:** ровно один trailing LF или CRLF MUST быть удалён; прочие bytes валидного UTF-8
сохраняются точно; empty value MUST быть сохранён; invalid/oversize/ambiguous/unset и
`--value` MUST завершиться до successful mutation, не раскрыть input и не изменить
revision.

#### `PEN-04` — agent не перезаписывает managed/чужой pending (`CC`)

**Предусловия:** `alpha` managed; `pending` принадлежит `ALICE`.

**Действия:** `ALICE` пытается save `alpha`; `BOB` пытается save `pending`.

**AC:** обе операции MUST получить conflict без изменения state/revisions; ни
managed value, ни owner pending MUST не измениться; error MUST не раскрывать их
plaintext.

#### `PEN-05` — admin принимает pending и выбирает новых recipients (`BA`, `AM`)

**Действия:** открыть `pending` и сохранить как managed с recipients `BOB,CAROL`, не
вводя новый value.

**AC:** master envelope MUST появиться; pending MUST стать false; owner provenance
`ALICE` MUST сохраниться; exact `VALUE_PENDING` MUST получить `BOB` и `CAROL`;
`ALICE` MUST потерять catalog/retrieve access, потому что не входит в matrix; Vault
MUST не получить plaintext во время adoption.

#### `PEN-06` — admin принимает pending с заменой value (`BA`, `AM`)

**Действия:** на отдельном pending при adoption ввести `VALUE_A2`, recipients
`ALICE,BOB`.

**AC:** managed secret MUST содержать новый value для обоих recipients; старый value
MUST больше не выдаваться; owner provenance сохраняется; revisions увеличиваются
ровно один раз.

#### `PEN-07` — admin удаляет pending до принятия (`BA`, `AM`)

**Действия:** удалить отдельный pending secret.

**AC:** record MUST исчезнуть у admin и owner catalog/retrieve; global revision MUST
дать `+1`; другие pending/managed records не меняются; повторный delete — no mutation.

### 6.6. Agent discovery и безопасное использование secret

#### `AGT-01` — `list --json` показывает только granted catalog (`CC`)

**Действия:** вызвать list для `ALICE` и `BOB` при разных grants.

**AC:** JSON MUST содержать только доступные `{id, description}` в стабильном порядке;
MUST отсутствовать value, value ciphertext, local env mapping, master/recipient
payloads и чужие IDs; list MUST не добавить retrieval audit event.

#### `AGT-02` — single-secret `exec` (`EI`)

**Действия:** настроить `agent.toml`, запустить child с непустым `--reason` и
`--secret alpha`; child сравнивает SHA-256 injected env с ожидаемым и проверяет
stdin/stdout/stderr passthrough.

**AC:** child MUST стартовать ровно один раз и получить exact value только в mapped
env; inherited variable того же имени MUST быть заменена; `KEYHORT_URL` и
`KEYHORT_API_KEY` MUST отсутствовать в child; parent environment MUST не измениться;
замена inherited variable MUST создать warning без старого и нового value.

#### `AGT-03` — all-mapped `exec` атомарен (`EI`)

**Действия:** настроить два granted secret и вызвать
`keyhort-client-inject-env exec --reason "e2e all-mapped exec" -- <command>` без
`--secret`.

**AC:** все configured IDs MUST быть получены до spawn; child MUST стартовать один
раз с обоими exact values; каждый successful retrieve MUST создать отдельный allowed
audit event; client MUST не кэшировать values для следующего exec.

#### `AGT-04` — partial failure не запускает child (`EI`)

**Действия:** запросить набор, где один secret доступен, а второй revoked/missing;
child при старте должен создавать sentinel file.

**AC:** command MUST завершиться ошибкой; sentinel MUST отсутствовать; plaintext
успешно полученного secret MUST не появиться в output; неуспешный retrieve MUST иметь
соответствующий audit result.

#### `AGT-05` — local config fail-fast (`EI`)

**Действия:** проверить отсутствующий/invalid TOML, пустой `[env]`, invalid secret ID,
invalid/reserved env name, duplicate env name и requested secret без mapping.

**AC:** каждый случай MUST завершиться до child spawn; config errors до retrieve MUST
не создавать audit events; reserved `KEYHORT_URL`/`KEYHORT_API_KEY` MUST быть
отклонены; state MUST не меняться.

#### `AGT-06` — client credential/URL fail-fast (`CC`, `CM`, `EI`)

**Действия:** убрать или исказить обе env variables; проверить URL с path/query/
fragment и wrong credential.

**AC:** syntactically invalid config MUST завершиться до network request; valid-format
wrong credential MUST получить authentication error без catalog/value; output MUST
не echo credential.

#### `AGT-07` — missing secret и missing grant неразличимы (`EI`)

**Действия:** одной identity попытаться exec существующий ungranted ID и несуществующий
валидный ID.

**AC:** оба MUST завершиться одинаковым внешним `404/not found` классом без child
spawn и без подтверждения существования secret; audit MAY различать `denied` и
`not_found` только в trusted Vault log.

#### `AGT-08` — `getkey` корректно делегирует exec (`GK`, `EI`)

**Действия:** вызвать без аргументов, без reason, без separator, без command и
корректно как `getkey alpha --reason "e2e wrapper exec" -- <command> <args>`.

**AC:** invalid формы MUST вернуть usage/non-zero и пустой stdout; корректная форма
MUST сохранить границы всех аргументов и выполнить тот же secure env injection;
wrapper MUST не иметь собственного crypto/raw-value path.

#### `AGT-09` — client MCP объявляет discovery и pending save (`CM`)

**Действия:** вызвать MCP `initialize`, `tools/list`, `list_keys`, `save_key`,
неизвестный tool и invalid arguments.

**AC:** MUST быть ровно два tools: `list_keys` без arguments и `save_key` с
обязательными `id`, `description`, `value`; list result MUST совпасть с `CC list` и
содержать только IDs/descriptions; save result MUST содержать metadata, но не value,
и создать pending secret по тем же правилам, что `CC save`; instructions MUST
предупреждать, что MCP input/transcript может сохранить plaintext, предлагать
`--env/--stdin` как transcript-free путь и направлять retrieval к Bash helper
`getkey` с обязательным reason. Raw-value/exec/decrypt tools MUST отсутствовать;
invalid calls MUST вернуть корректную JSON-RPC error без crash.

#### `AGT-10` — revoked identity и изменённые grants применяются немедленно (`CC`, `CM`, `EI`, `GK`)

**Действия:** с живыми client processes изменить grant, затем revoke identity.

**AC:** следующий list/retrieve MUST читать current Vault state без stale cache;
удалённый grant исчезает немедленно; после revoke все signed requests этой identity
MUST быть отклонены; уже запущенный child находится вне scope revocation.

#### `AGT-11` — exit и I/O child process (`EI`, `GK`)

**Действия:** child читает stdin, пишет безопасные markers в stdout/stderr и
завершается success/non-zero/signal.

**AC:** streams MUST быть проксированы без вмешательства Keyhort; success MUST
считаться success, abnormal exit — non-zero client result; Keyhort MUST не добавлять
secret или credential к output/error.

### 6.7. Паритет, concurrency и recovery

#### `PAR-01` — Browser создаёт, Admin MCP изменяет (`BA + AM`)

**Действия:** `BA` создаёт identity и `alpha`; `AM` refresh, добавляет recipient и
меняет description; `BA` refresh и удаляет secret.

**AC:** каждый client MUST видеть результат другого после refresh; revisions MUST
быть монотонными без lost update; agent catalog/exec MUST на каждом шаге соответствовать
единой recipient matrix.

#### `PAR-02` — Admin MCP создаёт, Browser изменяет (`BA + AM`)

**Действия:** повторить `PAR-01` с обратными ролями, включая pending adoption.

**AC:** observable state, revisions, one-time outputs и agent behavior MUST быть
эквивалентны независимо от client, который выполнил операцию.

#### `CON-01` — stale admin snapshot даёт CAS conflict (`BA + AM`)

**Действия:** оба client читают revision N; первый успешно изменяет state до N+1;
второй отправляет изменение на основе N.

**AC:** второе изменение MUST получить conflict и не затереть первое; client MUST не
делать silent merge/automatic overwrite; после explicit refresh и повторного
действия mutation MUST примениться к N+1 и создать N+2.

#### `CON-02` — agent write конкурирует с admin write (`BA + AM`, `CC`)

**Действия:** после admin read revision N синхронно создать pending через `CC` и
выполнить admin mutation.

**AC:** не должно быть lost update или invalid graph; один write MAY получить
conflict; после refresh/retry итог MUST содержать обе намеренные операции с
монотонной revision.

#### `RES-01` — persistence после restart Vault (`BA`, `AM`, `CC`, `EI`, `V`)

**Действия:** создать identities, managed/pending secrets, grants и retrieval events;
gracefully restart Vault на тех же files.

**AC:** master public identity, exact current state revision и audit history MUST
сохраниться; admin MUST заново unlock локальную session, но увидеть ту же model;
agent credentials/grants MUST продолжить работать; новый allowed event MUST
append-иться, не перезаписывая старые.

#### `RES-02` — audit failure блокирует allowed response (`EI`, `V`)

**Предусловия:** Vault запущен с audit sink, у которого после setup гарантированно
падает append.

**Действия:** выполнить allowed `exec` с child sentinel.

**AC:** Vault MUST вернуть `503` без value ciphertext; decrypt/spawn MUST не произойти,
sentinel отсутствовать; state MUST не измениться; logs MUST не содержать value или
signature.

### 6.8. Browser, MCP и security failure paths

#### `BR-01` — direct browser CORS (`BA`, `V`)

**Действия:** открыть `BA` с configured allowed origin, выполнить probe/bootstrap/
GET/PUT; повторить preflight и request с disallowed origin.

**AC:** allowed preflight MUST разрешать нужные methods и headers, expose initialized
header и добавлять `Vary: Origin`; полный browser flow MUST работать напрямую с
Vault; disallowed origin MUST получить `403` без state change;
`Access-Control-Allow-Credentials` MUST отсутствовать, потому что Vault не использует
browser cookies/HTTP credentials.

#### `BR-02` — Browser Admin не использует privileged local backend (`BA`)

**Действия:** записать все browser network requests в полном management flow.

**AC:** requests MUST идти только к static assets и документированным `/v1/*` Vault
routes; `/local/*`, secret-bearing admin REST и loopback crypto daemon requests MUST
отсутствовать; crypto/plaintext transformation MUST происходить в browser process.

#### `MCP-01` — Admin MCP contract и session isolation (`AM`)

**Действия:** проверить initialize/tools/list, invalid tool/arguments/JSON-RPC,
полный management flow; запустить второй process без master.

**AC:** advertised tools MUST покрывать всю admin parity matrix и иметь закрытые
input schemas и корректные read-only/destructive/idempotent annotations; initialize/
tool descriptions MUST предупреждать о full authority, чувствительном transcript и
необходимости refresh перед mutation; errors MUST быть JSON-RPC compliant и не
завершать server; secret values/credentials появляются только в явно необходимых
trusted tool input/one-time result, не в errors/instructions/logs; второй process
MUST быть locked независимо.

#### `COR-01` — tampered encrypted snapshot блокирует admin (`BA`, `AM`)

**Предусловия:** копия initialized Vault fixture; через контролируемый fixture
испортить nonce/ciphertext, inner identity/revision либо recipient graph.

**Действия:** unlock/refresh и попытка mutation.

**AC:** client MUST отклонить полный snapshot, остаться locked/unusable и не отправить
исправляющий PUT; corruption MUST быть видима как validation/decrypt error без
plaintext; исходные Vault files не меняются.

#### `COR-02` — tampered retrieve/catalog response блокирует agent (`CC`, `CM`, `EI`)

**Действия:** recording/fault proxy изменяет ciphertext, outer secret ID/revision или
response shape.

**AC:** `list`/`exec` MUST fail closed; child sentinel MUST отсутствовать; MCP MUST
вернуть безопасную catalog failure без ciphertext/details; никакой corrupted value
MUST не попасть в environment/output.

#### `OBS-01` — plaintext/credential отсутствуют на стороне Vault (все клиенты)

**Действия:** выполнить bootstrap, create identity, managed create/update, pending
save/adoption, list и exec; затем выполнить canary scan по разделу 3.4.

**AC:** ни один master/API credential/description/value canary MUST не встретиться в
Vault request bodies, persistent files, audit, Vault stdout/stderr или OpenAPI
examples; state MUST содержать только допустимые IDs/public keys/access metadata/
ciphertexts; allowed trusted client views не считаются нарушением, но не сохраняются
в отчёт.

#### `OBS-02` — retrieval audit семантически корректен (`BA`, `CC`, `EI`, `V`)

**Действия:** выполнить catalog list, allowed retrieve с уникальным reason, denied
retrieve, unknown secret, retrieve без reason и retrieve с reason, изменённым после
подписи; затем открыть audit view в unlocked Browser Admin.

**AC:** list MUST не добавить event; остальные attempts MUST дать соответственно
`allowed`, `denied`, `not_found`, `invalid_reason`, `invalid_signature`; allowed event
MUST быть durable до `200`; trusted flag MUST быть false для invalid signature;
events MUST содержать timestamp/request ID/actor ID/actor short name/secret ID/
authenticated reason/revisions, но не signature, ciphertext, credential, value, env
или command args. Reason allowed event MUST точно совпасть с нормализованным client
input.
`GET /v1/audit` и UI MUST вернуть не более 200 newest-first events только после
master authentication; API identity MUST получить отказ. UI MUST показывать короткое
actor name, secret ID, result и reason, не раскрывая values/ciphertexts/credentials.

#### `OBS-03` — actor/route authorization и error redaction (`V`)

**Действия:** master обращается к agent routes, API identity — к state routes;
проверить malformed path/query/percent encoding, JSON/trailing data и oversized body.

**AC:** недоступная actor/route combination MUST выглядеть как `404`; invalid auth —
`401`; malformed input — `400`, oversized — `413`; error body MUST быть JSON,
стабилен по классу ошибки и MUST NOT включать signature, credentials, plaintext или
подтверждать наличие ungranted secret; state revision не меняется.

### 6.9. Публичные protocol operations без отдельной команды клиента

Для этих сценариев допустим минимальный signing harness, реализующий ровно
документированный request signature. Он не должен импортировать production core или
получать доступ к Vault storage. Requests и responses обязаны соответствовать
OpenAPI.

#### `API-01` — owner удаляет собственный pending через protocol (`V`, `OA`)

**Предусловия:** у `ALICE` есть pending revision N; также существуют managed secret и
pending `BOB`.

**Действия:** выполнить signed `DELETE /v1/secrets/{id}` с current revision от
`ALICE`; отдельно проверить stale revision, managed secret и pending `BOB`.

**AC:** current owner delete MUST вернуть OpenAPI-compatible `200`, увеличить global
revision на `1` и удалить только свой pending; stale revision MUST вернуть `409`;
managed/foreign pending MUST выглядеть как `404`; ни один отказ MUST не изменить
state или раскрыть plaintext/existence beyond documented semantics.

#### `API-02` — full-state PUT retry идемпотентен (`BA`, `AM`, `V`)

**Действия:** recording proxy сохраняет exact успешно committed master PUT; повторить
те же method/path/headers/body, затем изменить body при прежней revision.

**AC:** byte-identical retry MUST вернуть `200` с той же revision без второй mutation;
изменённый body/stale revision MUST вернуть `409`; committed snapshot MUST остаться
byte-identical первому, а admin refresh MUST показать одну логическую операцию.

#### `API-03` — pending PUT retry идемпотентен (`CC`, `V`)

**Действия:** записать exact successful `CC save` request и повторить его; затем
отправить другой encrypted record с той же secret revision.

**AC:** exact retry MUST вернуть тот же secret/global revision без duplicate record;
изменённый retry MUST вернуть `409`; owner, recipient matrix и decryptable value
первой записи MUST сохраниться.

## 7. Порядок полного прогона

Рекомендуемый порядок уменьшает число bootstrap и при этом сохраняет изоляцию:

```mermaid
flowchart LR
    Build["RUN + DOC"] --> BA["Чистый Vault: все BA-сценарии"]
    Build --> AM["Чистый Vault: все AM-сценарии"]
    BA --> Agent["CC + CM + EI + GK"]
    AM --> Agent
    Agent --> Cross["PAR + CON на общем Vault"]
    Cross --> Faults["API + RES + COR + OBS на disposable fixtures"]
```

`ADM-01`–`PEN-07` сначала выполняются для `BA`, затем на новом Vault для `AM`.
`AGT-*` запускаются в каждом прогоне там, где они являются AC admin mutation.
`PAR/CON` нельзя имитировать последовательными internal-core calls: нужны две живые
client sessions.

## 8. Итоговый критерий приёмки

Полный прогон принят, только если:

1. все обязательные сценарии имеют статус `PASS` для каждой указанной client matrix;
2. `BA` и `AM` прошли одинаковый management capability set;
3. ни один negative/fault сценарий не изменил state частично;
4. canary scan не обнаружил plaintext/credentials в недоверенных артефактах;
5. все созданные grants подтверждены реальным agent catalog/child execution, а все
   revoke/remove операции — реальным отказом без child spawn;
6. итоговый отчёт содержит redacted evidence и список отклонений с scenario ID,
   фактическим результатом, ожидаемым AC и путём к несекретному артефакту.

Наличие unit/integration tests в репозитории не заменяет этот прогон: они могут быть
дополнительным evidence, но не основанием отметить E2E-сценарий как `PASS` без
использования соответствующего публичного клиента.
