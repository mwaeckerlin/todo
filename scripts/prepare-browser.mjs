import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargoMetadata, crate } from './library-assets.mjs';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const target = 'wasm32-unknown-unknown';
const version = crate('wasm-bindgen').version;
const targetDir = cargoMetadata().target_directory;
const toolRoot = join(targetDir, 'tools', 'wasm-bindgen', version);
const localTool = join(toolRoot, 'bin', 'wasm-bindgen');
const frontend = join(project, 'frontend', 'public', 'pkg');

function run(command, args) {
  execFileSync(command, args, { cwd: project, stdio: 'inherit' });
}

const standardLibrary = execFileSync('rustc', ['--print', 'target-libdir', '--target', target], { cwd: project, encoding: 'utf8' }).trim();
if (!existsSync(standardLibrary)) run('rustup', ['target', 'add', target]);

const installed = spawnSync('wasm-bindgen', ['--version'], { encoding: 'utf8' });
const tool = installed.stdout?.trim() === `wasm-bindgen ${version}` ? 'wasm-bindgen' : localTool;
if (tool === localTool && !existsSync(localTool)) {
  run('cargo', ['install', 'wasm-bindgen-cli', '--locked', '--version', version, '--root', toolRoot]);
}

run('cargo', ['build', '--locked', '--release', '-p', 'mrw-ui', '--target', target]);
mkdirSync(frontend, { recursive: true });
run(tool, ['--target', 'web', '--out-dir', frontend, join(targetDir, target, 'release', 'mrw_ui.wasm')]);
