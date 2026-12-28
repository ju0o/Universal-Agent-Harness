import { app, net, shell } from 'electron';
import { createHash } from 'node:crypto';
import { mkdirSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';

export type UpdateState = {
  currentVersion: string;
  repo: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  notes: string | null;
  assetName: string | null;
  assetUrl: string | null;
  sha256: string | null;
  checkedAt: string | null;
  supported: boolean;
  error: string | null;
};

export type UpdateConfig = { repo?: string; allowPrerelease?: boolean; };
const DEFAULT_REPO = process.env.HARNESS_MANAGER_UPDATE_REPO || 'ju0o/Harness-Manager';

function cmp(a: string, b: string) {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => Number(x) || 0);
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] || 0, db = pb[i] || 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

async function fetchJson(url: string): Promise<any> {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'Harness-Manager', 'Accept': 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`update-check-http-${res.status}`);
  return await res.json();
}

function pickAsset(assets: any[], version: string) {
  const preferred = `Harness-Manager-${version}-portable.exe`;
  const asset = assets.find((a) => a?.name === preferred) || assets.find((a) => /portable.*\.exe$/i.test(String(a?.name || ''))) || null;
  const shaAsset = assets.find((a) => /sha256/i.test(String(a?.name || '')) && /(\.txt|\.sha256)$/i.test(String(a?.name || ''))) || null;
  return { asset, shaAsset };
}

async function fetchText(url: string): Promise<string> {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'Harness-Manager' } });
  if (!res.ok) throw new Error(`update-download-http-${res.status}`);
  return await res.text();
}

export async function checkForUpdates(config: UpdateConfig = {}): Promise<UpdateState> {
  const currentVersion = app.getVersion();
  const repo = (config.repo || DEFAULT_REPO).trim();
  const base: UpdateState = { currentVersion, repo, latestVersion: null, releaseUrl: null, notes: null, assetName: null, assetUrl: null, sha256: null, checkedAt: new Date().toISOString(), supported: process.platform === 'win32', error: null };
  try {
    const release = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`);
    const latestVersion = String(release?.tag_name || release?.name || '').replace(/^v/, '') || null;
    const assets = Array.isArray(release?.assets) ? release.assets : [];
    const { asset, shaAsset } = pickAsset(assets, latestVersion || currentVersion);
    let sha256: string | null = null;
    if (shaAsset?.browser_download_url) {
      const text = await fetchText(String(shaAsset.browser_download_url));
      const m = text.match(/\b([a-f0-9]{64})\b/i);
      sha256 = m ? m[1].toLowerCase() : null;
    }
    return { ...base, latestVersion, releaseUrl: release?.html_url || null, notes: String(release?.body || '').slice(0, 4000) || null, assetName: asset?.name || null, assetUrl: asset?.browser_download_url || null, sha256 };
  } catch (e: any) {
    return { ...base, error: String(e?.message || e) };
  }
}

export function isUpdateAvailable(state: UpdateState) {
  if (!state.latestVersion) return false;
  return cmp(state.latestVersion, state.currentVersion) > 0;
}

export async function downloadUpdate(state: UpdateState): Promise<{ filePath: string; sha256: string; verified: boolean; expectedSha256: string | null; }> {
  if (!state.assetUrl || !state.assetName) throw new Error('update-asset-missing');
  const dir = join(app.getPath('downloads') || tmpdir(), 'HarnessManagerUpdates');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, basename(state.assetName));
  const res = await net.fetch(state.assetUrl, { headers: { 'User-Agent': 'Harness-Manager' } });
  if (!res.ok) throw new Error(`update-download-http-${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const sha256 = createHash('sha256').update(buf).digest('hex');
  const expected = state.sha256 ? state.sha256.toLowerCase() : null;
  const verified = expected ? sha256 === expected : false;
  if (expected && !verified) throw new Error('update-sha256-mismatch');
  const tmp = target + '.download';
  await require('node:fs/promises').writeFile(tmp, buf);
  renameSync(tmp, target);
  return { filePath: target, sha256, verified, expectedSha256: expected };
}

export async function openReleasePage(url: string | null) {
  if (url) await shell.openExternal(url);
}
