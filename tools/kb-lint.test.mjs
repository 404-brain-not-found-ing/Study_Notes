import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runKbLint, parseArgs } from './kb-lint.mjs';

const CLI_PATH = fileURLToPath(new URL('./kb-lint.mjs', import.meta.url));
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TODAY = '2026-12-27';
const DEMO_CONCEPT = '10-domains/demo/wiki/concepts/Demo.md';

function makeTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kb-lint-test-'));
}

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

function withRepo(files, fn) {
  const root = makeTemp();
  try {
    writeFiles(root, files);
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function run(root, overrides = {}) {
  return runKbLint({ root, noGit: true, today: TODAY, ...overrides });
}

function conceptMd(opts = {}) {
  const o = {
    title: 'Demo',
    domain: 'demo',
    type: 'concept',
    truth: 'draft',
    corroboration: 'single',
    sources: '["raw/demo.md"]',
    reviewed: 'false',
    reviewedBy: '""',
    reviewedAt: '""',
    mastery: 'new',
    nextReview: '"2099-01-01"',
    body: '# Demo\n\nBody [extracted]\n',
    ...opts,
  };
  return [
    '---',
    `title: ${o.title}`,
    `domain: ${o.domain}`,
    `type: ${o.type}`,
    `truth: ${o.truth}`,
    `corroboration: ${o.corroboration}`,
    `sources: ${o.sources}`,
    `reviewed: ${o.reviewed}`,
    `reviewed_by: ${o.reviewedBy}`,
    `reviewed_at: ${o.reviewedAt}`,
    `mastery: ${o.mastery}`,
    `next_review: ${o.nextReview}`,
    '---',
    '',
  ].join('\n') + o.body;
}

function validVault(extra = {}) {
  return {
    [DEMO_CONCEPT]: conceptMd(),
    '10-domains/demo/wiki/index.md': '# Demo Wiki Index\n\n- [[Demo|Demo]]\n',
    '10-domains/demo/wiki/log.md': '# Demo Wiki Log\n\n- [[Demo|Demo]]\n',
    ...extra,
  };
}

function withoutLine(text, prefix) {
  return text.split('\n').filter((line) => !line.startsWith(prefix)).join('\n');
}

function rulesOf(issues) {
  return issues.map((i) => i.rule);
}

function hasRule(issues, rule) {
  return issues.some((i) => i.rule === rule);
}

function cli(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: 'utf8',
    windowsHide: true,
  });
}

test('encoding: detects UTF-8 BOM and CRLF on target file types', () => {
  const files = {
    'bom.md': Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('# BOM\n')]),
    'bom.base': Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('filters:\n')]),
    'crlf.json': '{\r\n  "a": 1\r\n}\r\n',
    '.editorconfig': 'root = true\r\n',
    '.gitattributes': '* text=auto\r\n',
    'ok.md': '# OK\n',
  };
  withRepo(files, (root) => {
    const res = run(root);
    assert.equal(res.ok, false);
    const bomFiles = res.errors.filter((e) => e.rule === 'utf8-bom').map((e) => e.file).sort();
    assert.deepEqual(bomFiles, ['bom.base', 'bom.md']);
    const crlfFiles = res.errors.filter((e) => e.rule === 'crlf-eol').map((e) => e.file).sort();
    assert.deepEqual(crlfFiles, ['.editorconfig', '.gitattributes', 'crlf.json']);
  });
});

test('wikilinks: bare link errors, .base link allowed', () => {
  const files = {
    'index.md': '[[Target]]\n[[review-queue.base]]\n',
    'Target.md': '# Target\n',
    'review-queue.base': 'filters:\n',
  };
  withRepo(files, (root) => {
    const res = run(root);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'bare-wikilink');
    assert.equal(res.errors[0].file, 'index.md');
  });
});

test('wikilinks: unescaped table pipe errors, escaped table pipe allowed', () => {
  withRepo({
    'bad.md': '| Col |\n| --- |\n| [[Target|Alias]] |\n',
    'Target.md': '# Target\n',
  }, (root) => {
    const res = run(root);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'unescaped-table-pipe');
    assert.equal(res.errors[0].file, 'bad.md');
  });

  withRepo({
    'good.md': '| Col |\n| --- |\n| [[Target\\|Alias]] |\n',
    'Target.md': '# Target\n',
  }, (root) => {
    const res = run(root);
    assert.deepEqual(res.errors, []);
    assert.equal(res.ok, true);
  });
});

test('wikilinks: links inside code spans and fences are ignored', () => {
  const fence = '```';
  const text = [
    'Inline `[[MissingInline]]` and ``[[MissingDouble]]``.',
    '',
    `${fence}md`,
    '[[MissingFenced]]',
    '| [[Missing|Alias]] |',
    fence,
    '',
  ].join('\n');
  withRepo({ 'index.md': text }, (root) => {
    const res = run(root);
    assert.deepEqual(res.errors, []);
    assert.equal(res.stats.wikilinksChecked, 0);
  });
});

test('wikilinks: broken link fails; shortest-path basename and case-insensitive links pass', () => {
  const files = {
    'index.md': [
      '[[MissingNote|Missing Note]]',
      '[[Tool-Use-Loop|Tool-Use Loop]]',
      '[[tool-use-loop|lowercase alias]]',
      '[[notes/deep/Target|exact path]]',
      '',
    ].join('\n'),
    'notes/deep/Tool-Use-Loop.md': '# Tool-Use Loop\n',
    'notes/deep/Target.md': '# Target\n',
  };
  withRepo(files, (root) => {
    const res = run(root);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'broken-wikilink');
    assert.match(res.errors[0].message, /MissingNote/);
  });
});

test('wikilinks: pure heading self-links are skipped', () => {
  withRepo({ 'index.md': '# Index\n\n[[#Section]]\n[[#Section|Alias]]\n' }, (root) => {
    const res = run(root);
    assert.deepEqual(res.errors, []);
  });
});

test('30-brain principles: 50 lines passes, 51 lines fails', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  withRepo({
    '30-brain/principles/p50.md': lines(50),
    '30-brain/principles/p51.md': lines(51),
  }, (root) => {
    const res = run(root);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'principle-line-limit');
    assert.equal(res.errors[0].file, '30-brain/principles/p51.md');
  });
});

test('concepts: missing frontmatter and missing required field', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/NoFm.md': '# No Frontmatter\n',
    '10-domains/demo/wiki/concepts/MissingField.md': withoutLine(conceptMd(), 'mastery:'),
    '10-domains/demo/wiki/index.md': 'NoFm MissingField\n',
    '10-domains/demo/wiki/log.md': 'NoFm MissingField\n',
  }, (root) => {
    const res = run(root);
    assert.ok(hasRule(res.errors, 'missing-frontmatter'));
    const missingField = res.errors.filter((e) => e.rule === 'missing-frontmatter-field');
    assert.equal(missingField.length, 1);
    assert.match(missingField[0].message, /mastery/);
    assert.equal(missingField[0].file, '10-domains/demo/wiki/concepts/MissingField.md');
  });
});

test('concepts: invalid frontmatter enums', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/BadTruth.md': conceptMd({ title: 'BadTruth', truth: 'confirmed' }),
    '10-domains/demo/wiki/concepts/BadCorrob.md': conceptMd({ title: 'BadCorrob', corroboration: 'solo' }),
    '10-domains/demo/wiki/concepts/BadMastery.md': conceptMd({ title: 'BadMastery', mastery: 'expert' }),
    '10-domains/demo/wiki/index.md': 'BadTruth BadCorrob BadMastery\n',
    '10-domains/demo/wiki/log.md': 'BadTruth BadCorrob BadMastery\n',
  }, (root) => {
    const res = run(root);
    const bad = res.errors.filter((e) => e.rule === 'invalid-frontmatter-enum');
    assert.equal(bad.length, 3);
    assert.deepEqual(bad.map((e) => e.file).sort(), [
      '10-domains/demo/wiki/concepts/BadCorrob.md',
      '10-domains/demo/wiki/concepts/BadMastery.md',
      '10-domains/demo/wiki/concepts/BadTruth.md',
    ]);
  });
});

test('concepts: empty or non-array sources error', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/EmptyArr.md': conceptMd({ title: 'EmptyArr', sources: '[]' }),
    '10-domains/demo/wiki/concepts/NotArr.md': conceptMd({ title: 'NotArr', sources: 'raw/demo.md' }),
    '10-domains/demo/wiki/index.md': 'EmptyArr NotArr\n',
    '10-domains/demo/wiki/log.md': 'EmptyArr NotArr\n',
  }, (root) => {
    const res = run(root);
    const missing = res.errors.filter((e) => e.rule === 'missing-sources');
    assert.equal(missing.length, 2);
  });
});

test('concepts: verified state requires multi/authoritative corroboration and reviewed true', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/VerifiedSingle.md': conceptMd({
      title: 'VerifiedSingle', truth: 'verified', corroboration: 'single',
      reviewed: 'true', reviewedBy: '"Human"', reviewedAt: '"2026-12-27"',
    }),
    '10-domains/demo/wiki/concepts/VerifiedUnreviewed.md': conceptMd({
      title: 'VerifiedUnreviewed', truth: 'verified', corroboration: 'multi_independent',
      reviewed: 'false',
    }),
    '10-domains/demo/wiki/index.md': 'VerifiedSingle VerifiedUnreviewed\n',
    '10-domains/demo/wiki/log.md': 'VerifiedSingle VerifiedUnreviewed\n',
  }, (root) => {
    const res = run(root);
    const bad = res.errors.filter((e) => e.rule === 'invalid-verified-state');
    assert.equal(bad.length, 2);
    assert.deepEqual(res.errors.map((e) => e.rule), ['invalid-verified-state', 'invalid-verified-state']);
  });

  withRepo({
    '10-domains/demo/wiki/concepts/VerifiedOk.md': conceptMd({
      title: 'VerifiedOk', truth: 'verified', corroboration: 'authoritative_primary',
      reviewed: 'true', reviewedBy: '"Human"', reviewedAt: '"2026-12-27"',
    }),
    '10-domains/demo/wiki/index.md': 'VerifiedOk\n',
    '10-domains/demo/wiki/log.md': 'VerifiedOk\n',
  }, (root) => {
    const res = run(root);
    assert.deepEqual(res.errors, []);
    assert.equal(res.ok, true);
  });
});

test('concepts: reviewed true requires reviewed_by and reviewed_at', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/Reviewed.md': conceptMd({
      title: 'Reviewed', reviewed: 'true', reviewedBy: '""', reviewedAt: '""',
    }),
    '10-domains/demo/wiki/index.md': 'Reviewed\n',
    '10-domains/demo/wiki/log.md': 'Reviewed\n',
  }, (root) => {
    const res = run(root);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'missing-review-metadata');
    assert.match(res.errors[0].message, /reviewed_by/);
    assert.match(res.errors[0].message, /reviewed_at/);
  });
});

test('concepts: stale warning and overdue review warning', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/Stale.md': conceptMd({ title: 'Stale', truth: 'stale' }),
    '10-domains/demo/wiki/concepts/Overdue.md': conceptMd({ title: 'Overdue', nextReview: '"2026-12-26"' }),
    '10-domains/demo/wiki/concepts/DueToday.md': conceptMd({ title: 'DueToday', nextReview: '"2026-12-27"' }),
    '10-domains/demo/wiki/concepts/BadDate.md': conceptMd({ title: 'BadDate', nextReview: '"not-a-date"' }),
    '10-domains/demo/wiki/index.md': 'Stale Overdue DueToday BadDate\n',
    '10-domains/demo/wiki/log.md': 'Stale Overdue DueToday BadDate\n',
  }, (root) => {
    const res = run(root);
    assert.deepEqual(res.errors, []);
    assert.equal(res.warnings.filter((w) => w.rule === 'stale-concept').length, 1);
    const overdue = res.warnings.filter((w) => w.rule === 'overdue-review');
    assert.equal(overdue.length, 1);
    assert.equal(overdue[0].file, '10-domains/demo/wiki/concepts/Overdue.md');
  });
});

test('concepts: missing epistemic tag ignores markers inside code spans/fences', () => {
  const fence = '```';
  withRepo({
    '10-domains/demo/wiki/concepts/NoTag.md': conceptMd({ title: 'NoTag', body: '# NoTag\n\nNo tags here.\n' }),
    '10-domains/demo/wiki/concepts/CodeTag.md': conceptMd({ title: 'CodeTag', body: `# CodeTag\n\n\`[extracted]\`\n\n${fence}\n^[inferred]\n${fence}\n` }),
    '10-domains/demo/wiki/concepts/HasTag.md': conceptMd({ title: 'HasTag', body: '# HasTag\n\nFact [extracted]\n' }),
    '10-domains/demo/wiki/index.md': 'NoTag CodeTag HasTag\n',
    '10-domains/demo/wiki/log.md': 'NoTag CodeTag HasTag\n',
  }, (root) => {
    const res = run(root);
    const tagWarnings = res.warnings.filter((w) => w.rule === 'missing-epistemic-tag').map((w) => w.file).sort();
    assert.deepEqual(tagWarnings, [
      '10-domains/demo/wiki/concepts/CodeTag.md',
      '10-domains/demo/wiki/concepts/NoTag.md',
    ]);
  });
});

test('wiki sync: orphan and unlogged concepts', () => {
  withRepo({
    '10-domains/demo/wiki/concepts/Alpha.md': conceptMd({ title: 'Alpha' }),
    '10-domains/demo/wiki/concepts/Beta.md': conceptMd({ title: 'Beta' }),
    '10-domains/demo/wiki/index.md': '# Index\n\n- [[Alpha|Alpha]]\n',
    '10-domains/demo/wiki/log.md': '# Log\n\n- [[Beta|Beta]]\n',
  }, (root) => {
    const res = run(root);
    assert.deepEqual(res.errors, []);
    const orphan = res.warnings.filter((w) => w.rule === 'orphan-concept');
    const unlogged = res.warnings.filter((w) => w.rule === 'unlogged-concept');
    assert.equal(orphan.length, 1);
    assert.equal(orphan[0].file, '10-domains/demo/wiki/concepts/Beta.md');
    assert.equal(unlogged.length, 1);
    assert.equal(unlogged[0].file, '10-domains/demo/wiki/concepts/Alpha.md');
  });
});

test('wiki sync: unresolved ^[ambiguous] outside code spans/fences warns once per occurrence', () => {
  const fence = '```';
  const glossary = [
    '# Glossary',
    '',
    'Open question ^[ambiguous] here',
    '',
    '`^[ambiguous]` in code is ignored',
    fence,
    '^[ambiguous] in fence is ignored',
    fence,
    '',
  ].join('\n');
  withRepo(validVault({ '10-domains/demo/wiki/glossary.md': glossary }), (root) => {
    const res = run(root);
    const ambiguous = res.warnings.filter((w) => w.rule === 'unresolved-ambiguous');
    assert.equal(ambiguous.length, 1);
    assert.equal(ambiguous[0].file, '10-domains/demo/wiki/glossary.md');
    assert.equal(ambiguous[0].line, 3);
  });
});

test('outbox: valid manifest with excludes_brain true passes', () => {
  withRepo({
    'outbox/pack-1/manifest.json': JSON.stringify({
      excludes_brain: true,
      files: ['10-domains/demo/wiki/glossary.md', 'README-for-notebook.md'],
    }),
    'outbox/pack-1/README-for-notebook.md': '# Pack\n',
  }, (root) => {
    const res = run(root, { outbox: path.join(root, 'outbox') });
    assert.deepEqual(res.errors, []);
    assert.equal(res.ok, true);
    assert.equal(res.stats.manifestsChecked, 1);
  });
});

test('outbox: excludes_brain false or missing fails', () => {
  withRepo({
    'outbox/manifest.json': JSON.stringify({ excludes_brain: false, files: [] }),
  }, (root) => {
    const res = run(root, { outbox: path.join(root, 'outbox') });
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'manifest-missing-excludes-brain');
  });
  withRepo({
    'outbox/manifest.json': JSON.stringify({ files: [] }),
  }, (root) => {
    const res = run(root, { outbox: path.join(root, 'outbox') });
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'manifest-missing-excludes-brain');
  });
});

test('outbox: manifest files containing 30-brain segment fail (case/backslash normalized)', () => {
  withRepo({
    'outbox/manifest.json': JSON.stringify({
      excludes_brain: true,
      files: ['30-brain/principles/p.md', 'nested\\30-Brain\\secret.md'],
    }),
  }, (root) => {
    const res = run(root, { outbox: path.join(root, 'outbox') });
    const leaks = res.errors.filter((e) => e.rule === 'brain-in-outbox-manifest');
    assert.equal(leaks.length, 2);
    assert.equal(res.errors.length, 2);
  });
});

test('outbox: invalid manifest JSON fails', () => {
  withRepo({
    'outbox/manifest.json': '{ not valid json',
  }, (root) => {
    const res = run(root, { outbox: path.join(root, 'outbox') });
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].rule, 'invalid-manifest-json');
  });
});

test('outbox: brain-in-outbox-file and missing outbox dir fail closed', () => {
  withRepo({
    'outbox/manifest.json': JSON.stringify({ excludes_brain: true, files: [] }),
    'outbox/30-brain/leak.md': '# Leak\n',
  }, (root) => {
    const res = run(root, { outbox: path.join(root, 'outbox') });
    const leaks = res.errors.filter((e) => e.rule === 'brain-in-outbox-file');
    assert.equal(leaks.length, 1);
    assert.equal(leaks[0].file, 'outbox/30-brain/leak.md');
  });

  withRepo({}, (root) => {
    const res = run(root, { outbox: path.join(root, 'does-not-exist') });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.severity === 'error'));
    assert.ok(res.errors.some((e) => e.rule === 'missing-outbox-dir'));
  });
});

test('git: --no-git skips cleanly outside a repo', () => {
  withRepo(validVault(), (root) => {
    const res = run(root, { noGit: true });
    assert.deepEqual(res.errors, []);
    assert.ok(!res.warnings.some((w) => w.rule.endsWith('-advisory')));
  });
});

test('git: advisory warnings for raw changes and approval fields, skipped with --no-git', () => {
  const root = makeTemp();
  try {
    writeFiles(root, validVault({
      '10-domains/demo/raw/.gitkeep': '',
    }));
    const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
    const init = git(['init', '-q']);
    if (init.error || init.status !== 0) return; // git unavailable in environment
    git(['config', 'core.autocrlf', 'false']);
    git(['add', '-A']);
    const commit = git([
      '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false',
      'commit', '-q', '-m', 'init',
    ]);
    assert.equal(commit.status, 0, commit.stderr);

    fs.writeFileSync(path.join(root, DEMO_CONCEPT), conceptMd({
      title: 'Demo',
      truth: 'verified',
      corroboration: 'multi_independent',
      reviewed: 'true',
      reviewedBy: '"Human"',
      reviewedAt: '"2026-12-27"',
    }));
    const rawFile = path.join(root, '10-domains', 'demo', 'raw', 'source.md');
    fs.writeFileSync(rawFile, '# Raw source\n');

    const res = run(root, { noGit: false });
    assert.deepEqual(res.errors, []);
    const rawWarnings = res.warnings.filter((w) => w.rule === 'raw-modified-advisory');
    assert.equal(rawWarnings.length, 1);
    assert.equal(rawWarnings[0].file, '10-domains/demo/raw/source.md');
    const approvalWarnings = res.warnings.filter((w) => w.rule === 'approval-field-changed-advisory');
    assert.ok(approvalWarnings.length >= 1);
    assert.equal(approvalWarnings[0].file, DEMO_CONCEPT);
    assert.ok(rawWarnings.some((w) => /not a runtime write block/.test(w.message)));
    assert.ok(approvalWarnings.some((w) => /cannot cryptographically prove human approval/.test(w.message)));

    const skipped = run(root, { noGit: true });
    assert.ok(!skipped.warnings.some((w) => w.rule.endsWith('-advisory')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('CLI: exit codes, strict warnings, and parseable JSON output', () => {
  withRepo(validVault(), (root) => {
    const res = cli(['--root', root, '--no-git', '--today', TODAY, '--json']);
    assert.equal(res.status, 0);
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, true);
    assert.deepEqual(json.errors, []);
    assert.deepEqual(json.warnings, []);
    assert.deepEqual(Object.keys(json).sort(), ['errors', 'ok', 'stats', 'warnings']);
  });

  withRepo({
    '10-domains/demo/wiki/concepts/Broken.md': '# Broken\n',
  }, (root) => {
    const res = cli(['--root', root, '--no-git', '--today', TODAY, '--json']);
    assert.equal(res.status, 1);
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, false);
    assert.ok(json.errors.length > 0);
  });

  withRepo({
    '10-domains/demo/wiki/concepts/Stale.md': conceptMd({ title: 'Stale', truth: 'stale' }),
    '10-domains/demo/wiki/index.md': 'Stale\n',
    '10-domains/demo/wiki/log.md': 'Stale\n',
  }, (root) => {
    const normal = cli(['--root', root, '--no-git', '--today', TODAY, '--json']);
    assert.equal(normal.status, 0);
    const normalJson = JSON.parse(normal.stdout);
    assert.deepEqual(normalJson.errors, []);
    assert.equal(normalJson.warnings.filter((w) => w.rule === 'stale-concept').length, 1);

    const strict = cli(['--root', root, '--no-git', '--today', TODAY, '--strict', '--json']);
    assert.equal(strict.status, 1);
    const strictJson = JSON.parse(strict.stdout);
    assert.equal(strictJson.ok, false);
    assert.ok(strictJson.warnings.length > 0);
  });
});

test('parseArgs: parses supported flags and equals syntax', () => {
  const parsed = parseArgs([
    '--root', '/tmp/vault', '--domain', 'demo', '--outbox', '/tmp/outbox',
    '--today', '2026-12-27', '--no-git', '--json', '--strict',
  ]);
  assert.equal(parsed.root, '/tmp/vault');
  assert.equal(parsed.domain, 'demo');
  assert.equal(parsed.outbox, '/tmp/outbox');
  assert.equal(parsed.today, '2026-12-27');
  assert.equal(parsed.noGit, true);
  assert.equal(parsed.json, true);
  assert.equal(parsed.strict, true);

  const eq = parseArgs(['--root=/tmp/v2', '--today=2026-01-02']);
  assert.equal(eq.root, '/tmp/v2');
  assert.equal(eq.today, '2026-01-02');
  assert.equal(eq.noGit, false);

  assert.throws(() => parseArgs(['--unknown']), /Unknown argument/);
  assert.throws(() => parseArgs(['--root']), /Missing value/);
});

test('smoke: real repository passes with zero errors (--no-git --today 2026-12-27)', () => {
  const res = runKbLint({ root: REPO_ROOT, noGit: true, today: TODAY });
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
  assert.ok(res.stats.domainsChecked >= 1);
});
