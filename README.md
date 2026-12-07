# lattice-registry

Подписанный каталог проектов для [Lattice](https://github.com/xevfy/lattice): список проектов,
версии и артефакты под каждую платформу. Приложение читает только `index.json` и манифесты,
GitHub API в рантайме не вызывается.

## Структура

```
projects/            # <id>.project.json — по одному на проект (сейчас пусто)
schema/              # JSON Schema для манифеста и индекса
scripts/             # validate, build-index, sign-index, sign-artifacts, sync-releases, keygen
index.json           # генерируется
index.json.sig       # ed25519-подпись индекса
```

## Как добавить проект

1. Поставить репозиторию topic `lattice`.
2. Опубликовать GitHub Release с assets, в имени файла — ОС и архитектура
   (`ion-0.1.0-darwin-arm64.tar.gz`).
3. Положить `projects/<id>.project.json` (поля — в [SCHEMA.md](SCHEMA.md)).
4. Прогнать `npm run validate && npm run build`.

`sync` workflow раз в 6 часов собирает релизы размеченных репозиториев, но `stripPrefix` и
`executable` для архивов всё равно задаются вручную.

## Команды

```bash
npm run validate          # проверить манифесты
npm run build             # пересобрать index.json
npm run check             # CI: индекс не устарел
npm run sign              # подписать индекс (LATTICE_SIGNING_KEY)
npm run sign -- --verify  # проверить подпись (LATTICE_PUBKEY)
npm run sync              # подтянуть релизы (GITHUB_TOKEN)
npm run keygen            # новая пара ключей
```

## Публикация

Pages из `main`:

- `https://<owner>.github.io/lattice-registry/index.json`
- `https://<owner>.github.io/lattice-registry/index.json.sig`
- `https://<owner>.github.io/lattice-registry/projects/<id>.project.json`

## Секреты

| Имя                   | Назначение                                       |
| --------------------- | ------------------------------------------------ |
| `LATTICE_SIGNING_KEY` | приватный ed25519-ключ (PEM), подписывает индекс |
| `REGISTRY_SYNC_TOKEN` | PAT с доступом к релизам репозиториев проектов   |

`LATTICE_PUBKEY` (Variables) — публичный ключ для проверки подписи в CI. Детали — в
[keys/README.md](keys/README.md), схема — в [SCHEMA.md](SCHEMA.md).
