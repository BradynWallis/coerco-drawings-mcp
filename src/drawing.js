'use strict';
/* Coerco GA drawing engine wrapper.
 * engine/ga_engine.js, engine/models/ and engine/assets/ are copied UNCHANGED from the Coerco GA Drawings app
 * (via the coerco-ga-drawings skill). The app is the master: never edit the engine here - update it in the app,
 * copy it across and bump ENGINE in the README. This file does what the skill's scripts/ga.js does, as a library. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { execFile } = require('child_process');
const os = require('os');

const ENGINE_DIR = path.resolve(__dirname, '..', 'engine');
const GA = require(path.join(ENGINE_DIR, 'ga_engine.js'));
const { jsPDF } = require(path.join(ENGINE_DIR, 'vendor', 'jspdf.umd.min.js'));
const { PNG } = require(path.join(ENGINE_DIR, 'vendor', 'pngjs', 'png.js'));

const A = f => path.join(ENGINE_DIR, 'assets', f);
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const APP_MODELS = readJson(A('app_models.json'));
const STD_NOTES = readJson(A('std_notes.json'));
const COLOURS = readJson(A('colours.json'));
const hexv = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));

class StopError extends Error {
  constructor(msgs) { super(msgs.map(m => m.join(': ')).join('\n')); this.msgs = msgs; }
}

const MODELS = fs.readdirSync(path.join(ENGINE_DIR, 'models'))
  .filter(f => f.endsWith('.gapack')).map(f => f.replace('.gapack', ''));

const cache = {};
function loadPack(model) {
  if (typeof model !== 'string' || !MODELS.includes(model)) {
    throw new StopError([['STOP', `No model data for ${model}. Available: ${MODELS.join(', ')}`]]);
  }
  if (cache[model]) return cache[model];
  let pk = GA.unpack(zlib.gunzipSync(fs.readFileSync(path.join(ENGINE_DIR, 'models', model + '.gapack'))));
  if (pk.model.base && pk.model.base !== model) pk = GA.merge(pk, loadPack(pk.model.base));
  else {
    const cams = APP_MODELS[model] && APP_MODELS[model].iso_cams;
    if (cams) Object.assign(pk.model, { iso_cams: cams, iso_cam: cams.iso, iso_size: cams.iso.size });
  }
  return (cache[model] = pk);
}

function recolourIso(bytes, fromHex, toHex) {
  const im = PNG.sync.read(Buffer.from(bytes)), m = hexv(fromHex), t = hexv(toHex), mm = (m[0] + m[1] + m[2]) / 3, d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = (d[i] + d[i + 1] + d[i + 2]) / 3 / mm;
    for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.trunc(l * t[c])));
  }
  return new Uint8Array(PNG.sync.write(im));
}

// the app tints the iso before building (non-Mist Green colours)
function tinted(model, colour) {
  const P = loadPack(model), C = GA.findColour(COLOURS, colour), mist = GA.findColour(COLOURS, 'MSG');
  if (C && C.suffix !== 'MSG' && C.hex && P.img.iso) {
    return Object.assign({}, P, { img: Object.assign({}, P.img, { iso: Object.assign({}, P.img.iso, { bytes: recolourIso(P.img.iso.bytes, mist.hex, C.hex) }) }) });
  }
  return P;
}

const png = f => { const b = fs.readFileSync(A(f)); const p = PNG.sync.read(b); return { bytes: new Uint8Array(b), w: p.width, h: p.height }; };
const ENV = {
  jsPDF, colours: COLOURS,
  fonts: { regular: fs.readFileSync(A('LiberationSans-Regular.ttf')).toString('base64'), bold: fs.readFileSync(A('LiberationSans-Bold.ttf')).toString('base64') },
  logo: png('coerco_logo.png'), stampC: png('stamp_c.png')
};

const perthDate = () => new Date().toLocaleDateString('en-AU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Australia/Perth' });

// app defaults for a hand-written job: standard notes (as the app's notesFor), today's date (Perth)
function withDefaults(j) {
  j = Object.assign({}, j);
  if (!j.notes) {
    j.notes = {
      TANK: [`Tank tag: ${j.tank_tag || 'TK-01'}. Quantity: ${j.qty || 1} off.`, `Cyclone tie-downs: ${String(j.tiedowns || 'not included (client to confirm)').toLowerCase()}.`],
      INSTALLATION: STD_NOTES.INSTALLATION.filter(l => !/sling/i.test(l)),
      'MATERIAL & STANDARDS': STD_NOTES['MATERIAL & STANDARDS']
    };
  }
  if (!j.date) j.date = perthDate();
  return j;
}

// a safe output file name (the job's "out" is only ever used as a name, never a path)
function fileName(job) {
  const raw = String(job.out || [job.drawing_no || job.tank_tag_short || job.model || 'GA', 'Rev' + (job.rev || 'A')].join('_'));
  let n = path.basename(raw).replace(/[^A-Za-z0-9 ._()-]/g, '_').trim() || 'GA_drawing';
  if (!/\.pdf$/i.test(n)) n += '.pdf';
  return n;
}

function asJob(job) {
  if (!job || typeof job !== 'object' || Array.isArray(job)) throw new StopError([['STOP', 'The job must be a JSON object (see the drawing_job_format tool).']]);
  return JSON.parse(JSON.stringify(job)); // plain copy - the engine mutates some fields
}

const isSystem = j => j.kind === 'system';
const modelsOf = j => isSystem(j) ? (j.tanks || []).map(t => t.model) : [j.model];

/** Check a job without drawing: returns [[kind, text], ...] (INFO / MOVED / WARN / STOP). */
function check(job) {
  const J = withDefaults(asJob(job));
  try {
    if (isSystem(J)) {
      if (!Array.isArray(J.tanks) || !J.tanks.length) throw new StopError([['STOP', 'A system job needs a "tanks" list.']]);
      const packs = {}; for (const t of J.tanks) if (!packs[t.model]) packs[t.model] = loadPack(t.model);
      return GA.systemPlan(J, packs).msgs || [];
    }
    return GA.layout(J, loadPack(J.model)).msgs || [];
  } catch (e) {
    if (e.msgs) return e.msgs;
    if (e.stop) return [['STOP', e.message]];
    throw e;
  }
}

/** Build a job: returns {msgs, pdf: Buffer|null, file}. Any STOP means no PDF. */
function build(job) {
  const J = withDefaults(asJob(job));
  const file = fileName(J);
  try {
    let out;
    if (isSystem(J)) {
      if (!Array.isArray(J.tanks) || !J.tanks.length) throw new StopError([['STOP', 'A system job needs a "tanks" list.']]);
      const packs = {}; for (const t of J.tanks) if (!packs[t.model]) packs[t.model] = tinted(t.model, t.colour || J.colour);
      out = GA.buildSystem(J, packs, ENV);
    } else {
      out = GA.build(J, tinted(J.model, J.colour), ENV);
    }
    const msgs = out.msgs || [];
    if (msgs.some(m => m[0] === 'STOP')) return { msgs, pdf: null, file };
    return { msgs, pdf: Buffer.from(out.doc.output('arraybuffer')), file };
  } catch (e) {
    if (e.msgs) return { msgs: e.msgs, pdf: null, file };
    if (e.stop) return { msgs: [['STOP', e.message]], pdf: null, file };
    throw e;
  }
}

/** Render page 1 of a PDF to PNG with poppler's pdftoppm (in the container image). Returns Buffer or null. */
function previewPng(pdf, dpi = 60) {
  return new Promise(resolve => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ga-'));
    const src = path.join(dir, 'in.pdf'); fs.writeFileSync(src, pdf);
    execFile('pdftoppm', ['-png', '-r', String(dpi), '-f', '1', '-l', '1', '-singlefile', src, path.join(dir, 'p')], { timeout: 30000 }, err => {
      let buf = null;
      try { if (!err) buf = fs.readFileSync(path.join(dir, 'p.png')); } catch (_) { /* no preview */ }
      fs.rmSync(dir, { recursive: true, force: true });
      resolve(buf);
    });
  });
}

/** Text of page 1 of a PDF (poppler pdftotext). '' when it can't be read. */
function firstPageText(pdf) {
  return new Promise(resolve => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ga-'));
    const src = path.join(dir, 'in.pdf'); fs.writeFileSync(src, pdf);
    execFile('pdftotext', ['-f', '1', '-l', '1', '-q', src, '-'], { timeout: 30000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
      fs.rmSync(dir, { recursive: true, force: true });
      resolve(err ? '' : String(out || ''));
    });
  });
}

/** Model summaries for list_tank_models. */
function models(range) {
  const out = [];
  for (const m of MODELS) {
    let p;
    try { p = loadPack(m).model; } catch (_) { continue; }
    const r = p.range || (APP_MODELS[m] && APP_MODELS[m].range) || m.replace(/[0-9].*$/, '');
    if (range && String(r).toUpperCase() !== String(range).toUpperCase()) continue;
    out.push({
      model: m, range: r, title: p.title, description: p.desc_line,
      diameter_mm: p.R ? Math.round(p.R * 2) : undefined, side_wall_mm: p.z_wall, overall_height_mm: p.z_tot,
      sg_ratings: p.weights ? Object.keys(p.weights) : undefined,
      standard_lid_mm: p.std_lid, roof_access_bearing: p.roof_access, corrugated: !!p.corrugated,
      elevations: p.views, base_ga: p.base_dwg, status: p.status || 'ready',
      standard_fittings: Array.isArray(p.std_fit) && p.std_fit.length ? p.std_fit : undefined
    });
  }
  const vol = s => parseInt(String(s.model).replace(/^[A-Z]+/, ''), 10) || 0;
  return out.sort((a, b) => vol(a) - vol(b) || a.model.localeCompare(b.model));
}

function colours() { return COLOURS; }
function reference(name) { return fs.readFileSync(path.join(ENGINE_DIR, name), 'utf8'); }

module.exports = { check, build, previewPng, firstPageText, models, colours, reference, modelsOf, fileName, MODELS, ENGINE_VERSION: GA.version };
