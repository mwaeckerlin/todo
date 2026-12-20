import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cycle, atomic, changedSince } from './cycle.mjs';

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'todo-cycle-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls = [], failures = new Set();
  const cases = ['a', 'b', 'c', 'd'].map(id => ({ id, requires: id === 'c' ? ['b'] : [], definition: id, run: () => { calls.push(id); return !failures.has(id); } }));
  return { file: path.join(directory, 'run.json'), calls, failures, cases };
}

test('F9 continues independent cases, repairs only failures and catches up only tests not yet green on the final source', async t => {
  const f = fixture(t);
  f.failures.add('b');
  const first = await new Cycle(f.file, f.cases, 'local', {}, 'source-1').run();
  assert.deepEqual(f.calls, ['a', 'b', 'd']);
  assert.equal(first.failed, 1);
  assert.equal(first.blocked, 1);
  f.failures.clear(); f.calls.length = 0;
  const repaired = await new Cycle(f.file, f.cases, 'local', { 'no-final': true }, 'source-2').run();
  assert.deepEqual(f.calls, ['b', 'c']);
  assert.equal(repaired.approved, false);
  f.calls.length = 0;
  // b and c passed on source-2 in the repair; the catch-up runs only a and d, which passed on source-1.
  const final = await new Cycle(f.file, f.cases, 'local', {}, 'source-2').run();
  assert.deepEqual(f.calls, ['a', 'd']);
  assert.equal(final.approved, true);
  assert.equal(final.passed, 4);
  assert.ok(['a', 'b', 'c', 'd'].every(id => JSON.parse(readFileSync(f.file)).passed[id].source === 'source-2'));
  f.calls.length = 0;
  assert.equal((await new Cycle(f.file, f.cases, 'local', {}, 'source-2').run()).approved, true);
  assert.deepEqual(f.calls, []);
});

test('F9 the command line repairs, catches up and resumes a nested journal in exact order', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'todo-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bin = path.join(directory, 'bin'), repository = path.join(directory, 'repository');
  mkdirSync(bin); mkdirSync(repository);
  // A fake cargo in PATH lists the tests a to d and records each run; a test named in `fail` fails.
  writeFileSync(path.join(bin, 'cargo'), [
    '#!/usr/bin/env node',
    "const fs = require('node:fs'), path = require('node:path'), here = path.dirname(process.argv[1]), args = process.argv.slice(2);",
    "if (args.includes('--list')) { console.log(['a', 'b', 'c', 'd'].map(name => `${name}: test`).join('\\n')); process.exit(0); }",
    "fs.appendFileSync(path.join(here, 'calls'), `${args[2]}\\n`);",
    "if (fs.existsSync(path.join(here, 'edit')) && fs.readFileSync(path.join(here, 'edit'), 'utf8') === args[2]) fs.appendFileSync('source.txt', ' edited');",
    "const fail = fs.existsSync(path.join(here, 'fail')) ? fs.readFileSync(path.join(here, 'fail'), 'utf8').split('\\n') : [];",
    'process.exit(fail.includes(args[2]) ? 1 : 0);'
  ].join('\n'), { mode: 0o755 });
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repository }).status, 0);
  writeFileSync(path.join(repository, 'source.txt'), 'one'); writeFileSync(path.join(repository, '.gitignore'), 'cycles/\nfrontend/dist/\n');
  const dist = path.join(repository, 'frontend', 'dist');
  mkdirSync(path.join(dist, 'pkg'), { recursive: true });
  // Fake cargo needs the frontend readiness files without their compiled contents.
  writeFileSync(path.join(dist, 'index.html'), '');
  writeFileSync(path.join(dist, 'pkg', 'mrw_ui.js'), '');
  const entry = fileURLToPath(new URL('./entry.mjs', import.meta.url));
  const base = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('TODO_TEST_')));
  const cli = (journal, args = [], extra = {}) => {
    rmSync(path.join(bin, 'calls'), { force: true });
    const result = spawnSync(process.execPath, [entry, 'backend', '--journal', journal, ...args], { cwd: repository, encoding: 'utf8', env: { ...base, PATH: `${bin}${path.delimiter}${base.PATH}`, ...extra } });
    const calls = existsSync(path.join(bin, 'calls')) ? readFileSync(path.join(bin, 'calls'), 'utf8').split('\n').filter(Boolean) : [];
    return { status: result.status, calls, output: result.stdout + result.stderr };
  };
  const failing = name => writeFileSync(path.join(bin, 'fail'), name);

  failing('b');
  let run = cli('cycles/plain.json');
  assert.deepEqual([run.status, run.calls], [1, ['a', 'b', 'c', 'd']], run.output);
  writeFileSync(path.join(repository, 'source.txt'), 'two'); failing('');
  run = cli('cycles/plain.json', ['--no-final']);
  assert.deepEqual([run.status, run.calls], [0, ['b']], run.output);
  run = cli('cycles/plain.json');
  assert.deepEqual([run.status, run.calls], [0, ['a', 'c', 'd']], run.output);
  run = cli('cycles/plain.json');
  assert.deepEqual([run.status, run.calls], [0, []], run.output);

  // A source edit while the tests run leaves the run unapproved and fails it.
  writeFileSync(path.join(bin, 'edit'), 'b');
  run = cli('cycles/edited.json');
  assert.deepEqual([run.status, run.calls], [1, ['a', 'b', 'c', 'd']], run.output);
  assert.notEqual(JSON.parse(readFileSync(path.join(repository, 'cycles/edited.json'))).phase, 'done');
  // The failed case names the file that changed while it ran.
  assert.match(JSON.parse(readFileSync(path.join(repository, 'cycles/edited.json'))).attempts.find(attempt => attempt.id === 'rust:b').errors[0], /changed while the test ran: source\.txt;/);
  rmSync(path.join(bin, 'edit'));

  // A child journal driven by the parent runner keeps its repaired passes when the parent starts its final generation.
  failing('c');
  run = cli('cycles/child.json', [], { TODO_TEST_PARENT: '1', TODO_TEST_PHASE: 'initial', TODO_TEST_GENERATION: 'g1' });
  assert.deepEqual([run.status, run.calls], [1, ['a', 'b', 'c', 'd']], run.output);
  failing('');
  run = cli('cycles/child.json', [], { TODO_TEST_PARENT: '1', TODO_TEST_PHASE: 'final', TODO_TEST_GENERATION: 'g2' });
  assert.deepEqual([run.status, run.calls], [0, ['c']], run.output);
  assert.equal(JSON.parse(readFileSync(path.join(repository, 'cycles/child.json'))).phase, 'done');
  run = cli('cycles/child.json', [], { TODO_TEST_PARENT: '1', TODO_TEST_PHASE: 'final', TODO_TEST_GENERATION: 'g2' });
  assert.deepEqual([run.status, run.calls], [0, []], run.output);
});

test('F9 imports report passes only when no source file changed after the report started', async t => {
  const f = fixture(t);
  const changedAfter = files => time => { assert.equal(time, Date.parse('2026-11-30T10:00:00Z')); return files; };
  const stale = new Cycle(f.file, f.cases, 'local', { 'no-final': true }, 'source-1');
  assert.deepEqual(stale.importPasses(['a', 'b'], 'report.json', '2026-11-30T10:00:00Z', changedAfter(['tests/service.spec.ts'])), ['tests/service.spec.ts']);
  assert.deepEqual(stale.importPasses(['a', 'b'], 'report.json', undefined, changedAfter([])), ['<report without start time>']);
  await stale.run();
  assert.deepEqual(f.calls, ['a', 'b', 'c', 'd']);
  rmSync(f.file); f.calls.length = 0;
  const current = new Cycle(f.file, f.cases, 'local', { 'no-final': true }, 'source-1');
  assert.deepEqual(current.importPasses(['a', 'b', 'unknown'], 'report.json', '2026-11-30T10:00:00Z', changedAfter([])), []);
  assert.deepEqual(Object.keys(current.state.passed), ['a', 'b']);
  assert.equal(current.state.passed.a.source, 'source-1');
  await current.run();
  assert.deepEqual(f.calls, ['c', 'd']);
});

test('F9 names the source files modified or removed after a time and ignores ignored files', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'todo-changed-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: directory }).status, 0);
  const at = (name, seconds, text = name) => { writeFileSync(path.join(directory, name), text); utimesSync(path.join(directory, name), seconds, seconds); };
  at('.gitignore', 1000, 'ignored.txt\n'); at('tracked.txt', 1000); at('untracked.txt', 2000); at('ignored.txt', 5000);
  assert.equal(spawnSync('git', ['add', 'tracked.txt'], { cwd: directory }).status, 0);
  assert.deepEqual(changedSince(1500 * 1000, directory), ['untracked.txt']);
  assert.deepEqual(changedSince(3000 * 1000, directory), []);
  rmSync(path.join(directory, 'tracked.txt'));
  assert.deepEqual(changedSince(3000 * 1000, directory), ['tracked.txt']);
});

test('F9 resumes the interrupted final case without repeating completed successes', async t => {
  const f = fixture(t), cycle = new Cycle(f.file, f.cases, 'local', {}, 'source');
  cycle.record('a', [], 1, 'stored'); cycle.state.running = 'b'; cycle.save();
  const result = await new Cycle(f.file, f.cases, 'local', {}, 'source').run();
  assert.deepEqual(f.calls, ['b', 'c', 'd']);
  assert.equal(result.approved, true);
});

test('F9 a green targeted context is followed by the catch-up of the other tests', async t => {
  const f = fixture(t);
  const partial = await new Cycle(f.file, f.cases, 'local', { from: 'b', to: 'c' }, 'source').run();
  assert.deepEqual(f.calls, ['b', 'c']);
  assert.equal(partial.approved, false);
  f.calls.length = 0;
  const complete = await new Cycle(f.file, f.cases, 'local', {}, 'source').run();
  assert.deepEqual(f.calls, ['a', 'd']);
  assert.equal(complete.approved, true);
});

test('F9 a deferred final keeps the initial successes and approves them on the same source', async t => {
  const f = fixture(t);
  const initial = await new Cycle(f.file, f.cases, 'local', { 'no-final': true }, 'source').run();
  assert.equal(initial.approved, false);
  assert.equal(initial.phase, 'initial');
  f.calls.length = 0;
  await new Cycle(f.file, f.cases, 'local', { 'no-final': true }, 'source').run();
  assert.deepEqual(f.calls, []);
  const final = await new Cycle(f.file, f.cases, 'local', {}, 'source').run();
  assert.deepEqual(f.calls, []);
  assert.equal(final.approved, true);
  assert.equal(final.passed, 4);
  f.calls.length = 0;
  const changed = await new Cycle(f.file, f.cases, 'local', {}, 'source-2').run();
  assert.deepEqual(f.calls, ['a', 'b', 'c', 'd']);
  assert.equal(changed.approved, true);
});

test('F9 failed targeted contexts retry and do not become permanently skipped', async t => {
  const f = fixture(t); f.failures.add('b');
  await new Cycle(f.file, f.cases, 'local', { from: 'b', to: 'c' }, 'source').run();
  f.failures.clear(); f.calls.length = 0;
  const result = await new Cycle(f.file, f.cases, 'local', { from: 'b', to: 'c', 'no-final': true }, 'source').run();
  assert.deepEqual(f.calls, ['b', 'c']);
  assert.equal(result.failed, 0);
});

test('F9 ranges expand prerequisites and retain unexecuted final obligations', async t => {
  const f = fixture(t);
  await new Cycle(f.file, f.cases, 'local', {}, 'source').run();
  f.calls.length = 0;
  const cycle = new Cycle(f.file, f.cases, 'local', { fresh: true, from: 'c', to: 'c' }, 'source-2');
  const partial = await cycle.run();
  assert.deepEqual(f.calls, ['b', 'c']);
  assert.deepEqual(cycle.state.expanded, ['b']);
  assert.equal(partial.passed, 2);
  assert.equal(partial.pending, 2);
  assert.equal(partial.approved, false);
  f.calls.length = 0;
  assert.equal((await new Cycle(f.file, f.cases, 'local', {}, 'source-2').run()).approved, true);
  assert.deepEqual(f.calls, ['a', 'd']);
});

test('F9 changed definitions need new evidence while unrelated successes remain', async t => {
  const f = fixture(t);
  await new Cycle(f.file, f.cases, 'local', {}, 'source-1').run();
  f.calls.length = 0; f.cases[1].definition = 'changed';
  await new Cycle(f.file, f.cases, 'local', { 'no-final': true }, 'source-2').run();
  assert.deepEqual(f.calls, ['b']);
});

test('F9 rejects missing prerequisites, cycles, removed obligations and environment changes', t => {
  const f = fixture(t);
  assert.throws(() => new Cycle(f.file, [{ id: 'x', requires: ['missing'] }], 'local', {}, 'source'), /Unknown prerequisite/);
  assert.throws(() => new Cycle(f.file, [{ id: 'x', requires: ['x'] }], 'local', {}, 'source'), /Dependency cycle/);
  new Cycle(f.file, f.cases, 'local', {}, 'source').save();
  assert.throws(() => new Cycle(f.file, f.cases.slice(1), 'local', {}, 'source'), /removed/);
  assert.throws(() => new Cycle(f.file, f.cases, 'different', {}, 'source'), /environment/);
});

test('F9 records the running case before execution and retains attempt evidence', async t => {
  const f = fixture(t);
  f.cases[0].run = () => { assert.equal(JSON.parse(readFileSync(f.file)).running, 'a'); return { evidence: 'actual-result.json' }; };
  await new Cycle(f.file, f.cases, 'local', {}, 'source').run();
  const state = JSON.parse(readFileSync(f.file));
  assert.equal(state.attempts[0].evidence, 'actual-result.json');
  assert.equal(state.running, null);
  assert.equal(state.phase, 'done');
});

test('F9 reconstructs only explicitly declared runtime prerequisites on resume', async t => {
  const f = fixture(t); f.cases[2].restore = ['b'];
  const cycle = new Cycle(f.file, f.cases, 'local', {}, 'source');
  cycle.record('a', [], 1); cycle.record('b', [], 1); cycle.state.running = 'c'; atomic(f.file, cycle.state);
  assert.equal((await new Cycle(f.file, f.cases, 'local', {}, 'source').run()).approved, true);
  assert.deepEqual(f.calls, ['b', 'c', 'd']);
  assert.match(JSON.parse(readFileSync(f.file)).attempts[2].reason, /runtime state/);
});

test('F9 a change of the source files during a case, also one that is undone, takes the pass of that case away', async t => {
  // bytes and modification times as the cycle reads them, driven by the cases themselves
  const drive = (f, edit) => {
    let content = 'source', times = 't1';
    const cycle = new Cycle(f.file, f.cases, 'local', {}, 'source');
    cycle.getSource = () => content; cycle.getTimes = () => times;
    f.cases[1].run = () => { f.calls.push('b'); edit({ set: (c, tm) => { content = c; times = tm; } }); return true; };
    return cycle;
  };
  // the bytes change during b: b has no pass, the run is not approved and the change is named
  const changed = fixture(t);
  const changedRun = await drive(changed, files => files.set('other', 't2')).run();
  assert.equal(changedRun.approved, false);
  assert.equal(changedRun.changedDuringRun, true);
  assert.equal(JSON.parse(readFileSync(changed.file)).passed.b, undefined);
  assert.match(JSON.parse(readFileSync(changed.file)).attempts.find(a => a.id === 'b').errors[0], /changed while the test ran/);
  // the bytes are the same at the end and only the time moved: b has no pass either
  const undone = fixture(t);
  const undoneRun = await drive(undone, files => files.set('source', 't2')).run();
  assert.equal(undoneRun.approved, false);
  assert.equal(JSON.parse(readFileSync(undone.file)).passed.b, undefined);
  assert.equal(JSON.parse(readFileSync(undone.file)).passed.a.outcome, 'passed');
  // nothing changes: every case passes and the run is approved
  const unchanged = fixture(t);
  assert.equal((await drive(unchanged, () => {}).run()).approved, true);
});
