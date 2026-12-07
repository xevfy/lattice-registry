#!/usr/bin/env node
// Валидация манифестов в projects/. Без зависимостей — те же правила, что в lattice-core.
import {
  ARCHES,
  CHANNELS,
  ID_PATTERN,
  OSES,
  SHA256_PATTERN,
  STRATEGY_TYPES,
  readManifests,
} from "./lib.mjs";

const problems = [];
const seen = new Set();

function fail(file, where, message) {
  problems.push(`${file}: ${where}: ${message}`);
}

function checkManifest(file, manifest) {
  if (manifest.schemaVersion !== 1) {
    fail(file, "schemaVersion", `expected 1, got ${JSON.stringify(manifest.schemaVersion)}`);
  }

  if (typeof manifest.id !== "string" || !ID_PATTERN.test(manifest.id)) {
    fail(file, "id", "must be kebab-case, 2..=48 chars");
  } else if (seen.has(manifest.id)) {
    fail(file, "id", `duplicate id ${manifest.id}`);
  } else {
    seen.add(manifest.id);
  }

  if (typeof manifest.name !== "string" || manifest.name.trim() === "") {
    fail(file, "name", "must be a non-empty string");
  }

  if (!Array.isArray(manifest.releases) || manifest.releases.length === 0) {
    fail(file, "releases", "must be a non-empty array");
    return;
  }

  const versions = new Set();

  manifest.releases.forEach((release, releaseIndex) => {
    const where = `releases[${releaseIndex}]`;

    if (typeof release.version !== "string" || !/^\d+\.\d+\.\d+/.test(release.version)) {
      fail(file, where, "version must be semver");
    } else if (versions.has(release.version)) {
      fail(file, where, `duplicate version ${release.version}`);
    } else {
      versions.add(release.version);
    }

    if (release.channel !== undefined && !CHANNELS.includes(release.channel)) {
      fail(file, where, `channel must be one of ${CHANNELS.join(", ")}`);
    }

    if (!Array.isArray(release.artifacts) || release.artifacts.length === 0) {
      fail(file, where, "artifacts must be a non-empty array");
      return;
    }

    const targets = new Set();

    release.artifacts.forEach((artifact, artifactIndex) => {
      const at = `${where}.artifacts[${artifactIndex}]`;
      const target = artifact.target ?? {};
      const targetKey = `${target.os}-${target.arch}`;

      if (!OSES.includes(target.os)) fail(file, `${at}.target.os`, `must be one of ${OSES.join(", ")}`);
      if (!ARCHES.includes(target.arch)) {
        fail(file, `${at}.target.arch`, `must be one of ${ARCHES.join(", ")}`);
      }
      if (targets.has(targetKey)) fail(file, at, `duplicate target ${targetKey}`);
      targets.add(targetKey);

      if (typeof artifact.url !== "string" || !artifact.url.startsWith("https://")) {
        fail(file, `${at}.url`, "must be an absolute https url");
      }
      if (typeof artifact.sha256 !== "string" || !SHA256_PATTERN.test(artifact.sha256)) {
        fail(file, `${at}.sha256`, "must be 64 lowercase hex characters");
      }
      if (!Number.isInteger(artifact.sizeBytes) || artifact.sizeBytes <= 0) {
        fail(file, `${at}.sizeBytes`, "must be a positive integer");
      }

      const install = artifact.install ?? {};
      if (!STRATEGY_TYPES.includes(install.type)) {
        fail(file, `${at}.install.type`, `must be one of ${STRATEGY_TYPES.join(", ")}`);
        return;
      }

      if (install.type === "package-manager" && typeof install.package !== "string") {
        fail(file, `${at}.install.package`, "required for package-manager");
      }
      if (install.type === "native-installer" && typeof install.format !== "string") {
        fail(file, `${at}.install.format`, "required for native-installer");
      }
      if (install.type === "native-installer" && install.silentArgs !== undefined) {
        if (!Array.isArray(install.silentArgs) || install.silentArgs.some((arg) => typeof arg !== "string")) {
          fail(file, `${at}.install.silentArgs`, "must be an array of strings");
        }
      }
    });
  });
}

const manifests = await readManifests();

if (manifests.length === 0) {
  console.warn("! projects/: no *.project.json yet — index is empty");
}

for (const { file, manifest } of manifests) {
  checkManifest(file, manifest);
}

if (problems.length > 0) {
  console.error(`✗ ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(`✓ ${manifests.length} manifest(s) valid: ${[...seen].join(", ")}`);
