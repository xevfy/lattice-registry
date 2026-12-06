#!/usr/bin/env node
// Собирает index.json из projects/*.project.json.
//   node scripts/build-index.mjs           — записать index.json
//   node scripts/build-index.mjs --check   — проверить, что закоммиченный индекс актуален
import { readFile, writeFile } from "node:fs/promises";

import { INDEX_PATH, SCHEMA_VERSION, buildTimestamp, compareSemver, readManifests } from "./lib.mjs";

const checkMode = process.argv.includes("--check");
const manifests = await readManifests();

const projects = manifests
  .map(({ manifest }) => {
    const releases = Array.isArray(manifest.releases) ? manifest.releases : [];
    const stable = releases.filter((release) => (release.channel ?? "stable") === "stable");
    const candidates = stable.length > 0 ? stable : releases;

    const latest = candidates
      .map((release) => release.version)
      .sort(compareSemver)
      .at(-1);

    if (!latest) {
      throw new Error(`${manifest.id}: no releases to index`);
    }

    const latestRelease = candidates.find((release) => release.version === latest);
    const targets = [];
    for (const artifact of latestRelease?.artifacts ?? []) {
      const target = artifact?.target;
      if (!target?.os || !target?.arch) continue;
      if (!targets.some((item) => item.os === target.os && item.arch === target.arch)) {
        targets.push({ os: target.os, arch: target.arch });
      }
    }

    return {
      id: manifest.id,
      name: manifest.name,
      summary: manifest.summary,
      latest,
      manifestPath: `projects/${manifest.id}.project.json`,
      tags: [...new Set(manifest.tags ?? [])].sort(),
      targets,
    };
  })
  .sort((a, b) => a.id.localeCompare(b.id));

// Строковая сериализация с отступами: дифы читаемы, порядок ключей стабилен.
const index = {
  schemaVersion: SCHEMA_VERSION,
  generatedAtMs: buildTimestamp(),
  projects,
};

const serialized = `${JSON.stringify(index, null, 2)}\n`;

if (checkMode) {
  let current = "";
  try {
    current = await readFile(INDEX_PATH, "utf8");
  } catch {
    console.error("✗ index.json is missing — run `npm run build`");
    process.exit(1);
  }

  // Время сборки в проверке игнорируем: сравниваем только содержимое каталога.
  const withoutTime = (text) => {
    const parsed = JSON.parse(text);
    return JSON.stringify({ ...parsed, generatedAtMs: 0 });
  };

  if (withoutTime(current) !== withoutTime(serialized)) {
    console.error("✗ index.json is stale — run `npm run build` and commit the result");
    process.exit(1);
  }

  console.log(`✓ index.json is up to date (${projects.length} projects)`);
  process.exit(0);
}

await writeFile(INDEX_PATH, serialized, "utf8");
console.log(`✓ index.json written: ${projects.length} project(s)`);
