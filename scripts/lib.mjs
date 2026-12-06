// Общие правила и мелочи для скриптов реестра. Без зависимостей: только stdlib Node.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PROJECTS_DIR = path.join(ROOT, "projects");
export const INDEX_PATH = path.join(ROOT, "index.json");
export const SIGNATURE_PATH = path.join(ROOT, "index.json.sig");

export const SCHEMA_VERSION = 1;
export const OSES = ["macos", "linux", "windows"];
export const ARCHES = ["x86_64", "aarch64"];
export const STRATEGY_TYPES = ["portable", "native-installer", "package-manager", "raw"];
export const CHANNELS = ["stable", "beta", "nightly"];

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** Все манифесты из projects/, отсортированные по id. */
export async function readManifests() {
  const files = (await readdir(PROJECTS_DIR)).filter((name) => name.endsWith(".project.json"));
  const manifests = [];

  for (const file of files.sort()) {
    const full = path.join(PROJECTS_DIR, file);
    const raw = await readFile(full, "utf8");
    let json;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      throw new Error(`${file}: invalid json — ${error.message}`);
    }
    manifests.push({ file, manifest: json });
  }

  return manifests;
}

/** Разбор semver: { major, minor, patch, pre[] }. */
export function parseSemver(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(value));
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ? match[4].split(".") : [],
  };
}

/** Сравнение semver: >0 если a новее b. */
export function compareSemver(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return 0;

  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] - right[key];
  }

  if (left.pre.length === 0 && right.pre.length === 0) return 0;
  if (left.pre.length === 0) return 1;
  if (right.pre.length === 0) return -1;

  const length = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < length; i += 1) {
    const x = left.pre[i];
    const y = right.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = Number(x);
    const yn = Number(y);
    const bothNumeric = !Number.isNaN(xn) && !Number.isNaN(yn);
    if (bothNumeric && xn !== yn) return xn - yn;
    if (!bothNumeric && x !== y) return x < y ? -1 : 1;
  }

  return 0;
}

/** Детерминированная дата сборки: SOURCE_DATE_EPOCH или теперь. */
export function buildTimestamp() {
  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (epoch && /^\d+$/.test(epoch)) return Number(epoch) * 1000;
  return Date.now();
}
