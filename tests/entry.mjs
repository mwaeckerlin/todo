import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Cycle, options } from './cycle.mjs';
import ts from 'typescript';

export const commands = {
  docs: ['node', 'tests/contracts.mjs'], styles: ['node', 'tests/styles.mjs'],
  inventory: ['npx', 'playwright', 'test', '--list'], compose: ['docker', 'compose', 'config', '--quiet'],
  frontend: ['npm', '--prefix', '.', 'run', 'check', '-w', '@mwaeckerlin/todo-ui'],
  scanner: ['node', 'tests/scanner.mjs'], renderer: ['node', 'tests/renderer.mjs'], image: ['node', 'tests/image.mjs'],
  audit: ['npm', '--prefix', '.', 'audit', '--omit=dev'], 'audit:rust': ['node', 'tests/audit.mjs'],
  lifecycle: ['node', 'tests/lifecycle.mjs'], print: ['node', 'tests/print.mjs'], archive: ['node', 'tests/archive.mjs'],
  baseline: ['node', 'tests/baseline.mjs'], ci: ['node', 'scripts/ci.mjs'],
  proof: ['node', 'tests/run.mjs', '--proof'], visual: ['node', 'tests/run.mjs', '--visual'],
  'runtime-proof': ['node', 'tests/run.mjs', '--runtime-proof'],
  'workspace-proof': ['node', 'tests/run.mjs', '--runtime-proof', '--workspace-proof'],
  'visual-identity': ['node', 'tests/run.mjs', '--visual-identity'],
  runner: ['node', '--test', 'tests/cycle.test.mjs', 'tests/capture.test.mjs']
};

export async function command(executable, args, extra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { env: { ...process.env, ...extra }, stdio: 'inherit' });
    child.once('error', reject); child.once('exit', code => resolve(code === 0));
  });
}

export async function locked(file, args, run) {
  mkdirSync(path.dirname(file), { recursive: true });
  if (!process.argv.includes('--cycle-locked')) {
    const result = spawnSync('flock', ['--nonblock', `${file}.lock`, process.execPath, process.argv[1], ...args, '--cycle-locked'], { stdio: 'inherit' });
    process.exitCode = result.status ?? 1; return;
  }
  await run();
}

export function browserDefinition(spec, project) {
  const filename = existsSync(spec.file) ? spec.file : path.join('tests', spec.file);
  const source = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  let declaration;
  const visit = node => {
    if (ts.isCallExpression(node) && node.arguments.length >= 2 &&
        ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text === spec.title &&
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 === spec.line) declaration = node.getText(source);
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!declaration) throw new Error(`Cannot identify browser test definition: ${filename}:${spec.line} ${spec.title}`);
  return createHash('sha256').update(JSON.stringify({ title: spec.title, project, file: spec.file, declaration })).digest('hex');
}

export async function browserCases(args) {
  const list = spawnSync('npx', ['playwright', 'test', ...args, '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (list.status !== 0) throw new Error(`Browser discovery failed: ${list.stderr}\n${list.stdout}`);
  const report = JSON.parse(list.stdout), cases = [];
  const visit = (suites, parents = []) => {
    for (const suite of suites ?? []) {
      const titles = [...parents, suite.title];
      for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) cases.push({
        id: `browser:${test.projectName}:${spec.file}:${spec.title}`,
        requires: [], definition: browserDefinition(spec, test.projectName),
        run: async () => {
          const output = `artifacts/cycles/browser-${spec.id}-${test.projectName}.json`;
          const passed = await command('npx', ['playwright', 'test', spec.file, `--project=${test.projectName}`, '--grep', `${spec.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, '--reporter=list,json'], { PLAYWRIGHT_JSON_OUTPUT_FILE: output });
          const report = JSON.parse(readFileSync(output, 'utf8'));
          if (!passed || report.stats.expected !== 1 || report.stats.unexpected || report.stats.skipped || report.stats.flaky || report.errors?.length) throw new Error(`Browser case did not pass exactly once: ${output}`);
          return { evidence: output };
        }
      });
      visit(suite.suites, titles);
    }
  };
  visit(report.suites);
  if (!cases.length || report.errors?.length) throw new Error('Browser inventory is empty or invalid.');
  return cases;
}

// The service embeds frontend/dist when it compiles, so every Rust test needs the built frontend; a fresh checkout builds it first.
export function frontendBuilt() {
  if (existsSync('frontend/dist/index.html')) return;
  // The frontend imports the generated task-tree module, which only the prepare step writes.
  const prepared = spawnSync('node', ['scripts/prepare-renderer.mjs'], { stdio: 'inherit' });
  if (prepared.error) throw prepared.error;
  if (prepared.status !== 0) throw new Error(`Preparing the task-tree module for the frontend build failed with exit code ${prepared.status}.`);
  const built = spawnSync('npm', ['--prefix', '.', 'run', 'build', '-w', '@mwaeckerlin/todo-ui'], { stdio: 'inherit' });
  if (built.error) throw built.error;
  if (built.status !== 0) throw new Error(`The frontend build the Rust tests embed failed with exit code ${built.status}.`);
}

async function backendCases() {
  frontendBuilt();
  const discovered = spawnSync('cargo', ['test', '--locked', '--', '--list'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (discovered.status !== 0) throw new Error(`Rust test discovery failed: ${discovered.stderr}`);
  const names = [...discovered.stdout.matchAll(/^(.+): test$/gm)].map(match => match[1]);
  if (!names.length) throw new Error('Rust test inventory is empty.');
  return names.map(name => ({ id: `rust:${name}`, requires: [], definition: name, run: () => command('cargo', ['test', '--locked', name, '--', '--exact']) }));
}

async function main() {
  const [kind, ...args] = process.argv.slice(2), selected = options(args.filter(arg => arg !== '--cycle-locked'));
  const variant = process.env.TODO_TEST_VARIANT ?? 'local';
  if (!/^[a-z0-9:-]+$/.test(kind) || !/^[a-z0-9-]+$/.test(variant)) throw new Error('Invalid test command or environment variant.');
  const file = selected.journal ?? `artifacts/cycles/${kind}-${variant}.json`;
  await locked(file, [kind, ...args], async () => {
    const cases = ['e2e', 'config'].includes(kind) ? await browserCases([...selected.rest, ...(kind === 'config' ? ['--grep', 'F1'] : [])])
      : kind === 'backend' ? await backendCases()
      : commands[kind] ? [{ id: kind, requires: [], definition: commands[kind].join(' '), run: () => command(commands[kind][0], [...commands[kind].slice(1), ...selected.rest]) }]
      : null;
    if (!cases) throw new Error(`Unknown test command: ${kind}`);
    if (process.env.TODO_TEST_PARENT === '1') selected['no-final'] = true;
    const cycle = new Cycle(file, cases, variant, selected);
    if (process.env.TODO_TEST_PHASE === 'final' && process.env.TODO_TEST_GENERATION && cycle.state.generation !== process.env.TODO_TEST_GENERATION) {
      cycle.state.phase = 'final'; cycle.state.results = {}; cycle.state.running = null; cycle.state.roundComplete = false;
      cycle.state.generation = process.env.TODO_TEST_GENERATION;
    }
    if (process.env.TODO_TEST_PHASE !== 'final' && process.env.TODO_TEST_IMPORT_REPORT && !existsSync(file) && existsSync(process.env.TODO_TEST_IMPORT_REPORT)) {
      const old = JSON.parse(readFileSync(process.env.TODO_TEST_IMPORT_REPORT, 'utf8')), passes = [];
      const collect = suites => { for (const suite of suites ?? []) {
        for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) if (test.status === 'expected' && test.results?.some(result => result.status === 'passed')) passes.push(`browser:${test.projectName}:${spec.file}:${spec.title}`);
        collect(suite.suites);
      } };
      collect(old.suites);
      const newer = cycle.importPasses(passes, process.env.TODO_TEST_IMPORT_REPORT, old.stats?.startTime);
      if (newer.length) console.log(`Not importing ${process.env.TODO_TEST_IMPORT_REPORT}: ${newer.length} source files changed after it started, for example ${newer.slice(0, 3).join(', ')}`);
    }
    const result = await cycle.run();
    if (!result.listed && (result.failed || result.blocked || result.changedDuringRun || (result.pending && !selected.from && !selected.to))) process.exitCode = 1;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
