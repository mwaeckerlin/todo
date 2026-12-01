import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const read = name => readFileSync(join(project, name), 'utf8');
// Every character outside printable ASCII is escaped, so the generated module is plain ASCII.
const ascii = text => JSON.stringify(text).replace(/[^\x20-\x7e]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
writeFileSync(join(project, 'frontend/src/original-task-tree.js'),
  `${read('renderer/task-tree-element.js')}\n${read('frontend/public/task-tree-bridge.js')}\nexport const applicationTreeStyles = ${ascii(read('frontend/public/task-tree-bridge.css'))};\n`);
console.log('Compiled the shared original task-tree element for React and standalone HTML.');
