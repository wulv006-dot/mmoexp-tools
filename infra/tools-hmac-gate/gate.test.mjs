import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createGate } from './gate.mjs';
import { grantPath } from './policy.mjs';

const template = '/admin/market.Coupon/edit?id=42';
const members = '/admin/user.MemberCoupon/index';
const profile = '/admin/user.Member/index';
const catalog = '/admin/market.Coupon/index';
const statusPath = '/admin/market.CouponGrant/jobStatus';
const valid = { site_id: 266, coupon_id: 42, grant_batch_no: 'MC_order1234', emails: 'fixture@example.invalid' };
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = 'http://127.0.0.1:' + server.address().port;
  t.after(() => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  return address;
}

async function fixture(t, options = {}) {
  const secret = randomBytes(32);
  const otherSecret = randomBytes(32);
  const caller = {
    id: 'match-center', keySha256: sha256(secret), couponIds: [42],
    routes: ['GET /__health', 'GET /admin/market.Coupon/edit', 'GET ' + catalog, 'GET ' + members,
      'GET ' + statusPath, 'POST ' + grantPath, ...(options.profile ? ['GET ' + profile] : [])],
    quotas: options.quotas,
  };
  const auditDir = mkdtempSync(join(tmpdir(), 'tools-gate-'));
  t.after(() => rmSync(auditDir, { recursive: true, force: true }));
  const calls = [];
  const upstreamServer = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({ path: req.url, body: Buffer.concat(chunks).toString(), headers: req.headers });
    if (options.respond) return options.respond(req, res);
    res.end(JSON.stringify({ code: 1, data: {} }));
  });
  const upstream = await listen(t, upstreamServer);
  const gateOptions = {
    config: { callers: [caller, { ...caller, id: 'reader', keySha256: sha256(otherSecret), routes: ['GET ' + members] }] },
    auditDir, upstream, timeoutMs: options.timeoutMs ?? 2000, responseLimit: options.responseLimit,
    now: options.now,
  };
  const gate = await listen(t, createGate(gateOptions));
  const headers = { 'X-Tools-Caller': caller.id, 'X-Tools-Auth': 'Bearer ' + secret.toString('hex'),
    'X-Request-Id': randomUUID() };
  return { gate, auditDir, gateOptions, calls, upstreamServer, headers,
    otherHeaders: { 'X-Tools-Caller': 'reader', 'X-Tools-Auth': otherSecret.toString('hex') } };
}

function http(origin, path, headers = {}, body, method = body === undefined ? 'GET' : 'POST') {
  return new Promise((resolve, reject) => {
    const req = request(origin, { path, method, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(Buffer.concat(chunks)) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function post(f, data, headers = {}) {
  return http(f.gate, grantPath, { ...f.headers, 'Content-Type': 'application/json', ...headers }, JSON.stringify(data));
}

test('allows authorized read and grant, reconstructs headers and Admin exact filters', async t => {
  const f = await fixture(t, { profile: true });
  for (const path of [template, catalog + '?page=1&limit=20', statusPath + '?job_id=123',
    members + '?member_id=42&limit=20', profile + '?id=42&limit=1', '/__health']) {
    assert.equal((await http(f.gate, path, f.headers)).status, 200, path);
  }
  const result = await post(f, valid, { Cookie: 'fixture=private', Authorization: 'Basic fixture',
    'X-Admin-Hmac': 'fixture', 'X-Forwarded-For': '192.0.2.1', 'X-Request-Id': valid.grant_batch_no });
  assert.equal(result.data.code, 1);
  assert.deepEqual(JSON.parse(f.calls.at(-1).body), valid);
  assert.deepEqual(Object.keys(f.calls.at(-1).headers).sort(), ['connection', 'content-length', 'content-type', 'host']);
  const query = new URL(f.calls[3].path, f.gate).searchParams;
  assert.equal(query.get('search[0][field]'), 'member_id');
  assert.equal(query.get('search[0][operator]'), '=');
  assert.equal(query.get('search[0][val]'), '42');
});

test('rejects missing or invalid auth before forwarding', async t => {
  const f = await fixture(t);
  for (const headers of [{}, { ...f.headers, 'X-Tools-Auth': '0'.repeat(64) },
    { ...f.headers, 'X-Tools-Caller': 'unknown' }]) {
    assert.equal((await http(f.gate, template, headers)).status, 401);
  }
  assert.equal(f.calls.length, 0);
});

test('rejects unauthorized methods, paths, traversal and ambiguous queries', async t => {
  const f = await fixture(t);
  for (const path of [
    '/admin/unlisted', '/admin/../admin/market.Coupon/edit?id=42', '/admin/%2e/market.Coupon/edit?id=42',
    '/admin/%2fmarket.Coupon/edit?id=42', '/admin/%252fmarket.Coupon/edit?id=42', '//admin/market.Coupon/edit?id=42',
    '/admin\\market.Coupon/edit?id=42', 'http://example.invalid/admin/market.Coupon/edit?id=42',
    '/admin/market.Coupon/edit?id=42&%69d=43', '/admin/market.Coupon/edit?id=0',
    catalog + '?limit=201', catalog + '?search=%00', catalog + '?unknown=1', statusPath + '?job_id=a%2Fb',
    members + '?limit=20', members + '?member_id=42&grant_batch_no=MC_order1234&limit=20',
    members + '?member_id=42&limit=21', members + '?member_id=42&limit=20&page=2',
    members + '?limit=20&search[0][field]=member_id&search[0][operator]=IN&search[0][val]=42',
    profile + '?id=42&limit=1',
  ]) assert.equal((await http(f.gate, path, f.headers)).status, 403, path);
  assert.equal((await http(f.gate, template, f.headers, '', 'POST')).status, 403);
  assert.equal((await http(f.gate, grantPath, f.headers)).status, 403);
  assert.equal((await http(f.gate, template, f.otherHeaders)).status, 403);
  assert.equal(f.calls.length, 0);
});

test('rejects invalid grant fields, extra keys, bulk email, non-JSON and oversized bodies', async t => {
  const f = await fixture(t);
  for (const patch of [{ site_id: 267 }, { site_id: '266' }, { coupon_id: 43 }, { coupon_id: '42' },
    { grant_batch_no: 'MC_short' }, { grant_batch_no: 'MC_order1234\n' }, { extra: 1 },
    { emails: 'fixture@example.invalid,extra@example.invalid' }, { emails: 'a@example.invalid\nb@example.invalid' },
    { emails: ['fixture@example.invalid'] }, { emails: 'bad address@example.invalid' },
    { emails: 'fixture@example.invalid\n' }, { emails: 'fixture@example.invalid;extra@example.invalid' }]) {
    const result = await post(f, { ...valid, ...patch });
    assert.equal(result.status, 403, JSON.stringify(patch));
    assert.equal(result.headers['x-gate-submission'], 'not_submitted');
  }
  assert.equal((await post(f, valid, { 'Content-Type': 'text/plain' })).status, 415);
  for (const framing of [{ 'Content-Length': 16385 }, { 'Transfer-Encoding': 'chunked' }]) {
    const body = ' '.repeat(16385);
    assert.equal((await http(f.gate, grantPath, { ...f.headers, 'Content-Type': 'application/json', ...framing }, body)).status, 413);
  }
  assert.equal(f.calls.length, 0);
});

test('isolates token buckets by caller and route class', async t => {
  const f = await fixture(t, { quotas: { read: { burst: 1 }, import: { burst: 1 } } });
  assert.equal((await http(f.gate, template, f.headers)).status, 200);
  assert.equal((await http(f.gate, template, f.headers)).data.error, 'rate_limited');
  assert.equal((await http(f.gate, members + '?member_id=42&limit=20', f.otherHeaders)).status, 200);
  assert.equal((await post(f, valid)).status, 200);
  const blocked = await post(f, valid);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error, 'rate_limited');
  assert.equal(f.calls.length, 3);
});

test('enforces UTC daily ceiling across process restarts and resets next day', async t => {
  let clock = Date.UTC(2030, 0, 2, 23, 59);
  const f = await fixture(t, { quotas: { import: { perDay: 1 } }, now: () => clock });
  assert.equal((await post(f, valid)).status, 200);
  f.gate = await listen(t, createGate(f.gateOptions));
  const blocked = await post(f, valid);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.error, 'daily_limit');
  clock += 60000;
  assert.equal((await post(f, valid)).status, 200);
  assert.equal(f.calls.length, 2);
});

test('audits grant metadata without credential, email or raw untrusted path', async t => {
  const f = await fixture(t);
  await post(f, valid);
  await http(f.gate, '/admin/' + valid.emails, f.headers);
  const file = readdirSync(f.auditDir).find(name => name.endsWith('.jsonl'));
  const raw = readFileSync(join(f.auditDir, file), 'utf8');
  const [grant, denied] = raw.trim().split('\n').map(JSON.parse);
  assert.equal(grant.email_sha256, sha256(valid.emails).slice(0, 16));
  assert.equal(grant.request_id, f.headers['X-Request-Id']);
  assert.equal(grant.batch, valid.grant_batch_no);
  assert.equal(grant.admin_code, 1);
  assert.equal(denied.block_reason, 'forbidden_route');
  assert.ok(!raw.includes(valid.emails));
  assert.ok(!raw.includes(f.headers['X-Tools-Auth'].slice(7)));
});

test('classifies pre-connect refusal as not submitted and omits upstream internals', async t => {
  const f = await fixture(t);
  await new Promise(resolve => f.upstreamServer.close(resolve));
  const result = await post(f, valid);
  assert.equal(result.status, 502);
  assert.equal(result.headers['x-gate-submission'], 'not_submitted');
  assert.equal(result.data.error, 'upstream_unreachable');
  assert.equal(f.calls.length, 0);
});

test('classifies timeout and disconnect after connect as unknown', async t => {
  for (const [respond, error] of [[() => {}, 'upstream_timeout'],
    [req => req.socket.destroy(), 'upstream_disconnected']]) {
    const f = await fixture(t, { timeoutMs: 150, respond });
    const result = await post(f, valid);
    assert.equal(result.status, 502);
    assert.equal(result.headers['x-gate-submission'], 'unknown');
    assert.equal(result.data.error, error);
    assert.equal(f.calls.length, 1);
  }
});

test('refuses redirects and oversized upstream responses without forwarding response headers', async t => {
  for (const [respond, error] of [[(_req, res) => {
    res.writeHead(302, { Location: '/__health' });
    res.end();
  }, 'upstream_redirect'], [(_req, res) => res.end(' '.repeat(65)), 'upstream_response_too_large']]) {
    const f = await fixture(t, { responseLimit: 64, respond });
    const result = await post(f, valid);
    assert.equal(result.status, 502);
    assert.equal(result.headers['x-gate-submission'], 'unknown');
    assert.equal(result.headers.location, undefined);
    assert.equal(result.data.error, error);
    assert.equal(f.calls.length, 1);
  }
});
