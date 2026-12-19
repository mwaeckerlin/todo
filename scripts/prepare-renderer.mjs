import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetPath, cratePath } from './library-assets.mjs';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
export function treeCodePath() {
  return process.env.MRW_TREE_CODE ?? join(cratePath('mrw-tree'), 'renderer');
}
const tree = treeCodePath();
const assets = assetPath();
const treeStyle = readFileSync(join(assets, 'tree-theme.css'), 'utf8');
const ui = join(project, 'frontend/node_modules/@mrw/ui');
mkdirSync(ui, { recursive: true });
writeFileSync(join(ui, 'package.json'), JSON.stringify({ name: '@mrw/ui', private: true, type: 'module' }));
for (const file of readdirSync(assets).filter(file => /^(?:react-[a-z]+\.tsx|browser-[a-z]+\.ts)$/.test(file))) {
  const name = file.replace(/^react-/, 'shared-');
  const link = join(ui, name);
  const target = relative(ui, join(assets, file));
  const entry = lstatSync(link, { throwIfNoEntry: false });
  if (entry && !entry.isSymbolicLink()) throw new Error(`The shared module path already exists: ${name}`);
  if (entry && readlinkSync(link) !== target) unlinkSync(link);
  if (!lstatSync(link, { throwIfNoEntry: false })) symlinkSync(target, link);
}
// Every character outside printable ASCII is escaped, so the generated module is plain ASCII.
const ascii = text => JSON.stringify(text).replace(/[^\x20-\x7e]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
writeFileSync(join(project, 'frontend/src/original-task-tree.js'),
  `${readFileSync(join(tree, 'task-tree-element.js'), 'utf8')}\n${readFileSync(join(tree, 'task-tree-bridge.js'), 'utf8')}\n${readFileSync(join(tree, 'task-tree-panel.js'), 'utf8')}\nexport const applicationTreeStyles = ${ascii(treeStyle)};\n`);
console.log('Compiled the shared original task-tree element for React and standalone HTML.');
