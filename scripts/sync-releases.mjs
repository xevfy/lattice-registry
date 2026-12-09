#!/usr/bin/env node
// Синхронизация релизов GitHub в манифесты projects/*.project.json.
//
//   GITHUB_TOKEN=... node scripts/sync-releases.mjs            # все репы с topic lattice
//   GITHUB_TOKEN=... node scripts/sync-releases.mjs --repo xevfy/lyrix
//   ... --dry-run                                              # ничего не писать
//
// Что делает: ищет релизы, превращает assets в artifacts (target, sha256 из digest, стратегия),
// сохраняет ручные поля существующего манифеста (summary, tags, homepage).
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { PROJECTS_DIR, ROOT, compareSemver, readManifests } from "./lib.mjs";

const TOKEN = process.env.GITHUB_TOKEN;
const TOPIC = process.env.LATTICE_TOPIC ?? "lattice";
const OWNER = process.env.LATTICE_OWNER ?? process.env.GITHUB_REPOSITORY_OWNER ?? "xevfy";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const singleRepo = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : null;

if (!TOKEN) {
  console.error("✗ GITHUB_TOKEN is required");
  process.exit(1);
}

async function api(url) {
  const response = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${TOKEN}`,
      "user-agent": "lattice-registry-sync",
      "x-github-api-version": "2022-11-28",
    },
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`${url} -> ${response.status} ${await response.text()}`);
  }

  return response.json();
}

/** Насколько asset предпочтителен, если под одну платформу их несколько (gnu vs musl, msvc vs gnu). */
function preference(name) {
  const lower = name.toLowerCase();
  let score = 0;

  if (/(debug|symbols|\.pdb|\.sig|\.sha256|\.json|\.txt|\.md5)/.test(lower)) score -= 20;
  if (lower.includes("msvc")) score += 10;
  if (lower.includes("gnu")) score += 6;
  if (/(installer|setup|\.msi|\.dmg|\.pkg)/.test(lower)) score += 5;
  if (lower.includes("musl")) score -= 2;

  return score;
}

/** Тип упаковки по имени ассета. По нему переносим ручную стратегию на новые релизы. */
function archiveKind(name) {
  const lower = name.toLowerCase();

  if (lower.endsWith(".app.tar.gz")) return "app-tar-gz";
  if (lower.endsWith(".appimage.tar.gz")) return "updater-tar-gz";
  if (lower.endsWith(".nsis.zip") || lower.endsWith(".msi.zip")) return "updater-zip";
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) return "tar-gz";
  if (lower.endsWith(".tar.xz")) return "tar-xz";
  if (lower.endsWith(".tar.bz2")) return "tar-bz2";
  if (lower.endsWith(".zip")) return "zip";
  if (lower.endsWith(".7z")) return "7z";
  if (lower.endsWith(".appimage")) return "appimage";
  if (lower.endsWith(".dmg")) return "dmg";
  if (lower.endsWith(".pkg")) return "pkg";
  if (lower.endsWith(".msi")) return "msi";
  if (lower.endsWith(".exe")) return "exe";
  if (lower.endsWith(".deb")) return "deb";
  if (lower.endsWith(".rpm")) return "rpm";

  return null;
}

/**
 * Артефакты, которые Tauri создаёт только для собственного апдейтера.
 * Для Lattice они бесполезны: внутри лежит установщик или AppImage с
 * версионированным именем, а не стабильный portable-набор.
 */
function updaterOnly(name) {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".appimage.tar.gz") ||
    lower.endsWith(".nsis.zip") ||
    lower.endsWith(".msi.zip")
  );
}

/** Совместима ли упаковка с ручной стратегией из предыдущего манифеста. */
function compatibleWithStrategy(kind, install) {
  if (!install) return false;

  if (install.type === "portable") {
    return ["tar-gz", "tar-xz", "tar-bz2", "zip", "7z", "app-tar-gz"].includes(kind);
  }
  if (install.type === "raw") {
    // Голый AppImage или архив, внутри которого лежит исполняемый файл
    // без своей раскладки (как portable tar.gz у phonon).
    return kind === "appimage" || ["tar-gz", "tar-xz", "tar-bz2", "zip", "7z"].includes(kind);
  }
  if (install.type === "native-installer") return install.format === kind;

  return false;
}

/**
 * Ручные стратегии из существующего манифеста.
 *
 * Синк не должен превращать portable-архив обратно в dmg/msi/deb только потому,
 * что у него выше эвристический приоритет. Ключ по target+kind переносит выбор
 * на следующий релиз, ключ по target — запасной вариант для смены упаковки.
 */
function preservedIndex(existing) {
  const byKind = new Map();
  const byTarget = new Map();

  for (const release of existing?.releases ?? []) {
    for (const artifact of release.artifacts ?? []) {
      const { os, arch } = artifact.target ?? {};
      if (!os || !arch || !artifact.install) continue;

      const targetKey = `${os}-${arch}`;
      if (!byTarget.has(targetKey)) byTarget.set(targetKey, artifact.install);

      const fileName = (artifact.url ?? "").split("/").pop()?.split("?")[0] ?? "";
      const kind = archiveKind(fileName);
      const key = `${targetKey}-${kind}`;
      if (kind && !byKind.has(key)) byKind.set(key, artifact.install);
    }
  }

  return { byKind, byTarget };
}

/** Оставить по одному артефакту на платформу, отсортировать для стабильных дифов. */
function dedupeTargets(entries) {
  const best = new Map();

  for (const entry of entries) {
    const { os, arch } = entry.artifact.target;
    const key = `${os}-${arch}`;
    const current = best.get(key);

    if (!current || entry.score > current.score) {
      best.set(key, entry);
    }
  }

  return [...best.values()]
    .map((entry) => entry.artifact)
    .sort((a, b) =>
      `${a.target.os}-${a.target.arch}`.localeCompare(`${b.target.os}-${b.target.arch}`),
    );
}

/** Имя файла -> платформа. Возвращает null, если ОС не опознана. */
function detectTarget(fileName) {
  const name = fileName.toLowerCase();

  const os = /(macos|darwin|osx|\.dmg|\.pkg)/.test(name)
    ? "macos"
    : /(windows|win32|win64|\.msi|\.exe)/.test(name)
      ? "windows"
      : /(linux|\.appimage|\.deb|\.rpm)/.test(name)
        ? "linux"
        : null;

  if (!os) return null;

  const arch = /(aarch64|arm64)/.test(name)
    ? "aarch64"
    : /(x86_64|x64|amd64|x86-64)/.test(name)
      ? "x86_64"
      : null;

  if (!arch) return null;

  return { os, arch };
}

/** Имя файла -> стратегия установки (см. ADR 0003). */
function detectStrategy(fileName) {
  const name = fileName.toLowerCase();

  if (name.endsWith(".msi")) {
    return { type: "native-installer", format: "msi", silentArgs: ["/qn", "/norestart"] };
  }
  if (name.endsWith(".exe")) {
    return { type: "native-installer", format: "exe", silentArgs: ["/S"] };
  }
  if (name.endsWith(".pkg")) {
    return { type: "native-installer", format: "pkg" };
  }
  if (name.endsWith(".dmg")) {
    return { type: "native-installer", format: "dmg" };
  }
  if (name.endsWith(".deb")) {
    return { type: "native-installer", format: "deb", silentArgs: ["-y"] };
  }
  if (name.endsWith(".rpm")) {
    return { type: "native-installer", format: "rpm", silentArgs: ["-y"] };
  }
  if (name.endsWith(".appimage")) {
    return { type: "raw" };
  }
  if (/\.(zip|tar\.gz|tgz|tar\.xz|tar\.bz2|7z)$/.test(name)) {
    // Раскладку архива угадать нельзя: stripPrefix/executable задаются руками в манифесте.
    return { type: "portable" };
  }

  return null;
}

/** Semver из тега: v1.2.3 -> 1.2.3. */
function versionFromTag(tag) {
  const match = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag ?? "");
  return match ? match[1] : null;
}

function channelFromVersion(version, prerelease) {
  if (prerelease) return "beta";
  if (version.includes("-beta")) return "beta";
  if (version.includes("-alpha") || version.includes("-rc")) return "beta";
  return "stable";
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

async function buildManifest(owner, repo, existing) {
  const releases = (await api(`https://api.github.com/repos/${owner}/${repo}/releases?per_page=30`)) ?? [];
  const usable = releases.filter((release) => !release.draft);

  if (usable.length === 0) return { manifest: null, reason: "no releases" };

  const preserved = preservedIndex(existing);
  const published = [];

  for (const release of usable) {
    const version = versionFromTag(release.tag_name);
    if (!version) continue;

    const artifacts = [];

    for (const asset of release.assets ?? []) {
      const target = detectTarget(asset.name);
      const strategy = detectStrategy(asset.name);
      const digest = typeof asset.digest === "string" ? asset.digest : "";

      if (!target || !strategy) continue;
      if (updaterOnly(asset.name)) {
        console.warn(`  ! ${owner}/${repo}: ${asset.name} — только для апдейтера, пропущен`);
        continue;
      }
      if (preference(asset.name) <= -20) {
        console.warn(`  ! ${owner}/${repo}: ${asset.name} — служебный файл, пропущен`);
        continue;
      }
      if (!digest.startsWith("sha256:")) {
        console.warn(`  ! ${owner}/${repo}: ${asset.name} без sha256 digest — пропущен`);
        continue;
      }

      const kind = archiveKind(asset.name);
      const targetKey = `${target.os}-${target.arch}`;
      let install = strategy;
      let score = preference(asset.name);

      if (strategy.type === "portable" && kind) {
        const saved =
          preserved.byKind.get(`${targetKey}-${kind}`) ??
          preserved.byTarget.get(targetKey);
        if (saved && compatibleWithStrategy(kind, saved)) {
          install = saved;
          // Portable-набор из манифеста должен побеждать .dmg/.exe/.deb,
          // даже если у установщика выше эвристический приоритет.
          score += 100;
        }
      }

      artifacts.push({
        score,
        artifact: {
          target,
          url: asset.browser_download_url,
          sha256: digest.slice("sha256:".length),
          sizeBytes: asset.size,
          install,
        },
      });
    }

    const unique = dedupeTargets(artifacts);
    if (unique.length === 0) continue;

    published.push({
      version,
      channel: channelFromVersion(version, Boolean(release.prerelease)),
      publishedAtMs: Date.parse(release.published_at ?? release.created_at ?? ""),
      notesUrl: release.html_url,
      artifacts: unique,
    });
  }

  if (published.length === 0) return { manifest: null, reason: "no usable assets" };

  published.sort((a, b) => compareSemver(b.version, a.version));

  const id = existing?.id ?? slugify(repo);
  const repoMeta = (await api(`https://api.github.com/repos/${owner}/${repo}`)) ?? {};

  return {
    manifest: {
      schemaVersion: 1,
      id,
      name: existing?.name ?? repo,
      summary: existing?.summary ?? repoMeta.description ?? undefined,
      homepage: existing?.homepage ?? repoMeta.html_url ?? undefined,
      source: `${owner}/${repo}`,
      tags: existing?.tags ?? (repoMeta.topics ?? []).filter((topic) => topic !== TOPIC),
      releases: published,
    },
    reason: "ok",
  };
}

const existing = new Map();
for (const { manifest } of await readManifests()) {
  if (manifest?.id) existing.set(manifest.id, manifest);
}

let repos;
if (singleRepo) {
  repos = [{ full_name: singleRepo, name: singleRepo.split("/").at(-1) }];
} else {
  repos = (await api(`https://api.github.com/search/repositories?q=topic:${TOPIC}+user:${OWNER}&per_page=100`))?.items ?? [];
}

if (repos.length === 0) {
  console.log(`• нет репозиториев с topic:${TOPIC} у ${OWNER}`);
  process.exit(0);
}

let written = 0;

for (const repo of repos) {
  const [owner, name] = repo.full_name.split("/");
  const known = existing.get(slugify(name));
  const { manifest, reason } = await buildManifest(owner, name, known);

  if (!manifest) {
    console.log(`• ${repo.full_name}: пропущен (${reason})`);
    continue;
  }

  const file = path.join(PROJECTS_DIR, `${manifest.id}.project.json`);
  const body = `${JSON.stringify(manifest, null, 2)}\n`;
  const previous = known ? `${JSON.stringify(known, null, 2)}\n` : "";

  if (previous === body) {
    console.log(`= ${manifest.id}: без изменений`);
    continue;
  }

  if (dryRun) {
    console.log(`~ ${manifest.id}: обновился бы (${manifest.releases.length} релизов)`);
    continue;
  }

  await writeFile(file, body, "utf8");
  console.log(`✓ ${manifest.id}: ${manifest.releases.length} релизов`);
  written += 1;
}

console.log(`\n${dryRun ? "dry-run: " : ""}${written} файл(ов) обновлено в ${path.relative(ROOT, PROJECTS_DIR)}`);
