#!/usr/bin/env node
// Подпись индекса ed25519 (raw base64 от байтов index.json).
//
//   BERTH_SIGNING_KEY=<pem|base64 pkcs8> node scripts/sign-index.mjs
//   BERTH_PUBKEY=<base64 raw32> node scripts/sign-index.mjs --verify
//
// Ключ никогда не попадает в репозиторий: локально он лежит в .keys/ (gitignored),
// в CI — в GitHub Secrets.
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { INDEX_PATH, SIGNATURE_PATH } from "./lib.mjs";

function loadPrivateKey(raw) {
  const text = raw.trim();
  if (text.includes("BEGIN")) return createPrivateKey(text);
  return createPrivateKey({ key: Buffer.from(text, "base64"), format: "der", type: "pkcs8" });
}

function loadRawPublicKey(raw) {
  const bytes = Buffer.from(raw.trim(), "base64");
  if (bytes.length !== 32) {
    throw new Error(`public key must be 32 bytes, got ${bytes.length}`);
  }
  // SPKI-обёртка для ed25519: 302a300506032b6570032100 + 32 байта.
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), bytes]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

const verifyMode = process.argv.includes("--verify");
const body = await readFile(INDEX_PATH);

if (verifyMode) {
  const pubkey = process.env.BERTH_PUBKEY;
  if (!pubkey) {
    console.error("✗ BERTH_PUBKEY is not set (base64, 32 raw bytes)");
    process.exit(1);
  }

  const signature = Buffer.from((await readFile(SIGNATURE_PATH, "utf8")).trim(), "base64");
  const ok = verify(null, body, loadRawPublicKey(pubkey), signature);

  if (!ok) {
    console.error("✗ signature does not match index.json");
    process.exit(1);
  }

  console.log("✓ signature is valid");
  process.exit(0);
}

const key = process.env.BERTH_SIGNING_KEY;
if (!key) {
  console.error("✗ BERTH_SIGNING_KEY is not set");
  console.error("  локально: BERTH_SIGNING_KEY=\"$(cat .keys/berth-signing.key)\" npm run sign");
  console.error("  в CI:     secrets.BERTH_SIGNING_KEY");
  process.exit(1);
}

const signature = sign(null, body, loadPrivateKey(key));
await writeFile(SIGNATURE_PATH, `${signature.toString("base64")}\n`, "utf8");

console.log(`✓ index.json.sig written (${signature.length} bytes, ed25519)`);
