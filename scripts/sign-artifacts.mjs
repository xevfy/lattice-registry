#!/usr/bin/env node
// Подпись артефактов: ed25519 над sha256 в нижнем регистре (ASCII).
//
//   LATTICE_SIGNING_KEY=<pem|base64 pkcs8> node scripts/sign-artifacts.mjs
//   LATTICE_PUBKEY=<base64 raw32> node scripts/sign-artifacts.mjs --verify
//
// Индекс подписывается отдельно (`npm run sign`): подпись индекса защищает каталог,
// подпись артефакта — сам файл, даже если его перезалили на другом хостинге.
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { PROJECTS_DIR, readManifests } from "./lib.mjs";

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
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), bytes]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

const verifyMode = process.argv.includes("--verify");
const requireSignatures = process.argv.includes("--require");
const force = process.argv.includes("--force");

const manifests = await readManifests();
const keyRaw = process.env.LATTICE_SIGNING_KEY;
const publicKeyRaw = process.env.LATTICE_PUBKEY;

if (verifyMode) {
  if (!publicKeyRaw) {
    console.error("✗ LATTICE_PUBKEY is not set (base64, 32 raw bytes)");
    process.exit(1);
  }

  const publicKey = loadRawPublicKey(publicKeyRaw);
  let checked = 0;
  let missing = 0;
  let invalid = 0;

  for (const { file, manifest } of manifests) {
    for (const release of manifest.releases ?? []) {
      for (const artifact of release.artifacts ?? []) {
        if (!artifact.signature) {
          missing += 1;
          continue;
        }

        const payload = Buffer.from(String(artifact.sha256).toLowerCase(), "utf8");
        const signature = Buffer.from(String(artifact.signature).trim(), "base64");

        if (verify(null, payload, publicKey, signature)) {
          checked += 1;
        } else {
          invalid += 1;
          console.error(`✗ ${file}: ${release.version} ${artifact.target?.os}/${artifact.target?.arch} — signature mismatch`);
        }
      }
    }
  }

  if (invalid > 0) process.exit(1);
  if (requireSignatures && missing > 0) {
    console.error(`✗ ${missing} artifact(s) are not signed`);
    process.exit(1);
  }

  console.log(`✓ ${checked} artifact signature(s) verified${missing ? `, ${missing} unsigned` : ""}`);
  process.exit(0);
}

if (!keyRaw) {
  console.error("✗ LATTICE_SIGNING_KEY is not set");
  console.error("  локально: LATTICE_SIGNING_KEY=\"$(cat .keys/lattice-signing.key)\" npm run sign-artifacts");
  console.error("  в CI:     secrets.LATTICE_SIGNING_KEY");
  process.exit(1);
}

const privateKey = loadPrivateKey(keyRaw);
let signed = 0;
let skipped = 0;

for (const { file, manifest } of manifests) {
  let changed = false;

  for (const release of manifest.releases ?? []) {
    for (const artifact of release.artifacts ?? []) {
      // Пакетные менеджеры и системные установщики качают сами: sha256 у них метаданные.
      const strategy = artifact.install?.type;
      if (strategy === "package-manager") {
        continue;
      }

      if (artifact.signature && !force) {
        skipped += 1;
        continue;
      }

      const payload = Buffer.from(String(artifact.sha256).toLowerCase(), "utf8");
      artifact.signature = sign(null, payload, privateKey).toString("base64");
      changed = true;
      signed += 1;
    }
  }

  if (changed) {
    const full = path.join(PROJECTS_DIR, file);
    await writeFile(full, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    console.log(`• ${file}`);
  }
}

console.log(`✓ signed ${signed} artifact(s)${skipped ? `, kept ${skipped} existing` : ""}`);
