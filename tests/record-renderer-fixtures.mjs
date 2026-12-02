// Records the expected drawings of tests/fixtures/renderer from the Python renderer in an image of an earlier release.
// `--check` compares instead of writing, so a recording can be reproduced against the stored fixtures.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { recordedInput } from './fixture-input.mjs';

const check=process.argv.includes('--check');
const [image]=process.argv.slice(2).filter(argument=>argument!=='--check');
if(!image)throw new Error('Name the image that contains the Python renderer: npm run fixtures:renderer -- <image> [--check]');
const directory='tests/fixtures/renderer';
// The Rust renderer's font family and its title for a drawing without a project name.
const [family,untitled]=['TaskTree','Task Tree'];
const fonts={};
for(const name of ['NotoSans-Regular.ttf','NotoSans-Bold.ttf'])fonts[name]=(await readFile(path.join('renderer/fonts',name))).toString('base64');

function draw(input){
  const result=spawnSync('docker',['run','--rm','-i','--pull=never','--network','none','--read-only','--workdir','/app','--entrypoint','/usr/bin/python3',image,'/app/renderer/render.py'],{input,encoding:'utf8',maxBuffer:256*1024*1024,timeout:600000});
  if(result.status!==0)throw new Error(`The Python renderer in ${image} failed: ${result.stderr||result.error}`);
  return JSON.parse(result.stdout);
}

// The Python renderer names its font family and its untitled drawings differently; both names are data, not layout.
function neutral(drawing,named){
  const original=drawing.svg.match(/font-family="([^,"]+), /)?.[1];
  assert.ok(original,'The recorded picture names no font family.');
  let {svg,html}=drawing;
  [svg,html]=[svg,html].map(text=>text.replaceAll(original,family));
  if(!named){
    const title=svg.match(/<title>([^<]*)<\/title>/)?.[1];
    assert.ok(title,'The recorded picture has no title.');
    [svg,html]=[svg,html].map(text=>text.replaceAll(title,untitled));
  }else{
    // The Python renderer replaced page placeholders inside a project name; the heading repeats the escaped page title.
    const title=html.match(/<title>([^<]*)<\/title>/)?.[1],[open,close]=['\\u003ch1\\u003e','\\u003c/h1\\u003e'];
    const start=html.indexOf(open)+open.length,end=html.indexOf(close,start);
    assert.ok(title!==undefined&&start>=open.length&&end>start,'The recorded page has no title and heading.');
    html=html.slice(0,start)+title.replaceAll('&','\\u0026')+html.slice(end);
  }
  // A legend section without entries is hidden; the Python renderer's styles overrode that hidden state with display: contents.
  const contents='aside section { display: contents; }\\n',hidden='aside section[hidden] { display: none; }\\n';
  assert.equal(html.split(contents).length,2,'The recorded page styles no longer hold one legend section rule.');
  html=html.replace(contents,contents+hidden);
  for(const [name,data] of Object.entries(fonts))[svg,html]=[svg,html].map(text=>text.replaceAll(data,`{{${name}}}`));
  return {svg,html};
}

const names=(await readdir(directory)).filter(name=>name.endsWith('.json')).sort();
assert.ok(names.length>=19,'The renderer fixtures are missing');
const differing=[];
for(const name of names){
  const file=path.join(directory,name),source=await readFile(file,'utf8'),input=recordedInput(source);
  const {svg,html}=neutral(draw(input),'name' in JSON.parse(input));
  const recorded=`{\n "input": ${input},\n "svg": ${JSON.stringify(svg)},\n "html": ${JSON.stringify(html)}\n}\n`;
  if(check){if(recorded!==source)differing.push(name);}
  else await writeFile(file,recorded);
}
assert.deepEqual(differing,[],'These fixtures differ from the recording');
console.log(`${check?'Compared':'Recorded'} ${names.length} renderer fixtures from ${image}`);
