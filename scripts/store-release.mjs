import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionFromStableTag } from './prepare-release.mjs';

export const firefoxId = 'captcha-helper@hongshuo-wang.github.io';
export const packages = 'store-packages';
const browsers = ['chrome', 'edge', 'firefox'];
const targets = [...browsers, 'public-source'];
const sums = `${packages}/SHA256SUMS.txt`;
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

export function selectStores({ STORE, STORE_TARGETS, DRY_RUN, RETRY_UNCONFIRMED }) {
  if (!['true', 'false'].includes(DRY_RUN)) throw new Error('Missing dry-run setting');
  const enabled = DRY_RUN === 'true' ? browsers : (STORE_TARGETS || '').split(',').map(s => s.trim());
  if (!enabled.every(s => browsers.includes(s)) || new Set(enabled).size !== enabled.length) {
    throw new Error('STORE_TARGETS must list distinct enabled stores, e.g. chrome,edge');
  }
  if (RETRY_UNCONFIRMED === 'true' && (STORE === 'all' || DRY_RUN === 'true')) {
    throw new Error('Confirm a retry only for a single store submission');
  }
  if (STORE === 'all') return enabled;
  if (!enabled.includes(STORE)) throw new Error('Store not enabled in STORE_TARGETS');
  return [STORE];
}

export function verifyPackages(dir, version, commit) {
  const checksums = readFileSync(`${dir}/SHA256SUMS.txt`, 'utf8').trimEnd().split('\n');
  if (checksums.length !== targets.length) throw new Error('Expected four release checksums');
  for (const target of targets) {
    const file = `local-captcha-solver-${version}-${target}.zip`;
    const zip = `${dir}/${file}`;
    if (!checksums.includes(`${sha256(zip)}  ${file}`)) throw new Error(`Checksum mismatch: ${file}`);
    run('unzip', '-tq', zip);
    if (target === 'public-source') {
      const source = JSON.parse(run('unzip', '-p', zip, 'package.json'));
      if (source.version !== version || run('unzip', '-z', zip).split('\n').at(-1) !== commit) {
        throw new Error('Source archive does not match the release commit and version');
      }
      continue;
    }
    const manifest = JSON.parse(run('unzip', '-p', zip, 'manifest.json'));
    const hosts = manifest.host_permissions ?? [];
    const gecko = manifest.browser_specific_settings?.gecko;
    if (manifest.version !== version || manifest.manifest_version !== 3 || !Array.isArray(hosts) || hosts.length ||
        !Array.isArray(manifest.permissions) || (target === 'firefox'
          ? gecko?.id !== firefoxId || manifest.permissions.some(p => ['debugger', 'offscreen'].includes(p))
          : gecko || !['debugger', 'offscreen'].every(p => manifest.permissions.includes(p)))) {
      throw new Error(`Unexpected browser, version or permissions: ${file}`);
    }
  }
}

export function verifyProvenance({ tag, commit, digest, repo }, invoke = run) {
  if (tag === 'v2.0.0') {
    // The first public build predates attestations. Pin its original tag target and release manifest.
    if (commit !== '9694947ad81b40e1532908ab911754290e4fa3ba' ||
        digest !== 'b196845cc981c60c7afe8c3e8d03cfa46de9da2659d7c183547fe2104693e21c') {
      throw new Error('Unexpected v2.0.0 release');
    }
    return;
  }
  invoke('gh', 'attestation', 'verify', sums, '--repo', repo, '--source-ref', `refs/tags/${tag}`,
    '--source-digest', commit, '--signer-workflow', `${repo}/.github/workflows/release.yml`);
}

function prepare(env) {
  const tag = env.TAG;
  const version = versionFromStableTag(tag);
  const stores = selectStores(env);
  const repo = env.GITHUB_REPOSITORY;
  const revision = run('git', 'rev-parse', 'HEAD');
  const commit = run('git', 'rev-parse', '--verify', `refs/tags/${tag}^{commit}`);
  run('git', 'merge-base', '--is-ancestor', commit, revision);
  const release = JSON.parse(run('gh', 'release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isPrerelease,publishedAt'));
  if (release.tagName !== tag || release.isDraft || release.isPrerelease || !release.publishedAt ||
      (env.GITHUB_EVENT_NAME === 'release' && env.GITHUB_SHA !== commit)) {
    throw new Error('Expected the published, stable release at the tagged commit');
  }
  mkdirSync(packages);
  const patterns = ['SHA256SUMS.txt', ...targets.map(t => `local-captcha-solver-${version}-${t}.zip`)];
  run('gh', 'release', 'download', tag, '--repo', repo, '--dir', packages, ...patterns.flatMap(p => ['--pattern', p]));
  const digest = sha256(sums);
  verifyProvenance({ tag, commit, digest, repo });
  verifyPackages(packages, version, commit);
  const outputs = { tag, commit, revision, digest, stores: JSON.stringify(stores) };
  for (const [key, value] of Object.entries(outputs)) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
  appendFileSync(env.GITHUB_STEP_SUMMARY, `Verified **${tag}** (${commit}) · ${stores.join(', ')} · ${env.DRY_RUN === 'true' ? 'dry run' : 'submit'}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) prepare(process.env);
