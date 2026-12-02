const REPO = 'edwardsolome-pixel/Tune_it_up';
const MANIFEST_URL = `https://github.com/${REPO}/releases/latest/download/update.json`;
const RELEASES_API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const TIMEOUT_MS = 10000;

const VERSION_RE =
  /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

interface ParsedVersion {
  core: number[];
  prerelease: string[];
}

export type UpdateResult =
  | { kind: 'latest'; version: string; releaseUrl: string | null }
  | { kind: 'available'; version: string; releaseUrl: string | null }
  | { kind: 'error'; message: string };

function parseVersion(value: unknown): ParsedVersion | null {
  if (typeof value !== 'string') return null;
  const match = VERSION_RE.exec(value.trim());
  if (!match) return null;
  const core = [match[1], match[2] ?? '0', match[3] ?? '0', match[4] ?? '0']
    .map((part) => Number(part));
  if (core.some((part) => !Number.isSafeInteger(part))) return null;
  const prerelease = match[5] ? match[5].split('.') : [];
  if (match[5] && prerelease.some((part) => part.length === 0)) return null;
  return { core, prerelease };
}

function comparePrerelease(left: string[], right: string[]): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (index >= left.length) return -1;
    if (index >= right.length) return 1;
    if (left[index] === right[index]) continue;
    const leftNumeric = /^\d+$/.test(left[index]);
    const rightNumeric = /^\d+$/.test(right[index]);
    if (leftNumeric && rightNumeric) {
      return Number(left[index]) < Number(right[index]) ? -1 : 1;
    }
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

export function compareVersions(left: unknown, right: unknown): number | null {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  for (let index = 0; index < 4; index += 1) {
    if (a.core[index] === b.core[index]) continue;
    return a.core[index] < b.core[index] ? -1 : 1;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}

function githubUrl(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('https://github.com/')
    ? value
    : null;
}

function fromManifest(data: unknown, currentVersion: string): UpdateResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const manifest = data as Record<string, unknown>;
  const version = typeof manifest.version === 'string' ? manifest.version.trim() : '';
  const tag = typeof manifest.tag === 'string' ? manifest.tag.trim() : '';
  if (!parseVersion(version) || !parseVersion(tag)) return null;
  if (compareVersions(tag, version) !== 0) return null;
  const comparison = compareVersions(version, currentVersion);
  if (comparison === null) return null;
  const releaseUrl = githubUrl(manifest.releaseUrl);
  return comparison > 0
    ? { kind: 'available', version, releaseUrl }
    : { kind: 'latest', version, releaseUrl };
}

function fromRelease(data: unknown, currentVersion: string): UpdateResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const release = data as Record<string, unknown>;
  if (release.draft === true || release.prerelease === true) return null;
  const tag = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
  const version = tag.replace(/^v/i, '');
  if (!parseVersion(version)) return null;
  const comparison = compareVersions(version, currentVersion);
  if (comparison === null) return null;
  const releaseUrl = githubUrl(release.html_url);
  return comparison > 0
    ? { kind: 'available', version, releaseUrl }
    : { kind: 'latest', version, releaseUrl };
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(response.status === 404 ? '暂无发布版本。' : `GitHub 返回 ${response.status}。`);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Mirrors the Ciger Time updater's check flow: try the tiny release manifest
 * first (no API rate limit), then fall back to the GitHub latest-release API.
 * The app only reports a new version and links to the release page; it never
 * downloads or executes anything from the network.
 */
export async function checkForUpdates(currentVersion: string): Promise<UpdateResult> {
  if (!parseVersion(currentVersion)) {
    return { kind: 'error', message: '当前版本号无效。' };
  }
  try {
    const manifest = await fetchJson(MANIFEST_URL);
    const result = fromManifest(manifest, currentVersion);
    if (result) return result;
  } catch {
    /* fall through to the API */
  }
  try {
    const release = await fetchJson(RELEASES_API_URL);
    const result = fromRelease(release, currentVersion);
    if (result) return result;
    return { kind: 'error', message: 'GitHub 返回的版本信息无法解析。' };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { kind: 'error', message: '检查更新超时，请稍后再试。' };
    }
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : '检查更新失败，请稍后再试。',
    };
  }
}
