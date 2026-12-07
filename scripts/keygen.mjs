#!/usr/bin/env node
// Генерация ed25519-пары для подписи индекса.
//
// Создаёт .keys/lattice-signing.key (приватный, PKCS8 PEM, 0600) и .keys/lattice-signing.pub
// (base64 от 32 сырых байт — тот формат, который компилируется в приложение).
import { generateKeyPairSync } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { ROOT } from "./lib.mjs";

const dir = path.join(ROOT, ".keys");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");

const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const spki = publicKey.export({ type: "spki", format: "der" });
const raw = spki.subarray(spki.length - 32);

await mkdir(dir, { recursive: true, mode: 0o700 });
await writeFile(path.join(dir, "lattice-signing.key"), privatePem, { mode: 0o600 });
await writeFile(path.join(dir, "lattice-signing.pub"), `${raw.toString("base64")}\n`, {
  mode: 0o644,
});

console.log(`✓ ключи созданы в ${dir}`);
console.log(`  приватный: .keys/lattice-signing.key  (ни в коммит, ни в чат)`);
console.log(`  публичный: ${raw.toString("base64")}`);
console.log("");
console.log("Дальше:");
console.log("  1. Приватный ключ -> GitHub Secrets: LATTICE_SIGNING_KEY");
console.log("     (содержимое файла целиком, PEM)");
console.log("  2. Публичный ключ -> сборка приложения: LATTICE_PUBKEY");
console.log("  3. Проверка подписи локально: LATTICE_PUBKEY=<pub> npm run sign -- --verify");
