'use strict';
/* Coerco Drawings - remote MCP server (Streamable HTTP, stateless) on PORT (default 8000) at /mcp.
 * HTTPS, sign-in and OAuth discovery are handled by the Azure Container Apps host in front of this container. */
const crypto = require('crypto');
const express = require('express');
const { z } = require('zod');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');

const drawing = require('./drawing');
const graph = require('./graph');
const audit = require('./audit');
const pkg = require('../package.json');

const PORT = Number(process.env.PORT || 8000);
const LINKS = !/^(0|false|off|no)$/i.test(process.env.DOWNLOAD_LINKS || 'true');
const LINK_HOURS = Number(process.env.DOWNLOAD_LINK_HOURS || 24);
const PREVIEW_DPI = Number(process.env.PREVIEW_DPI || 75);

const INSTRUCTIONS = `Coerco Drawings returns the current published GA drawing for a stock code (get_ga_drawing), builds new Coerco client GA / nozzle arrangement drawings (A3 PDF) with the same engine as the Coerco GA Drawings app (engine v${drawing.ENGINE_VERSION}), and reads tank files (GA PDFs, STEP, lifting plans) from the Coerco Product Hub. Read only: it changes nothing in SharePoint, EXO or HubSpot.

How to use it:
1. Read the Coerco sales proposal (it wins over client info) and any client nozzle schedule.
2. Call drawing_job_format once for the job JSON fields and fitting library, and list_tank_models for the model, SG ratings and any standard fitting layout (RT water tanks).
3. Stop and ask the user, everything in one message, when a nozzle has no orientation or height, a fitting isn't in the library, the model or SG isn't available, or the colour can't be read from the stock code suffix (e.g. -MSG = Mist Green). Never guess.
4. Run check_ga_drawing, then build_ga_drawing. STOP = no PDF, fix the input or ask. Tell the user about every MOVED line. Check every WARN and raise real ones.
5. Look at the preview image before handing over. Remind the user that the sales rep checks every drawing before it goes to the client.
Rules (engine v2.0, Engineering's SolidWorks GA template): the manhole never moves (use client_manhole_bearing if the client drew it elsewhere); numbering <proposal>-GA-001, -GA-002 in proposal line order; first issue Rev A "ISSUED FOR APPROVAL", any change bumps the revision; no proposal number (quote in an email body) = leave drawing number and Coerco ref blank; default tank tags TK-01, TK-02; no delivery details, legend, fitting photos or RSA stamp on drawings.
SG (IT tanks, Gareth's rules): welded fittings (incl. thread adaptors) under DN300 need min SG 1.2; DN300 (315 OD) and larger need min SG 1.3 plus compensating plates; denser contents (contents_sg) take the next SG rating above; 1.5 or above goes to Engineering. Ask about wind_region (C/D adds the SIGN-10-05 ID plate) and rio_tinto (ID plate + SIGN-10-03 SWL stickers) when the proposal doesn't make them clear. If the quoted SG is too low the engine draws at the required SG and warns - tell the user. A SAM-710 side access manhole isn't drawable yet: stop and ask.`;

// ---- short-lived download links for built PDFs ------------------------------------------------------------
const files = new Map(); // token -> {buf, name, exp}
function keepFile(buf, name) {
  const now = Date.now();
  for (const [k, v] of files) if (v.exp < now) files.delete(k);
  const token = crypto.randomBytes(16).toString('hex');
  files.set(token, { buf, name, exp: now + LINK_HOURS * 3600 * 1000 });
  return token;
}
function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  return `${proto}://${host}`;
}

// ---- helpers ----------------------------------------------------------------------------------------------
const text = t => ({ type: 'text', text: t });
const fmtMsgs = msgs => msgs.length ? msgs.map(([k, s]) => `${k}: ${s}`).join('\n') : '(no messages)';
const counts = msgs => msgs.reduce((o, [k]) => (o[k] = (o[k] || 0) + 1, o), {});
const jobSummary = j => j && typeof j === 'object' ? {
  kind: j.kind || 'tank', models: drawing.modelsOf(j).filter(Boolean), drawing_no: j.drawing_no || null, rev: j.rev || null,
  proposal: j.proposal || null, client: j.client || null, tank_tag: j.tank_tag_short || j.tank_tag || null,
  fittings: Array.isArray(j.fittings) ? j.fittings.length : (Array.isArray(j.tanks) ? j.tanks.reduce((n, t) => n + ((t.fittings || []).length), 0) : 0)
} : null;

const JOB = z.object({}).passthrough().describe(
  'The drawing job as JSON (see drawing_job_format). One tank: {model, out, proposal, drawing_no, rev, date, prepared_by, client, attention, tank_tag, tank_tag_short, qty, sg, colour, fittings:[...]} with fittings listed nozzles first then one {type:"lid"}. Several tanks: {kind:"system", tanks:[...], ...}.'
);

function buildServer(req) {
  const caller = audit.callerFrom(req.headers);
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  const server = new McpServer({ name: 'coerco-drawings', version: pkg.version }, { instructions: INSTRUCTIONS });

  // wrap every tool: audit line per call, friendly errors
  const tool = (name, def, fn) => server.registerTool(name, def, async (args) => {
    const t0 = Date.now();
    const ev = { level: 'audit', event: 'tool_call', tool: name, request_id: requestId, user: caller.email, user_name: caller.name, user_oid: caller.oid, identity_source: caller.source };
    try {
      const { result, detail } = await fn(args || {});
      audit.write(Object.assign(ev, { outcome: detail && detail.outcome || 'ok', duration_ms: Date.now() - t0 }, detail || {}));
      return result;
    } catch (e) {
      const known = e instanceof graph.GraphError;
      audit.write(Object.assign(ev, { outcome: 'error', error: e.message, status: e.status, duration_ms: Date.now() - t0 }));
      if (!known) console.error(JSON.stringify({ level: 'error', ts: new Date().toISOString(), request_id: requestId, tool: name, error: e.stack }));
      return { isError: true, content: [text(known ? e.message : `Something went wrong building that (${e.message}). The request id is ${requestId}.`)] };
    }
  });

  const RO = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

  tool('list_tank_models', {
    title: 'List tank models',
    description: 'Tank models the drawing engine can draw (IT, RT, JRR, RTS, ITS, ITCB, ITCC), smallest first, with diameter, heights, SG ratings, standard lid, roof access bearing and - for RT water tanks - the standard fitting layout to start from.',
    inputSchema: { range: z.string().optional().describe('Optional range filter, e.g. IT, RT, JRR, RTS, ITS, ITCB, ITCC') },
    annotations: RO
  }, async ({ range }) => {
    const list = drawing.models(range);
    return { result: { content: [text(JSON.stringify(list, null, 1))] }, detail: { range: range || null, count: list.length } };
  });

  tool('drawing_job_format', {
    title: 'Drawing job format and fitting library',
    description: 'How to write a drawing job: the job JSON fields, fitting types and sizes, height options, colours and standard notes. Read this before the first check or build in a conversation.',
    inputSchema: {},
    annotations: RO
  }, async () => {
    const colours = drawing.colours();
    return {
      result: { content: [
        text(drawing.reference('job-format.md')),
        text(drawing.reference('fittings.md')),
        text('Colours (colour field takes the suffix, Coerco name or COLORBOND name):\n' + JSON.stringify(colours))
      ] }, detail: {}
    };
  });

  tool('check_ga_drawing', {
    title: 'Check a GA drawing job',
    description: 'Lays out a drawing job without making a PDF and returns INFO / MOVED / WARN / STOP lines (clashes auto-spaced, snaps to pads, wall limits, spec plate clearance). STOP means it cannot be drawn as given.',
    inputSchema: { job: JOB },
    annotations: RO
  }, async ({ job }) => {
    const msgs = drawing.check(job);
    const c = counts(msgs);
    return { result: { content: [text(fmtMsgs(msgs))] }, detail: { outcome: c.STOP ? 'stop' : 'ok', job: jobSummary(job), messages: c } };
  });

  tool('build_ga_drawing', {
    title: 'Build a GA drawing PDF',
    description: 'Builds the client GA / nozzle arrangement drawing (A3 landscape PDF) and returns the engine messages, a preview image of the sheet to review, and a download link (or the PDF itself). Run check_ga_drawing first.',
    inputSchema: {
      job: JOB,
      include_pdf: z.boolean().optional().describe('Also return the PDF itself in the result (about 1-3 MB). Default: only when download links are switched off.'),
      preview: z.boolean().optional().describe('Return a PNG preview of the sheet (default true).')
    },
    annotations: RO
  }, async ({ job, include_pdf, preview }) => {
    if (job && !job.prepared_by) { const pb = audit.preparedBy(caller); if (pb) job = Object.assign({}, job, { prepared_by: pb }); }
    const { msgs, pdf, file } = drawing.build(job);
    const c = counts(msgs);
    const detail = { job: jobSummary(job), messages: c, file };
    if (!pdf) {
      return { result: { content: [text('No PDF made.\n' + fmtMsgs(msgs))] }, detail: Object.assign(detail, { outcome: 'stop' }) };
    }
    const content = [text(fmtMsgs(msgs))];
    detail.pdf_bytes = pdf.length; detail.pdf_sha256 = audit.sha256(pdf);
    if (LINKS) {
      const token = keepFile(pdf, file);
      const url = `${baseUrl(req)}/files/${token}/${encodeURIComponent(file)}`;
      content.push(text(`PDF: ${file}\nDownload (expires in ${LINK_HOURS} h): ${url}\nThe sales rep checks every drawing before it goes to the client.`));
      detail.link_expires_h = LINK_HOURS;
    } else {
      content.push(text(`PDF: ${file}. The sales rep checks every drawing before it goes to the client.`));
    }
    if (include_pdf || (include_pdf === undefined && !LINKS)) {
      content.push({ type: 'resource', resource: { uri: `coerco-drawings://drawings/${encodeURIComponent(file)}`, mimeType: 'application/pdf', blob: pdf.toString('base64') } });
    }
    if (preview !== false) {
      const png = await drawing.previewPng(pdf, PREVIEW_DPI);
      if (png) content.push({ type: 'image', mimeType: 'image/png', data: png.toString('base64') });
    }
    return { result: { content }, detail: Object.assign(detail, { outcome: 'built' }) };
  });

  tool('get_ga_drawing', {
    title: 'Get the current GA drawing for a stock code',
    description: 'Returns the current published GA drawing PDF from the Product Hub for a Coerco stock code (e.g. RT32000-MSG, IT500001.2-MSG, LF50000, FFCH800), with file_name, product, family, revision (e.g. GA_002), rsa_stamped, last_modified and web_url. Picks the longest product folder the code starts with (SG and -suffix allowed after it), then the highest numbered <product>_GA_###.pdf directly in that folder; Superseded, Archive and _CAD folders are never used. Fittings (MT-, COMP-, CONS-, TAL-) and FREIGHT never match. No current drawing returns {found:false, reason}. This is the published drawing; build_ga_drawing makes a new client GA.',
    inputSchema: { stock_code: z.string().min(1).max(60).describe('EXO stock code, e.g. RT32000-MSG') },
    annotations: RO
  }, async ({ stock_code }) => {
    const code = stock_code.trim();
    const r = await graph.getGaDrawing(code);
    if (!r.found) {
      const out = Object.assign({ found: false, stock_code: code }, r);
      return { result: { content: [text(JSON.stringify(out, null, 1))] }, detail: { outcome: 'not_found', stock_code: code, reason: r.reason, product: r.product || null } };
    }
    const meta = r.meta;
    meta.rsa_stamped = /rsaeng\.com\.au/i.test(await drawing.firstPageText(r.bytes));
    const content = [text(JSON.stringify(meta, null, 1)),
      { type: 'resource', resource: { uri: `coerco-drawings://product-hub/ga/${encodeURIComponent(meta.file_name)}`, mimeType: 'application/pdf', blob: r.bytes.toString('base64') } }];
    return {
      result: { content },
      detail: { outcome: 'found', stock_code: code, file: meta.path, revision: meta.revision, rsa_stamped: meta.rsa_stamped, bytes: meta.size_bytes, sha256: audit.sha256(r.bytes), over_15mb: !!meta.over_15mb }
    };
  });

  tool('find_product_hub_files', {
    title: 'Find Product Hub product folders',
    description: 'Finds product folders in the Product Hub product data by product code or family name (e.g. "IT32000", "RT45", "Water Tanks"). Returns product, family, folder path and item id; open a folder with list_product_hub_folder. For the current GA of a stock code use get_ga_drawing.',
    inputSchema: { query: z.string().min(1).max(200).describe('Product code or family name, or part of one') },
    annotations: RO
  }, async ({ query }) => {
    const hits = await graph.findProducts(query);
    return { result: { content: [text(hits.length ? JSON.stringify(hits, null, 1) : 'No product folder in the Product Hub matches that.')] }, detail: { query, count: hits.length } };
  });

  tool('list_product_hub_folder', {
    title: 'List a Product Hub folder',
    description: 'Lists a folder in the Product Hub product data, e.g. "" (top), "Industrial Process Tanks" or "Industrial Process Tanks/IT32000".',
    inputSchema: { path: z.string().max(400).optional().describe('Folder path inside the product data folder; empty for the top') },
    annotations: RO
  }, async ({ path }) => {
    const items = await graph.listFolder(path || '');
    return { result: { content: [text(JSON.stringify(items, null, 1))] }, detail: { path: path || '', count: items.length } };
  });

  tool('get_product_hub_file', {
    title: 'Open a Product Hub file',
    description: 'Opens one Product Hub file by item id (from find_product_hub_files or list_product_hub_folder). PDFs come back as the PDF plus a preview image of page 1; other files as an embedded file.',
    inputSchema: {
      item_id: z.string().min(1).max(200),
      preview: z.boolean().optional().describe('For PDFs, also return a PNG of page 1 (default true)')
    },
    annotations: RO
  }, async ({ item_id, preview }) => {
    const f = await graph.getFile(item_id);
    const content = [text(JSON.stringify(f.meta, null, 1)),
      { type: 'resource', resource: { uri: `coerco-drawings://product-hub/${encodeURIComponent(f.meta.item_id)}/${encodeURIComponent(f.meta.name)}`, mimeType: f.mime, blob: f.bytes.toString('base64') } }];
    if (preview !== false && /pdf/i.test(f.mime)) {
      const png = await drawing.previewPng(f.bytes, PREVIEW_DPI);
      if (png) content.push({ type: 'image', mimeType: 'image/png', data: png.toString('base64') });
    }
    return { result: { content }, detail: { item_id, name: f.meta.name, path: f.meta.path, bytes: f.bytes.length, sha256: audit.sha256(f.bytes) } };
  });

  return server;
}

// ---- HTTP ---------------------------------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

app.get(['/healthz', '/health'], (_req, res) => res.json({ ok: true, version: pkg.version, engine: drawing.ENGINE_VERSION, models: drawing.MODELS.length, product_hub: graph.configured().ok }));

app.post('/mcp', async (req, res) => {
  const server = buildServer(req);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', ts: new Date().toISOString(), error: e.stack }));
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
  }
});
const notAllowed = (_req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server: POST only).' }, id: null });
app.get('/mcp', notAllowed);
app.delete('/mcp', notAllowed);

app.get('/files/:token/:name', (req, res) => {
  const f = LINKS && files.get(String(req.params.token));
  if (!f || f.exp < Date.now()) return res.status(404).send('This drawing link has expired. Build the drawing again in Claude.');
  audit.write({ level: 'audit', event: 'file_download', file: f.name, user: audit.callerFrom(req.headers).email });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${f.name.replace(/"/g, '')}"`, 'Cache-Control': 'private, no-store' });
  res.send(f.buf);
});

app.listen(PORT, '0.0.0.0', () => {
  audit.write({ level: 'info', event: 'startup', version: pkg.version, engine: drawing.ENGINE_VERSION, models: drawing.MODELS.length, port: PORT, product_hub: graph.configured(), download_links: LINKS });
});
