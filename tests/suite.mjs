import { createServer } from 'node:net';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Cycle, options } from './cycle.mjs';
import { command, locked } from './entry.mjs';
import { testEnvironment } from './environment.mjs';

const selected = options(process.argv.slice(2).filter(arg => arg !== '--cycle-locked'));
const journal = selected.journal ?? 'artifacts/cycles/regression.json';
await locked(journal, process.argv.slice(2), async () => {
  const environment = testEnvironment(), project = `todo-validation-${process.pid}`;
  const compose = ['compose', '-p', project, '-f', 'docker-compose.yml', '-f', 'tests/databases.compose.yml'];
  let started = false, driver;
  const dc = (...args) => command('docker', [...compose, ...args], environment);
  const requireCommand = async (executable, args, extra = {}) => {
    if (!await command(executable, args, { ...environment, ...extra })) throw new Error(`${executable} ${args.join(' ')} failed.`);
  };
  async function ready(url, predicate, headers) {
    const deadline = Date.now() + 300000; let last;
    while (Date.now() < deadline) {
      try { const response = await fetch(url, { headers, signal: AbortSignal.timeout(5000) }); if (response.ok && (!predicate || await predicate(response))) return; last = `HTTP ${response.status}`; }
      catch (error) { last = error.message; }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error(`Readiness deadline for ${url}: ${last}`);
  }
  async function setup(wanted = 'postgres') {
    if (!started) {
      const port = await new Promise((resolve, reject) => { const server = createServer(); server.on('error', reject); server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(String(port))); }); });
      environment.TODO_PORT = port; environment.TODO_TEST_URL = `http://localhost:${port}/todo`; environment.TODO_IDENTITY_URL = `http://localhost:${port}/auth`;
      environment.OIDC_IDENTITY_ISSUER = 'https://previous-identity.invalid/application/o/todo/';
      started = true;
      if (!await dc('up', '-d', '--wait', 'database', 'identity-database', 'authentik', 'authentik-worker', 'todo', 'proxy')) throw new Error('The isolated environment could not start.');
      await ready(`${environment.TODO_TEST_URL}/health`);
      await ready(`${environment.TODO_IDENTITY_URL}/application/o/todo/.well-known/openid-configuration`, async response => (await response.json()).issuer === `${environment.TODO_IDENTITY_URL}/application/o/todo/`);
      const headers = { Authorization: 'Bearer local-test-bootstrap-token', 'content-type': 'application/json' };
      for (const name of ['todo-admin', 'todo-manager', 'todo-editor', 'todo-reader']) await ready(`${environment.TODO_IDENTITY_URL}/api/v3/core/groups/?name=${name}`, async response => { const groups = await response.json(); return groups.results?.length === 1 && groups.results[0].is_superuser === false; }, headers);
      for (const [username, name] of [['editor', 'todo-editor'], ['reader', 'todo-reader'], ['unmapped', 'unmapped']]) {
        const api = `${environment.TODO_IDENTITY_URL}/api/v3/core`;
        let group = (await (await fetch(`${api}/groups/?name=${name}`, { headers })).json()).results?.[0];
        if (!group) { const response = await fetch(`${api}/groups/`, { method: 'POST', headers, body: JSON.stringify({ name }) }); if (!response.ok) throw new Error(await response.text()); group = await response.json(); }
        const response = await fetch(`${api}/users/`, { method: 'POST', headers, body: JSON.stringify({ username, name: username, is_active: true, groups: [group.pk], path: 'users' }) });
        if (!response.ok) throw new Error(await response.text());
        const user = await response.json(), password = await fetch(`${api}/users/${user.pk}/set_password/`, { method: 'POST', headers, body: JSON.stringify({ password: 'local-test-password' }) });
        if (!password.ok) throw new Error(await password.text());
      }
      driver = 'postgres';
    }
    if (driver !== wanted) {
      if (wanted !== 'postgres' && !await dc('up', '-d', '--wait', wanted)) throw new Error(`${wanted} could not start.`);
      environment.TODO_DATABASE_URL = wanted === 'postgres' ? testEnvironment().TODO_DATABASE_URL : `mysql://todo:local-test-database@${wanted}/todo?ssl-mode=required`;
      if (!await dc('up', '-d', '--no-deps', '--force-recreate', 'todo')) throw new Error(`${wanted} application could not start.`);
      await ready(`${environment.TODO_TEST_URL}/health`); driver = wanted;
    }
  }
  async function fixture(kind, wanted = 'postgres') {
    await setup(wanted);
    let present = false;
    try {
      const saved = JSON.parse(await readFile(kind === 'persistence' ? 'artifacts/persistence.json' : 'artifacts/fixture.json', 'utf8'));
      const state = JSON.parse(await readFile('artifacts/visual-session.json', 'utf8'));
      const response = await fetch(`${environment.TODO_TEST_URL}/api/projects/${saved.project}`, { headers: { cookie: state.cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ') } });
      present = response.ok;
    } catch { /* Disposable fixture absent after cleanup or interruption. */ }
    if (present) return;
    console.log(`Reconstruct ${kind} fixture after environment cleanup.`);
    await requireCommand('npx', ['playwright', 'test', '--project=chromium', '--grep', kind === 'persistence' ? 'responsive views, complete saved text history and persistence fixture' : 'runtime print fixture']);
    if (kind !== 'persistence') { const url = new URL((await readFile('artifacts/visual-url.txt', 'utf8')).trim()); await writeFile('artifacts/fixture.json', JSON.stringify({ project: url.searchParams.get('project') })); }
  }
  let cycle;
  const cases = [];
  const add = (id, executable, args, requires = [], prepare) => cases.push({ id, requires, definition: [executable, ...args].join(' '), run: async () => {
    if (prepare) await prepare();
    const generation = `${cycle.state.run}-${cycle.state.round}`;
    const extra = { TODO_TEST_PARENT: '1', TODO_TEST_GENERATION: generation, TODO_TEST_PHASE: cycle.state.phase, TODO_TEST_VARIANT: id.startsWith('browser:') ? id.slice('browser:'.length) : 'local' };
    if (['browser:postgres', 'browser:mysql', 'browser:mariadb'].includes(id)) extra.TODO_TEST_IMPORT_REPORT = `artifacts/${id.split(':')[1]}.json`;
    const passed = await command(executable, args, { ...environment, ...extra });
    // The next database variant recreates the application, so a failed browser variant shows its service logs now.
    if (!passed && id.startsWith('browser:') && started) {
      const database = id === 'browser:postgres' ? 'database' : id.slice('browser:'.length);
      const logs = spawnSync('docker', [...compose, 'logs', '--no-color', '--timestamps', '--tail', '300', 'todo', database], { env: environment, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      console.log(`---- last service logs after the failed ${id} ----\n${logs.stdout ?? ''}${logs.stderr ?? ''}`);
    }
    return passed;
  } });
  add('diagrams', 'npm', ['run', 'build:docs', '--', '--check']);
  for (const id of ['docs', 'styles', 'renderer', 'inventory', 'compose', 'audit', 'audit:rust', 'runner']) add(id, 'npm', ['run', `test:${id}`]);
  add('build:app', 'npm', ['run', 'build:app']);
  add('backend', 'npm', ['run', 'test:backend']);
  add('build:image', 'npm', ['run', 'build']);
  add('image', 'npm', ['run', 'test:image'], ['build:image']);
  add('archive:save', 'npm', ['run', 'image:save'], ['build:image']);
  add('archive:load', 'npm', ['run', 'image:load'], ['archive:save']);
  add('archive:reject', 'npm', ['run', 'test:archive'], ['archive:save']);
  add('lifecycle', 'npm', ['run', 'test:lifecycle'], ['build:image']);
  const browserFilter = selected.rest.length ? createHash('sha256').update(JSON.stringify(selected.rest)).digest('hex').slice(0, 16) : null;
  for (const variant of ['postgres', 'mysql', 'mariadb']) {
    // Each browser filter changes the inventory that the child journal stores.
    const selection = browserFilter ? ['--', ...selected.rest, '--journal', `${journal}.e2e-${variant}-${browserFilter}.json`] : [];
    add(`browser:${variant}`, 'npm', ['run', 'test:e2e', ...selection], ['build:image', 'compose'], () => setup(variant));
    add(`persistence:${variant}`, 'node', ['tests/persistence.mjs'], [`browser:${variant}`], async () => {
      await fixture('persistence', variant);
      if (!await dc('restart', 'todo', variant === 'postgres' ? 'database' : variant)) throw new Error('Persistence restart failed.');
      await ready(`${environment.TODO_TEST_URL}/health`);
    });
  }
  add('scanner', 'npm', ['run', 'test:scanner'], ['build:image', 'compose'], () => fixture('visual'));
  add('print', 'npm', ['run', 'test:print'], ['build:image', 'compose'], () => fixture('visual'));
  cycle = new Cycle(journal, cases, 'postgres-mysql-mariadb', selected);
  if (process.env.TODO_TEST_PHASE === 'final' && process.env.TODO_TEST_GENERATION && cycle.state.generation !== process.env.TODO_TEST_GENERATION) { cycle.state.phase = 'final'; cycle.state.results = {}; cycle.state.running = null; cycle.state.roundComplete = false; cycle.state.generation = process.env.TODO_TEST_GENERATION; }
  if (selected.list) { await cycle.run(); return; }
  await mkdir('artifacts', { recursive: true });
  try { const result = await cycle.run(); if (result.failed || result.blocked || result.changedDuringRun || (result.pending && !selected.from && !selected.to)) process.exitCode = 1; }
  finally {
    if (started) {
      const logs = spawnSync('docker', [...compose, 'logs', '--no-color'], { env: environment, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      await writeFile('artifacts/cycle-compose.log', `${logs.stdout ?? ''}${logs.stderr ?? ''}`);
      if (!await dc('down', '--volumes', '--remove-orphans')) process.exitCode = 1;
    }
  }
});
