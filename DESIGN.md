---
name: Keyhort Landing Page
description: A secure-handoff marketing page rendered as a cold control-plane ledger.
colors:
  canvas: "#f1f5fa"
  surface: "#fcfdfe"
  ink: "#111827"
  muted: "#566477"
  line: "#bcc8d8"
  core: "#14264a"
  core-ink: "#f0f7ff"
  signal: "#43d9ff"
  signal-ink: "#071a2d"
  risk: "#e5475c"
  code: "#0b1a33"
typography:
  display:
    fontFamily: "Manrope, sans-serif"
    fontSize: "clamp(3.6rem, 7.25vw, 6rem)"
    fontWeight: 780
    lineHeight: 0.98
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Manrope, sans-serif"
    fontSize: "clamp(2.55rem, 5.2vw, 4.7rem)"
    fontWeight: 760
    lineHeight: 1.02
    letterSpacing: "-0.038em"
  title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "1.45rem"
    fontWeight: 720
    lineHeight: 1.1
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Manrope, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "IBM Plex Mono, monospace"
    fontSize: "0.7rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.04em"
rounded:
  status: "6px"
  copy: "7px"
  control: "10px"
  terminal: "11px"
  feature: "14px"
  round: "50%"
spacing:
  xs: "8px"
  sm: "12px"
  md: "18px"
  lg: "24px"
  xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.signal-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "11px 17px"
    height: "48px"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "11px 17px"
    height: "48px"
  handoff-trace:
    backgroundColor: "{colors.core}"
    textColor: "{colors.core-ink}"
    rounded: "{rounded.feature}"
    padding: "25px"
  flow-status:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.signal-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.status}"
    padding: "6px 9px"
  copy-control:
    backgroundColor: "transparent"
    textColor: "{colors.core-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.copy}"
    padding: "9px 12px"
    height: "44px"
---

# Design System: Keyhort Landing Page

## Overview

**Creative North Star: "The Operational Handoff Ledger"**

Standalone marketing landing page Keyhort показывает не абстрактный «менеджер секретов», а один проверяемый handoff: агент знает ID, причину и команду, но не получает значение. Холодный control-plane canvas несёт обещание и объяснение, deep navy обозначает доверенный технический контур, electric cyan отмечает разрешённый маршрут, а линованные записи превращают security model в читаемый журнал событий.

Это самостоятельный persuasive surface, а не Browser Admin и не шаблон продуктового UI. Его форма — refinement существующего operational handoff ledger: четыре свойства системы слева, единый trace справа, затем сразу setup.

**Key Characteristics:**

- Холодный blue-gray canvas и почти белый setup sheet вместо тёплой бумажной палитры.
- Deep navy для trust-boundary поверхностей; electric cyan только для разрешения, действия и подтверждённого результата.
- Manrope ведёт рассказ; IBM Plex Mono маркирует команды, IDs, actors, индексы и статусы.
- Общие линейки и служебные колонки создают ledger rhythm вместо сетки плавающих карточек.
- Асимметричный hero ставит concise promise рядом с реальным operational handoff trace.
- Story следует маршруту encrypted storage → per-agent grants → local process injection → centralized retrieval audit → setup.
- На мобильном главный command trace остаётся видимым внутри первого viewport 390×844, а copy targets сохраняют высоту 44px.

## Colors

Палитра противопоставляет холодную control-plane основу тёмному доверенному контуру и редким электрическим сигналам.

### Primary

- **Control Navy** (`core`): handoff trace, footer и другие явно контролируемые технические контуры; `core-ink` используется для текста внутри них.

### Secondary

- **Electric Signal** (`signal`): primary action, ready/allowed state, route packet и flow output; `signal-ink` обеспечивает текстовый контраст.

### Tertiary

- **Risk Coral** (`risk`): ограничения threat model и глобальный `focus-visible`; это семантика риска, а не второй декоративный акцент.

### Neutral

- **Control Canvas** (`canvas`): основной холодный фон повествования.
- **Raised Surface** (`surface`): setup sheet.
- **Ledger Ink** (`ink`): display text, основной текст, строгие границы.
- **Muted Ink** (`muted`): supporting copy и вторичная информация.
- **Ruled Line** (`line`): разделители записей, секций и навигации.
- **Code Navy** (`code`): локальная code surface внутри светлого setup.

### Named Rules

**The Authorized Signal Rule.** Electric cyan отмечает только действие, разрешённый путь или подтверждённое состояние; он не служит общим декором.

**The Trust Boundary Rule.** Control navy обозначает контролируемый технический контур или завершает страницу; случайные цветные секции не используют этот цвет.

**The Risk Means Risk Rule.** Risk red принадлежит ограничениям и заметному keyboard focus; blocked и risky состояния не окрашиваются как разрешённый путь.

## Typography

**Display Font:** Manrope (with sans-serif fallback)

**Body Font:** Manrope (with sans-serif fallback)

**Label/Mono Font:** IBM Plex Mono (with monospace fallback)

**Character:** Manrope даёт прямой, уверенный голос и плотную иерархию. IBM Plex Mono добавляет точность операционного журнала, не превращая основной рассказ в терминал.

### Hierarchy

- **Display** (780, fluid display role, 0.98): единственное hero-обещание; на мобильном сжимается до `clamp(2.8rem, 14vw, 4rem)`.
- **Headline** (760, fluid headline role, 1.02): самостоятельные смысловые разделы; CTA использует отдельный display-like диапазон `clamp(3rem, 6vw, 5.5rem)`.
- **Title** (720, title role, 1.1): роли, boundary headings и крупные ledger records; setup step titles используют более компактный `1.2rem`.
- **Body** (400, body role, 1.55): объяснение механизма; hero lead масштабируется через `clamp(1.05rem, 1.8vw, 1.28rem)`.
- **Label** (400, обычно `0.65rem–0.78rem`): commands, actors, IDs, statuses, indices и footer metadata; uppercase labels получают tracking `0.04em`.

### Named Rules

**The Semantic Mono Rule.** IBM Plex Mono используется только там, где текст ведёт себя как команда, identifier, actor, index или status; повествование остаётся в Manrope.

**The One-Promise Rule.** Максимальный display scale принадлежит hero promise; следующие разделы продолжают ledger через headline, title и row hierarchy.

## Layout

Основная shell имеет ширину `min(1180px, calc(100vw - 48px))`. Desktop hero использует асимметричную сетку `minmax(0, 1.05fr) / minmax(390px, 0.95fr)` с gap `clamp(50px, 7vw, 100px)` и заполняет минимум `calc(100svh - 72px)`. Четыре тезиса занимают левую колонку, реальный handoff trace — правую. Setup использует адаптивный вертикальный ритм `clamp(96px, 12vw, 150px)`.

При `900px` hero и setup становятся одноколоночными; hero теряет viewport minimum, а handoff trace сохраняет минимальную высоту `480px`.

При `620px` shell сжимается до `calc(100vw - 28px)`, то есть до боковых gutters `14px`; header уменьшается с `72px` до `64px`, text navigation скрывается, а header action сохраняется с min-height `40px`. Hero получает `36px 0 64px`, gap `30px`, компактный display и одну полноширинную primary action. Handoff trace получает min-height `510px`, padding `18px`; terminal резервирует верхнюю полосу `56px`, а route rows переходят на `82px / 1fr`, оставляя status в content column.

На том же mobile breakpoint section rhythm фиксируется на `84px`, а setup code blocks получают padding `62px 18px 18px`, чтобы 44px copy-control не перекрывал первую строку команды.

**The Ledger Grid Rule.** Равноправные элементы связываются общими верхними и нижними линейками; не превращать каждую запись в отдельную карточку.

**The First-Viewport Trace Rule.** В композиции 390×844 должны оставаться видимыми concise promise, primary action и начало реальной команды handoff trace; нельзя вытеснять trace дополнительным hero copy или proof.

**The Copy-Clearance Rule.** Copy-control всегда имеет минимум `44px` по высоте; mobile code surfaces резервируют отдельную верхнюю полосу до начала команды.

## Elevation & Depth

Система почти плоская: бумажные секции разделяются тоном и линейками. Единственный тяжёлый объект — hero handoff trace. Кнопки поднимаются только на hover; status ring и packet shadow обозначают состояние и движение, а не отдельный слой поверхности.

### Shadow Vocabulary

- **Handoff Lift** (`0 28px 65px rgb(17 24 39 / 20%)`): поднимает единственный hero handoff trace над canvas.
- **Action Lift** (`0 10px 24px rgb(17 24 39 / 14%)`): появляется только вместе с `translateY(-2px)` на button hover.
- **Status Ring** (`0 0 0 6px rgb(67 217 255 / 12%)`): выделяет ready state без подъёма поверхности.

Motion функционален: button transition длится `180ms ease`; packet проходит ledger за `4.8s` по `cubic-bezier(0.65, 0, 0.35, 1)`. `prefers-reduced-motion: reduce` отключает smooth scroll и сводит animation/transition duration к `0.01ms` с одним iteration.

**The Flat Ledger Rule.** Записи остаются плоскими; elevation принадлежит hover feedback и единственной hero-модели handoff.

## Shapes

Форма смягчает строгий operational ledger, но не превращает его в pill-систему. Status chips используют радиус `6px`, copy-control — `7px`, кнопки и code blocks — `10px`, terminal — `11px`, handoff trace — `14px`. Круги принадлежат status dots, route nodes и role symbols. Brand mark сохраняет асимметричную каплю `50% 50% 50% 7px`.

**The Controlled Curves Rule.** Radius растёт вместе с масштабом surface; full-pill формы не используются для обычных buttons, panels или records.

## Components

### Buttons

- **Shape:** bordered action с радиусом `10px`, min-height `48px` и padding `11px 17px`; мобильная header action сжимается до min-height `40px`.
- **Primary:** signal background, signal-ink text и weight 800.
- **Secondary:** прозрачный фон с той же геометрией и ink border.
- **Hover / Focus:** hover поднимает action на `2px` за `180ms`; глобальный `focus-visible` использует risk outline `3px` с offset `4px`.

### Navigation

Sticky header использует min-height `72px`, тонкую нижнюю линейку и canvas backdrop с blur `14px`. Brand соединяет тяжёлый Manrope wordmark с асимметричной control-navy mark. Text links подчёркиваются на hover; при `620px` они скрываются, но primary setup action остаётся.

### Operational Handoff Trace

Signature component — control-navy panel с реальной `getkey` командой, cyan ready state, animated rail и пятью ledger rows: Vault storage → Agent identity → Vault authorization/audit → Agent host → Child. Каждая row фиксирует actor, action и ограниченный result (`ciphertext`, `scoped identity`, `delivery logged`, `local only`, `env injected`). Footer явно сообщает, что `KEYHORT_URL` и `KEYHORT_API_KEY` удалены из child env.

### Setup Steps

Setup — raised surface с четырьмя пронумерованными steps. Основной agent-host path показывает Client MCP configuration и две доступные операции: `list_keys` и identity-owned pending `save_key`. Env injection с локальным `agent.toml` mapping и реальным `getkey` invocation вынесен в optional disclosure.

### Code Blocks and Copy Control

Code blocks используют глубокий code-navy surface, IBM Plex Mono, horizontal overflow и line-height `1.75`. Copy-control закреплён справа сверху, имеет min-width `68px`, min-height `44px`, состояния `copy`, `done`, `error` и explicit accessible labels. На mobile terminal и setup blocks резервируют пространство над code before content.

## Do's and Don'ts

### Do:

- **Do** показывать четыре свойства системы в заданном порядке рядом с единым secure handoff trace.
- **Do** переходить от hero напрямую к setup без дополнительных marketing sections.
- **Do** применять control navy к trust-boundary contexts, а electric cyan — к разрешённым actions и confirmed states.
- **Do** использовать mono только для command/ID/actor/index/status semantics.
- **Do** проверять first viewport на 390×844: command trace остаётся видимым, copy target остаётся 44px.
- **Do** сохранять понятный статический route при `prefers-reduced-motion`.

### Don't:

- **Don't** добавлять claims, metrics, customers, certifications или абсолютные обещания безопасности, которых нет в product truth.
- **Don't** превращать signal cyan в декоративный фон без семантики authorization/action.
- **Don't** заменять общий ledger grid набором независимых приподнятых cards.
- **Don't** обозначать risk/blocked тем же цветом, что allowed path.
- **Don't** расширять этот документ на Browser Admin или другие product UIs; он описывает только standalone marketing landing page.
