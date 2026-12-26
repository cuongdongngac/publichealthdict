// Generate offline British English (en-GB) MP3 headword pronunciations via Microsoft Edge Neural TTS.
// Output: site/public/audio/<id>.mp3 (one file per English headword, resumable).
// Usage: npm run gen-audio [-- --limit 10 --voice en-GB-SoniaNeural --concurrency 6 --force --match food]
//   --match <regex>  only (re)generate entries whose English headword matches (case-insensitive)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, SITE_DIR, WORK_DIR, parseArgs } from './lib/config.mjs';
import { readJsonl } from './lib/jsonl.mjs';

const BI_PATH = path.join(DATA_DIR, 'bilingual.jsonl');
const AUDIO_DIR = path.join(SITE_DIR, 'public', 'audio');
const META_PATH = path.join(WORK_DIR, 'audio-manifest.json');
const DEFAULT_VOICE = 'en-GB-SoniaNeural';

// Normalize English headword for clean, natural British English dictionary pronunciation
export function headwordToSpeech(hw) {
  let s = String(hw || '').trim();
  // Explicit overrides for special notations / Roman numerals / initialisms
  const overrides = {
    'Chi-square (χ²)': 'Chi-square',
    'Type I error (Alpha error)': 'Type one error',
    'Type II error (Beta error)': 'Type two error',
    'ABO blood groups': 'A B O blood groups',
    'TNM classification': 'T N M classification',
    'p-value': 'p-value',
    't-distribution': 't-distribution',
    'T-test (t-distribution)': 't-test',
    'R-squared': 'R-squared',
    "Yule's Q": "Yule's Q",
  };
  if (overrides[s]) return overrides[s];

  // Remove parenthetical acronyms or alternate glosses so only the clean headword is spoken
  s = s.replace(/\s*\([^)]*\)/g, '');
  // Replace slash variants ("Bias/ Systematic error") with ", or "
  s = s.replace(/\s*\/\s*/g, ', or ');
  // Normalize whitespace
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function loadMeta() {
  if (!fs.existsSync(META_PATH)) return { voice: DEFAULT_VOICE, items: {} };
  try {
    return JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
  } catch {
    return { voice: DEFAULT_VOICE, items: {} };
  }
}

function saveMeta(meta) {
  fs.mkdirSync(path.dirname(META_PATH), { recursive: true });
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

async function synthesizeWithRetry(tts, outputFormat, text, voice, maxRetries = 4) {
  let lastErr;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await tts.generate(text, voice, { outputFormat, timeout: 20000 });
      const buf = Buffer.from(res.audio);
      if (!buf || buf.length < 256) {
        throw new Error(`Audio buffer too small (${buf?.length ?? 0} bytes)`);
      }
      return buf;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 700 * attempt));
      }
    }
  }
  throw lastErr;
}

async function main() {
  const { flags } = parseArgs();
  const voice = String(flags.voice || DEFAULT_VOICE);
  const concurrency = Math.max(1, Math.min(12, Number(flags.concurrency || 6)));
  const limit = flags.limit ? Number(flags.limit) : Infinity;
  const force = Boolean(flags.force);
  const match = flags.match ? new RegExp(String(flags.match), 'i') : null;

  let EdgeTTS, Constants;
  try {
    ({ EdgeTTS, Constants } = await import('@andresaya/edge-tts'));
  } catch {
    console.error('FATAL: @andresaya/edge-tts not installed in _tools/. Run `npm --prefix _tools install`.');
    process.exit(1);
  }
  const tts = new EdgeTTS();
  const outputFormat = Constants.OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3;

  const records = readJsonl(BI_PATH);
  if (!records.length) {
    console.error('FATAL: data/bilingual.jsonl is empty or missing.');
    process.exit(1);
  }

  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const meta = loadMeta();
  if (!meta.items) meta.items = {};
  if (!match) meta.voice = voice;

  const todo = [];
  let skipped = 0;
  for (const r of records) {
    if (match && !match.test(r.hw)) continue;
    const spoken = headwordToSpeech(r.hw);
    const hash = crypto.createHash('sha1').update(`${voice}|${spoken}`).digest('hex').slice(0, 10);
    const outFile = path.join(AUDIO_DIR, `${r.id}.mp3`);
    const prev = meta.items[r.id];
    if (!force && prev && prev.hash === hash && fs.existsSync(outFile) && fs.statSync(outFile).size >= 256) {
      skipped++;
      continue;
    }
    todo.push({ id: r.id, hw: r.hw, spoken, hash, outFile });
  }

  const batch = todo.slice(0, limit);
  console.log(`gen-audio: voice=${voice} total=${records.length} skipped=${skipped} todo=${batch.length} concurrency=${concurrency}`);
  if (!batch.length) return;

  let done = 0;
  let failed = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < batch.length) {
      const idx = cursor++;
      const item = batch[idx];
      try {
        const buf = await synthesizeWithRetry(tts, outputFormat, item.spoken, voice);
        fs.writeFileSync(item.outFile, buf);
        meta.items[item.id] = { hw: item.hw, spoken: item.spoken, voice, hash: item.hash, bytes: buf.length };
        done++;
        if (done % 25 === 0 || done === batch.length) {
          saveMeta(meta);
          console.log(`  progress: ${done}/${batch.length} (last: ${item.id} "${item.spoken}", ${buf.length} B)`);
        }
      } catch (err) {
        failed++;
        console.error(`  FAIL ${item.id} (${item.hw}): ${err?.message || err}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, batch.length) }, () => worker()));
  saveMeta(meta);

  // Summary stats
  let totalBytes = 0;
  let existingFiles = 0;
  for (const r of records) {
    const f = path.join(AUDIO_DIR, `${r.id}.mp3`);
    if (fs.existsSync(f)) {
      existingFiles++;
      totalBytes += fs.statSync(f).size;
    }
  }
  console.log(
    `gen-audio done: generated=${done} failed=${failed} totalFiles=${existingFiles}/${records.length} totalSize=${(totalBytes / 1024 / 1024).toFixed(2)} MB`
  );
  if (failed > 0) process.exit(1);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
