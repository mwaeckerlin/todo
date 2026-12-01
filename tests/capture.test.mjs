import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoCompose } from '../scripts/demo-compose.mjs';

const configuration = () => ({
  name: 'todo-local',
  services: { todo: { image: 'mwaeckerlin/todo', build: { context: '.' } }, proxy: { build: { context: 'proxy' } }, database: { image: 'postgres:latest' } },
  volumes: { database: {} }, networks: { default: {} }
});

test('F9 the demo runs the given image references and keeps the checkout tags without them', () => {
  const given = configuration();
  const images = demoCompose(given, { projectName: 'capture', owner: 'owner-1', images: { todo: 'capture-todo:owner-1', proxy: 'capture-proxy:owner-1' } });
  assert.deepEqual(images, { todo: 'capture-todo:owner-1', proxy: 'capture-proxy:owner-1' });
  assert.deepEqual([given.services.todo.image, given.services.proxy.image, given.services.database.image], ['capture-todo:owner-1', 'capture-proxy:owner-1', 'postgres:latest']);
  assert.ok(Object.values(given.services).every(service => !service.build && service.labels['claude.machine-run'] === 'owner-1'));
  assert.deepEqual([given.volumes.database.name, given.networks.default.name], ['capture_database', 'capture_default']);
  assert.deepEqual([given.volumes.database.labels, given.networks.default.labels], [{ 'claude.machine-run': 'owner-1' }, { 'claude.machine-run': 'owner-1' }]);
  assert.throws(() => demoCompose(configuration(), { projectName: 'capture', images: { todo: 'capture-todo:owner-1' } }), /proxy/);
  const plain = configuration();
  assert.deepEqual(demoCompose(plain, { projectName: 'todo-local-demo' }), { todo: 'mwaeckerlin/todo', proxy: 'todo-local-proxy' });
  assert.equal(plain.services.todo.labels, undefined);
});

/**
 * A checkout with a fake docker and a fake npm first in PATH. The fake docker answers the capture's queries, records every
 * call and keeps the built image references in a file; `fail-ls` makes its image listing fail once something is built.
 * The fake npm records the image references each script receives and writes what the demo and the capture leave; `vanish`
 * makes the built images disappear during the screenshots.
 */
function capture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'todo-capture-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bin = path.join(directory, 'bin'), checkout = path.join(directory, 'checkout');
  mkdirSync(bin); mkdirSync(checkout);
  const log = path.join(directory, 'calls.jsonl'), built = path.join(directory, 'built.json');
  writeFileSync(built, '[]');
  writeFileSync(path.join(bin, 'docker'), `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path'), args = process.argv.slice(2), here = path.dirname(process.argv[1]);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: 'docker', args }) + '\\n');
const built = JSON.parse(fs.readFileSync(${JSON.stringify(built)}, 'utf8')), save = list => fs.writeFileSync(${JSON.stringify(built)}, JSON.stringify(list));
if (args[0] === 'compose' && args.includes('config')) { console.log(JSON.stringify(${JSON.stringify(configuration())})); process.exit(0); }
if (args[0] === 'compose' && args.includes('build')) {
  const files = args.flatMap((arg, index) => arg === '-f' ? [args[index + 1]] : []).filter(file => file !== 'docker-compose.yml');
  for (const file of files) save([...built, ...Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).services).map(service => service.image)]);
  process.exit(files.length ? 0 : 2);
}
if (args[0] === 'image' && args[1] === 'ls') {
  if (fs.existsSync(path.join(here, 'fail-ls')) && built.length) { console.error('permission denied while trying to connect to the docker daemon'); process.exit(1); }
  const reference = args.find(arg => arg.startsWith('reference=')).slice('reference='.length);
  if (built.includes(reference)) console.log('sha256:0123456789ab');
  process.exit(0);
}
if (args[0] === 'image' && args[1] === 'rm') { save(built.filter(image => !args.slice(2).includes(image))); process.exit(0); }
process.exit(0);
`, { mode: 0o755 });
  writeFileSync(path.join(bin, 'npm'), `#!/usr/bin/env node
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), args = process.argv.slice(2), state = process.env.TODO_DEMO_STATE, here = path.dirname(process.argv[1]);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: 'npm', args, images: process.env.TODO_DEMO_IMAGES, sample: process.env.TODO_DEMO_SAMPLE }) + '\\n');
if (state) fs.mkdirSync(state, { recursive: true });
if (args[1] === 'demo') fs.writeFileSync(path.join(state, 'demo-runtime.json'), JSON.stringify({ project: process.env.TODO_DEMO_PROJECT, directory: fs.mkdtempSync(path.join(os.tmpdir(), 'todo-demo-')) }));
if (args[1] === 'demo' && !process.env.TODO_DEMO_SAMPLE) fs.writeFileSync(path.join(state, 'demo.json'), JSON.stringify({ tasks: 15, image_id: 'sha256:demo' }));
if (args[1] === 'screenshots') {
  fs.writeFileSync(path.join(state, 'opensource-screenshots.json'), JSON.stringify({ image: 'sha256:fake' }));
  if (fs.existsSync(path.join(here, 'vanish'))) fs.writeFileSync(${JSON.stringify(built)}, '[]');
}
`, { mode: 0o755 });
  const script = fileURLToPath(new URL('../scripts/capture-screenshots.mjs', import.meta.url));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('TODO_')));
  const run = (args = []) => {
    const result = spawnSync(process.execPath, [script, ...args], { cwd: checkout, encoding: 'utf8', timeout: 60000, env: { ...environment, PATH: `${bin}${path.delimiter}${environment.PATH}`, PACTA_LOCK_HOLDER_MACHINE: 'Readme Capture/7' } });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
    return { ...result, calls, output: result.stdout + result.stderr };
  };
  const images = () => Object.values(JSON.parse(readFileSync(path.join(checkout, 'artifacts/readme-capture/build.compose.json'), 'utf8')).services).map(service => service.image);
  return { bin, checkout, run, images, built: () => JSON.parse(readFileSync(built, 'utf8')) };
}
const removals = calls => calls.filter(call => call.tool === 'docker' && call.args[0] === 'image' && call.args[1] === 'rm');

test('F9 the README capture builds, runs and removes only private images and never the checkout tag', t => {
  const c = capture(t), result = c.run();
  assert.equal(result.status, 0, result.output);
  const builds = result.calls.filter(call => call.tool === 'docker' && call.args[0] === 'compose' && call.args.includes('build'));
  assert.equal(builds.length, 1);
  const images = Object.fromEntries(Object.entries(JSON.parse(readFileSync(path.join(c.checkout, 'artifacts/readme-capture/build.compose.json'), 'utf8')).services).map(([name, service]) => [name, service.image]));
  assert.deepEqual(Object.keys(images), ['todo', 'proxy']);
  for (const image of Object.values(images)) assert.match(image, /^todo-readme-capture-[0-9a-f]{12}-(todo|proxy):readme-capture-7$/);
  assert.deepEqual(builds[0].args.slice(-2), ['todo', 'proxy']);
  for (const script of ['demo', 'screenshots']) assert.deepEqual(JSON.parse(result.calls.find(call => call.tool === 'npm' && call.args[1] === script).images), images);
  // The capture loads its own sample, so the demo only starts the stack.
  assert.equal(result.calls.find(call => call.tool === 'npm' && call.args[1] === 'demo').sample, '0');
  assert.ok(result.calls.every(call => !call.args.includes('mwaeckerlin/todo') && !(call.tool === 'docker' && call.args[0] === 'tag') && !(call.tool === 'docker' && call.args[0] === 'image' && call.args[1] === 'tag')), JSON.stringify(result.calls));
  assert.ok(result.calls.every(call => !(call.tool === 'npm' && call.args[1] === 'build')));
  assert.deepEqual(removals(result.calls).map(call => call.args.slice(2)), [Object.values(images)]);
  assert.deepEqual(c.built(), []);
  assert.match(result.stdout, /GREEN: README screenshots from image sha256:fake/);
  assert.equal(existsSync(JSON.parse(readFileSync(path.join(c.checkout, 'artifacts/readme-capture/demo-runtime.json'), 'utf8')).directory), false);
});

test('F9 the demo check runs the full demo on the private images in the isolated project and takes no screenshots', t => {
  const c = capture(t), result = c.run(['--walkthrough']);
  assert.equal(result.status, 0, result.output);
  const demo = result.calls.find(call => call.tool === 'npm' && call.args[1] === 'demo');
  assert.equal(demo.sample, undefined);
  assert.deepEqual(Object.values(JSON.parse(demo.images)), c.images());
  assert.equal(result.calls.some(call => call.tool === 'npm' && call.args[1] === 'screenshots'), false);
  assert.deepEqual(removals(result.calls).map(call => call.args.slice(2)), [c.images()]);
  assert.match(result.stdout, /GREEN: the demo walkthrough passed with 15 tasks on image sha256:demo/);
});

test('F9 a failed image lookup in the cleanup fails the capture and names the private images', t => {
  const c = capture(t); writeFileSync(path.join(c.bin, 'fail-ls'), '');
  const result = c.run();
  assert.notEqual(result.status, 0, result.output);
  for (const image of c.images()) assert.ok(result.stderr.includes(image), result.stderr);
  assert.match(result.stderr, /may remain: Docker could not list the image/);
  assert.doesNotMatch(result.stdout, /GREEN/);
  assert.deepEqual(removals(result.calls), []);
  assert.deepEqual(c.built(), c.images());
});

test('F9 images already gone at the cleanup leave the capture green without a removal', t => {
  const c = capture(t); writeFileSync(path.join(c.bin, 'vanish'), '');
  const result = c.run();
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(removals(result.calls), []);
  assert.match(result.stdout, /GREEN/);
});

test('F9 a second capture of the checkout refuses while the first holds its lock and runs once the holder ended', async t => {
  const gate = mkdtempSync(path.join(tmpdir(), 'todo-capture-gate-')), release = path.join(gate, 'release');
  const c = capture(t), lock = path.join(c.checkout, 'artifacts/readme-capture.lock');
  mkdirSync(path.dirname(lock));
  // The holder keeps the lock until the release file appears, at most one minute.
  const holder = spawn('flock', [lock, process.execPath, '-e', "const fs = require('node:fs'), wait = setInterval(() => fs.existsSync(process.argv[1]) && clearInterval(wait), 50); setTimeout(() => clearInterval(wait), 60000).unref();", release], { stdio: 'ignore' });
  const ended = once(holder, 'exit');
  t.after(async () => { writeFileSync(release, ''); await ended; rmSync(gate, { recursive: true, force: true }); });
  // The holder needs a moment to take the lock; a loaded machine gets ten seconds.
  const deadline = Date.now() + 10000;
  while (spawnSync('flock', ['--nonblock', lock, 'true']).status === 0) {
    assert.ok(Date.now() < deadline, 'the holder did not take the lock');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const refused = c.run();
  assert.equal(refused.status, 75, refused.output);
  assert.match(refused.stderr, /Another README capture of this checkout holds/);
  assert.deepEqual(refused.calls, []);
  assert.equal(existsSync(path.join(c.checkout, 'artifacts/readme-capture')), false);
  writeFileSync(release, ''); await ended;
  const after = c.run();
  assert.equal(after.status, 0, after.output);
  assert.match(after.stdout, /GREEN/);
});
