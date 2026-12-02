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
const pdfBytes = (() => { const d = new jsPDF({ orientation: 'landscape', format: 'a3' }); d.text('RT32000_GA_002 (test stand-in)', 20, 20); return Buffer.from(d.output('arraybuffer')); })();
const item = (id, name, parent, extra) => Object.assign({ id, name, size: 1000, webUrl: 'https://sp/' + name, lastModifiedDateTime: '2026-11-01T00:00:00Z', parentReference: { driveId: 'drive1', path: '/drives/drive1/root:/' + parent } }, extra || {});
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
    seen.push('graph');
    assert.equal(opts.headers.Authorization, 'Bearer graph-token');
    if (/root:\/Product%20Data\?/.test(u)) return json({ id: 'folder1' });
    if (/items\/folder1\/search/.test(u)) return json({ value: [
      item('f1', 'RT32000_GA_002.pdf', 'Product Data/Water Tanks/RT32000', { file: { mimeType: 'application/pdf' } }),
      item('x1', 'Secret.pdf', 'Sales/Deals', { file: { mimeType: 'application/pdf' } })
    ] });
    if (/children/.test(u)) return json({ value: [item('d1', 'IT32000', 'Product Data/Industrial Process Tanks', { folder: { childCount: 6 } })] });
    if (/items\/f1\/content/.test(u)) return new Response(pdfBytes, { status: 200, headers: { 'content-type': 'application/pdf' } });
    if (/items\/f1\?/.test(u)) return json(item('f1', 'RT32000_GA_002.pdf', 'Product Data/Water Tanks/RT32000', { file: { mimeType: 'application/pdf' }, size: pdfBytes.length }));
    if (/items\/x1\?/.test(u)) return json(item('x1', 'Secret.pdf', 'Sales/Deals', { file: { mimeType: 'application/pdf' } }));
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
  assert.deepEqual(tools, ['build_ga_drawing', 'check_ga_drawing', 'drawing_job_format', 'find_product_hub_files', 'get_product_hub_file', 'list_product_hub_folder', 'list_tank_models']);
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

  const hits = JSON.parse(text(await client.callTool({ name: 'find_product_hub_files', arguments: { query: 'RT32000_GA' } })));
  assert.equal(hits.length, 1, 'out-of-scope hit must be filtered'); assert.equal(hits[0].path, 'Water Tanks/RT32000/RT32000_GA_002.pdf');
  const ls = JSON.parse(text(await client.callTool({ name: 'list_product_hub_folder', arguments: { path: 'Industrial Process Tanks' } })));
  assert.equal(ls[0].name, 'IT32000');
  const bad = await client.callTool({ name: 'list_product_hub_folder', arguments: { path: '../Sales' } });
  assert(bad.isError);
  const f = await client.callTool({ name: 'get_product_hub_file', arguments: { item_id: 'f1' } });
  assert(!f.isError, text(f)); assert(f.content.find(c => c.type === 'image'));
  const x = await client.callTool({ name: 'get_product_hub_file', arguments: { item_id: 'x1' } });
  assert(x.isError && /outside/.test(text(x)));

  const auditLines = logs.join('').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(l => l && l.level === 'audit');
  const built = auditLines.find(l => l.tool === 'build_ga_drawing' && l.outcome === 'built');
  assert(built && built.pdf_sha256 && built.user === 'bradyn@coerco.com.au' && built.job.models[0] === 'RT32000');
  assert(seen.includes('mi') && seen.includes('exchange') && seen.filter(s => s === 'exchange').length === 1, 'token should be cached');
  console.error(`audit lines: ${auditLines.length}; sample: ${JSON.stringify(built)}`);
  console.error('\nALL SMOKE TESTS PASSED');
  await client.close();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
