import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

export function atomic(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  const descriptor = openSync(temporary, 'w');
  try { writeFileSync(descriptor, JSON.stringify(value, null, 2)); fsyncSync(descriptor); }
  finally { closeSync(descriptor); }
  renameSync(temporary, file);
  const directory = openSync(path.dirname(file), 'r');
  try { fsyncSync(directory); } finally { closeSync(directory); }
}

function sourceFiles(directory = '.') {
  const listing = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', cwd: directory });
  if (listing.status !== 0) throw new Error('Cannot identify the tested source tree.');
  return [...new Set(listing.stdout.split('\0').filter(Boolean))].sort();
}

// Source files of the repository in `directory` that were removed or modified after `time` (milliseconds since the epoch).
export function changedSince(time, directory = '.') {
  return sourceFiles(directory).filter(file => !existsSync(path.join(directory, file)) || statSync(path.join(directory, file)).mtimeMs > time);
}

export function sourceIdentity() {
  const hash = createHash('sha256');
  for (const file of sourceFiles()) {
    hash.update(file + '\0');
    hash.update(existsSync(file) ? readFileSync(file) : '<removed>');
  }
  return hash.digest('hex');
}

// The modification times of the same files: an edit that is undone before a test ends leaves the bytes
// as they were and changes the time.
export function sourceTimes() {
  const hash = createHash('sha256');
  for (const file of sourceFiles()) hash.update(`${file}\0${existsSync(file) ? statSync(file).mtimeMs : '<removed>'}\0`);
  return hash.digest('hex');
}

/** Every source file of the repository in `directory` with its content hash and modification time. */
export function sourceState(directory = '.') {
  return new Map(sourceFiles(directory).map(file => {
    const full = path.join(directory, file);
    return [file, existsSync(full) ? `${createHash('sha256').update(readFileSync(full)).digest('hex')} ${statSync(full).mtimeMs}` : '<removed>'];
  }));
}

/** The files whose content or modification time differs between two source states, added and removed files included. */
export function changedFiles(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].filter(file => before.get(file) !== after.get(file)).sort();
}

export function options(args = process.argv.slice(2)) {
  const result = { rest: [] };
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (['--from', '--to', '--journal'].includes(value)) {
      if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`Missing value for ${value}`);
      result[value.slice(2)] = args[++index];
    } else if (['--list', '--resume', '--fresh', '--no-final'].includes(value)) result[value.slice(2)] = true;
    else result.rest.push(value);
  }
  return result;
}

export class Cycle {
  constructor(file, cases, environment, selected = options(), source = sourceIdentity()) {
    this.file = file; this.cases = cases; this.selected = selected; this.source = source;
    this.getSource = arguments.length < 5 ? sourceIdentity : () => source;
    this.getTimes = arguments.length < 5 ? sourceTimes : () => '';
    this.getState = arguments.length < 5 ? sourceState : () => new Map();
    // A runner on the real tree compares the file states alone; one built with a fixed source compares the identities it is given.
    this.statesOnly = arguments.length < 5;
    this.byId = new Map(cases.map(item => [item.id, item])); this.order = [];
    if (!cases.length || this.byId.size !== cases.length || cases.some(item => !item.id || !Array.isArray(item.requires))) throw new Error('Test IDs must be unique and nonempty, with explicit prerequisites.');
    const active = new Set();
    const visit = id => {
      if (!this.byId.has(id)) throw new Error(`Unknown prerequisite ${id}`);
      if (active.has(id)) throw new Error(`Dependency cycle at ${id}`);
      if (this.order.includes(id)) return;
      active.add(id);
      for (const dependency of this.byId.get(id).requires ?? []) visit(dependency);
      active.delete(id); this.order.push(id);
    };
    for (const item of cases) visit(item.id);
    const inventory = cases.map(({ id, requires = [], definition = '', restore = [] }) => {
      if (restore.some(id => !requires.includes(id))) throw new Error('Restored state must have an explicit prerequisite.');
      return { id, requires, definition, restore };
    });
    this.state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (this.state && this.state.environment !== environment) throw new Error('Use a separate journal for a different environment.');
    if (this.state) {
      const old = new Map(this.state.inventory.map(item => [item.id, item]));
      const removed = [...old.keys()].filter(id => !this.byId.has(id));
      if (removed.length) throw new Error(`Test obligations removed from inventory: ${removed.join(', ')}`);
      const changed = inventory.filter(item => JSON.stringify(item) !== JSON.stringify(old.get(item.id))).map(item => item.id);
      if (changed.length || source !== this.state.source) {
        this.state.phase = 'repair'; this.state.results = {};
        this.state.roundComplete = false;
        for (const id of changed) delete this.state.passed[id];
        this.state.context = [...new Set([...(this.state.context ?? this.order), ...changed])];
      }
    } else this.state = { schema: 1, run: randomUUID(), phase: selected.from || selected.to || selected['no-final'] ? 'initial' : 'final', round: 1, passed: {}, results: {}, attempts: [], running: null, context: null, roundComplete: false };
    Object.assign(this.state, { inventory, environment, source });
    if (selected.fresh) this.beginFinal();
  }
  // The final phase is the catch-up: it runs every test that has not yet passed on the current source and keeps
  // every pass recorded on that source, repaired ones included; `results` holds only the failures of this round.
  beginFinal() {
    this.state.phase = 'final'; this.state.context = [...this.order]; this.state.results = {};
    this.state.running = null; this.state.roundComplete = false; this.state.round++;
  }
  /** Passed on the source under test. */
  current(id) { return this.state.passed[id]?.outcome === 'passed' && this.state.passed[id].source === this.source; }
  /** Counts as passed in `phase`: any recorded pass while preparing and repairing, a pass on the current source in the catch-up. */
  passedIn(phase, id) { return ['final', 'done'].includes(phase) ? this.current(id) : this.state.passed[id]?.outcome === 'passed'; }
  // Takes passes from an earlier report only when no source file changed after that report started,
  // so each imported pass ran on the current source. Returns the files that prevented the import.
  importPasses(ids, evidence, startTime, changed = changedSince) {
    const time = Date.parse(startTime ?? '');
    if (!Number.isFinite(time)) return ['<report without start time>'];
    const newer = changed(time);
    if (newer.length) return newer;
    for (const id of ids) if (this.byId.has(id)) this.state.passed[id] = { id, outcome: 'passed', evidence, source: this.source, phase: 'imported', at: startTime };
    this.state.phase = 'repair';
    return [];
  }
  save() { atomic(this.file, this.state); }
  range() {
    const ids = this.cases.map(item => item.id);
    const index = (value, fallback) => {
      if (value === undefined) return fallback;
      if (ids.includes(value)) return ids.indexOf(value);
      if (/^[1-9][0-9]*$/.test(value) && Number(value) <= ids.length) return Number(value) - 1;
      throw new Error(`Unknown test ID or position: ${value}`);
    };
    const lower = index(this.selected.from, 0), upper = index(this.selected.to, ids.length - 1);
    if (lower > upper) throw new Error('The inclusive range is reversed.');
    const requested = ids.slice(lower, upper + 1), selected = new Set(requested);
    const include = id => { for (const prerequisite of this.byId.get(id).requires ?? []) { selected.add(prerequisite); include(prerequisite); } };
    requested.forEach(include);
    this.state.selection = [...selected]; this.state.expanded = [...selected].filter(id => !requested.includes(id));
    return selected;
  }
  record(id, errors, seconds, evidence, reason) {
    const record = { id, outcome: errors.length ? 'failed' : 'passed', errors, seconds, evidence, reason, source: this.source, round: this.state.round, phase: this.state.phase, at: new Date().toISOString() };
    this.state.attempts.push(record); this.state.results[id] = record;
    if (errors.length) delete this.state.passed[id]; else this.state.passed[id] = record;
    this.state.running = null; this.save(); return !errors.length;
  }
  async run() {
    const selected = this.range();
    if (this.selected.list) {
      this.cases.forEach((item, index) => console.log(`${index + 1}\t${item.id}\trequires: ${(item.requires ?? []).join(', ') || 'none'}`));
      return { approved: false, listed: true };
    }
    if (this.state.phase === 'done') return this.summary();
    if (this.state.roundComplete) {
      if (this.summary().failed || this.summary().blocked) {
        this.state.phase = 'repair'; this.state.results = {}; this.state.round++; this.state.roundComplete = false;
      } else if (this.selected['no-final']) return this.summary();
      else this.beginFinal();
    }
    this.state.context ??= this.state.phase === 'initial' ? [...selected] : [...this.order];
    this.save();
    const phase = this.state.phase, passed = id => this.passedIn(phase, id);
    const interrupted = this.state.running; this.state.running = null; this.save();
    const executed = new Set();
    const execute = async (id, reason) => {
      const item = this.byId.get(id);
      for (const prerequisite of item.restore ?? []) if (!executed.has(prerequisite)) {
        if (!await execute(prerequisite, `Reconstruct runtime state for ${id}`)) return false;
      }
      this.state.running = id; this.save();
      console.log(`${phase} [${this.order.indexOf(id) + 1}/${this.order.length}] ${id}${reason ? ': ' + reason : ''}`);
      const start = Date.now(); let errors = [], result;
      // the files are read before and after the case: a change during it, also one that is undone, takes its pass away
      const identities = () => this.statesOnly ? '' : `${this.getSource()} ${this.getTimes()}`;
      const identityBefore = identities(), stateBefore = this.getState();
      try { result = await item.run(); if (result === false) errors = ['Verification failed; inspect the recorded command output.']; }
      catch (error) { errors = [error.stack ?? error.message]; }
      const changed = changedFiles(stateBefore, this.getState());
      if (!errors.length && (changed.length || identities() !== identityBefore)) {
        errors = [`The source files changed while the test ran${changed.length ? `: ${changed.slice(0, 20).join(', ')}` : ''}; the pass does not count.`];
        console.error(`${id}: ${errors[0]}`);
      }
      executed.add(id);
      return this.record(id, errors, (Date.now() - start) / 1000, result?.evidence, reason);
    };
    const order = [...this.order];
    if (selected.has(interrupted) && (this.byId.get(interrupted).requires ?? []).every(passed)) { order.splice(order.indexOf(interrupted), 1); order.unshift(interrupted); }
    for (const id of order) {
      if (!selected.has(id) || !this.state.context.includes(id) || executed.has(id) || passed(id) || this.state.results[id]?.outcome === 'failed') continue;
      if ((this.byId.get(id).requires ?? []).some(id => !passed(id))) continue;
      await execute(id);
    }
    const summary = this.summary();
    if (this.getSource() !== this.source) {
      this.state.phase = 'repair'; this.state.results = {}; this.state.roundComplete = false;
      this.save();
      console.error(`The source files changed during this run, so it is not approved: ${JSON.stringify({ ...this.summary(), journal: this.file })}`);
      return { ...this.summary(), approved: false, changedDuringRun: true };
    }
    if (!summary.pending) {
      this.state.roundComplete = true;
      if (!summary.failed && !summary.blocked && phase === 'final' && this.state.context.length === this.order.length) this.state.phase = 'done';
    }
    this.save(); console.log(JSON.stringify({ ...this.summary(), journal: this.file }));
    if (this.state.roundComplete && !summary.failed && !summary.blocked && !this.selected['no-final'] && !this.selected.from && !this.selected.to && phase !== 'final') return this.run();
    return this.summary();
  }
  summary() {
    const ok = id => this.passedIn(this.state.phase, id);
    const context = this.state.context ?? this.order;
    const failed = context.filter(id => this.state.results[id]?.outcome === 'failed'), unavailable = new Set(failed), blocked = [];
    for (const id of this.order) if ((this.byId.get(id).requires ?? []).some(dep => unavailable.has(dep))) { unavailable.add(id); if (context.includes(id) && !ok(id)) blocked.push(id); }
    const pending = context.filter(id => !unavailable.has(id) && !ok(id) && this.state.running !== id).length;
    const total = this.order.length, passed = context.filter(ok).length;
    const counts = { total, passed, failed: failed.length, blocked: blocked.length, pending, outsideContext: total - context.length, accumulated: Object.keys(this.state.passed).length, interrupted: this.state.running ? 1 : 0, selected: this.state.selection?.length ?? 0 };
    return { ...counts, percentages: Object.fromEntries(Object.entries(counts).filter(([key]) => key !== 'total').map(([key, value]) => [key, Math.round(10000 * value / total) / 100])), failedIds: failed, blockedIds: blocked, approved: this.state.phase === 'done', phase: this.state.phase };
  }
}
