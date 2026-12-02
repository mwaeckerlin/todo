import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { frontendBuilt } from './entry.mjs';

function run(executable, args) {
  const result = spawnSync(executable, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${executable} ${args.join(' ')} failed`);
}
run('node', ['scripts/prepare-renderer.mjs']);
const module = await readFile('frontend/src/original-task-tree.js', 'utf8');
assert.ok(module.startsWith(await readFile('renderer/task-tree-element.js', 'utf8')), 'React must compile the same custom element as the standalone page');
frontendBuilt();
run('cargo', ['test', '--locked', '--test', 'renderer']);
console.log('F4 F9 renderer module and byte-identical drawings passed');
