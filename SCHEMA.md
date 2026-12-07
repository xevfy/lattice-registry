# Схема манифеста

Машиночитаемые схемы: [`schema/manifest.schema.json`](schema/manifest.schema.json) и
[`schema/index.schema.json`](schema/index.schema.json) (JSON Schema draft 2020-12).

## project.json

```json
{
  "schemaVersion": 1,
  "id": "ion",
  "name": "Ion",
  "summary": "Текст песен в строке меню macOS",
  "homepage": "https://github.com/example/ion",
  "source": "example/ion",
  "tags": ["macos", "music"],
  "releases": [
    {
      "version": "0.1.0",
      "channel": "stable",
      "publishedAtMs": 1764547200000,
      "notesUrl": "https://github.com/example/ion/releases/tag/v0.1.0",
      "artifacts": [
        {
          "target": { "os": "macos", "arch": "aarch64" },
          "url": "https://github.com/example/ion/releases/download/v0.1.0/ion-0.1.0-darwin-arm64.tar.gz",
          "sha256": "6c62272e07bb014262b821756295c58c17d571243e0b1c2e6b4b4b8f6f0fa5e3",
          "sizeBytes": 3145728,
          "install": {
            "type": "portable",
            "stripPrefix": "ion-0.1.0/",
            "executable": "Ion.app/Contents/MacOS/Ion"
          }
        }
      ]
    }
  ]
}
```

### Корень

| Поле            | Тип     | Обяз. | Правила                                                     |
| --------------- | ------- | ----- | ----------------------------------------------------------- |
| `schemaVersion` | int     | да    | Сейчас `1`. Больше — приложение откажется читать.            |
| `id`            | string  | да    | `^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$`; попадает в пути на диске |
| `name`          | string  | да    | 1..80 символов                                              |
| `summary`       | string  | нет   | до 240 символов, одна фраза                                 |
| `homepage`      | uri     | нет   | только `https://`                                           |
| `source`        | string  | нет   | `owner/name` репозитория-источника                          |
| `tags`          | string[]| нет   | `[a-z0-9-]`, до 12 штук, без дублей                         |
| `releases`      | array   | да    | хотя бы один релиз                                          |

### release

| Поле            | Тип    | Обяз. | Правила                                  |
| --------------- | ------ | ----- | ---------------------------------------- |
| `version`       | string | да    | strict semver, без `v`                   |
| `channel`       | enum   | нет   | `stable` (по умолчанию), `beta`, `nightly` |
| `publishedAtMs` | int    | нет   | миллисекунды Unix                        |
| `notesUrl`      | uri    | нет   | `https://`                               |
| `artifacts`     | array  | да    | хотя бы один; `target` не повторяется    |

### artifact

| Поле        | Тип    | Обяз. | Правила                                            |
| ----------- | ------ | ----- | -------------------------------------------------- |
| `target`    | object | да    | `os`: `macos`/`linux`/`windows`, `arch`: `x86_64`/`aarch64` |
| `url`       | uri    | да    | только `https://`, без редиректов на http          |
| `sha256`    | string | да    | 64 hex-символа в нижнем регистре                   |
| `sizeBytes` | int    | да    | > 0, проверяется до распаковки                     |
| `signature` | string | нет   | base64, опциональная подпись артефакта             |
| `install`   | object | да    | тег-юнион, см. ниже                                |

## Стратегии установки

`install.type` — единственное поле, которое определяет поведение. Неизвестный `type` — ошибка.

| type               | Поля                          | Что делает Lattice                                        |
| ------------------ | ----------------------------- | ------------------------------------------------------- |
| `portable`         | `stripPrefix?`, `executable?` | распаковывает архив в каталог версии, срезает префикс    |
| `native-installer` | `format`, `silentArgs?`       | запускает системный установщик с массивом аргументов     |
| `package-manager`  | `manager`, `package`          | делегирует в brew/winget/scoop/apt/dnf/pacman            |
| `raw`              | `executable?`                 | кладёт одиночный бинарник и делает shim                  |

`format`: `msi`, `exe`, `pkg`, `dmg`, `deb`, `rpm`, `appimage`.

Почему `silentArgs` — массив, а не строка: он передаётся в процесс как есть, без shell-разбора.
Никаких `&&`, пайпов и кавычек внутри аргументов быть не может.

`package-manager` и `native-installer` — **внешние** установки: Lattice запускает менеджер или
установщик, записывает факт установки, но не удаляет чужие файлы и не обещает откат версий.
В UI такие проекты помечены «внешняя»; запуск — из меню приложений или терминала.

## Подписи артефактов

`signature` — необязательная ed25519-подпись **над `sha256` артефакта в нижнем регистре**
(ASCII-строка из 64 hex-символов), в base64 raw-формате. Это та же схема, что у `index.json`,
только payload другой.

```bash
LATTICE_SIGNING_KEY="$(cat .keys/lattice-signing.key)" npm run sign-artifacts
LATTICE_PUBKEY="$(cat .keys/lattice-signing.pub)" npm run verify-artifacts
```

Правила:

- подпись проверяется до распаковки, вместе с `sha256` и `sizeBytes`;
- если `signature` указана, но `LATTICE_PUBKEY` не задан, установка **отвергается** — нельзя
  молча понизить доверие;
- у `package-manager` подпись не ставится: файл качает сам менеджер.

## index.json

Генерируется `build-index.mjs`, руками не правится.

```json
{
  "schemaVersion": 1,
  "generatedAtMs": 1767225600000,
  "projects": [
    {
      "id": "ion",
      "name": "Ion",
      "summary": "Текст песен в строке меню macOS",
      "latest": "0.1.0",
      "manifestPath": "projects/ion.project.json",
      "tags": ["macos", "music"],
      "targets": [{ "os": "macos", "arch": "aarch64" }]
    }
  ]
}
```

`latest` — максимальная стабильная версия (если стабильных нет — максимальная вообще).
`targets` — платформы, под которые есть артефакты в этом релизе.

## Конвенции

- Версии — strict semver. Тег `v0.1.0` в GitHub допустим, в манифесте — `0.1.0`.
- Пререлиз (`2.0.0-beta.1`) всегда идёт в `beta`, в стабильный канал не попадает.
- `sha256` берётся из поля `digest` GitHub-релиза; если его нет — asset пропускается,
  а не хэшируется «на доверии».
- `id` не меняется никогда: от него зависят пути установки и записи в локальном состоянии.
- Порядок ключей и сортировка — стабильные, чтобы дифы были читаемыми.
