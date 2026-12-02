'use strict';
/* Audit and log lines: one JSON object per line on stdout, collected by Azure (Log Analytics).
 * Every tool call writes one "audit" event; drawing builds carry the PDF's SHA-256 so an issued drawing can be traced. */
const crypto = require('crypto');

function write(obj) {
  process.stdout.write(JSON.stringify(Object.assign({ ts: new Date().toISOString(), service: 'coerco-drawings-mcp' }, obj)) + '\n');
}

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

function decodeJwtClaims(token) {
  try {
    const part = token.split('.')[1];
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch (_) { return null; }
}

/* Who is calling. The host (Azure Container Apps auth) authenticates the request before it reaches us; we only read
 * the identity it passes on, for the audit trail and "Prepared by". Never used to grant access. */
function callerFrom(headers) {
  const h = k => headers[k.toLowerCase()];
  const out = { name: null, email: null, oid: null, source: null };
  if (h('x-ms-client-principal')) {
    try {
      const p = JSON.parse(Buffer.from(h('x-ms-client-principal'), 'base64').toString('utf8'));
      const claim = t => ((p.claims || []).find(c => c.typ === t || c.typ.endsWith('/' + t)) || {}).val;
      out.name = claim('name') || null;
      out.email = claim('preferred_username') || claim('upn') || claim('emailaddress') || null;
      out.oid = claim('objectidentifier') || claim('oid') || null;
      out.source = 'easyauth';
    } catch (_) { /* fall through */ }
  }
  if (!out.email && h('x-ms-client-principal-name')) { out.email = h('x-ms-client-principal-name'); out.source = 'easyauth'; }
  if (!out.oid && h('x-ms-client-principal-id')) out.oid = h('x-ms-client-principal-id');
  if (!out.email && /^Bearer /i.test(h('authorization') || '')) {
    const c = decodeJwtClaims(h('authorization').slice(7));
    if (c) {
      out.name = out.name || c.name || null;
      out.email = c.preferred_username || c.upn || c.email || null;
      out.oid = out.oid || c.oid || null;
      out.source = 'bearer-claims';
    }
  }
  return out;
}

// "Bradyn Wallis" -> "B. Wallis" (the drawings' Prepared by format)
function preparedBy(caller) {
  const n = (caller && caller.name) || '';
  const parts = n.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0].toUpperCase()}. ${parts[parts.length - 1]}`;
  return null;
}

module.exports = { write, sha256, callerFrom, preparedBy };
