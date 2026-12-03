import { createServer, request } from 'node:http';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { authenticate, compileCallers, grantAudit, grantPath, matchesFilter, targetFor, validateGrant } from './policy.mjs';

const BODY_LIMIT = 16 * 1024;
const LOOPBACK = '127.0.0.1';
const PRODUCTION_UPSTREAM = 'http://127.0.0.1:8911';
const REQUEST_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const BATCH_REQUEST_ID = /^MC_[A-Za-z0-9_-]{8,48}$/;

class GateError extends Error {
  constructor(status, code, submission) {
    super(code);
    Object.assign(this, { status, submission });
  }
}

function auditStore(dir, now) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let day;
  let counts;
  const buckets = new Map();
  function rollover() {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (day === today) return day;
    const cutoff = new Date(Date.parse(today) - 89 * 86400000).toISOString().slice(0, 10);
    for (const name of readdirSync(dir)) {
      const match = /^(?:audit|quota)-(\d{4}-\d{2}-\d{2})\.(?:jsonl(?:\.1(?:\.gz)?)?|json)$/.exec(name);
      if (match && match[1] < cutoff) unlinkSync(join(dir, name));
    }
    let stored = {};
    try {
      stored = JSON.parse(readFileSync(join(dir, 'quota-' + today + '.json'), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!stored || Array.isArray(stored) || typeof stored !== 'object' ||
        Object.values(stored).some(count => !Number.isSafeInteger(count) || count < 0)) {
      throw new Error('invalid_quota_state');
    }
    counts = stored;
    day = today;
    return day;
  }
  rollover();
  return {
    reserve(caller, type) {
      const date = rollover();
      const key = caller.id + ':' + type;
      const { perMinute, burst, perDay } = caller.limits[type];
      const count = counts[key] ?? 0;
      if (count >= perDay) throw new GateError(429, 'daily_limit');
      const time = performance.now();
      const old = buckets.get(key) ?? { tokens: burst, time };
      const tokens = Math.min(burst, old.tokens + (time - old.time) * perMinute / 60000);
      if (tokens < 1) throw new GateError(429, 'rate_limited');
      // Persist before forwarding so restarts cannot reset the daily allowance.
      const next = { ...counts, [key]: count + 1 };
      const file = join(dir, 'quota-' + date + '.json');
      writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600, flush: true });
      renameSync(file + '.tmp', file);
      counts = next;
      buckets.set(key, { tokens: tokens - 1, time });
    },
    record(entry) {
      appendFileSync(join(dir, 'audit-' + rollover() + '.jsonl'), JSON.stringify(entry) + '\n',
        { mode: 0o600, flush: true });
      // On the production filesystem also persist a newly created audit file's directory entry.
      if (entry.phase === 'intent' && process.platform !== 'win32') {
        const directory = openSync(dir, 'r');
        try { fsyncSync(directory); } finally { closeSync(directory); }
      }
    },
  };
}

function parseUniqueJson(text) {
  const parsed = JSON.parse(text);
  const objects = [];
  // The input is already valid JSON. Consume whole string tokens before looking for braces.
  for (const [token, key] of text.matchAll(/("(?:[^"\\]|\\[\s\S])*")\s*:|"(?:[^"\\]|\\[\s\S])*"|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    if (token === '}') objects.pop();
    if (key === undefined) continue;
    const name = JSON.parse(key);
    if (objects.at(-1).has(name)) throw new Error('duplicate_json_key');
    objects.at(-1).add(name);
  }
  return parsed;
}

function readGrant(req) {
  if (Number(req.headers['content-length']) > BODY_LIMIT) throw new GateError(413, 'body_too_large');
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      req.headers['content-encoding']) throw new GateError(415, 'json_required');
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        chunks.length = 0;
        reject(new GateError(413, 'body_too_large'));
      } else {
        chunks.push(chunk);
      }
    });
    req.on('error', () => reject(new GateError(400, 'body_incomplete')));
    req.on('end', () => {
      if (size > BODY_LIMIT) return;
      try {
        resolve(parseUniqueJson(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))));
      } catch {
        reject(new GateError(400, 'invalid_json'));
      }
    });
  });
}

function forward(origin, target, body, timeoutMs, responseLimit) {
  return new Promise((resolve, reject) => {
    let connected = false;
    const fail = code => {
      const submission = target.type === 'import' ? (connected ? 'unknown' : 'not_submitted') : undefined;
      reject(new GateError(502, code, submission));
      outgoing.destroy();
    };
    const outgoing = request(origin, {
      agent: false,
      path: target.path + target.search,
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {},
    }, upstream => {
      connected = true;
      const grant = target.type === 'import';
      if (!grant) {
        if (upstream.statusCode >= 300 && upstream.statusCode < 400) return fail('upstream_redirect');
        if (upstream.statusCode >= 500) return fail('upstream_http_error');
        if (upstream.headers['content-encoding']) return fail('upstream_encoding');
      }
      const chunks = [];
      let size = 0;
      upstream.on('error', () => fail('upstream_disconnected'));
      upstream.on('data', chunk => {
        size += chunk.length;
        if (size > responseLimit) return fail('upstream_response_too_large');
        chunks.push(chunk);
      });
      upstream.on('end', () => {
        if (!upstream.complete) return fail('upstream_disconnected');
        if (target.path === '/__health') return resolve({ status: upstream.statusCode });
        const payload = Buffer.concat(chunks);
        const result = { status: upstream.statusCode, payload, contentType: upstream.headers['content-type'],
          contentEncoding: upstream.headers['content-encoding'] };
        let decoded;
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
          decoded = target.filter ? parseUniqueJson(text) : JSON.parse(text);
        } catch {
          if (!grant) return fail('upstream_invalid_json');
        }
        if (!grant && (!decoded || typeof decoded !== 'object' || Array.isArray(decoded))) {
          return fail('upstream_invalid_json');
        }
        if (target.filter && !matchesFilter(decoded, target.filter)) return fail('upstream_filter_mismatch');
        if (Number.isSafeInteger(decoded?.code)) result.adminCode = decoded.code;
        resolve(result);
      });
    });
    const timer = setTimeout(() => fail('upstream_timeout'), timeoutMs);
    outgoing.on('socket', socket => {
      socket.once('connect', () => { connected = true; });
    });
    outgoing.on('error', () => fail(connected ? 'upstream_disconnected' : 'upstream_unreachable'));
    outgoing.on('upgrade', (_response, socket) => {
      connected = true;
      socket.destroy();
      fail('upstream_upgrade');
    });
    outgoing.on('close', () => clearTimeout(timer));
    outgoing.end(body);
  });
}

export function createGate({ config, auditDir, upstream = PRODUCTION_UPSTREAM, testMode = false,
  timeoutMs = 95000, responseLimit = 1024 * 1024, now = Date.now }) {
  if (upstream !== PRODUCTION_UPSTREAM && !testMode) throw new Error('upstream_override_requires_test_mode');
  const origin = new URL(upstream);
  if (origin.protocol !== 'http:' || origin.hostname !== LOOPBACK || origin.href !== origin.origin + '/') {
    throw new Error('invalid_upstream_origin');
  }
  const callers = compileCallers(config);
  const audit = auditStore(auditDir, now);

  async function handle(req, res, unsupportedExpectation = false) {
    const start = now();
    const entry = { ts: new Date(start).toISOString() };
    let payload;
    const isGrant = req.url.split('?')[0] === grantPath;
    let submission = req.method === 'POST' || isGrant ? 'not_submitted' : undefined;
    let dispatched = false;
    let contentType;
    let contentEncoding;
    const requestId = req.headers['x-request-id'];
    if (REQUEST_ID.test(requestId ?? '') || (isGrant && BATCH_REQUEST_ID.test(requestId ?? ''))) {
      entry.request_id = requestId;
    }
    try {
      if (unsupportedExpectation) throw new GateError(417, 'unsupported_expectation');
      const caller = authenticate(callers, req.headers);
      if (!caller) throw new GateError(401, 'unauthorized');
      entry.caller = caller.id;
      const target = targetFor(req.method, req.url, caller);
      if (!target) throw new GateError(403, 'forbidden_route');
      entry.method = req.method;
      entry.path = target.path;
      let body;
      if (target.type === 'import') {
        if (!entry.request_id) throw new GateError(400, 'request_id_required');
        const grant = await readGrant(req);
        if (!validateGrant(grant, caller)) throw new GateError(403, 'forbidden_grant');
        if (!REQUEST_ID.test(requestId) && requestId !== grant.grant_batch_no) {
          throw new GateError(400, 'request_id_batch_mismatch');
        }
        Object.assign(entry, grantAudit(grant));
        body = Buffer.from(JSON.stringify(grant));
      } else if (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) {
        throw new GateError(403, 'unexpected_body');
      }
      audit.reserve(caller, target.type);
      if (target.type === 'import') {
        const attempt = { ...entry, attempt_id: randomUUID() };
        try {
          audit.record({ ...attempt, phase: 'intent' });
        } catch {
          console.error('gate_intent_audit_failed');
          throw new GateError(503, 'audit_unavailable');
        }
        Object.assign(entry, { attempt_id: attempt.attempt_id, phase: 'result' });
        dispatched = true;
      }
      const result = await forward(origin, target, body,
        target.path === '/__health' ? Math.min(timeoutMs, 3000) : timeoutMs, responseLimit);
      entry.status = result.status;
      if (target.path === '/__health') {
        const healthy = result.status === 200;
        entry.status = healthy ? 200 : 502;
        payload = { ok: healthy, upstream: healthy ? 'ok' : 'unhealthy' };
      } else {
        payload = result.payload;
        entry.admin_code = result.adminCode;
        if (dispatched) {
          submission = 'submitted';
          contentType = result.contentType ?? 'application/octet-stream';
          contentEncoding = result.contentEncoding;
        }
      }
    } catch (error) {
      entry.status = error instanceof GateError ? error.status : (dispatched ? 502 : 503);
      entry.block_reason = error instanceof GateError ? error.message : 'gate_unavailable';
      payload = { ok: false, error: entry.block_reason };
      submission = error.submission ?? (dispatched ? 'unknown' : submission);
      if (!(error instanceof GateError)) console.error('gate_request_failed');
    }
    entry.latency_ms = now() - start;
    entry.submission = submission;
    try {
      audit.record(entry);
    } catch {
      console.error('gate_audit_failed');
      // Preserve the transport classification and response once dispatch was attempted.
      if (!dispatched && !submission && entry.status !== 502) {
        payload = { ok: false, error: 'audit_unavailable' };
        entry.status = 503;
      }
    }
    req.resume();
    const headers = { 'Content-Type': contentType ?? 'application/json', 'Cache-Control': 'no-store' };
    if (contentEncoding) headers['Content-Encoding'] = contentEncoding;
    if (entry.request_id) headers['X-Request-Id'] = entry.request_id;
    if (!req.complete) headers.Connection = 'close';
    if (submission) headers['X-Gate-Submission'] = submission;
    res.writeHead(entry.status, headers);
    res.end(Buffer.isBuffer(payload) ? payload : JSON.stringify(payload));
  }
  const active = new WeakMap();
  function serve(req, res, unsupportedExpectation = false) {
    const socket = req.socket;
    if (!active.has(socket)) active.set(socket, new Set());
    const pending = active.get(socket);
    pending.add(res);
    res.once('finish', () => pending.delete(res));
    void handle(req, res, unsupportedExpectation);
  }
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 15000, headersTimeout: 10000 }, serve);
  server.on('checkExpectation', (req, res) => serve(req, res, true));
  server.on('clientError', (error, socket) => {
    if (!socket.writable || error.code === 'ECONNRESET' || active.get(socket)?.size) {
      socket.destroy();
      return;
    }
    // Parser-level errors can occur before an HTTP request object exists.
    const status = error.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? '408 Request Timeout' :
      error.code === 'HPE_HEADER_OVERFLOW' ? '431 Request Header Fields Too Large' : '400 Bad Request';
    socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\nContent-Length: 0\r\n' +
      'X-Gate-Submission: not_submitted\r\n\r\n');
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.GATE_LISTEN_HOST ?? LOOPBACK;
  const port = Number(process.env.GATE_LISTEN_PORT ?? 18912);
  if (host !== LOOPBACK || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid_listener');
  const gate = createGate({
    config: JSON.parse(readFileSync(process.env.GATE_CALLERS_FILE ?? '/etc/tools-hmac-gate/callers.json', 'utf8')),
    auditDir: process.env.GATE_AUDIT_DIR ?? '/var/log/tools-hmac-gate',
    upstream: process.env.GATE_UPSTREAM,
    testMode: process.env.GATE_TEST_MODE === '1',
  });
  gate.listen(port, host);
}
