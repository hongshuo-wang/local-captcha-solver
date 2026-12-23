import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionFromStableTag } from './prepare-release.mjs';
import { packages, selectStores } from './store-release.mjs';
import { request, required, StoreError, submit } from './store-api.mjs';

function ledger(env) {
  const base = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}`;
  const headers = { Authorization: `Bearer ${env.GH_TOKEN}`, 'Content-Type': 'application/json' };
  const context = `stores/${env.STORE}/${env.TAG}`;
  const target_url = `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  return {
    async latest() {
      for (let page = 1; ; page++) {
        const url = `${base}/commits/${env.COMMIT}/statuses?per_page=100&page=${page}`;
        const statuses = await (await request('Read submission history', url, headers)).json();
        const previous = statuses.find(status => status.context === context);
        if (previous || statuses.length < 100) return previous?.state;
      }
    },
    async record(state, description) {
      await request('Record submission', `${base}/statuses/${env.COMMIT}`, headers,
        JSON.stringify({ context, state, description, target_url }));
    },
  };
}

export async function runStore(env, dir = packages) {
  const store = env.STORE;
  const version = versionFromStableTag(env.TAG);
  if (!Object.hasOwn(required, store)) throw new StoreError('Unknown store');
  const missing = required[store].filter(key => !env[key]?.trim());
  if (env.DRY_RUN === 'true') {
    return `Dry run · packages verified · ${missing.length ? `missing: ${missing.join(', ')}` : 'configuration present'} · no store requests`;
  }
  if (env.DRY_RUN !== 'false' || !env.GH_TOKEN || !/^[0-9a-f]{40}$/.test(env.COMMIT)) {
    throw new StoreError('Missing submission settings');
  }
  selectStores(env);
  const history = ledger(env);
  const previous = await history.latest();
  if (previous === 'success') return 'Skipped · already submitted';
  if (previous === 'pending' && !(env.RETRY_UNCONFIRMED === 'true' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_RUN_ATTEMPT === '1')) {
    throw new StoreError('Previous outcome unknown. Check the store dashboard before retrying');
  }
  if (missing.length) throw new StoreError(`Missing: ${missing.join(', ')}`);
  const base = `${dir}/local-captcha-solver-${version}`;
  // Upload validation can be retried. From the final POST onward, an interrupted run requires a manual check.
  const reserve = () => history.record('pending', 'Submitting for review; verify in the store if interrupted');
  const result = await submit[store]({
    env, version, reserve, zip: readFileSync(`${base}-${store}.zip`),
    source: store === 'firefox' ? readFileSync(`${base}-public-source.zip`) : undefined,
  }) ?? 'Submission accepted';
  await history.record('success', result);
  return `${result} · check the store for review and rollout`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let result;
  try {
    result = await runStore(process.env);
  } catch (error) {
    result = error instanceof StoreError ? error.message : 'Unexpected response or file error; check the store dashboard';
    process.exitCode = 1;
  }
  const message = `**${process.env.STORE} ${process.env.TAG}** · ${result}`;
  console.log(message);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
}
