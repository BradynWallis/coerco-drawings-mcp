'use strict';
/* Smoke test: starts the server in-process with Microsoft endpoints mocked, then drives it with the MCP client.
 *   npm test            (writes test/out/*.pdf and *.png)
 * Checks: tool list, list_tank_models, check + build of RT32000-MSG (the test Raph will run), a STOP case,
 * Product Hub search / list / open (mocked Graph), out-of-scope item refused, and the download link. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const OUT = path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });

Object.assign(process.env, {
  PORT: '8765', AZURE_TENANT_ID: 'tenant-test', AZURE_CLIENT_ID: 'mi-client', DRAWINGS_APP_CLIENT_ID: 'app-client',
  PRODUCT_HUB_SITE_ID: 'site', PRODUCT_HUB_DRIVE_ID: 'drive1', PRODUCT_DATA_PATH: 'Product Data',
  IDENTITY_ENDPOINT: 'http://mi.local/msi/token', IDENTITY_HEADER: 'hdr'
});

const realFetch = global.fetch;
const seen = [];
const { jsPDF } = require('../engine/vendor/jspdf.umd.min.js');
const mkPdf = (title, rsa) => { const d = new jsPDF({ orientation: 'landscape', format: 'a3' }); d.text(title, 20, 20); if (rsa) d.text('RSA Pty Ltd | www.rsaeng.com.au', 20, 40); return Buffer.from(d.output('arraybuffer')); };

// mock Product Hub: Product Data/<Family>/<Product>/<files>; true = RSA stamped copy
const TREE = {
  'Water Tanks': {
    RT32000: { 'RT32000_GA_001.pdf': false, 'RT32000_GA_002.pdf': true, 'RT32000 notes.pdf': false, _CAD: { 'RT32000_GA_004.pdf': false }, '00_Superseded': { 'RT32000_GA_003.pdf': false } },
    RT4500: { 'RT4500_GA_001.pdf': false }, RT4500S: { 'RT4500S_GA_001.pdf': false }, '00_Superseded': { 'RT9_GA_001.pdf': false }
  },
  'Industrial Process Tanks': {
    IT50000: { 'IT50000_GA_001.pdf': false, 'IT50000_GA_002.pdf': true }, IT500: { 'IT500_GA_001.pdf': false },
    IT14000: { 'IT14000 _GA_001.pdf': false, 'IT14000 _GA_002.pdf': false }
  },
  'Liquid Fertiliser Products': { LF50000: { 'LF50000_GA_001.pdf': false } },
  'Fire Fighting Equipment': { FFCH800: { 'FFCH800_GA_001.pdf': false, 'FFCH800_GA_003.pdf': false }, FF1000T: { 'FF1000T_GA_001.pdf': false }, 'FF1000T-D': { 'FF1000T-D_GA_002.pdf': false } },
  'Hose and Cable Floats': { MTF560: { 'MTF560_GA_001.pdf': false } },
  Separators: { 'SEP-3200': { 'SEP-3200 brochure.pdf': false } },
  '00_ARCHIVE': { RT32000: { 'RT32000_GA_009.pdf': false } }
};
const byId = {};
let nid = 0;
function node(path) { let n = { 'Product Data': TREE }; for (const p of path.split('/')) { if (!n || typeof n !== 'object' || !(p in n)) return undefined; n = n[p]; } return n; }
function itemFor(parent, name, v) {
  const id = 'i' + Buffer.from(parent + '/' + name).toString('hex').slice(-40);
  const it = { id, name, webUrl: 'https://coercogroup.sharepoint.com/' + parent + '/' + name, lastModifiedDateTime: '2026-11-01T00:00:00Z', parentReference: { driveId: 'drive1', path: '/drives/drive1/root:/' + parent } };
  if (typeof v === 'object') it.folder = { childCount: Object.keys(v).length };
  else { it.file = { mimeType: 'application/pdf' }; it.bytes = mkPdf(name, v); it.size = it.bytes.length; }
  byId[id] = it; return it;
}
const strip = it => { const o = Object.assign({}, it); delete o.bytes; return o; };
const graphCalls = [];
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  if (u.startsWith('http://mi.local')) {
    seen.push('mi');
    assert.equal(opts.headers['X-IDENTITY-HEADER'], 'hdr');
    assert.match(u, /resource=api%3A%2F%2FAzureADTokenExchange/); assert.match(u, /client_id=mi-client/);
    return json({ access_token: 'mi-assertion', expires_on: '0' });
  }
  if (u.startsWith('https://login.microsoftonline.com/tenant-test/')) {
    seen.push('exchange');
    const b = new URLSearchParams(String(opts.body));
    assert.equal(b.get('client_id'), 'app-client'); assert.equal(b.get('client_assertion'), 'mi-assertion');
    assert.equal(b.get('scope'), 'https://graph.microsoft.com/.default');
    return json({ access_token: 'graph-token', expires_in: 3600 });
  }
  if (u.startsWith('https://graph.microsoft.com/')) {
    seen.push('graph'); graphCalls.push(u);
    assert.equal(opts.headers.Authorization, 'Bearer graph-token');
    if (/\/search\(/.test(u)) return json({ error: { code: 'generalException' } }, 500); // as Raph saw under Sites.Selected
    let m = u.match(/\/drives\/drive1\/root:\/(.+?):\/children/);
    if (m) {
      const path = decodeURIComponent(m[1]); const n = node(path);
      if (!n || typeof n !== 'object') return json({ error: { code: 'itemNotFound' } }, 404);
      return json({ value: Object.entries(n).map(([k, v]) => strip(itemFor(path, k, v))) });
    }
    m = u.match(/\/items\/([^/?]+)\/content/);
    if (m && byId[m[1]]) return new Response(byId[m[1]].bytes, { status: 200, headers: { 'content-type': 'application/pdf' } });
    m = u.match(/\/items\/([^/?]+)\?/);
    if (m && byId[m[1]]) return json(strip(byId[m[1]]));
    if (m && m[1] === 'x1') return json({ id: 'x1', name: 'Secret.pdf', file: {}, size: 10, parentReference: { driveId: 'drive1', path: '/drives/drive1/root:/Sales/Deals' } });
    return json({ error: { code: 'itemNotFound' } }, 404);
  }
  return realFetch(url, opts);
};

const logs = [];
const origWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (s, ...a) => { logs.push(String(s)); return origWrite(s, ...a); };

require('../src/server.js');

(async () => {
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
  await new Promise(r => setTimeout(r, 300));
  const principal = Buffer.from(JSON.stringify({ claims: [{ typ: 'name', val: 'Bradyn Wallis' }, { typ: 'preferred_username', val: 'bradyn@coerco.com.au' }] })).toString('base64');
  const client = new Client({ name: 'smoke', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:8765/mcp'), { requestInit: { headers: { 'x-ms-client-principal': principal } } }));
  const text = r => r.content.filter(c => c.type === 'text').map(c => c.text).join('\n');

  const tools = (await client.listTools()).tools.map(t => t.name).sort();
  console.error('tools:', tools.join(', '));
  assert.deepEqual(tools, ['build_ga_drawing', 'check_ga_drawing', 'drawing_job_format', 'find_product_hub_files', 'get_ga_drawing', 'get_product_hub_file', 'list_product_hub_folder', 'list_tank_models']);
  assert.match(client.getInstructions(), /sales rep checks every drawing/);

  const rt = JSON.parse(text(await client.callTool({ name: 'list_tank_models', arguments: { range: 'RT' } })));
  const m = rt.find(x => x.model === 'RT32000'); assert(m && m.standard_fittings.length);

  const fmt = await client.callTool({ name: 'drawing_job_format', arguments: {} });
  assert.match(text(fmt), /Job JSON/);

  const job = {
    model: 'RT32000', out: 'RT32000-MSG_TEST_RevA.pdf', proposal: '', drawing_no: '', rev: 'A',
    client: 'Coerco Pty Ltd (connector test)', attention: 'Raphael Aguero', tank_tag: 'TK-01', tank_tag_short: 'TK-01', qty: 1, sg: '1.0', colour: 'MSG',
    fittings: [...m.standard_fittings, { tag: 'M1', type: 'lid' }]
  };
  const chk = text(await client.callTool({ name: 'check_ga_drawing', arguments: { job } }));
  console.error('check:\n' + chk); assert(!/STOP/.test(chk));

  const b = await client.callTool({ name: 'build_ga_drawing', arguments: { job, include_pdf: true } });
  assert(!b.isError, text(b));
  const pdf = b.content.find(c => c.type === 'resource'); const img = b.content.find(c => c.type === 'image');
  assert(pdf && pdf.resource.mimeType === 'application/pdf'); assert(img);
  fs.writeFileSync(path.join(OUT, job.out), Buffer.from(pdf.resource.blob, 'base64'));
  fs.writeFileSync(path.join(OUT, 'RT32000-MSG_preview.png'), Buffer.from(img.data, 'base64'));
  const link = text(b).match(/Download[^:]*: (\S+)/)[1].replace(/^https?:\/\/[^/]+/, 'http://127.0.0.1:8765');
  const dl = await realFetch(link); assert.equal(dl.status, 200); assert.equal((await dl.arrayBuffer()).byteLength, Buffer.from(pdf.resource.blob, 'base64').length);
  assert.equal((await realFetch('http://127.0.0.1:8765/files/' + 'a'.repeat(32) + '/x.pdf')).status, 404);
  console.error('build: ' + text(b).split('\n').slice(-3).join(' | '));

  const stop = await client.callTool({ name: 'build_ga_drawing', arguments: { job: Object.assign({}, job, { model: 'IT99999' }) } });
  assert.match(text(stop), /No PDF made[\s\S]*STOP/);

  // brief s7 test table
  const ga = async code => { const r = await client.callTool({ name: 'get_ga_drawing', arguments: { stock_code: code } }); assert(!r.isError, text(r)); return { meta: JSON.parse(r.content[0].text), pdf: r.content.find(c => c.type === 'resource') }; };
  const CASES = [
    ['RT32000-MSG', 'Water Tanks/RT32000/RT32000_GA_002.pdf', true],
    ['LF50000', 'Liquid Fertiliser Products/LF50000/LF50000_GA_001.pdf', false],
    ['IT500001.2-MSG', 'Industrial Process Tanks/IT50000/IT50000_GA_002.pdf', true],
    ['IT140001.2-BEI', 'Industrial Process Tanks/IT14000/IT14000 _GA_002.pdf', false],
    ['FFCH800', 'Fire Fighting Equipment/FFCH800/FFCH800_GA_003.pdf', false],
    ['MTF560', 'Hose and Cable Floats/MTF560/MTF560_GA_001.pdf', false],
    ['RT4500S-MER', 'Water Tanks/RT4500S/RT4500S_GA_001.pdf', false],
    ['FF1000T-D', 'Fire Fighting Equipment/FF1000T-D/FF1000T-D_GA_002.pdf', false],
    ['MT-EFS63', 'no product folder'], ['FREIGHT', 'no product folder'], ['SEP-3200', 'no GA in product folder'], ['XX123', 'no product folder']
  ];
  for (const [code, want, rsa] of CASES) {
    const { meta, pdf } = await ga(code);
    if (want.includes('/')) {
      assert.equal(meta.found, true, code); assert.equal(meta.path, want, code); assert.equal(meta.rsa_stamped, rsa, code);
      assert(pdf && pdf.resource.mimeType === 'application/pdf' && pdf.resource.blob.length > 100, code);
      assert.equal(meta.revision, want.match(/GA_\d{3}/)[0]);
    } else { assert.equal(meta.found, false, code); assert.equal(meta.reason, want, code); assert(!pdf); }
    console.error(`  ${code.padEnd(15)} -> ${meta.found ? meta.path + (meta.rsa_stamped ? ' (RSA)' : '') : 'found: false (' + meta.reason + ')'}`);
  }
  const rtGa = (await ga('RT32000-MSG')).meta;
  assert.deepEqual(rtGa.older_live_revisions, ['GA_001']); assert.equal(rtGa.family, 'Water Tanks'); assert.equal(rtGa.product, 'RT32000'); assert.equal(rtGa.file_name, 'RT32000_GA_002.pdf');
  assert(!graphCalls.some(u => /search\(/.test(u)), 'must not use Graph search');

  const hits = JSON.parse(text(await client.callTool({ name: 'find_product_hub_files', arguments: { query: 'RT32000' } })));
  assert.equal(hits[0].path, 'Water Tanks/RT32000'); assert.equal(hits.length, 1, 'archive copy must be skipped');
  const ls = JSON.parse(text(await client.callTool({ name: 'list_product_hub_folder', arguments: { path: 'Water Tanks/RT32000' } })));
  assert(ls.find(x => x.name === 'RT32000_GA_002.pdf'));
  const bad = await client.callTool({ name: 'list_product_hub_folder', arguments: { path: '../Sales' } });
  assert(bad.isError);
  const f = await client.callTool({ name: 'get_product_hub_file', arguments: { item_id: ls.find(x => x.name === 'RT32000_GA_002.pdf').item_id } });
  assert(!f.isError, text(f)); assert(f.content.find(c => c.type === 'image'));
  const x = await client.callTool({ name: 'get_product_hub_file', arguments: { item_id: 'x1' } });
  assert(x.isError && /outside/.test(text(x)));

  const auditLines = logs.join('').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(l => l && l.level === 'audit');
  const built = auditLines.find(l => l.tool === 'build_ga_drawing' && l.outcome === 'built');
  assert(built && built.pdf_sha256 && built.user === 'bradyn@coerco.com.au' && built.job.models[0] === 'RT32000');
  assert(seen.includes('mi') && seen.includes('exchange') && seen.filter(s => s === 'exchange').length === 1, 'token should be cached');
  const gaAudit = auditLines.find(l => l.tool === 'get_ga_drawing' && l.stock_code === 'RT32000-MSG');
  assert(gaAudit && gaAudit.file === 'Water Tanks/RT32000/RT32000_GA_002.pdf' && gaAudit.user === 'bradyn@coerco.com.au' && gaAudit.ts && gaAudit.sha256);
  console.error(`audit lines: ${auditLines.length}; sample: ${JSON.stringify(built)}`);
  console.error('\nALL SMOKE TESTS PASSED');
  await client.close();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
