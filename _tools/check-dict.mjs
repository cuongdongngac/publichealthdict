// Stage 4: Automated 3-group QA check for the built dictionary
// Usage: npm run check
// Group 1: Data integrity, math, images, Vietnamese diacritics.
// Group 2: Book-specific regression guards (add your tricky entries here).
// Group 3: Search behavior (shared dictSearch.mjs) & i18n parity.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, DATA_DIR, SITE_DIR } from './lib/config.mjs';
import { readJsonl } from './lib/jsonl.mjs';
import { search, byLetter, lettersFor, highlight, fold } from '../site/.vitepress/theme/lib/dictSearch.mjs';
import { STRINGS } from '../site/.vitepress/theme/lib/i18n.mjs';

const cfg = loadConfig();
const failures = [];
const assert = (cond, msg) => {
  if (!cond) failures.push(msg);
};

function stripNonProse(html) {
  return String(html || '')
    .replace(/<annotation[\s\S]*?<\/annotation>/g, ' ')
    .replace(/<figure[\s\S]*?<\/figure>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

const sourceRecords = readJsonl(path.join(DATA_DIR, 'source.jsonl'));
const biRecords = readJsonl(path.join(DATA_DIR, 'bilingual.jsonl'));
const entriesJsonPath = path.join(SITE_DIR, 'public', 'data', 'entries.json');
assert(fs.existsSync(entriesJsonPath), 'Missing site/public/data/entries.json — run `npm run build-dict`');

if (!fs.existsSync(entriesJsonPath)) {
  console.error('FAIL: ' + failures.join('; '));
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(entriesJsonPath, 'utf8'));
const entries = data.entries || [];
const checks = cfg.checks || {};

// ---------- Group 1: Data Integrity ----------
assert(entries.length >= (checks.minEntries || 1), `too few entries: ${entries.length}`);
assert(entries.length === biRecords.length, `count mismatch: entries.json=${entries.length} bilingual.jsonl=${biRecords.length}`);
if (!checks.allowUntranslated && sourceRecords.length > 0) {
  assert(
    entries.length === sourceRecords.length,
    `untranslated entries remain: bilingual=${entries.length} source=${sourceRecords.length}`
  );
}
assert(new Set(entries.map((e) => e.id)).size === entries.length, 'duplicate entry ids');
assert(entries.every((e) => e.id && e.hw && e.hw.trim()), 'empty id or hw');
assert(entries.every((e) => stripNonProse(e.en).trim().length > 0), 'empty EN body');
if (!checks.allowUntranslated) {
  assert(entries.every((e) => e.vi && e.vi.trim()), 'missing vi headword');
  assert(entries.every((e) => stripNonProse(e.viBody).trim().length > 0), 'empty VI body');
}

const VI_MARK = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ]/;
const leakedPh = [];
const katexErr = [];
const dollarBlock = [];
const bareCmd = [];
const loneDollarBad = [];
const imgPlaceholders = [];
const missingImgFiles = [];
const longViNoDiacritics = [];
const unbalancedTags = [];

for (const e of entries) {
  const h = (e.en || '') + ' ' + (e.viBody || '');
  const t = stripNonProse(e.en) + ' ' + stripNonProse(e.viBody);

  if (/DICTPH\d+ENDPH|DICTESCDOLLAR|VIEX\d+X/.test(h)) leakedPh.push(e.id);
  if (/katex-error|tex-raw/.test(h)) katexErr.push(e.id);
  if (/\$\$/.test(t)) dollarBlock.push(e.id);
  if (/\\[a-zA-Z]{2,}/.test(t)) bareCmd.push(e.id);
  if (/<!--\s*image\s*-->/i.test(h)) imgPlaceholders.push(e.id);

  // Remaining $ in prose must be currency ($ followed by a digit)
  const tc = t.replace(/\s+/g, '');
  if ([...tc.matchAll(/\$([^\d]|$)/g)].length) loneDollarBad.push(e.id);

  // Verify every /img/... asset exists on disk
  for (const m of h.matchAll(/src="(\/img\/[^"]+)"/g)) {
    const fp = path.join(SITE_DIR, 'public', m[1].slice(1));
    if (!fs.existsSync(fp)) missingImgFiles.push(`${e.id}:${m[1]}`);
  }

  // Long VI body without any Vietnamese diacritics usually means untranslated EN slipped through
  const viPlain = stripNonProse(e.viBody).trim();
  if (!checks.allowUntranslated && viPlain.length > 150 && !VI_MARK.test(viPlain)) {
    longViNoDiacritics.push(e.id);
  }

  // Check balanced <figure>, <table>, <svg>
  for (const tag of ['figure', 'table', 'svg']) {
    const open = (h.match(new RegExp('<' + tag + '[\\s>]', 'g')) || []).length;
    const close = (h.match(new RegExp('</' + tag + '>', 'g')) || []).length;
    if (open !== close) unbalancedTags.push(`${e.id}:${tag}(${open}/${close})`);
  }
}

assert(!leakedPh.length, 'leaked internal placeholders: ' + leakedPh.slice(0, 8).join(','));
assert(!katexErr.length, 'KaTeX render errors: ' + katexErr.slice(0, 8).join(','));
assert(!dollarBlock.length, 'unrendered $$ blocks: ' + dollarBlock.slice(0, 8).join(','));
assert(!bareCmd.length, 'bare LaTeX commands outside math: ' + bareCmd.slice(0, 8).join(','));
assert(!loneDollarBad.length, 'non-currency lone $: ' + loneDollarBad.slice(0, 8).join(','));
assert(!imgPlaceholders.length, 'Docling <!-- image --> placeholder leaked: ' + imgPlaceholders.slice(0, 8).join(','));
assert(!missingImgFiles.length, 'missing image files in site/public/img/: ' + missingImgFiles.slice(0, 8).join(','));
assert(!longViNoDiacritics.length, 'long VI entries without diacritics: ' + longViNoDiacritics.slice(0, 8).join(','));
assert(!unbalancedTags.length, 'unbalanced HTML tags: ' + unbalancedTags.slice(0, 8).join(','));

const katexEntries = entries.filter((e) => /<span class="katex"/.test((e.en || '') + (e.viBody || '')));
if (checks.minKatexEntries > 0) {
  assert(
    katexEntries.length >= checks.minKatexEntries,
    `too few KaTeX entries: ${katexEntries.length} < ${checks.minKatexEntries}`
  );
}
const figEntries = entries.filter((e) => e.fig === 1);
if (checks.requireImages) {
  assert(figEntries.length > 0, 'requireImages=true but no entries have figures');
}
assert(
  fs.existsSync(path.join(SITE_DIR, 'public', 'vendor', 'katex', 'katex.min.css')),
  'Missing offline KaTeX CSS in site/public/vendor/katex/'
);

// ---------- Group 2: Book-specific Regression Guards ----------
const byHw = new Map(entries.map((e) => [e.hw.toLowerCase(), e]));
assert(byHw.get('logistic regression')?.en.includes('class="katex"'), 'logistic regression EN KaTeX missing');
assert(byHw.get('logistic regression')?.viBody.includes('class="katex"'), 'logistic regression VI KaTeX missing');
assert(byHw.get("yule's q")?.en.includes('class="katex"') && byHw.get("yule's q")?.viBody.includes('class="katex"'), "yule's q KaTeX missing");
assert(byHw.get('gantt chart')?.viBody.includes('<table'), 'gantt chart table missing');
assert(byHw.get('odds ratio')?.viBody.includes('<table') && byHw.get('odds ratio')?.viBody.includes('1,48'), 'odds ratio table/calc missing');
assert(byHw.get('sample')?.en.includes('/img/en/population-sample') && byHw.get('sample')?.viBody.includes('/img/vi/population-sample'), 'sample EN/VI separate image paths missing');
assert(byHw.get('box plot (box-and-whisker plot)')?.en.includes('/img/en/box-plot') && byHw.get('box plot (box-and-whisker plot)')?.viBody.includes('/img/vi/box-plot'), 'box plot EN/VI separate image paths missing');
assert(byHw.get('p-value')?.viBody.includes('giả thuyết không') && byHw.get('p-value')?.en.includes('null hypothesis'), 'p-value bilingual definition missing');
assert(byHw.get('action plan')?.en.includes('class="xref"') && byHw.get('action plan')?.viBody.includes('class="xref"'), 'action plan cross-reference missing');
assert(!entries.some((e) => /\*\)/.test(e.viBody)), 'broken italic (*...*) headword markup leaked');
const audioEntries = entries.filter((e) => e.audio);
assert(audioEntries.length === entries.length, `missing EN pronunciation audio: ${audioEntries.length}/${entries.length}`);
const missingAudioFiles = audioEntries.filter((e) => !fs.existsSync(path.join(SITE_DIR, 'public', e.audio.slice(1))));
assert(!missingAudioFiles.length, 'missing audio files on disk: ' + missingAudioFiles.slice(0, 8).map((e) => e.id).join(','));

// ---------- Group 3: Search Behavior, Multi-Script Bands & i18n Parity ----------
const srcLang = cfg.sourceLang || 'en';
const tgtLang = cfg.targetLang || 'vi';
const srcAlpha = Array.isArray(cfg.sourceAlphabet) ? cfg.sourceAlphabet : null;
const tgtAlpha = Array.isArray(cfg.targetAlphabet) ? cfg.targetAlphabet : null;

const sampleSrc = entries.find((e) => /\p{L}{3,}/u.test(e.hw)) || entries[0];
if (sampleSrc) {
  const prefix = [...sampleSrc.hw].slice(0, Math.min(4, [...sampleSrc.hw].length)).join('');
  const rSrc = search(entries, prefix, 'src', 20, srcLang);
  assert(rSrc.some((e) => e.id === sampleSrc.id), `source prefix search failed for "${prefix}"`);
  const srcLetters = lettersFor(entries, 'src', srcLang, srcAlpha);
  assert(srcLetters.length > 0, 'source letter band empty');
  const firstLetterList = byLetter(entries, 'src', srcLetters[0], srcLang, srcAlpha);
  assert(firstLetterList.length > 0, 'byLetter src returned empty');
  // Catch accidental script mismatch (e.g. Cyrillic entries all dumped into '#')
  const nonHash = srcLetters.filter((l) => l !== '#');
  assert(nonHash.length > 0, `source letter band only has "#" — check sourceLang="${srcLang}" / sourceAlphabet`);
}

const sampleVi = entries.find((e) => VI_MARK.test(e.vi || '')) || entries.find((e) => e.vi);
if (sampleVi) {
  const qFolded = fold(sampleVi.vi).slice(0, Math.min(10, fold(sampleVi.vi).length)).trim();
  if (qFolded) {
    const rVi = search(entries, qFolded, 'vi', 20, tgtLang);
    assert(rVi.some((e) => e.id === sampleVi.id), `accent-insensitive VI search failed for "${qFolded}"`);
    const hl = highlight(sampleVi.vi, qFolded);
    assert(hl.includes('<mark>'), `highlight failed for "${sampleVi.vi}" / "${qFolded}"`);
  }
  const viLetters = lettersFor(entries, 'vi', tgtLang, tgtAlpha);
  assert(viLetters.some((l) => l !== '#'), 'VI letter band only has "#"');
}

const kv = Object.keys(STRINGS.vi).sort();
const ks = Object.keys(STRINGS.src).sort();
assert(JSON.stringify(kv) === JSON.stringify(ks), `i18n key mismatch: vi=${kv.length} src=${ks.length}`);

// ---------- Report ----------
if (failures.length) {
  console.error(`FAIL (${failures.length})`);
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log(
  `PASS entries=${entries.length} katex=${katexEntries.length} figures=${figEntries.length} groups=3/3`
);
