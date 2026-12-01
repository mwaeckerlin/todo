// Captures the README screenshots from the current checkout: builds the images under private references, starts the demo
// on them in a Compose project of its own with fresh volumes on a free local port, captures Bubbles, Board and List, and
// removes that project and those images again. The checkout's own image tags, the local demo of `npm run demo` and every
// other Compose project stay untouched. With `--walkthrough` (`npm run demo:check`) the same isolated run starts the demo with
// its sample and its desktop and mobile walkthrough instead of the screenshots.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';

// One capture per checkout: the kernel lock lasts as long as the capture process, also while it is paused, and ends with it.
const lock = path.join('artifacts', 'readme-capture.lock'), busy = 75;
const walkthrough = process.argv.includes('--walkthrough');
if (!process.argv.includes('--capture-locked')) {
  await mkdir('artifacts', { recursive: true });
  const held = spawnSync('flock', ['--nonblock', '--conflict-exit-code', String(busy), lock, process.execPath, process.argv[1], ...process.argv.slice(2), '--capture-locked'], { stdio: 'inherit' });
  if (held.error) throw held.error;
  if (held.status === busy) console.error(`Another README capture of this checkout holds ${lock}; this capture changed nothing.`);
  process.exit(held.status ?? 1);
}

const project = `todo-readme-capture-${createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12)}`;
// Inside the machine queue the run carries its queue name; elsewhere the capture names itself.
const owner = process.env.PACTA_LOCK_HOLDER_MACHINE || `todo-readme-capture-${randomUUID()}`;
const label = 'claude.machine-run';
const state = path.join('artifacts', 'readme-capture');
const tag = owner.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').slice(0, 128);

/** Every container, volume and network of the capture project, with the owner its label names. */
function resources() {
  return ['container', 'volume', 'network'].flatMap(kind => {
    const filter = ['--filter', `label=com.docker.compose.project=${project}`];
    const ids = execFileSync('docker', kind === 'container' ? ['ps', '--all', '--quiet', ...filter] : [kind, 'ls', '--quiet', ...filter], { encoding: 'utf8' }).split('\n').filter(Boolean);
    return ids.map(id => {
      const labels = JSON.parse(execFileSync('docker', kind === 'container' ? ['inspect', '--format', '{{json .Config.Labels}}', id] : [kind, 'inspect', '--format', '{{json .Labels}}', id], { encoding: 'utf8' }));
      return { kind, id, owner: labels?.[label] };
    });
  });
}
/** Whether the image reference exists; a lookup docker cannot answer is an error, never an absence. */
function exists(image) {
  const listed = spawnSync('docker', ['image', 'ls', '--quiet', '--filter', `reference=${image}`], { encoding: 'utf8' });
  if (listed.error || listed.status !== 0) throw new Error(`Docker could not list the image ${image}: ${listed.error?.message ?? listed.stderr.trim()}`);
  return listed.stdout.trim() !== '';
}

const found = resources();
if (found.length) throw new Error(`The Compose project ${project} already exists (${found.map(item => `${item.kind} ${item.id}`).join(', ')}). This capture did not create it, so it stays; remove it yourself once you know whose it is.`);

const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(String(port))); });
});
const base = { ...process.env, TODO_PORT: port };
// Every service the checkout builds gets a private image reference of this capture.
const configuration = JSON.parse(execFileSync('docker', ['compose', 'config', '--format', 'json'], { env: base, encoding: 'utf8' }));
const images = Object.fromEntries(Object.entries(configuration.services).filter(([, service]) => service.build).map(([name]) => [name, `${project}-${name}:${tag}`]));
const taken = Object.values(images).filter(exists);
if (taken.length) throw new Error(`The images ${taken.join(', ')} already exist. This capture did not build them, so they stay; remove them yourself once you know whose they are.`);
const environment = { ...base, TODO_DEMO_PROJECT: project, TODO_DEMO_STATE: state, TODO_DEMO_OWNER: owner, TODO_DEMO_IMAGES: JSON.stringify(images) };
// The screenshots load their own sample, so the demo only starts the stack; the walkthrough runs the demo in full.
if (walkthrough) delete environment.TODO_DEMO_SAMPLE; else environment.TODO_DEMO_SAMPLE = '0';
await rm(state, { recursive: true, force: true });
await mkdir(state, { recursive: true });
const buildFile = path.join(state, 'build.compose.json');
await writeFile(buildFile, JSON.stringify({ services: Object.fromEntries(Object.entries(images).map(([name, image]) => [name, { image }])) }, null, 2));

function run(command, args) {
  console.log(`== ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit', env: environment });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}.`);
}

let failure;
try {
  run('npm', ['run', 'prepare:renderer']);
  run('docker', ['compose', '-f', 'docker-compose.yml', '-f', buildFile, 'build', ...Object.keys(images)]);
  run('npm', ['run', 'demo']);
  if (!walkthrough) run('npm', ['run', 'screenshots']);
} catch (error) { failure = error; }
finally {
  const foreign = resources().filter(item => item.owner !== owner);
  if (foreign.length) throw new Error(`The Compose project ${project} holds resources of another owner (${foreign.map(item => `${item.kind} ${item.id}: ${item.owner ?? 'no owner label'}`).join(', ')}); nothing was removed.`, { cause: failure });
  let runtime;
  try { runtime = JSON.parse(await readFile(path.join(state, 'demo-runtime.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (runtime) {
    execFileSync('docker', ['compose', '--project-directory', runtime.directory, '-f', path.join(runtime.directory, 'compose.json'), '-p', project, 'down', '--volumes', '--remove-orphans'], { env: environment, stdio: 'inherit' });
    if (path.dirname(runtime.directory) === os.tmpdir() && path.basename(runtime.directory).startsWith('todo-demo-')) await rm(runtime.directory, { recursive: true, force: true });
  }
  const left = resources();
  if (left.length) throw new Error(`The Compose project ${project} could not be removed completely: ${left.map(item => `${item.kind} ${item.id}`).join(', ')}.`, { cause: failure });
  let kept;
  try {
    const built = Object.values(images).filter(exists);
    if (built.length) execFileSync('docker', ['image', 'rm', ...built], { stdio: 'inherit' });
    kept = Object.values(images).filter(exists);
  } catch (error) { throw new Error(`The capture images ${Object.values(images).join(', ')} may remain: ${error.message}`, { cause: failure ?? error }); }
  if (kept.length) throw new Error(`The capture images ${kept.join(', ')} could not be removed.`, { cause: failure });
}
if (failure) throw failure;
if (walkthrough) {
  const demo = JSON.parse(await readFile(path.join(state, 'demo.json'), 'utf8'));
  console.log(`GREEN: the demo walkthrough passed with ${demo.tasks} tasks on image ${demo.image_id} (${images.todo}); ${project} and its images are removed.`);
  process.exit(0);
}
const captured = JSON.parse(await readFile(path.join(state, 'opensource-screenshots.json'), 'utf8'));
console.log(`GREEN: README screenshots from image ${captured.image} (${images.todo}) in doc/screenshots; ${project} and its images are removed.`);
