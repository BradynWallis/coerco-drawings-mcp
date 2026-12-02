'use strict';
/* Microsoft Graph access to the Product Hub (read only).
 * Chain (per Raph, Dec 2026):
 *   1. the container's user-assigned managed identity (AZURE_CLIENT_ID) gets a token for api://AzureADTokenExchange
 *   2. that token is the client assertion for the Drawings app registration (DRAWINGS_APP_CLIENT_ID), which gets
 *      an app-only Graph token for https://graph.microsoft.com/.default
 * No secrets in code or config. Everything is scoped to PRODUCT_HUB_DRIVE_ID under PRODUCT_DATA_PATH. */

const GRAPH = 'https://graph.microsoft.com/v1.0';
const MAX_FILE_BYTES = Number(process.env.MAX_PRODUCT_HUB_FILE_BYTES || 15 * 1024 * 1024);

const cfg = () => ({
  tenant: process.env.AZURE_TENANT_ID,
  miClientId: process.env.AZURE_CLIENT_ID,
  appClientId: process.env.DRAWINGS_APP_CLIENT_ID,
  siteId: process.env.PRODUCT_HUB_SITE_ID,
  driveId: process.env.PRODUCT_HUB_DRIVE_ID,
  dataPath: String(process.env.PRODUCT_DATA_PATH || '').replace(/^\/+|\/+$/g, '')
});

class GraphError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function configured() {
  const c = cfg();
  const missing = ['tenant', 'miClientId', 'appClientId', 'driveId'].filter(k => !c[k]);
  if (!process.env.IDENTITY_ENDPOINT || !process.env.IDENTITY_HEADER) missing.push('managed identity endpoint (IDENTITY_ENDPOINT / IDENTITY_HEADER)');
  return { ok: missing.length === 0, missing };
}

// --- tokens -------------------------------------------------------------------------------------------------
let graphToken = null; // {token, exp}

async function managedIdentityAssertion(c) {
  const u = new URL(process.env.IDENTITY_ENDPOINT);
  u.searchParams.set('api-version', '2019-08-01');
  u.searchParams.set('resource', 'api://AzureADTokenExchange');
  u.searchParams.set('client_id', c.miClientId);
  const r = await fetch(u, { headers: { 'X-IDENTITY-HEADER': process.env.IDENTITY_HEADER } });
  if (!r.ok) throw new GraphError(`Managed identity token request failed (${r.status})`, r.status);
  const j = await r.json();
  return j.access_token;
}

async function getGraphToken() {
  if (graphToken && graphToken.exp - Date.now() > 5 * 60 * 1000) return graphToken.token;
  const c = cfg();
  const chk = configured();
  if (!chk.ok) throw new GraphError(`Product Hub access isn't configured on this host (missing: ${chk.missing.join(', ')}).`, 503);
  const assertion = await managedIdentityAssertion(c);
  const body = new URLSearchParams({
    client_id: c.appClientId,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: assertion
  });
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body
  });
  if (!r.ok) {
    let detail = '';
    try { const j = await r.json(); detail = j.error ? ` ${j.error}` : ''; } catch (_) { /* ignore */ }
    throw new GraphError(`Graph token exchange failed (${r.status}${detail})`, r.status);
  }
  const j = await r.json();
  graphToken = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return graphToken.token;
}

async function graph(pathAndQuery, { raw = false } = {}) {
  const token = await getGraphToken();
  const r = await fetch(GRAPH + pathAndQuery, { headers: { Authorization: `Bearer ${token}` }, redirect: 'follow' });
  if (r.status === 401) graphToken = null;
  if (!r.ok) {
    const msg = r.status === 403 ? 'Access denied by SharePoint (the Drawings app is only allowed to read the Product Hub).'
      : r.status === 404 ? 'Not found in the Product Hub.' : `Graph request failed (${r.status}).`;
    throw new GraphError(msg, r.status);
  }
  return raw ? r : r.json();
}

// --- scoping ------------------------------------------------------------------------------------------------
function cleanSubPath(p) {
  const parts = String(p || '').split(/[\\/]+/).filter(Boolean);
  if (parts.some(x => x === '..' || x === '.')) throw new GraphError('Folder paths cannot contain "." or ".." segments.', 400);
  return parts.join('/');
}
const encPath = p => p.split('/').map(encodeURIComponent).join('/');

function fullPath(sub) {
  const c = cfg();
  return [c.dataPath, cleanSubPath(sub)].filter(Boolean).join('/');
}

// true when an item (from Graph) is inside the drive and under PRODUCT_DATA_PATH
function inScope(item) {
  const c = cfg();
  const pr = item && item.parentReference;
  if (!pr || (pr.driveId && pr.driveId !== c.driveId)) return false;
  if (!c.dataPath) return true;
  const parent = decodeURIComponent(String(pr.path || '')).replace(/^\/drives\/[^/]+\/root:?/, '').replace(/^\/+/, '');
  const full = parent ? parent + '/' + item.name : item.name;
  return full === c.dataPath || full.startsWith(c.dataPath + '/');
}

function relPath(item) {
  const c = cfg();
  const parent = decodeURIComponent(String((item.parentReference || {}).path || '')).replace(/^\/drives\/[^/]+\/root:?/, '').replace(/^\/+/, '');
  let full = parent ? parent + '/' + item.name : item.name;
  if (c.dataPath && full.startsWith(c.dataPath + '/')) full = full.slice(c.dataPath.length + 1);
  return full;
}

const summary = it => ({
  item_id: it.id, name: it.name, path: relPath(it), type: it.folder ? 'folder' : 'file',
  size_bytes: it.size, modified: it.lastModifiedDateTime, web_url: it.webUrl,
  child_count: it.folder ? it.folder.childCount : undefined
});

// --- operations ---------------------------------------------------------------------------------------------
const SELECT = '$select=id,name,size,folder,file,webUrl,lastModifiedDateTime,parentReference';
const SKIP_DIR = /superseded|archive/i;             // brief s3 / proposal skill: never look inside these
const isCadDir = n => /(^|[\s_])CAD$/i.test(n) || /^_CAD/i.test(n);

// every child of a folder given its path inside the drive (paged; no search - not allowed under Sites.Selected)
async function childrenOfPath(full) {
  const c = cfg();
  const base = `/drives/${encodeURIComponent(c.driveId)}/root${full ? ':/' + encPath(full) + ':' : ''}/children`;
  const items = [];
  let next = `${base}?$top=999&${SELECT}`;
  while (next && items.length < 10000) {
    const j = await graph(next.startsWith('http') ? next.slice(GRAPH.length) : next);
    items.push(...(j.value || []));
    next = j['@odata.nextLink'] || null;
  }
  return items;
}

async function listFolder(sub) {
  const items = await childrenOfPath(fullPath(sub));
  return items.slice(0, 1000).map(summary).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1));
}

// small pool so the cold index build doesn't hammer SharePoint
async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; out[k] = await fn(list[k]); }
  }));
  return out;
}

/* Product folder index, as the proposal skill's drawing_index():
 *   Product Data/<Family>/<Product>  ->  {NAME: {name, family, path}}
 * Families and products whose names contain Superseded / Archive, and _CAD folders, are skipped.
 * Cached for INDEX_TTL_MIN minutes (default 10). */
const INDEX_TTL = Number(process.env.INDEX_TTL_MIN || 10) * 60 * 1000;
let index = null; // {at, products, families}
async function productIndex(force) {
  if (!force && index && Date.now() - index.at < INDEX_TTL) return index;
  const root = cfg().dataPath;
  const fams = (await childrenOfPath(root)).filter(it => it.folder && !SKIP_DIR.test(it.name) && !isCadDir(it.name));
  const products = {};
  const lists = await pool(fams, 4, f => childrenOfPath([root, f.name].filter(Boolean).join('/')));
  fams.forEach((fam, k) => {
    for (const it of lists[k]) {
      if (!it.folder || SKIP_DIR.test(it.name) || isCadDir(it.name)) continue;
      const key = it.name.toUpperCase();
      // two families holding the same product name: keep the first family alphabetically (stable)
      if (!products[key] || fam.name.localeCompare(products[key].family) < 0) {
        products[key] = { name: it.name, family: fam.name, path: [fam.name, it.name].join('/'), item_id: it.id, web_url: it.webUrl };
      }
    }
  });
  index = { at: Date.now(), products, families: fams.map(f => f.name).sort() };
  return index;
}

// fittings, kits and freight never match a product folder (brief s4.1)
const NOT_PRODUCT = /^(MT-|COMP-|CONS-|TAL-|FREIGHT)/i;

/* Brief s4.1 / proposal skill match_product(): the longest product folder name that the stock code starts with,
 * followed only by an optional SG (e.g. 1.2) and/or a -suffix. IT500001.2-MSG -> IT50000. */
function matchProduct(code, products) {
  const c = String(code || '').trim().toUpperCase();
  if (!c || NOT_PRODUCT.test(c)) return null;
  for (const name of Object.keys(products).sort((a, b) => b.length - a.length || a.localeCompare(b))) {
    if (c.startsWith(name) && /^(\d\.\d+)?(-.*)?$/.test(c.slice(name.length))) return products[name];
  }
  return null;
}

/* Brief s4.2: <product>_GA_###.pdf directly in the product folder (stray space before _GA tolerated);
 * highest number wins. */
function currentGa(items, productName) {
  const re = new RegExp('^' + productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*_GA_(\\d{3})\\.pdf$', 'i');
  const found = items.filter(it => it.file && re.test(it.name)).map(it => ({ n: Number(it.name.match(re)[1]), it }));
  found.sort((a, b) => a.n - b.n);
  if (!found.length) return null;
  const top = found[found.length - 1];
  return { item: top.it, revision: `GA_${String(top.n).padStart(3, '0')}`, older: found.slice(0, -1).map(f => `GA_${String(f.n).padStart(3, '0')}`) };
}

async function download(item) {
  const c = cfg();
  const r = await graph(`/drives/${encodeURIComponent(c.driveId)}/items/${encodeURIComponent(item.id)}/content`, { raw: true });
  return Buffer.from(await r.arrayBuffer());
}

const GA_HARD_CAP = Number(process.env.MAX_GA_BYTES || 40 * 1024 * 1024);
const GA_FLAG = 15 * 1024 * 1024;

/** get_ga_drawing: {found:false, reason} or {found:true, meta, bytes} */
async function getGaDrawing(stockCode) {
  let idx = await productIndex();
  let prod = matchProduct(stockCode, idx.products);
  if (!prod && Date.now() - idx.at > 60 * 1000 && !NOT_PRODUCT.test(String(stockCode).toUpperCase())) {
    idx = await productIndex(true); // a folder may have been published since the index was built
    prod = matchProduct(stockCode, idx.products);
  }
  if (!prod) return { found: false, reason: 'no product folder' };
  const items = await childrenOfPath([cfg().dataPath, prod.path].filter(Boolean).join('/'));
  const ga = currentGa(items, prod.name);
  if (!ga) return { found: false, reason: 'no GA in product folder', product: prod.name, family: prod.family };
  if (ga.item.size > GA_HARD_CAP) {
    return { found: false, reason: 'file too large', product: prod.name, family: prod.family, file_name: ga.item.name, size_bytes: ga.item.size, web_url: ga.item.webUrl };
  }
  const bytes = await download(ga.item);
  return {
    found: true, bytes,
    meta: {
      found: true, stock_code: stockCode, file_name: ga.item.name, product: prod.name, family: prod.family,
      path: `${prod.path}/${ga.item.name}`, revision: ga.revision, rsa_stamped: false,
      last_modified: ga.item.lastModifiedDateTime, web_url: ga.item.webUrl, size_bytes: bytes.length,
      over_15mb: bytes.length > GA_FLAG || undefined,
      older_live_revisions: ga.older.length ? ga.older : undefined, item_id: ga.item.id
    }
  };
}

/** Find product folders by name (folder index, no Graph search). */
async function findProducts(query) {
  const q = String(query || '').trim().toUpperCase();
  if (!q) throw new GraphError('Give something to look for, e.g. a tank model like IT32000 or a family like Water Tanks.', 400);
  const idx = await productIndex();
  const hits = Object.values(idx.products).filter(p => p.name.toUpperCase().includes(q) || p.family.toUpperCase().includes(q));
  const exact = matchProduct(q, idx.products);
  hits.sort((a, b) => (exact && a === exact ? -1 : exact && b === exact ? 1 : a.name.length - b.name.length || a.name.localeCompare(b.name)));
  return hits.slice(0, 50).map(p => ({ product: p.name, family: p.family, path: p.path, item_id: p.item_id, web_url: p.web_url }));
}

async function getFile(itemId) {
  const c = cfg();
  if (!/^[A-Za-z0-9!_.-]+$/.test(String(itemId || ''))) throw new GraphError('That item_id is not valid.', 400);
  const it = await graph(`/drives/${encodeURIComponent(c.driveId)}/items/${encodeURIComponent(itemId)}?${SELECT}`);
  if (!inScope(it)) throw new GraphError('That item is outside the Product Hub product data folder.', 403);
  if (it.folder) throw new GraphError('That item is a folder - use list_product_hub_folder.', 400);
  if (it.size > MAX_FILE_BYTES) throw new GraphError(`That file is ${(it.size / 1048576).toFixed(1)} MB - too big to bring into the chat (limit ${(MAX_FILE_BYTES / 1048576).toFixed(0)} MB). Open it from the link instead: ${it.webUrl}`, 413);
  const buf = await download(it);
  return { meta: summary(it), mime: (it.file && it.file.mimeType) || 'application/octet-stream', bytes: buf };
}

module.exports = { configured, listFolder, findProducts, getGaDrawing, getFile, matchProduct, currentGa, GraphError };
