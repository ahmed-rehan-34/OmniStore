const { readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { parseEnv } = require('node:util');
const { randomBytes, randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { createClient } = require('@supabase/supabase-js');
const { GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { unzipSync } = require('fflate');
Object.assign(process.env, parseEnv(readFileSync('.env', 'utf8')));
const { getProviderConfig, createS3Client, deleteObject } = require('../api/lifecycle/_lib/storage.ts');
const base = 'https://omni-store-olive.vercel.app';
const evidence = { at: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), passed: false, checks: [] };
mkdirSync('evaluation/evidence', { recursive: true });
const print = console.log.bind(console);
console.log = (...parts) => { const message = parts.join(' '); evidence.checks.push({ at: new Date().toISOString(), message }); print(message); };
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const users = [];
const clients = new Map();
let browser;
function client(provider) {
  assert(['b2', 'r2'].includes(provider));
  if (!clients.has(provider)) clients.set(provider, createS3Client(getProviderConfig(provider)));
  return clients.get(provider);
}
async function ownedRows() {
  if (!users.length) return [];
  const result = await admin.from('files').select('*').in('owner_id', users.map(u => u.id));
  if (result.error) throw Error('Cannot inspect disposable files: ' + result.error.code);
  return result.data;
}
async function signIn(page, user) {
  await page.goto(base);
  await page.getByLabel('Email address').fill(user.email);
  await page.getByLabel('Account password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
async function run() {
  for (let i = 0; i < 2; i++) {
    const email = `omnistore-deploy-${randomUUID()}@example.com`;
    const password = randomBytes(30).toString('base64url');
    const result = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (result.error || !result.data.user) throw Error('Disposable account creation failed');
    users.push({ id: result.data.user.id, email, password });
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ acceptDownloads: true });
  page.setDefaultTimeout(45000);
  const errors = [];
  let authorization = '';
  page.on('pageerror', err => errors.push(err.name));
  page.on('request', req => {
    if (req.url().startsWith(base + '/api/vault/')) authorization = req.headers().authorization || authorization;
  });
  await signIn(page, users[0]);
  const passphrase = randomBytes(24).toString('base64url');
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Confirm passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Personal vault', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  console.log('PASS production sign-in, vault creation, file list');
  const files = [{ name: 'production notes.txt', bytes: Buffer.from('OmniStore production verification\nOriginal file contents\n'), provider: 'b2', reads: 0 }];
  if (!process.argv.includes('--b2-only')) files.push({ name: 'production binary.bin', bytes: randomBytes(131073), provider: 'r2', reads: 1000000 });
  for (const file of files) {
    await page.getByRole('button', { name: 'Upload file', exact: true }).click();
    await page.getByLabel('Choose a file', { exact: true }).setInputFiles({ name: file.name, mimeType: 'application/octet-stream', buffer: file.bytes });
    await page.getByLabel('Expected downloads (total)', { exact: true }).fill(String(file.reads));
    await page.getByRole('button', { name: 'Encrypt & upload', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 60000 });
    await expect(page.getByRole('button', { name: `Details for ${file.name}`, exact: true })).toBeVisible();
    console.log('PASS browser encrypted upload and confirmation: ' + file.provider);
  }
  const rows = await ownedRows();
  assert.equal(rows.length, files.length);
  for (const file of files) {
    const row = rows.find(r => r.provider === file.provider);
    assert(row, 'Placement must choose ' + file.provider);
    assert.equal(row.status, 'available');
    assert.equal(Number(row.size_bytes), file.bytes.length + 16);
    assert(!row.encrypted_name.includes(file.name));
    const stored = await client(row.provider).send(new GetObjectCommand({ Bucket: getProviderConfig(row.provider).bucket, Key: row.object_key }));
    const ciphertext = Buffer.from(await stored.Body.transformToByteArray());
    assert.equal(ciphertext.length, file.bytes.length + 16);
    assert(!ciphertext.equals(file.bytes));
    console.log('PASS cloud ciphertext and placement: ' + row.provider);
  }
  await page.reload();
  await signIn(page, users[0]);
  await page.getByLabel('Vault passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Personal vault', exact: true })).toBeVisible();
  for (const file of files) {
    await page.getByRole('button', { name: `Details for ${file.name}`, exact: true }).click();
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    const download = await event;
    assert.equal(download.suggestedFilename(), file.name);
    assert.deepEqual(await readFile(await download.path()), file.bytes);
    await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    console.log('PASS browser download matches original bytes: ' + file.provider);
  }
  await page.getByRole('button', { name: 'Storage providers', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Estimated storage cost' })).toContainText('Across ' + files.length + ' file');
  await page.screenshot({ path: 'evaluation/evidence/cost-comparison-live.png', fullPage: true });
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.screenshot({ path: 'evaluation/evidence/vault-live.png', fullPage: true });
  await page.getByRole('button', { name: 'Export files', exact: true }).click();
  await page.getByRole('checkbox', { name: 'I understand that the exported ZIP contains unencrypted files.' }).check();
  await page.screenshot({ path: 'evaluation/evidence/export-live.png', fullPage: true });
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download ZIP', exact: true }).click();
  const archive = await event;
  const zip = unzipSync(new Uint8Array(await readFile(await archive.path())));
  assert.deepEqual(Object.keys(zip).sort(), files.map(f => f.name).sort());
  for (const file of files) assert.deepEqual(Buffer.from(zip[file.name]), file.bytes);
  console.log('PASS cost dashboard, reload/unlock and ZIP original bytes');
  const other = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const signed = await other.auth.signInWithPassword({ email: users[1].email, password: users[1].password });
  if (!signed.data.session) throw Error('Isolation test sign-in failed');
  for (const [method, path] of [['GET', '/api/vault/files/download?id='], ['DELETE', '/api/vault/files?id=']]) {
    const response = await fetch(base + path + rows[0].id, { method, headers: { Authorization: 'Bearer ' + signed.data.session.access_token } });
    assert.equal(response.status, 404);
  }
  await other.auth.signOut({ scope: 'local' });
  console.log('PASS cross-account download and delete isolation');
  for (const file of files) {
    await page.getByRole('button', { name: `Details for ${file.name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Delete file', exact: true }).click();
    await page.getByRole('button', { name: 'Delete permanently', exact: true }).click();
    await expect(page.getByRole('button', { name: `Details for ${file.name}`, exact: true })).toHaveCount(0);
    const row = rows.find(r => r.provider === file.provider);
    let missing = false;
    try { await client(row.provider).send(new HeadObjectCommand({ Bucket: getProviderConfig(row.provider).bucket, Key: row.object_key })); }
    catch (err) { missing = err.$metadata?.httpStatusCode === 404; }
    assert(missing, 'Deleted object must be gone');
    const metadata = await admin.from('file_keys').select('file_id').eq('file_id', row.id);
    assert(!metadata.error); assert.deepEqual(metadata.data, []);
    console.log('PASS browser deletion removes cloud object and key metadata: ' + file.provider);
  }
  assert.deepEqual(await ownedRows(), []);
  assert.deepEqual(errors, []);
  const status = await fetch(base + '/api/lifecycle/status', { headers: { 'x-service-key': process.env.LIFECYCLE_SERVICE_KEY } });
  assert.equal(status.status, 200);
  console.log('PASS protected lifecycle monitoring; no browser exceptions');
}
async function cleanup() {
  if (browser) await browser.close();
  const rows = await ownedRows();
  for (const row of rows) {
    assert(users.some(u => u.id === row.owner_id && row.object_key.startsWith(u.id + '/')), 'Cleanup is restricted to this run');
    assert(['b2', 'r2'].includes(row.provider));
    await deleteObject(row.provider, row.object_key);
  }
  for (const user of users) {
    const result = await admin.auth.admin.deleteUser(user.id);
    if (result.error) throw Error('Disposable account cleanup failed');
  }
  for (const c of clients.values()) c.destroy();
  console.log('CLEANED disposable accounts and files');
}
run().then(() => { evidence.passed = true; }).catch(err => {
  // Only report the message, never a storage URL, token, headers or request object.
  const message = String(err.message || err.name).replace(/https?:\/\/[^\s"']+/g, '[URL]');
  console.error('FAILED ' + message.slice(0, 1600)); process.exitCode = 1;
}).finally(async () => {
  try { await cleanup(); } catch (err) { evidence.passed = false; console.error('Cleanup failed: ' + err.name); process.exitCode = 1; }
  writeFileSync('evaluation/evidence/production-workflow.json', JSON.stringify(evidence, null, 2) + '\n');
});
