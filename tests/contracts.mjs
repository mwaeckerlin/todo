import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { testEnvironment } from './environment.mjs';
const read = p => readFile(p, 'utf8');
for(const directory of ['scripts','tests'])for(const file of await readdir(directory)){
  if(!file.endsWith('.mjs'))continue;
  const parsed=spawnSync(process.execPath,['--check',`${directory}/${file}`],{encoding:'utf8'});
  assert.equal(parsed.status,0,`${directory}/${file}: ${parsed.stderr}`);
}
const features = [...(await read('FEATURES.md')).matchAll(/^- \*\*F(\d+)\b/gm)].map(m => m[1]);
assert.equal(features.length, 13);
assert.equal(new Set(features).size, features.length);
const registry = await read('TESTS.md');
const workarounds = [...(await read('SECURITY-WORKAROUNDS.md')).matchAll(/^SECURITY-WORKAROUND: ([^,]+),.* next review (\d{4}-\d{2}-\d{2})\.$/gm)];
assert.ok(workarounds.length > 0, 'SECURITY-WORKAROUNDS.md names no dated workaround');
for (const [, name, next] of workarounds) assert.ok(Date.now() < Date.parse(`${next}T23:59:59Z`), `Review the dependency workaround ${name}: its review date ${next} has passed`);
const backlog = await read('TODO.md');
for (const id of features) {
  assert.match(registry, new RegExp(`\\bF${id}\\b`));
  const entry = [...backlog.matchAll(new RegExp(`^([ ]*)- .* #F${id}$`, 'gm'))];
  assert.equal(entry.length, 1, `F${id} must retain one trailing task ID`);
  assert.match(backlog, new RegExp(`^# [^\\n]+ \\(#F${id}\\)$`, 'm'));
  const parent = backlog.slice(0, entry[0].index).split('\n').filter(line => /^- /.test(line)).at(-1);
  const expected = {1:'Projects',2:'Task Management',3:'Interchange',4:'Personal Views',5:'Personal Views',6:'Projects',7:'Task Management',8:'Projects',9:'Deployment',10:'Planning Automation',11:'Planning Automation',12:'Personal Views',13:'Configuration'}[id];
  assert.ok(parent?.includes(` ${expected} - `), `F${id} belongs under ${expected}`);
}
for (const f of ['README.md','ARCHITECTURE.md','CHANGELOG.md','LICENSE','Dockerfile','docker-compose.yml']) assert.ok((await read(f)).length > 0, f);
// The specification names the default workflow, the editor fields and the restorable fields the code defines.
const settingsSource = await read('src/settings.rs');
const defaults = {
  statuses: [...settingsSource.matchAll(/\("\w+", "([^"]+)", "#[0-9a-f]{6}"/g)].map(m => m[1]),
  priorities: [...settingsSource.matchAll(/\("[A-Z0-9]","(\w+)",[\d.]+\)/g)].map(m => m[1]),
  roles: [...settingsSource.matchAll(/label:"([^"]+)"\.into\(\),groups/g)].map(m => m[1]),
};
assert.deepEqual(defaults, {statuses:['Open','Planned','In Work','Merged','Staged','Deployed','Waiting','Dropped'],priorities:['High','Medium','Low'],roles:['Viewer','Developer','Project Manager','Administrator']}, 'src/settings.rs changed its defaults: update this contract and every document that names them');
const specification = Object.fromEntries(await Promise.all(['FEATURES.md','TODO.md','README.md','CONTRIBUTING.md','ARCHITECTURE.md'].map(async f => [f, await read(f)])));
const listed = {};
for (const [file, source] of Object.entries(specification)) for (const [kind, labels] of Object.entries(defaults)) {
  const text = source.replaceAll('**', '');
  const start = `${labels[0]}, ${labels[1]}`;
  for (let at = text.indexOf(start); at >= 0; at = text.indexOf(start, at + 1)) {
    // A list ends at the end of its sentence, cell or clause; every name in it is a default, in the order of the defaults.
    const named = text.slice(at).match(/^[^.;|\n]*/)[0].replace(/,? and /, ', ').split(', ').map(label => label.trim()).filter(label => /^[A-Z]/.test(label));
    assert.deepEqual(named, labels, `${file} lists ${named.join(', ')} where the defaults are ${labels.join(', ')}`);
    listed[`${file} ${kind}`] = (listed[`${file} ${kind}`] ?? 0) + 1;
  }
}
for (const expected of ['FEATURES.md statuses', 'FEATURES.md priorities', 'README.md statuses', 'README.md roles', 'TODO.md statuses', 'TODO.md roles']) assert.ok(listed[expected], `${expected.replace(' ', ' no longer lists the default ')}`);
const translations = await Promise.all(['de', 'fr', 'it'].map(async language => [language, JSON.parse(await read(`frontend/src/locales/${language}.json`))]));
const [reference] = translations.map(([, dictionary]) => Object.keys(dictionary).sort());
assert.ok(reference.length > 0);
const placeholders = text => [...text.matchAll(/\{([a-zA-Z]\w*)\}/g)].map(match => match[1]).sort();
for (const [language, dictionary] of translations) {
  assert.deepEqual(Object.keys(dictionary).sort(), reference, language);
  for (const [message, translation] of Object.entries(dictionary)) {
    assert.ok(translation.trim(), `${language}: ${message}`);
    assert.deepEqual(placeholders(translation), placeholders(message), `${language}: ${message}`);
    if (language === 'de') assert.doesNotMatch(translation, /ß/, message);
  }
}
const editor = await read('frontend/src/Editor.tsx');
const editorFields = [...editor.matchAll(/\bkind:\s*'[^']+',\s*label:\s*t\((["'])(.*?)\1\)/g)].map(field => field[2]);
const tableFields = [...specification['FEATURES.md'].matchAll(/^\| (\d+) \| ([^|]+?) \|/gm)].filter(m => m[1] !== 'Position').map(m => m[2]);
assert.deepEqual(tableFields, editorFields, 'FEATURES.md lists other task editor fields than frontend/src/Editor.tsx');
const restorable = (await read('frontend/src/types.ts')).match(/taskFields = \[([^\]]+)\]/)[1].match(/[\w]+/g);
const restoreNames = {parent_id:'parent',due_date:'due date',archived:'archived flag',sprint_id:'sprint',depends_on:'dependencies'};
const offered = specification['FEATURES.md'].match(/\*\*Fields to restore\*\* offers ([^.]+)\./)[1].split(/, | and /);
assert.deepEqual(offered, restorable.map(field => restoreNames[field] ?? field), 'FEATURES.md lists other restorable fields than taskFields in frontend/src/types.ts');
// Behaviour 0.1.3 removed is named only where a sentence or backlog entry says it is legacy, removed or to be redesigned.
for (const [file, text] of Object.entries(specification)) for (const sentence of text.split(/(?<=\.)\s+|\n/)) {
  if (/\blegacy\b|\bremoved\b|\bredesign/i.test(sentence)) continue;
  for (const removed of [/\bnext[- ]week\b/i, /\bthis[- ]week\b/i, /date shading/i, /progressively red/i, /\bDone\b/, /\bseven\b/])
    assert.doesNotMatch(sentence, removed, `${file} still describes behaviour 0.1.3 removed: ${sentence.slice(0, 200)}`);
}
for (const f of await readdir(new URL('.', import.meta.url))) {
  if (!f.endsWith('.spec.ts')) continue;
  assert.doesNotMatch(await read(`tests/${f}`), /(?:test|describe|it)\.(?:skip|only|fixme)\s*\(/);
}
const { parse } = await import('yaml');
const compose = parse(await read('docker-compose.yml'));
for (const service of Object.values(compose.services)) {
  assert.notEqual(String(service.user), '0');
  assert.ok(!service.privileged);
  for (const volume of service.volumes ?? []) assert.ok(!String(volume).startsWith('.'));
}
const resolved=spawnSync('docker',['compose','-p','todo-contract','-f','docker-compose.yml','-f','tests/databases.compose.yml','config','--format','json'],{encoding:'utf8',env:testEnvironment({...process.env,TODO_DATABASE_URL:'postgres://external.invalid/application',BIND_ADDRESS:'0.0.0.0',TODO_PORT:'18080'})});
assert.equal(resolved.status,0,resolved.stderr);
const testCompose=JSON.parse(resolved.stdout);
assert.equal(new URL(testCompose.services.todo.environment.DATABASE_URL).hostname,'database');
const ports=Object.entries(testCompose.services).flatMap(([service,settings])=>(settings.ports??[]).map(port=>({service,address:port.host_ip,published:port.published,target:port.target})));
assert.deepEqual(ports,[{service:'proxy',address:'127.0.0.1',published:'18080',target:8080}],'Traefik must publish the sole local port');
assert.equal(testCompose.services.todo.environment.OIDC_ISSUER,'http://localhost:18080/auth/application/o/todo/');
assert.equal(testCompose.services.authentik.environment.AUTHENTIK_WEB__PATH,'/auth/');
assert.equal(testCompose.services.todo.environment.APP_BASE_PATH,'/todo');
assert.equal(testCompose.services.authentik.environment.TODO_REDIRECT_URI,'http://localhost:18080/todo/auth/callback');
console.log('F1–F13 documentation, Compose and test-isolation contracts passed');
