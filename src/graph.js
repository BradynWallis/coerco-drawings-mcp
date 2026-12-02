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
async function listFolder(sub) {
  const c = cfg();
  const p = fullPath(sub);
  const base = `/drives/${encodeURIComponent(c.driveId)}/root${p ? ':/' + encPath(p) + ':' : ''}/children`;
  const items = [];
  let next = base + '?$top=200&$select=id,name,size,folder,file,webUrl,lastModifiedDateTime,parentReference';
  while (next && items.length < 1000) {
    const j = await graph(next.startsWith('http') ? next.slice(GRAPH.length) : next);
    items.push(...(j.value || []));
    next = j['@odata.nextLink'] || null;
  }
  return items.map(summary).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1));
}

async function search(query) {
  const c = cfg();
  const q = String(query || '').replace(/'/g, "''").slice(0, 200);
  if (!q.trim()) throw new GraphError('Give something to search for, e.g. a tank model like IT32000.', 400);
  const p = c.dataPath;
  const drive = `/drives/${encodeURIComponent(c.driveId)}`;
  // search from the product data folder (by item id - the path-addressed form isn't supported everywhere)
  const folder = p ? await graph(`${drive}/root:/${encPath(p)}?$select=id`) : null;
  const base = `${drive}/${folder ? 'items/' + encodeURIComponent(folder.id) : 'root'}/search(q='${encodeURIComponent(q)}')`;
  const j = await graph(base + '?$top=100&$select=id,name,size,folder,file,webUrl,lastModifiedDateTime,parentReference');
  return (j.value || []).filter(inScope).map(summary).slice(0, 50);
}

async function getFile(itemId) {
  const c = cfg();
  if (!/^[A-Za-z0-9!_.-]+$/.test(String(itemId || ''))) throw new GraphError('That item_id is not valid.', 400);
  const it = await graph(`/drives/${encodeURIComponent(c.driveId)}/items/${encodeURIComponent(itemId)}?$select=id,name,size,folder,file,webUrl,lastModifiedDateTime,parentReference`);
  if (!inScope(it)) throw new GraphError('That item is outside the Product Hub product data folder.', 403);
  if (it.folder) throw new GraphError('That item is a folder - use list_product_hub_folder.', 400);
  if (it.size > MAX_FILE_BYTES) throw new GraphError(`That file is ${(it.size / 1048576).toFixed(1)} MB - too big to bring into the chat (limit ${(MAX_FILE_BYTES / 1048576).toFixed(0)} MB). Open it from the link instead: ${it.webUrl}`, 413);
  const r = await graph(`/drives/${encodeURIComponent(c.driveId)}/items/${encodeURIComponent(itemId)}/content`, { raw: true });
  const buf = Buffer.from(await r.arrayBuffer());
  return { meta: summary(it), mime: (it.file && it.file.mimeType) || 'application/octet-stream', bytes: buf };
}

module.exports = { configured, listFolder, search, getFile, GraphError };
