import { createHash, timingSafeEqual } from 'node:crypto';

const positive = value => Number.isSafeInteger(value) && value > 0;
const id = value => /^[1-9]\d{0,15}$/.test(value) && positive(Number(value));
const batch = value => typeof value === 'string' && /^MC_[A-Za-z0-9_-]{8,48}$/.test(value);
const sha256 = value => createHash('sha256').update(value).digest();
const dummyDigest = Buffer.alloc(32);
export const grantPath = '/admin/market.CouponGrant/import';

function only(query, keys) {
  return [...query.keys()].every(key => keys.includes(key));
}

function exactFilter(query, fields, maxLimit) {
  const fieldKey = 'search[0][field]';
  const operatorKey = 'search[0][operator]';
  const valueKey = 'search[0][val]';
  const direct = fields.filter(field => query.has(field));
  if (direct.length === 1 && ![fieldKey, operatorKey, valueKey].some(key => query.has(key))) {
    const field = direct[0];
    query.set(fieldKey, field);
    query.set(operatorKey, '=');
    query.set(valueKey, query.get(field));
    query.delete(field);
  }
  const field = query.get(fieldKey);
  return only(query, ['page', 'limit', fieldKey, operatorKey, valueKey]) &&
    fields.includes(field) && query.get(operatorKey) === '=' &&
    (field === 'grant_batch_no' ? batch(query.get(valueKey)) : id(query.get(valueKey))) &&
    (!query.has('page') || query.get('page') === '1') &&
    id(query.get('limit')) && Number(query.get('limit')) <= maxLimit;
}

const rules = new Map([
  ['GET /__health', query => query.size === 0],
  ['GET /admin/market.Coupon/edit', query => query.size === 1 && id(query.get('id'))],
  ['GET /admin/market.Coupon/index', query =>
    only(query, ['page', 'limit', 'search', 'quickSearch']) &&
    (!query.has('page') || id(query.get('page'))) &&
    (!query.has('limit') || (id(query.get('limit')) && Number(query.get('limit')) <= 200)) &&
    ['search', 'quickSearch'].every(key => !query.has(key) || query.get(key).length <= 100)],
  ['GET /admin/market.CouponGrant/jobStatus', query =>
    query.size === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(query.get('job_id') ?? '')],
  ['GET /admin/user.MemberCoupon/index', query => exactFilter(query, ['member_id', 'grant_batch_no'], 20)],
  ['GET /admin/user.Member/index', query => exactFilter(query, ['id'], 1)],
  ['POST ' + grantPath, query => query.size === 0],
]);

export function compileCallers(config) {
  if (!Array.isArray(config?.callers) || config.callers.length === 0) throw new Error('callers_required');
  const callers = new Map();
  for (const caller of config.callers) {
    const { id, keySha256, routes, couponIds = [], quotas = {} } = caller;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || callers.has(id) ||
        typeof keySha256 !== 'string' || !/^[0-9a-f]{64}$/.test(keySha256) || /^0+$/.test(keySha256) ||
        !Array.isArray(routes) || !routes.length || routes.some(route => !rules.has(route)) ||
        !Array.isArray(couponIds) || !couponIds.every(positive)) throw new Error('invalid_caller_config');
    const limits = {
      read: { perMinute: 60, burst: 60, perDay: 5000, ...quotas.read },
      import: { perMinute: 10, burst: 20, perDay: 200, ...quotas.import },
    };
    if (Object.values(limits).some(limit => !['perMinute', 'burst', 'perDay'].every(k => positive(limit[k])))) {
      throw new Error('invalid_quota_config');
    }
    callers.set(id, { id, digest: Buffer.from(keySha256, 'hex'), routes: new Set(routes),
      couponIds: new Set(couponIds), limits });
  }
  return callers;
}

export function authenticate(callers, headers) {
  const caller = callers.get(headers['x-tools-caller']);
  const token = /^(?:Bearer )?([0-9a-f]{64})$/i.exec(headers['x-tools-auth'] ?? '');
  const digest = token ? sha256(Buffer.from(token[1], 'hex')) : dummyDigest;
  const matches = timingSafeEqual(digest, caller?.digest ?? dummyDigest);
  return matches && token ? caller : undefined;
}

export function targetFor(method, raw, caller) {
  const [path, rawQuery = ''] = raw.split(/\?(.*)/s);
  // Match the raw path before URL parsing can collapse traversal or separators.
  if (!/^\/[A-Za-z0-9_./]+$/.test(path) || /\.{2}|\/{2}/.test(path) ||
      /[\\#\x00-\x20\x7f]|%(?![0-9a-f]{2})/i.test(raw)) return null;
  const query = new URLSearchParams(rawQuery);
  if (new Set(query.keys()).size !== query.size || [...query.values()].some(
    value => /[\x00-\x1f\x7f\\\ufffd]/u.test(value))) return null;
  const route = method + ' ' + path;
  if (!caller.routes.has(route) || !rules.get(route)?.(query)) return null;
  const field = query.get('search[0][field]');
  const filter = field && { field, value: query.get('search[0][val]'), limit: Number(query.get('limit')) };
  return { path, search: query.size ? '?' + query.toString() : '', type: path === grantPath ? 'import' : 'read', filter };
}

export function matchesFilter(result, { field, value, limit }) {
  // Accept one list carrier. If the upstream sends both aliases they must be the
  // same records, so the forwarded response never carries more than `limit` rows.
  const data = result.data;
  const lists = ['list', 'rows'].filter(key => Object.hasOwn(data ?? {}, key));
  if (lists.length === 0 || !lists.every(key => Array.isArray(data[key]))) return false;
  if (lists.length === 2 && JSON.stringify(data.list) !== JSON.stringify(data.rows)) return false;
  const rows = data[lists[0]];
  // A count, when present, must be a plain non-negative integer covering the rows.
  if (Object.hasOwn(data, 'total') &&
      !(Number.isSafeInteger(data.total) && data.total >= rows.length)) return false;
  return rows.length <= limit && rows.every(row => {
    const actual = row?.[field];
    return actual === value || (field !== 'grant_batch_no' && positive(actual) && String(actual) === value);
  });
}

export function validateGrant(data, caller) {
  if (!data || Object.keys(data).length !== 4 || data.site_id !== 266 ||
      !caller.couponIds.has(data.coupon_id) || !batch(data.grant_batch_no) ||
      typeof data.emails !== 'string' || data.emails.length > 254) return false;
  const [local, host, extra] = data.emails.split('@');
  const localPart = /^[A-Za-z0-9_+!#$%&'*\/=?^{}|~-]+(?:\.[A-Za-z0-9_+!#$%&'*\/=?^{}|~-]+)*$/;
  const domain = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;
  return extra === undefined && local.length <= 64 && localPart.test(local) && domain.test(host ?? '');
}

export function grantAudit(data) {
  return {
    coupon_id: data.coupon_id,
    batch: data.grant_batch_no,
    email_sha256: sha256(data.emails).toString('hex').slice(0, 16),
  };
}
