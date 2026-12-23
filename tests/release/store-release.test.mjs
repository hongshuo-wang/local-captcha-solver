import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { firefoxId, selectStores, verifyPackages, verifyProvenance } from '../../scripts/store-release.mjs';
import { runStore } from '../../scripts/submit-store.mjs';

mkdirSync('tmp', { recursive: true });
const dir = mkdtempSync(resolve('tmp/store-test-'));
after(() => {
  assert.equal(dirname(realpathSync(dir)), realpathSync('tmp'));
  assert.ok(dir.startsWith(resolve('tmp/store-test-')));
  rmSync(dir, { recursive: true });
});
const version = '2.1.0';
const commit = 'a'.repeat(40);
const base = `local-captcha-solver-${version}`;
const browsers = ['chrome', 'edge', 'firefox'];
const env = {
  DRY_RUN: 'false', TAG: `v${version}`, STORE_TARGETS: browsers.join(','), COMMIT: commit,
  GITHUB_REPOSITORY: 'example/repo', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_EVENT_NAME: 'workflow_dispatch', GH_TOKEN: 'test-github',
  EDGE_PRODUCT_ID: 'product', EDGE_CLIENT_ID: 'client', EDGE_API_KEY: 'test-edge',
  FIREFOX_JWT_ISSUER: 'issuer', FIREFOX_JWT_SECRET: 'test-amo',
  CHROME_PUBLISHER_ID: 'publisher', CHROME_SERVICE_ACCOUNT_JSON: JSON.stringify({
    type: 'service_account', client_email: 'tester@example.org',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }),
};

function fixtures(folder, extra = {}) {
  const sums = [...browsers, 'public-source'].map(target => {
    const file = `${base}-${target}.zip`;
    const name = target === 'public-source' ? 'package.json' : 'manifest.json';
    const gecko = target === 'firefox' ? { gecko: { id: firefoxId } } : undefined;
    writeFileSync(`${folder}/${name}`, JSON.stringify({
      version, manifest_version: 3, permissions: gecko ? [] : ['debugger', 'offscreen'], browser_specific_settings: gecko, ...extra,
    }));
    execFileSync('zip', ['-q', '-z', file, name], { cwd: folder, input: `${commit}\n` });
    const digest = createHash('sha256').update(readFileSync(`${folder}/${file}`)).digest('hex');
    return `${digest}  ${file}`;
  });
  writeFileSync(`${folder}/SHA256SUMS.txt`, sums.join('\n') + '\n');
}

before(() => fixtures(dir));

test('dry run selects all without setup; live runs require an exact allowlist and one target for recovery', () => {
  const all = { STORE: 'all', DRY_RUN: 'true' };
  assert.deepEqual(selectStores(all), browsers);
  assert.deepEqual(selectStores({ ...env, STORE: 'all', STORE_TARGETS: 'edge, chrome' }), ['edge', 'chrome']);
  assert.deepEqual(selectStores({ ...env, STORE: 'firefox' }), ['firefox']);
  for (const STORE_TARGETS of ['', 'edge,edge', 'firefox,other', 'chrome']) {
    assert.throws(() => selectStores({ ...env, STORE: 'edge', STORE_TARGETS }));
  }
  assert.throws(() => selectStores({ ...env, STORE: 'all', RETRY_UNCONFIRMED: 'true' }));
  assert.throws(() => selectStores({ STORE: 'all' }));
});

test('only the original v2.0.0 can bypass the tag-specific workflow attestation', () => {
  const original = {
    tag: 'v2.0.0', commit: '9694947ad81b40e1532908ab911754290e4fa3ba',
    digest: 'b196845cc981c60c7afe8c3e8d03cfa46de9da2659d7c183547fe2104693e21c',
  };
  verifyProvenance(original, assert.fail);
  assert.throws(() => verifyProvenance({ ...original, commit }, assert.fail), /Unexpected/);
  assert.throws(() => verifyProvenance({ ...original, digest: 'bad' }, assert.fail), /Unexpected/);
  const repo = env.GITHUB_REPOSITORY;
  assert.throws(() => verifyProvenance({ tag: env.TAG, commit, repo }, (...args) => {
    assert.deepEqual(args, ['gh', 'attestation', 'verify', 'store-packages/SHA256SUMS.txt', '--repo', repo,
      '--source-ref', `refs/tags/${env.TAG}`, '--source-digest', commit, '--signer-workflow', `${repo}/.github/workflows/release.yml`]);
    throw new Error('No attestation');
  }), /No attestation/);
});

test('rejects pre-granted permissions, mismatched source, wrong platform and modified ZIPs', () => {
  verifyPackages(dir, version, commit);
  assert.throws(() => verifyPackages(dir, version, 'b'.repeat(40)), /Source archive/);
  const bad = mkdtempSync(`${dir}/bad-`);
  fixtures(bad, { host_permissions: ['<all_urls>'] });
  assert.throws(() => verifyPackages(bad, version, commit), /permissions/);
  fixtures(bad, { browser_specific_settings: { gecko: { id: 'unknown' } } });
  assert.throws(() => verifyPackages(bad, version, commit), /browser/);
  fixtures(bad);
  writeFileSync(`${bad}/${base}-edge.zip`, 'changed');
  assert.throws(() => verifyPackages(bad, version, commit), /Checksum/);
});

// All HTTP traffic, including GitHub statuses, stays in this test process.
function mockApi(t, store, respond, previous, statusCode = 201) {
  const states = [];
  const calls = [];
  const context = `stores/${store}/${env.TAG}`;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { hostname, pathname, search } = new URL(url);
    if (hostname === 'api.github.com') {
      assert.equal(init.headers.Authorization, 'Bearer test-github');
      if (init.method === 'GET') return Response.json(previous ? [{ context, state: previous }] : []);
      const payload = JSON.parse(init.body);
      assert.equal(payload.context, context);
      states.push(payload.state);
      return Response.json({}, { status: statusCode });
    }
    assert.doesNotMatch(JSON.stringify(init.headers), /test-github/);
    calls.push(`${init.method} ${pathname}${search}`);
    return respond(calls.length, init, states);
  });
  return { states, calls, run: (settings = {}) => runStore({ ...env, STORE: store, ...settings }, dir) };
}

test('dry runs and disabled stores cannot make network requests, even with credentials', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  for (const STORE of browsers) {
    assert.match(await runStore({ ...env, STORE, DRY_RUN: 'true' }), /configuration present/);
    assert.match(await runStore({ TAG: env.TAG, STORE, DRY_RUN: 'true' }), /missing/);
    await assert.rejects(runStore({ ...env, STORE, STORE_TARGETS: '' }), /STORE_TARGETS/);
  }
  await assert.rejects(runStore({ ...env, TAG: 'v2.0.0-rc.1', STORE: 'chrome' }), /stable/);
  assert.match(await runStore({ TAG: env.TAG, STORE: 'chrome', DRY_RUN: 'true',
    CHROME_SERVICE_ACCOUNT_JSON: 'set', CHROME_PUBLISHER_ID: 'set' }), /configuration present/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('invalid service account data never reaches the store or error log', async t => {
  const api = mockApi(t, 'chrome', assert.fail);
  await assert.rejects(api.run({ CHROME_SERVICE_ACCOUNT_JSON: 'private' }), /^Error: Invalid CHROME_SERVICE_ACCOUNT_JSON$/);
  assert.deepEqual(api.calls, []);
  assert.deepEqual(api.states, []);
});

test('Chrome v2 uploads the selected package and requests normal review', async t => {
  const api = mockApi(t, 'chrome', (n, init, states) => {
    if (n === 1) return Response.json({ access_token: 'google' });
    assert.equal(init.headers.Authorization, 'Bearer google');
    if (n === 2) return Response.json({});
    if (n === 3) {
      assert.deepEqual(init.body, readFileSync(`${dir}/${base}-chrome.zip`));
      return Response.json({ uploadState: 'SUCCEEDED', crxVersion: version });
    }
    assert.deepEqual(states, ['pending']);
    assert.deepEqual(JSON.parse(init.body), { publishType: 'DEFAULT_PUBLISH', skipReview: false });
    return Response.json({ state: 'PENDING_REVIEW' });
  });
  await api.run();
  assert.deepEqual(api.calls.map(call => call.split(':').at(-1)), ['POST /token', 'fetchStatus', 'upload', 'publish']);
  assert.deepEqual(api.states, ['pending', 'success']);
});

test('Chrome leaves another pending submission alone', async t => {
  const api = mockApi(t, 'chrome', n => Response.json(n === 1 ? { access_token: 'google' } : {
    submittedItemRevisionStatus: { state: 'PENDING_REVIEW', distributionChannels: [{ crxVersion: '2.0.0' }] },
  }));
  await assert.rejects(api.run(), /Another Chrome version/);
  assert.equal(api.calls.length, 2);
  assert.deepEqual(api.states, []);
});

const accepted = id => new Response(null, { status: 202, headers: { Location: id } });
test('Edge waits for both operations and allows a manually checked single-store recovery', async t => {
  const api = mockApi(t, 'edge', (n, init) => {
    assert.equal(init.headers.Authorization, 'ApiKey test-edge');
    return n % 2 ? accepted(`op${n}`) : Response.json({ status: 'Succeeded' });
  }, 'pending');
  await assert.rejects(api.run(), /outcome unknown/);
  await assert.rejects(api.run({ RETRY_UNCONFIRMED: 'true', GITHUB_EVENT_NAME: 'release' }), /outcome unknown/);
  await assert.rejects(api.run({ RETRY_UNCONFIRMED: 'true', GITHUB_RUN_ATTEMPT: '2' }), /outcome unknown/);
  assert.equal(api.calls.length, 0);
  await api.run({ RETRY_UNCONFIRMED: 'true' });
  assert.match(api.calls[1], /draft\/package\/operations\/op1$/);
  assert.match(api.calls[3], /submissions\/operations\/op3$/);
  assert.deepEqual(api.states, ['pending', 'success']);
});

test('a failed reservation prevents the final submission', async t => {
  const api = mockApi(t, 'edge', n => n === 1 ? accepted('upload') : Response.json({ status: 'Succeeded' }), undefined, 403);
  await assert.rejects(api.run(), /Record submission: HTTP 403/);
  assert.equal(api.calls.length, 2);
  assert.deepEqual(api.states, ['pending']);
});

test('Edge asynchronous failure never marks the submission as successful', async t => {
  const api = mockApi(t, 'edge', n => n % 2 ? accepted(`op${n}`) : Response.json({ status: n === 2 ? 'Succeeded' : 'Failed' }));
  await assert.rejects(api.run(), /Edge submission: operation failed/);
  assert.deepEqual(api.states, ['pending']);
});

test('Edge interruption leaves pending and exposes no response or credential', async t => {
  const api = mockApi(t, 'edge', n => {
    if (n === 1) return accepted('upload');
    if (n === 2) return Response.json({ status: 'Succeeded' });
    throw new Error('test-edge');
  });
  await assert.rejects(api.run(), /^Error: Edge submission: connection failed or timed out$/);
  assert.deepEqual(api.states, ['pending']);
});

test('a successful submission stays terminal, including manual recovery', async t => {
  const api = mockApi(t, 'edge', () => assert.fail(), 'success');
  assert.match(await api.run({ RETRY_UNCONFIRMED: 'true' }), /Skipped/);
  assert.deepEqual(api.calls, []);
  assert.deepEqual(api.states, []);
});

for (const valid of [false, true]) {
  test(`Firefox sends listed ZIP and submits source only after successful validation (valid=${valid})`, async t => {
    const api = mockApi(t, 'firefox', async (n, init) => {
      assert.match(init.headers.Authorization, /^JWT /);
      if (n === 1) return Response.json({ id: 42, guid: firefoxId });
      if (n === 2) {
        assert.equal(init.body.get('channel'), 'listed');
        assert.deepEqual(Buffer.from(await init.body.get('upload').arrayBuffer()), readFileSync(`${dir}/${base}-firefox.zip`));
        return Response.json({ uuid: 'upload-id' });
      }
      if (n === 3) return Response.json({ processed: true, valid, version });
      assert.equal(init.body.get('upload'), 'upload-id');
      assert.deepEqual(Buffer.from(await init.body.get('source').arrayBuffer()), readFileSync(`${dir}/${base}-public-source.zip`));
      return Response.json({ version, file: { id: 1 } });
    });
    if (valid) await api.run();
    else await assert.rejects(api.run(), /validation failed/);
    assert.equal(api.calls.length, valid ? 4 : 3);
    assert.deepEqual(api.states, valid ? ['pending', 'success'] : []);
  });
}
