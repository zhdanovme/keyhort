# Keyhort v1 — MCP client, inject-env client и `getkey`

Два agent-side приложения используют один API credential и общий protocol client.
`keyhort-client-mcp` показывает агенту расшифрованный каталог, безопасно сохраняет
созданные секреты и обслуживает stdio MCP. `keyhort-client-inject-env` запускает
дочерние процессы с разрешёнными secret values в environment. Ни одно приложение не
имеет команды, печатающей plaintext secret.

## 1. Local config

```toml
[env]
github = "GITHUB_TOKEN"
stripe = "STRIPE_API_KEY"
```

Vault URL и API credential читаются исключительно из environment variables:

```bash
KEYHORT_URL=http://keyhort.internal:8080
KEYHORT_API_KEY=keyhort1.api_AbCd.BASE64URLKEY
```

Config file, command flags и stdin для этих двух значений в v1 не поддерживаются.
При отсутствующем или некорректном значении client завершается до network request.

Map `secret_id → env_name` хранится только на agent host. `env_name` соответствует
`[A-Za-z_][A-Za-z0-9_]*`, не может быть `KEYHORT_API_KEY` или `KEYHORT_URL`; fallback
из secret ID не вычисляется.

## 2. Каталог

`keyhort-client-mcp list --json`:

1. подписывает `GET /v1/secrets` API signing key;
2. расшифровывает каждый catalog payload локально;
3. проверяет AEAD, inner/outer IDs и revisions;
4. возвращает только строковый `id` и `description`, но никогда env mapping, value
   ciphertext или plaintext.

```json
[
  {
    "id": "github",
    "description": "GitHub token for read-only repositories"
  }
]
```

Наличие Vault grant без local env mapping допустимо для list, но использовать такой
key через exec нельзя до локальной настройки mapping. Сам mapping наружу не выводится.

## 3. Retrieve и process execution

```bash
# Все entries из [env]; child не запускается при любой частичной ошибке.
keyhort-client-inject-env exec --reason "start application" -- ./my-server

# Один secret.
keyhort-client-inject-env exec --reason "clone private repository" --secret github -- some-command

# Совместимый shell wrapper той же операции.
getkey github --reason "clone private repository" -- some-command
```

Для каждого requested secret client делает отдельный signed
`GET /v1/secrets/{secretId}` с обязательным `Keyhort-Retrieve-Reason`, без value
cache, decrypt-ит response, затем запускает
ровно один child process с `env_name=value`. Обычные env vars наследуются как обычно,
но `KEYHORT_API_KEY` и `KEYHORT_URL` всегда удаляются из child environment. Для mapped
secret env client по правилам `[env]` перезаписывает inherited value и до spawn пишет
warning с именами env и secret ID, но без старого или нового value. Если mapping,
request, decrypt или проверка хотя бы одного secret неуспешны, child не запускается.

Client не пишет credential/value в stdout/stderr, argv, error или telemetry и очищает
свои buffers best effort после spawn. Он не может экспортировать variable обратно в
parent shell — это намеренно.

```mermaid
sequenceDiagram
    participant A as Coding agent
    participant C as Local Keyhort client
    participant S as Keyhort Vault
    participant P as Child process

    A->>C: reason + github + executable + args
    C->>S: signed retrieve github + reason
    S-->>C: encrypted catalog/value
    C->>C: verify + decrypt locally
    C->>P: spawn with GITHUB_TOKEN in child env
    P-->>C: exit code/stdout/stderr
    C-->>A: process result, never secret by itself
```

## 4. `getkey`

`getkey` — Bash helper, поставляемый в public package `keyhort-mcp`. Он принимает ID,
полученный через `list_keys`, и делегирует exact reason/command/args compiled
`keyhort-client-inject-env`; отдельного TOML, network или crypto implementation в
Bash нет. Сам MCP server `getkey` не выполняет и `agent.toml` не читает.

```bash
getkey() {
  local secret_id="${1-}"
  shift || return 2
  if [[ "${1-}" != "--reason" || -z "${2-}" ]]; then
    printf 'usage: getkey SECRET_ID --reason TEXT -- COMMAND [ARG...]\n' >&2
    return 2
  fi
  local reason="$2"
  shift 2
  if [[ "${1-}" != "--" ]]; then
    printf 'usage: getkey SECRET_ID --reason TEXT -- COMMAND [ARG...]\n' >&2
    return 2
  fi
  shift
  if (( $# == 0 )); then
    printf 'usage: getkey SECRET_ID --reason TEXT -- COMMAND [ARG...]\n' >&2
    return 2
  fi
  command keyhort-client-inject-env exec --reason "$reason" --secret "$secret_id" -- "$@"
}
```

`getkey github` без command — usage error. Command substitution запрещён и технически
невозможен через штатный интерфейс:

```bash
# Неправильная модель: Keyhort не поддерживает получение value через stdout.
curl -H "Authorization: Bearer $(getkey github)" example.test

# Если программа читает env:
getkey github --reason "call repository API" -- curl-wrapper

# Expansion внутри child shell, после injection:
getkey github --reason "run authenticated command" -- bash -c 'some-command "$GITHUB_TOKEN"'
```

## 5. Безопасное сохранение agent-created secret

CLI не принимает plaintext через command argument. Для минимальной transcript
exposure agent помещает значение во временную environment variable и передаёт CLI
только её имя:

```bash
KEYHORT_SECRET="$(command-that-generates-secret)" \
  keyhort-client-mcp save github --description "Repository token" --env KEYHORT_SECRET
```

Для pipeline допустим stdin:

```bash
command-that-generates-secret | \
  keyhort-client-mcp save github --description "Repository token" --stdin
```

`--stdin` ограничен 1 MiB, требует UTF-8 и удаляет один завершающий LF либо CRLF.
`--env` читает exact value заданной переменной. `--value` отсутствует, чтобы secret
не попадал в argv/process listing/shell history.

Перед PUT client вызывает catalog endpoint, определяет revision доступной записи,
шифрует description/value своим API data key и отправляет signed
`PUT /v1/secrets/{id}` только с envelopes. Для отсутствующего ID revision равна `1`;
для собственного pending — `current + 1`. Managed/чужой collision завершается
ошибкой. Успешный stdout содержит только:

```json
{"id":"github","revision":1,"saved":true}
```

## 6. Локальный MCP client

MCP даёт coding agent discovery и создание pending secrets, но не является новым
сетевым сервисом. Команда
`keyhort-client-mcp mcp` запускает local **stdio** MCP server, использующий
`KEYHORT_URL`, `KEYHORT_API_KEY` и общий client core. HTTP/SSE exposure в v1
запрещён.

Он объявляет ровно два tools:

```text
list_keys() -> {
  keys: [{ id: string, description: string }]
}

save_key(id: string, description: string, value: sensitive string) -> {
  id: string,
  revision: integer,
  saved: true
}
```

`list_keys` выполняет тот же catalog flow, что `keyhort-client-mcp list --json`:
получает только catalog ciphertexts и расшифровывает description локально. Он не
возвращает local env map, не вызывает retrieve endpoint и не получает value
ciphertext.

`save_key` выполняет тот же encrypted pending-save flow, что CLI `save`: получает
current catalog, вычисляет revision, локально шифрует description/value и отправляет
только envelopes. Tool result содержит только ID/revision/status. Значение является
sensitive MCP input и может сохраниться в MCP client или transcript. Tool помечен
`destructiveHint=true`, потому что может обновить собственный pending secret.

Инструменты execution, `get_secret`, `read_secret`, `decrypt` или любой raw-value
result отсутствуют. Для использования ключа agent вызывает через свой обычный shell
`getkey ID --reason PURPOSE -- COMMAND`. MCP не возвращает plaintext secret, однако
plaintext input `save_key` сознательно расширяет transcript exposure.

## 7. Инструкция, поставляемая агенту

Tool descriptions и project instruction должны содержать эквивалент этого блока:

> Сначала вызывай MCP tool `list_keys`, чтобы узнать доступные IDs и их назначения.
> Для команды, которой нужен ключ, используй в терминале
> `getkey ID --reason PURPOSE -- COMMAND`; reason должен развёрнуто, но не более чем в
> 140 символах объяснять, для какой конкретной операции нужен ключ, и записывается в
> audit. Не проси и не пытайся вывести значение ключа. Не запускай
> `env`, `printenv`, shell tracing (`set -x`) или команды, печатающие secret
> environment. Передавай ключ целевой программе через объявленную env variable. Если
> нужного ID нет в каталоге, сообщи об отсутствии доступа; не перебирай IDs. Считай
> stdout/stderr дочерней команды потенциально чувствительными.
> Чтобы сохранить созданный secret через MCP, вызови `save_key`; считай его `value`
> sensitive transcript input. Если plaintext не должен попадать в MCP transcript,
> положи его во временную environment variable и вызови
> `keyhort-client-mcp save ID --description TEXT --env VARIABLE`.

Для среды без MCP те же правила применяются к `keyhort-client-mcp list --json` и
`getkey ID --reason PURPOSE -- COMMAND`.

## 8. Ограничения безопасности

Env injection предотвращает случайный вывод со стороны Keyhort, но не делает secret
невидимым child process. Вредоносный child может прочитать/напечатать environment.
Shell tracing, crash dumps, `/proc` policy и logging целевой программы находятся за
границами Keyhort. Если child подставляет env в argv grandchild, value может стать
видимым в process listing; прямое чтение env целевой программой предпочтительнее.

Environment credential проще provisioning, но может быть виден другим процессам того
же пользователя, supervisor diagnostics или crash dump в зависимости от OS. Keyhort
не может устранить этот риск; deployment обязан ограничивать process inspection и не
логировать environment. Удаление `KEYHORT_API_KEY` и `KEYHORT_URL` из child
environment предотвращает передачу client runtime config целевой программе по
наследованию.

MCP не участвует в retrieve/exec flow и не читает `agent.toml`. `save_key` принимает
plaintext только для локального шифрования, но MCP client/transcript может его
сохранить. Это не устраняет отдельный риск вывода значения дочерней программой,
запущенной через Bash helper `getkey`.

## 9. Acceptance criteria

1. `list` раскрывает metadata доступных secrets, но не value ciphertext/plaintext.
2. Vault URL и API credential читаются только из `KEYHORT_URL` и
   `KEYHORT_API_KEY`; credential используется для local derivation/signing/decrypt и
   не передаётся Vault.
3. `exec` all-or-nothing получает mapped secrets и запускает только child environment.
4. `getkey ID` без `-- COMMAND` никогда не раскрывает value.
5. Client не имеет raw-secret retrieval/stdout operation и не кэширует values.
6. MCP работает только локально по stdio и объявляет `list_keys` и `save_key`.
7. `list_keys` возвращает только строковые IDs и descriptions, но не env mapping,
   value ciphertext или plaintext.
8. MCP agent получает явную инструкцию использовать ключ только через Bash helper
   `getkey ID --reason PURPOSE -- COMMAND`.
9. Любая AEAD/identity/revision ошибка блокирует process launch.
10. `KEYHORT_API_KEY` и `KEYHORT_URL` отсутствуют в environment каждого запущенного
    child process.
11. CLI `save` принимает plaintext только через named environment variable или
    stdin, шифрует локально и возвращает только ID/revision/status.
12. MCP `save_key` принимает sensitive value, использует тот же encrypted pending
    flow и никогда не включает value в result или error.
13. Каждый retrieve требует authenticated reason длиной 1–140 символов с описанием
    конкретной операции; audit сохраняет reason и human-readable API identity name.
14. Если mapped env уже существует, process injector предупреждает без раскрытия
    старого/нового value и затем применяет mapping из `agent.toml`.
