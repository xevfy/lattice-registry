# berth-registry

Каталог проектов для [Berth](../berth): какие проекты есть, какие у них версии и какие файлы
ставить на каждую платформу.

Это **данные**, а не приложение. Приложение читает один подписанный `index.json`, поэтому каталог
может обновляться хоть каждые 6 часов без релиза клиента.

## Структура

```
berth-registry/
├── projects/                 # манифесты: по одному JSON на проект
│   ├── gitty.project.json
│   ├── lyrix.project.json
│   └── ripgrep.project.json  # реальный внешний проект: рабочий пример установки
├── schema/                   # JSON Schema (draft 2020-12)
│   ├── manifest.schema.json
│   └── index.schema.json
├── scripts/
│   ├── lib.mjs               # общие правила, semver, пути
│   ├── validate.mjs          # проверка манифестов
│   ├── build-index.mjs       # projects/*.json -> index.json
│   ├── sign-index.mjs        # ed25519-подпись индекса
│   ├── sync-releases.mjs     # релизы GitHub -> манифесты
│   └── keygen.mjs            # генерация ключей
├── keys/README.md            # как жить с ключами подписи
├── index.json                # то, что читает приложение (генерируется)
└── index.json.sig            # подпись индекса (генерируется)
```

## Как проект попадает в каталог

1. В репозитории проекта ставится topic `berth`.
2. Релизы публикуются обычным GitHub Release с assets, в имени файла — платформа
   (`lyrix-1.4.0-aarch64.zip`, `gitty_2.1.0_x64-setup.msi`, `app-1.4.0-x86_64.AppImage`).
3. Бот (`sync` workflow) раз в 6 часов находит такие репозитории, превращает assets в артефакты
   и пересобирает `index.json`.
4. Руками дописываются `summary`, `tags` и, если нужно, `stripPrefix`/`executable` у архивов:
   раскладку архива бот угадать не может.

`ripgrep` добавлен как живой пример: его артефакты настоящие, и `berth install ripgrep`
действительно скачивает и проверяет файл. Если он не нужен в каталоге — просто удалите
`projects/ripgrep.project.json` и пересоберите индекс.

Ручной путь тоже работает: положить `projects/<id>.project.json` и прогнать
`npm run validate`.

## Команды

Node 22+, без зависимостей.

```bash
npm run validate          # проверить манифесты
npm run build             # пересобрать index.json
npm run check             # CI: индекс не устарел?
npm run sign              # подписать index.json (нужен BERTH_SIGNING_KEY)
npm run sign -- --verify  # проверить подпись (нужен BERTH_PUBKEY)
npm run sync              # подтянуть релизы GitHub (нужен GITHUB_TOKEN)
npm run keygen            # сгенерировать ключи подписи
```

## Публикация

GitHub Pages из `main`:

- `https://<owner>.github.io/berth-registry/index.json`
- `https://<owner>.github.io/berth-registry/index.json.sig`
- `https://<owner>.github.io/berth-registry/projects/<id>.project.json`

`publish` workflow собирает `_site/` из индекса и манифестов и деплоит на Pages.
Сначала включи Pages в настройках репозитория (Source: GitHub Actions).

## Секреты

| Имя                   | Что это                                         |
| --------------------- | ----------------------------------------------- |
| `BERTH_SIGNING_KEY`   | приватный ed25519-ключ (PEM), подписывает индекс |
| `REGISTRY_SYNC_TOKEN` | PAT с доступом к релизам репозиториев проектов   |

`BERTH_PUBKEY` (Variables) — публичный ключ, нужен только для проверки подписи в CI.
Подробности — [keys/README.md](keys/README.md).

## Дисциплина

- `index.json` и `.sig` генерируются: правки руками перезапишет CI.
- Манифест — источник истины; индекс производный.
- `sha256` берётся из `digest` релизного asset, вручную не выдумывается.
- Схема: [SCHEMA.md](SCHEMA.md), протокол доверия — `../berth/docs/adr/0004-trust-model.md`.
