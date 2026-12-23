import { createHmac, createPrivateKey, randomUUID, sign } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { firefoxId } from './store-release.mjs';

const chromeId = 'jdpjgicecfidnfbpfdnihpjhpjcahada';
const zipHeaders = { 'Content-Type': 'application/zip' };

export const required = {
  chrome: ['CHROME_PUBLISHER_ID', 'CHROME_SERVICE_ACCOUNT_JSON'],
  edge: ['EDGE_PRODUCT_ID', 'EDGE_CLIENT_ID', 'EDGE_API_KEY'],
  firefox: ['FIREFOX_JWT_ISSUER', 'FIREFOX_JWT_SECRET'],
};

// Only report our own diagnostics: response bodies and parser errors can contain credentials.
export class StoreError extends Error {}

export async function request(step, url, headers, body) {
  try {
    const response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST', headers, body,
      redirect: 'error', signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) throw new StoreError(`${step}: HTTP ${response.status}`);
    return response;
  } catch (error) {
    if (error instanceof StoreError) throw error;
    throw new StoreError(`${step}: connection failed or timed out`);
  }
}

async function poll(check) {
  for (let i = 0; i < 60; i++) {
    if (i) await sleep(5000);
    const result = await check();
    if (result) return result;
  }
  throw new StoreError('Timed out waiting for the store operation');
}

function jwt(alg, key, claims, seconds) {
  const iat = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const data = `${encode({ alg, typ: 'JWT' })}.${encode({ ...claims, iat, exp: iat + seconds })}`;
  const signature = alg === 'RS256' ? sign('RSA-SHA256', Buffer.from(data), key)
    : createHmac('sha256', key).update(data).digest();
  return `${data}.${signature.toString('base64url')}`;
}

function chromeAccount(json) {
  try {
    const { type, client_email, private_key } = JSON.parse(json);
    const key = createPrivateKey(private_key);
    if (type === 'service_account' && key.asymmetricKeyType === 'rsa' && client_email?.includes('@')) {
      return { email: client_email, key };
    }
  } catch { /* Never include the JSON in logs. */ }
  throw new StoreError('Invalid CHROME_SERVICE_ACCOUNT_JSON');
}

async function chrome({ env, version, zip, reserve }) {
  const { email, key } = chromeAccount(env.CHROME_SERVICE_ACCOUNT_JSON);
  const aud = 'https://oauth2.googleapis.com/token';
  const assertion = jwt('RS256', key, { iss: email, aud, scope: 'https://www.googleapis.com/auth/chromewebstore' }, 600);
  const token = await request('Google sign-in', aud, {}, new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion,
  }));
  const { access_token } = await token.json();
  if (!access_token) throw new StoreError('Google sign-in returned no token');
  const headers = { Authorization: `Bearer ${access_token}`, 'x-goog-api-version': '2' };
  const base = 'https://chromewebstore.googleapis.com';
  const item = `/v2/publishers/${encodeURIComponent(env.CHROME_PUBLISHER_ID)}/items/${chromeId}`;
  const status = async () => (await request('Chrome status', `${base}${item}:fetchStatus`, headers)).json();
  const current = await status();
  if (current.takenDown) throw new StoreError('Check the Chrome listing in the developer dashboard');
  const matches = revision => revision?.distributionChannels?.some(channel => channel.crxVersion === version);
  if (matches(current.publishedItemRevisionStatus)) return 'Already published';
  const submitted = current.submittedItemRevisionStatus;
  if (['PENDING_REVIEW', 'STAGED'].includes(submitted?.state)) {
    if (matches(submitted)) return 'Already submitted';
    throw new StoreError('Another Chrome version is pending or staged');
  }
  if (current.lastAsyncUploadState === 'IN_PROGRESS') throw new StoreError('Chrome upload already in progress');
  const upload = await request('Chrome upload', `${base}/upload${item}:upload`, { ...headers, ...zipHeaders }, zip);
  const result = await upload.json();
  const state = result.uploadState === 'IN_PROGRESS' ? await poll(async () => {
    const { lastAsyncUploadState } = await status();
    if (lastAsyncUploadState !== 'IN_PROGRESS') return lastAsyncUploadState;
  }) : result.uploadState;
  if (state !== 'SUCCEEDED' || (result.crxVersion && result.crxVersion !== version)) {
    throw new StoreError('Chrome upload failed or returned an unexpected version');
  }
  await reserve();
  const published = await request('Chrome submission', `${base}${item}:publish`,
    { ...headers, 'Content-Type': 'application/json' }, JSON.stringify({ publishType: 'DEFAULT_PUBLISH', skipReview: false }));
  if (!['PENDING_REVIEW', 'PUBLISHED', 'STAGED'].includes((await published.json()).state)) {
    throw new StoreError('Chrome did not confirm the submission');
  }
}

async function edge({ env, version, zip, reserve }) {
  const base = `https://api.addons.microsoftedge.microsoft.com/v1/products/${encodeURIComponent(env.EDGE_PRODUCT_ID)}/submissions`;
  const headers = { Authorization: `ApiKey ${env.EDGE_API_KEY}`, 'X-ClientID': env.EDGE_CLIENT_ID };
  async function operation(step, url, body, contentType) {
    const response = await request(step, url, { ...headers, ...contentType }, body);
    const id = response.headers.get('Location')?.split('/').at(-1);
    if (response.status !== 202 || !id) throw new StoreError(`${step}: expected an accepted operation`);
    await poll(async () => {
      const check = await request(step, `${url}/operations/${encodeURIComponent(id)}`, headers);
      const { status } = await check.json();
      if (status === 'InProgress') return false;
      if (status !== 'Succeeded') throw new StoreError(`${step}: operation failed or unknown`);
      return true;
    });
  }
  await operation('Edge upload', `${base}/draft/package`, zip, zipHeaders);
  await reserve();
  await operation('Edge submission', base, `Extension update ${version}`, { 'Content-Type': 'text/plain' });
}

async function firefox({ env, version, zip, source, reserve }) {
  const base = 'https://addons.mozilla.org/api/v5/addons';
  const addon = `/addon/${encodeURIComponent(firefoxId)}/`;
  async function api(step, path, body) {
    const token = jwt('HS256', env.FIREFOX_JWT_SECRET, { iss: env.FIREFOX_JWT_ISSUER, jti: randomUUID() }, 30);
    return (await request(step, base + path, { Authorization: `JWT ${token}` }, body)).json();
  }
  const details = await api('AMO listing', addon);
  if (details.guid !== firefoxId || !Number.isInteger(details.id)) throw new StoreError('Check the AMO listing ID');
  if (details.current_version?.version === version) return 'Already published';
  const upload = new FormData();
  upload.set('channel', 'listed');
  upload.set('upload', new Blob([zip], { type: 'application/zip' }), 'firefox.zip');
  const { uuid } = await api('AMO upload', '/upload/', upload);
  if (!uuid) throw new StoreError('AMO did not return an upload ID');
  const validation = await poll(async () => {
    const result = await api('AMO validation', `/upload/${encodeURIComponent(uuid)}/?full_check=true&addon=${details.id}`);
    if (result.processed) return result;
  });
  if (validation.valid !== true || validation.version !== version) throw new StoreError('AMO validation failed');
  const update = new FormData();
  update.set('upload', uuid);
  update.set('source', new Blob([source], { type: 'application/zip' }), 'public-source.zip');
  update.set('approval_notes', 'Build from the attached source on Linux with Node.js 22: npm ci && npm run zip:firefox. Output: .output/');
  await reserve();
  const created = await api('AMO submission', `${addon}versions/`, update);
  if (created.version !== version || !created.file?.id) throw new StoreError('AMO did not confirm the version');
}

export const submit = { chrome, edge, firefox };
