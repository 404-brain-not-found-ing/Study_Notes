#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['.git', '.obsidian', 'node_modules']);

const REQUIRED_FM_FIELDS = [
  'title', 'domain', 'type', 'truth', 'corroboration',
  'sources', 'reviewed', 'mastery', 'next_review',
];
const TRUTH_VALUES = new Set(['draft', 'verified', 'stale', 'deprecated']);
const CORROBORATION_VALUES = new Set(['single', 'multi_independent', 'authoritative_primary']);
const MASTERY_VALUES = new Set(['new', 'learning', 'shaky', 'solid', 'mastered']);

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

function relPosix(from, to) {
  return toPosix(path.relative(from, to) || '.');
}

function localToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseArgs(argv = []) {
  const opts = {
    root: DEFAULT_ROOT,
    domain: null,
    outbox: null,
    today: localToday(),
    noGit: false,
    json: false,
    strict: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    if (arg === '--no-git') { opts.noGit = true; continue; }
    if (arg === '--json') { opts.json = true; continue; }
    if (arg === '--strict') { opts.strict = true; continue; }
    let flag = arg;
    let value;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      flag = arg.slice(0, eq);
      value = arg.slice(eq + 1);
    }
    if (flag === '--root' || flag === '--domain' || flag === '--outbox' || flag === '--today') {
      if (value === undefined) {
        i++;
        if (i >= argv.length) throw new Error(`Missing value for ${flag}`);
        value = String(argv[i]);
      }
      if (flag === '--root') opts.root = value;
      else if (flag === '--domain') opts.domain = value;
      else if (flag === '--outbox') opts.outbox = value;
      else if (flag === '--today') opts.today = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function walkFiles(rootDir, skipDirs = SKIP_DIRS) {
  const files = [];
  const visit = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => compareStrings(a.name, b.name));
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (skipDirs && skipDirs.has(entry.name.toLowerCase())) continue;
        visit(abs);
      } else if (entry.isFile()) {
        files.push({ abs, rel: relPosix(rootDir, abs), name: entry.name });
      }
    }
  };
  visit(rootDir);
  return files;
}

function maskInlineCode(line) {
  const chars = line.split('');
  let i = 0;
  while (i < chars.length) {
    if (chars[i] !== '`') { i++; continue; }
    const start = i;
    let n = 0;
    while (i + n < chars.length && chars[i + n] === '`') n++;
    let j = i + n;
    let closeEnd = -1;
    while (j < chars.length) {
      if (chars[j] === '`') {
        let m = 0;
        while (j + m < chars.length && chars[j + m] === '`') m++;
        if (m === n) { closeEnd = j + m; break; }
        j += m;
      } else {
        j++;
      }
    }
    if (closeEnd !== -1) {
      for (let k = start; k < closeEnd; k++) chars[k] = ' ';
      i = closeEnd;
    } else {
      i = start + n;
    }
  }
  return chars.join('');
}

function maskCodeText(text) {
  const lines = text.split('\n');
  let fence = null;
  const maskedLines = lines.map((line) => {
    if (fence) {
      const close = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
        fence = null;
      }
      return ' '.repeat(line.length);
    }
    const open = line.match(/^\s*(`{3,}|~{3,})/);
    if (open) {
      fence = { char: open[1][0], len: open[1].length };
      return ' '.repeat(line.length);
    }
    return maskInlineCode(line);
  });
  return { maskedLines, maskedText: maskedLines.join('\n') };
}

function buildVaultIndex(files) {
  const paths = new Set();
  const basenames = new Set();
  for (const f of files) {
    const rel = f.rel.toLowerCase();
    paths.add(rel);
    const base = path.posix.basename(rel);
    basenames.add(base);
    if (base.endsWith('.md')) basenames.add(base.slice(0, -3));
  }
  return { paths, basenames };
}

function setHasWithMd(set, candidate) {
  if (!candidate) return false;
  if (set.has(candidate)) return true;
  if (!candidate.endsWith('.md') && set.has(candidate + '.md')) return true;
  return false;
}

function resolvableWikilinkTarget(target, currentRel, vaultIndex) {
  const normTarget = path.posix.normalize(toPosix(target).replace(/^\.\//, ''));
  const lowerTarget = normTarget.toLowerCase();
  if (setHasWithMd(vaultIndex.paths, lowerTarget)) return true;
  const currentDir = path.posix.dirname(toPosix(currentRel));
  const relCand = path.posix.normalize(path.posix.join(currentDir, normTarget)).toLowerCase();
  if (!relCand.startsWith('../') && relCand !== '..' && setHasWithMd(vaultIndex.paths, relCand)) return true;
  const base = path.posix.basename(normTarget).toLowerCase();
  if (vaultIndex.basenames.has(base)) return true;
  if (!base.endsWith('.md') && vaultIndex.basenames.has(base + '.md')) return true;
  return false;
}

function parseDoubleQuoted(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'string') return parsed;
  } catch { /* fall through */ }
  return raw.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

function parsePrimitiveValue(raw) {
  const v = raw.trim();
  if (v === '') return '';
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return parseDoubleQuoted(v);
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'").replace(/\\'/g, "'");
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

function splitTopLevelCommas(inner) {
  const tokens = [];
  let current = '';
  let quote = null;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && quote === '"' && i + 1 < inner.length) {
        current += inner[++i];
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && inner[i + 1] === "'") {
          current += inner[++i];
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === '[') { depth++; current += ch; continue; }
    if (ch === ']') { depth = Math.max(0, depth - 1); current += ch; continue; }
    if (ch === ',' && depth === 0) { tokens.push(current); current = ''; continue; }
    current += ch;
  }
  tokens.push(current);
  return tokens;
}

function parseFrontmatterValue(raw) {
  const v = raw.trim();
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1);
    const result = [];
    for (const token of splitTopLevelCommas(inner)) {
      if (token.trim() === '') continue;
      result.push(parsePrimitiveValue(token));
    }
    return result;
  }
  return parsePrimitiveValue(v);
}

function parseFrontmatter(text) {
  const cleanText = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const lines = cleanText.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const noFm = { hasFrontmatter: false, data: {}, keyLines: {}, bodyText: cleanText, bodyStartLine: 1 };
  if (!/^---\s*$/.test((lines[0] ?? '').trim())) return noFm;
  let closeIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^---\s*$/.test(lines[i])) { closeIdx = i; break; }
  }
  if (closeIdx === -1) return noFm;
  const data = {};
  const keyLines = {};
  for (let i = 1; i < closeIdx; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = line.match(/^([^:\s][^:]*?)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    data[key] = parseFrontmatterValue(match[2]);
    keyLines[key] = i + 1;
  }
  return {
    hasFrontmatter: true,
    data,
    keyLines,
    bodyText: lines.slice(closeIdx + 1).join('\n'),
    bodyStartLine: closeIdx + 2,
  };
}

function has30BrainSegment(value) {
  const normalized = String(value).replace(/\\/g, '/');
  return normalized.split('/').some((seg) => seg.toLowerCase() === '30-brain');
}

function checkEncoding(file, addIssue) {
  const buf = fs.readFileSync(file.abs);
  const hasBom = buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF;
  const hasCr = buf.includes(0x0D);
  if (hasBom) addIssue('error', 'utf8-bom', file.rel, 1, `File starts with a UTF-8 BOM: ${file.rel}`);
  if (hasCr) addIssue('error', 'crlf-eol', file.rel, 1, `File contains CR (CRLF) line endings; expected LF: ${file.rel}`);
}

function checkWikilinks(file, text, vaultIndex, addIssue, stats) {
  const originalLines = text.split('\n');
  const { maskedLines } = maskCodeText(text);
  const linkRe = /\[\[([^\[\]\n]+)\]\]/g;
  for (let i = 0; i < maskedLines.length; i++) {
    const clean = maskedLines[i];
    if (!clean.includes('[[')) continue;
    const tableLine = /^\s*\|/.test(originalLines[i] ?? '');
    linkRe.lastIndex = 0;
    let match;
    while ((match = linkRe.exec(clean)) !== null) {
      stats.wikilinksChecked++;
      const content = match[1];
      const pipeIndex = content.indexOf('|');
      const hasPipe = pipeIndex !== -1;
      let targetPart = hasPipe ? content.slice(0, pipeIndex) : content;
      if (targetPart.endsWith('\\')) targetPart = targetPart.slice(0, -1);
      const anchorIdx = targetPart.indexOf('#');
      const target = (anchorIdx === -1 ? targetPart : targetPart.slice(0, anchorIdx)).trim();
      if (target === '') continue;

      if (tableLine) {
        for (let j = 0; j < content.length; j++) {
          if (content[j] === '|' && (j === 0 || content[j - 1] !== '\\')) {
            addIssue('error', 'unescaped-table-pipe', file.rel, i + 1, `Wikilink "[[${content}]]" in table uses unescaped "|" (escape as "\\|")`);
            break;
          }
        }
      }

      if (!hasPipe && !target.toLowerCase().endsWith('.base')) {
        addIssue('error', 'bare-wikilink', file.rel, i + 1, `Bare wikilink "[[${content}]]" lacks "|" alias separator`);
      }

      if (!resolvableWikilinkTarget(target, file.rel, vaultIndex)) {
        addIssue('error', 'broken-wikilink', file.rel, i + 1, `Broken wikilink target "${target}" in "[[${content}]]"`);
      }
    }
  }
}

function checkConcept(file, text, addIssue, today) {
  const fm = parseFrontmatter(text);
  if (!fm.hasFrontmatter) {
    addIssue('error', 'missing-frontmatter', file.rel, 1, 'Concept is missing YAML frontmatter delimited by ---');
  } else {
    const { data, keyLines } = fm;
    const has = (k) => Object.prototype.hasOwnProperty.call(data, k);
    for (const field of REQUIRED_FM_FIELDS) {
      if (!has(field)) {
        addIssue('error', 'missing-frontmatter-field', file.rel, 1, `Missing required frontmatter field: ${field}`);
      }
    }
    for (const [field, allowed] of [['truth', TRUTH_VALUES], ['corroboration', CORROBORATION_VALUES], ['mastery', MASTERY_VALUES]]) {
      if (has(field) && !allowed.has(data[field])) {
        addIssue('error', 'invalid-frontmatter-enum', file.rel, keyLines[field] ?? 1, `Invalid ${field} value "${String(data[field])}"; expected one of: ${[...allowed].join(', ')}`);
      }
    }
    if (!Array.isArray(data.sources) || data.sources.length === 0) {
      addIssue('error', 'missing-sources', file.rel, keyLines.sources ?? 1, 'Frontmatter "sources" must be a non-empty array');
    }
    if (data.truth === 'verified') {
      const corrobOk = data.corroboration === 'multi_independent' || data.corroboration === 'authoritative_primary';
      if (!(corrobOk && data.reviewed === true)) {
        addIssue('error', 'invalid-verified-state', file.rel, keyLines.truth ?? 1, 'truth: verified requires corroboration multi_independent|authoritative_primary and reviewed: true');
      }
    }
    if (data.reviewed === true) {
      const missing = [];
      let line = keyLines.reviewed ?? 1;
      if (typeof data.reviewed_by !== 'string' || data.reviewed_by.trim() === '') {
        missing.push('reviewed_by');
        line = keyLines.reviewed_by ?? line;
      }
      if (typeof data.reviewed_at !== 'string' || data.reviewed_at.trim() === '') {
        missing.push('reviewed_at');
        line = keyLines.reviewed_at ?? line;
      }
      if (missing.length > 0) {
        addIssue('error', 'missing-review-metadata', file.rel, line, `reviewed: true requires non-empty ${missing.join(' and ')}`);
      }
    }
    if (data.truth === 'stale') {
      addIssue('warning', 'stale-concept', file.rel, keyLines.truth ?? 1, 'Concept truth is marked stale');
    }
    if (typeof data.next_review === 'string' && data.next_review.trim() !== '') {
      const nr = data.next_review.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(nr) && nr < today) {
        addIssue('warning', 'overdue-review', file.rel, keyLines.next_review ?? 1, `Concept review is overdue (next_review: ${nr}, today: ${today})`);
      }
    }
  }

  const { maskedText } = maskCodeText(fm.bodyText);
  const hasTag = maskedText.includes('[extracted]') || maskedText.includes('^[inferred]') || maskedText.includes('^[ambiguous]');
  if (!hasTag) {
    addIssue('warning', 'missing-epistemic-tag', file.rel, fm.bodyStartLine ?? 1, 'Concept body has no epistemic tag ([extracted], ^[inferred], ^[ambiguous]) outside code spans/fences');
  }
}

function checkDomains(root, domainFilter, addIssue, stats, today) {
  const domainsDir = path.join(root, '10-domains');
  let domains = [];
  try {
    domains = fs.readdirSync(domainsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort(compareStrings);
  } catch {
    domains = [];
  }
  if (domainFilter) domains = domains.filter((d) => d === domainFilter);
  stats.domainsChecked = domains.length;

  for (const domain of domains) {
    const domainAbs = path.join(domainsDir, domain);
    const wikiDir = path.join(domainAbs, 'wiki');
    const conceptsDir = path.join(wikiDir, 'concepts');
    let conceptFiles = [];
    try {
      conceptFiles = fs.readdirSync(conceptsDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
        .map((e) => {
          const abs = path.join(conceptsDir, e.name);
          return { abs, rel: relPosix(root, abs), name: e.name };
        })
        .sort((a, b) => compareStrings(a.name, b.name));
    } catch {
      conceptFiles = [];
    }
    stats.conceptsChecked += conceptFiles.length;

    for (const cf of conceptFiles) {
      const text = fs.readFileSync(cf.abs, 'utf8');
      checkConcept(cf, text, addIssue, today);
    }

    const readIfExists = (p) => {
      try { return fs.readFileSync(p, 'utf8'); } catch { return ''; }
    };
    const indexText = readIfExists(path.join(wikiDir, 'index.md')).toLowerCase();
    const logText = readIfExists(path.join(wikiDir, 'log.md')).toLowerCase();
    for (const cf of conceptFiles) {
      const basename = cf.name.replace(/\.md$/i, '');
      const needle = basename.toLowerCase();
      if (!indexText.includes(needle)) {
        addIssue('warning', 'orphan-concept', cf.rel, 1, `Concept "${basename}" is not linked or mentioned in wiki/index.md`);
      }
      if (!logText.includes(needle)) {
        addIssue('warning', 'unlogged-concept', cf.rel, 1, `Concept "${basename}" is not linked or mentioned in wiki/log.md`);
      }
    }

    const wikiFiles = walkFiles(wikiDir, null).filter((f) => f.name.toLowerCase().endsWith('.md'));
    for (const wf of wikiFiles) {
      const text = readIfExists(wf.abs);
      const { maskedLines } = maskCodeText(text);
      const rel = relPosix(root, wf.abs);
      for (let i = 0; i < maskedLines.length; i++) {
        const re = /\^\[ambiguous\]/g;
        while (re.exec(maskedLines[i]) !== null) {
          addIssue('warning', 'unresolved-ambiguous', rel, i + 1, 'Unresolved ambiguity marker ^[ambiguous]');
        }
      }
    }
  }
}

function checkOutbox(root, outboxDir, addIssue, stats) {
  let exists = false;
  try {
    exists = fs.existsSync(outboxDir) && fs.statSync(outboxDir).isDirectory();
  } catch {
    exists = false;
  }
  if (!exists) {
    addIssue('error', 'missing-outbox-dir', relPosix(root, outboxDir), 1, `Outbox directory does not exist (fail-closed): ${outboxDir}`);
    return;
  }
  const files = walkFiles(outboxDir, null);
  for (const f of files) {
    const innerRel = relPosix(outboxDir, f.abs);
    if (has30BrainSegment(innerRel)) {
      addIssue('error', 'brain-in-outbox-file', relPosix(root, f.abs), 1, `Outbox contains a path under 30-brain/: ${innerRel}`);
    }
  }
  const manifests = files.filter((f) => f.name.toLowerCase() === 'manifest.json');
  for (const mf of manifests) {
    stats.manifestsChecked++;
    const rel = relPosix(root, mf.abs);
    let text;
    try {
      text = fs.readFileSync(mf.abs, 'utf8');
    } catch (err) {
      addIssue('error', 'invalid-manifest-json', rel, 1, `Unable to read manifest.json: ${err.message}`);
      continue;
    }
    let manifest;
    try {
      manifest = JSON.parse(text);
    } catch (err) {
      addIssue('error', 'invalid-manifest-json', rel, 1, `Invalid JSON in manifest.json: ${err.message}`);
      continue;
    }
    const isObj = manifest !== null && typeof manifest === 'object' && !Array.isArray(manifest);
    if (!isObj || manifest.excludes_brain !== true) {
      addIssue('error', 'manifest-missing-excludes-brain', rel, 1, 'manifest.excludes_brain must be boolean true');
    }
    if (isObj && Array.isArray(manifest.files)) {
      for (const entry of manifest.files) {
        if (typeof entry === 'string' && has30BrainSegment(entry)) {
          addIssue('error', 'brain-in-outbox-manifest', rel, 1, `manifest.files contains a 30-brain/ path: ${entry}`);
        }
      }
    }
  }
}

function runGit(root, args) {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (res.error || res.status !== 0) return null;
  return res.stdout ?? '';
}

function parsePorcelainPath(line) {
  let p = line.slice(3);
  if (p.includes(' -> ')) p = p.split(' -> ').pop();
  if (p.startsWith('"') && p.endsWith('"')) {
    try { p = JSON.parse(p); } catch { p = p.slice(1, -1); }
  }
  return toPosix(p).trim();
}

function checkGit(root, addIssue) {
  const statusOut = runGit(root, ['status', '--porcelain']);
  if (statusOut === null) return; // outside git repo or git unavailable

  const rawRe = /^10-domains\/.+\/raw\/(?!\.gitkeep$)/;
  for (const line of statusOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const changedPath = parsePorcelainPath(line);
    if (rawRe.test(changedPath)) {
      addIssue('warning', 'raw-modified-advisory', changedPath, 1, `Changed or untracked raw/ path (advisory detection only, not a runtime write block): ${changedPath}`);
    }
  }

  const diffOut = runGit(root, ['diff', '-U0']);
  if (diffOut === null) return;
  const approvalRe = /^\+(?!\+\+)\s*(?:reviewed\s*:\s*true|truth\s*:\s*verified)\b/;
  let currentFile = null;
  let newLine = 0;
  for (const line of diffOut.split(/\r?\n/)) {
    if (line.startsWith('+++ ')) {
      let p = line.slice(4).trim();
      if (p === '/dev/null') {
        currentFile = null;
      } else {
        if (p.startsWith('"') && p.endsWith('"')) {
          try { p = JSON.parse(p); } catch { p = p.slice(1, -1); }
        }
        currentFile = toPosix(p).replace(/^b\//, '');
      }
      continue;
    }
    if (line.startsWith('--- ')) continue;
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) { newLine = Number(hunk[1]); continue; }
    if (!currentFile) continue;
    if (line.startsWith('+')) {
      if (approvalRe.test(line)) {
        addIssue('warning', 'approval-field-changed-advisory', currentFile, newLine, `Added approval-related field "${line.slice(1).trim()}" (advisory only; repo-local fields cannot cryptographically prove human approval)`);
      }
      newLine++;
    } else if (line.startsWith(' ')) {
      newLine++;
    }
  }
}

function sortIssues(arr) {
  return arr.sort((a, b) => {
    const f = compareStrings(a.file, b.file);
    if (f !== 0) return f;
    if (a.line !== b.line) return a.line - b.line;
    const r = compareStrings(a.rule, b.rule);
    if (r !== 0) return r;
    return compareStrings(a.message, b.message);
  });
}

export function runKbLint(options = {}) {
  const root = path.resolve(options.root ?? DEFAULT_ROOT);
  const today = options.today ? String(options.today) : localToday();
  const domainFilter = options.domain ? String(options.domain) : null;
  const outboxRaw = options.outbox !== undefined && options.outbox !== null ? String(options.outbox) : '';
  const outboxDir = outboxRaw ? path.resolve(outboxRaw) : null;
  const noGit = Boolean(options.noGit);
  const strict = Boolean(options.strict);

  const errors = [];
  const warnings = [];
  const stats = {
    filesScanned: 0,
    markdownFiles: 0,
    wikilinksChecked: 0,
    conceptsChecked: 0,
    domainsChecked: 0,
    manifestsChecked: 0,
    errors: 0,
    warnings: 0,
  };

  const addIssue = (severity, rule, file, line, message) => {
    const issue = {
      severity,
      rule,
      file: toPosix(file),
      line: Number.isInteger(line) && line > 0 ? line : 1,
      message,
    };
    if (severity === 'error') errors.push(issue);
    else warnings.push(issue);
  };

  const files = walkFiles(root, SKIP_DIRS);
  stats.filesScanned = files.length;
  const vaultIndex = buildVaultIndex(files);

  for (const file of files) {
    const lower = file.name.toLowerCase();
    const isMd = lower.endsWith('.md');
    const isEncodingTarget = isMd || lower.endsWith('.base') || lower.endsWith('.json')
      || lower === '.editorconfig' || lower === '.gitattributes';
    if (isEncodingTarget) checkEncoding(file, addIssue);
    if (isMd) {
      stats.markdownFiles++;
      const text = fs.readFileSync(file.abs, 'utf8');
      checkWikilinks(file, text, vaultIndex, addIssue, stats);
      if (/^30-brain\/principles\/.+\.md$/.test(file.rel.toLowerCase())) {
        const stripped = text.endsWith('\n') ? text.slice(0, -1) : text;
        const lineCount = stripped.split('\n').length;
        if (lineCount > 50) {
          addIssue('error', 'principle-line-limit', file.rel, 51, `Principle file has ${lineCount} lines; maximum is 50`);
        }
      }
    }
  }

  checkDomains(root, domainFilter, addIssue, stats, today);

  if (outboxDir) checkOutbox(root, outboxDir, addIssue, stats);
  if (!noGit) checkGit(root, addIssue);

  sortIssues(errors);
  sortIssues(warnings);
  stats.errors = errors.length;
  stats.warnings = warnings.length;
  const ok = errors.length === 0 && (!strict || warnings.length === 0);
  return { ok, errors, warnings, stats };
}

function formatTextResult(result) {
  const lines = [];
  for (const issue of [...result.errors, ...result.warnings]) {
    lines.push(`${issue.severity.toUpperCase()} [${issue.rule}] ${issue.file}:${issue.line} ${issue.message}`);
  }
  lines.push(`kb-lint: ${result.ok ? 'OK' : 'FAILED'} (${result.errors.length} error(s), ${result.warnings.length} warning(s))`);
  return lines.join('\n');
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const entry = path.resolve(process.argv[1]);
  const self = path.resolve(__filename);
  if (process.platform === 'win32') return entry.toLowerCase() === self.toLowerCase();
  return entry === self;
}

if (isMainModule()) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const result = runKbLint(args);
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else console.log(formatTextResult(result));
    process.exitCode = result.ok ? 0 : 1;
  } catch (err) {
    console.error(`kb-lint: ${err.message}`);
    process.exitCode = 2;
  }
}
