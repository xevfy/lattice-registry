# Ключи подписи реестра

Индекс `index.json` подписывается **ed25519**. Публичная часть компилируется в приложение
(`LATTICE_PUBKEY`), приватная живёт только локально и в GitHub Secrets.

## Сгенерировать пару

```bash
npm run keygen
```

Появится:

- `.keys/lattice-signing.key` — приватный ключ, PKCS8 PEM, права `0600`, каталог в `.gitignore`;
- `.keys/lattice-signing.pub` — base64 от 32 сырых байт, это и есть публичный ключ.

Приватный ключ нельзя коммитить, пересылать в чат и хранить в CI как файл.

## Куда положить

| Где                | Что                       | Как                                                     |
| ------------------ | ------------------------- | ------------------------------------------------------- |
| GitHub Secrets     | `LATTICE_SIGNING_KEY`       | содержимое `lattice-signing.key` целиком (PEM)            |
| GitHub Variables   | `LATTICE_PUBKEY`            | содержимое `lattice-signing.pub` (для проверки в CI)      |
| Сборка приложения  | `LATTICE_PUBKEY`            | передаётся в `tauri build` и попадает в бинарь          |

## Подписать и проверить

```bash
# индекс: подпись над байтами index.json
LATTICE_SIGNING_KEY="$(cat .keys/lattice-signing.key)" npm run sign
LATTICE_PUBKEY="$(cat .keys/lattice-signing.pub)" npm run sign -- --verify

# артефакты: подпись над sha256 в нижнем регистре
LATTICE_SIGNING_KEY="$(cat .keys/lattice-signing.key)" npm run sign-artifacts
LATTICE_PUBKEY="$(cat .keys/lattice-signing.pub)" npm run verify-artifacts
LATTICE_PUBKEY="$(cat .keys/lattice-signing.pub)" npm run verify-artifacts -- --require
```

Ожидаемый результат — `✓ signature is valid` и `✓ N artifact signature(s) verified`. Если нет,
значит ключ и подпись не совпадают: проверь, что подписывали именно тот `index.json`/манифест,
который лежит в репозитории. `--require` в CI делает отсутствие подписи артефакта ошибкой;
без него неподписанные артефакты просто считаются (`N unsigned`).

## Ротация

1. Сгенерировать новую пару.
2. Выпустить релиз приложения **с двумя** доверенными ключами (старый + новый).
3. Переподписать индекс новым ключом, задеплоить.
4. Через один релиз убрать старый ключ из приложения.

Так апдейт не превращается в кирпич для пользователей, которые ещё на старой версии.

## Текущий публичный ключ

```
n3ANaygz8HUTTBGy7Fu+TxANIMqMs9qCCz1TeUxTXfk=
```

Он же — значение переменной `LATTICE_PUBKEY` для сборки приложения и CI.
