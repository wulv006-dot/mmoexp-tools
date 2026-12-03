import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { mkdirSync, renameSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
    server.closeAllConnections?.();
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
    const exact = req.url.startsWith(members) || req.url.startsWith(profile);
    res.end(JSON.stringify({ code: 1, data: exact ? { list: [] } : {} }));
  });
  const upstream = await listen(t, upstreamServer);
  const gateOptions = {
    config: { callers: [caller, { ...caller, id: 'reader', keySha256: sha256(otherSecret), routes: ['GET ' + members] }] },
    auditDir, upstream, testMode: true, timeoutMs: options.timeoutMs ?? 2000, responseLimit: options.responseLimit,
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
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString();
        let data;
        try { data = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, raw, data });
      });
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
  assert.equal(result.headers['x-request-id'], valid.grant_batch_no);
  assert.equal(result.headers['x-gate-submission'], 'submitted');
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
  const nonJson = await post(f, valid, { 'Content-Type': 'text/plain' });
  assert.equal(nonJson.status, 415);
  assert.equal(nonJson.headers['x-gate-submission'], 'not_submitted');
  for (const framing of [{ 'Content-Length': 16385 }, { 'Transfer-Encoding': 'chunked' }]) {
    const body = ' '.repeat(16385);
    const oversized = await http(f.gate, grantPath, { ...f.headers, 'Content-Type': 'application/json', ...framing }, body);
    assert.equal(oversized.status, 413);
    assert.equal(oversized.headers['x-gate-submission'], 'not_submitted');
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
  assert.equal(blocked.headers['x-gate-submission'], 'not_submitted');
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
  assert.equal(blocked.headers['x-gate-submission'], 'not_submitted');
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
  const [intent, grant, denied] = raw.trim().split('\n').map(JSON.parse);
  assert.equal(intent.phase, 'intent');
  assert.equal(grant.phase, 'result');
  assert.equal(intent.attempt_id, grant.attempt_id);
  assert.equal(intent.admin_code, undefined);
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


test('passes complete upstream status and body through even without a business receipt', async t => {
  for (const [status, raw] of [[200, '{"code":1}'], [200, 'accepted?'], [204, ''],
    [302, 'redirect'], [409, '{"conflict":true}'], [500, 'upstream failed']]) {
    const f = await fixture(t, { respond(_req, res) {
      res.writeHead(status, { 'Content-Type': 'text/plain', 'X-Gate-Submission': 'fake', Location: '/__health' });
      res.end(raw);
    } });
    const result = await post(f, valid);
    assert.equal(result.status, status);
    assert.equal(result.raw, raw);
    assert.equal(result.headers['x-gate-submission'], 'submitted');
    assert.equal(result.headers['x-request-id'], f.headers['X-Request-Id']);
    assert.equal(result.headers.location, undefined);
  }
});

test('refuses truncated, malformed or oversized HTTP responses as unknown', async t => {
  for (const [respond, error] of [
    [(req) => req.socket.end('HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\na'), 'upstream_disconnected'],
    [(req) => req.socket.end('invalid HTTP response\r\n'), 'upstream_disconnected'],
    [(_req, res) => res.end(' '.repeat(65)), 'upstream_response_too_large'],
  ]) {
    const f = await fixture(t, { responseLimit: 64, respond });
    const result = await post(f, valid);
    assert.equal(result.status, 502);
    assert.equal(result.headers['x-gate-submission'], 'unknown');
    assert.equal(result.data.error, error);
  }
});

test('classifies a disconnect after the upstream receives a partial request body as unknown', async t => {
  const f = await fixture(t);
  let partial;
  const origin = await listen(t, createTcpServer(socket => {
    let head = '';
    socket.on('readable', () => {
      if (partial !== undefined) return;
      while (!head.endsWith('\r\n\r\n')) {
        const byte = socket.read(1);
        if (!byte) return;
        head += byte.toString();
      }
      const byte = socket.read(1);
      if (!byte) return;
      partial = byte.toString();
      socket.destroy();
    });
  }));
  f.gate = await listen(t, createGate({ ...f.gateOptions, upstream: origin }));
  const result = await post(f, valid);
  assert.equal(partial, '{');
  assert.equal(result.status, 502);
  assert.equal(result.headers['x-gate-submission'], 'unknown');
});

test('marks front-door rejections and requires a valid caller request ID', async t => {
  const f = await fixture(t);
  const json = { ...f.headers, 'Content-Type': 'application/json' };
  const noId = { ...json };
  delete noId['X-Request-Id'];
  for (const [path, headers, method, status, id] of [
    [grantPath, {}, 'POST', 401, undefined],
    [grantPath, json, 'GET', 403, f.headers['X-Request-Id']],
    [grantPath + '?extra=1', json, 'POST', 403, f.headers['X-Request-Id']],
    [grantPath, { ...f.otherHeaders, 'X-Request-Id': valid.grant_batch_no }, 'POST', 403, valid.grant_batch_no],
    [grantPath, noId, 'POST', 400, undefined],
    [grantPath, { ...json, 'X-Request-Id': 'invalid' }, 'POST', 400, undefined],
    [grantPath, { ...json, 'X-Request-Id': 'MC_other123' }, 'POST', 400, 'MC_other123'],
    [grantPath, { ...json, Expect: 'unsupported' }, 'POST', 417, f.headers['X-Request-Id']],
  ]) {
    const body = method === 'POST' ? JSON.stringify(valid) : undefined;
    const result = await http(f.gate, path, headers, body, method);
    assert.equal(result.status, status);
    assert.equal(result.headers['x-gate-submission'], 'not_submitted');
    assert.equal(result.headers['x-request-id'], id);
  }
  assert.equal(f.calls.length, 0);
});

test('rejects duplicate JSON keys including escaped aliases and accepts numeric 266.0', async t => {
  const f = await fixture(t);
  const raw = JSON.stringify(valid);
  const headers = { ...f.headers, 'Content-Type': 'application/json' };
  for (const key of ['site_id', 'site_\\u0069d']) {
    const result = await http(f.gate, grantPath, headers, raw.replace('{', '{"' + key + '":267,'));
    assert.equal(result.status, 400);
    assert.equal(result.headers['x-gate-submission'], 'not_submitted');
  }
  const ok = await http(f.gate, grantPath, headers, raw.replace(':266', ':266.0'));
  assert.equal(ok.headers['x-gate-submission'], 'submitted');
  assert.equal(f.calls.length, 1);
});

test('fails closed when intent cannot be persisted', async t => {
  const clock = Date.UTC(2030, 0, 2);
  const f = await fixture(t, { now: () => clock });
  mkdirSync(join(f.auditDir, 'audit-2030-01-02.jsonl'));
  const result = await post(f, valid);
  assert.equal(result.status, 503);
  assert.equal(result.data.error, 'audit_unavailable');
  assert.equal(result.headers['x-gate-submission'], 'not_submitted');
  assert.equal(f.calls.length, 0);
});

test('can identify an orphan intent when result append fails after upstream receives the request', async t => {
  const clock = Date.UTC(2030, 0, 2);
  const f = await fixture(t, { now: () => clock, respond(_req, res) {
    const file = join(f.auditDir, 'audit-2030-01-02.jsonl');
    renameSync(file, file + '.saved');
    mkdirSync(file);
    res.end('{"code":1}');
  } });
  const result = await post(f, valid);
  assert.equal(result.status, 200);
  assert.equal(result.headers['x-gate-submission'], 'submitted');
  const entries = readFileSync(join(f.auditDir, 'audit-2030-01-02.jsonl.saved'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].phase, 'intent');
  assert.ok(entries[0].attempt_id);
  assert.equal(entries[0].request_id, f.headers['X-Request-Id']);
  assert.equal(entries[0].batch, valid.grant_batch_no);
});

test('checks every MemberCoupon and Member row and enforces requested limit', async t => {
  let data;
  const f = await fixture(t, { profile: true, respond(_req, res) {
    res.end(JSON.stringify({ code: 1, data }));
  } });
  for (const [path, field, match, mismatch] of [
    [members + '?member_id=42&limit=1', 'member_id', 42, 43],
    [members + '?grant_batch_no=' + valid.grant_batch_no + '&limit=1', 'grant_batch_no', valid.grant_batch_no, 'MC_another123'],
    [profile + '?id=42&limit=1', 'id', '42', '042'],
  ]) {
    for (const list of [[], [{ [field]: match }]]) {
      data = { list, total: list.length };
      assert.equal((await http(f.gate, path, f.headers)).status, 200);
      data = { list };
      assert.equal((await http(f.gate, path, f.headers)).status, 200);
    }
    for (const invalid of [{ list: [{ [field]: mismatch }] }, { list: [{}, { [field]: match }] },
      { list: Array(2).fill({ [field]: match }) }, {}, { list: [], rows: [{ [field]: mismatch }] },
      { list: [{ [field]: match, id: 1 }], rows: [{ [field]: match, id: 2 }] },
      { rows: [], total: [0] }, { list: [], total: '0' }, { list: [], total: -1 },
      { list: [{ [field]: match }], total: 0 }, { list: [], total: 0.5 }]) {
      data = invalid;
      const result = await http(f.gate, path, f.headers);
      assert.equal(result.status, 502);
      assert.deepEqual(result.data, { ok: false, error: 'upstream_filter_mismatch' });
    }
  }
  const file = readdirSync(f.auditDir).find(name => name.endsWith('.jsonl'));
  const entries = readFileSync(join(f.auditDir, file), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(entries.filter(entry => entry.block_reason === 'upstream_filter_mismatch').length, 33);
});

test('startup permits an upstream override only with explicit test mode', async t => {
  const f = await fixture(t);
  assert.throws(() => createGate({ ...f.gateOptions, testMode: false }), /upstream_override_requires_test_mode/);
  const env = { ...process.env, GATE_UPSTREAM: f.gateOptions.upstream, GATE_TEST_MODE: '0',
    GATE_CALLERS_FILE: fileURLToPath(new URL('./callers.example.json', import.meta.url)) };
  const cli = spawnSync(process.execPath, ['gate.mjs'], { cwd: new URL('.', import.meta.url), env, encoding: 'utf8' });
  assert.notEqual(cli.status, 0);
  assert.match(cli.stderr, /upstream_override_requires_test_mode/);
});
