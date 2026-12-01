import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { recordedInput } from './fixture-input.mjs';
function docker(args, input) { const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:120000,maxBuffer:64*1024*1024});if(r.status!==0)throw new Error(r.stderr);return r.stdout; }
const image=JSON.parse(docker(['image','inspect','mwaeckerlin/todo']))[0];
assert.ok(image.Config.User&&!['root','0','0:0'].includes(image.Config.User));
const id=docker(['create','mwaeckerlin/todo']).trim();
const temporary=await mkdtemp(path.join(os.tmpdir(),'todo-image-'));
try {
  docker(['export','-o',path.join(temporary,'image.tar'),id]);
  const listing=spawnSync('tar',['-tf',path.join(temporary,'image.tar')],{encoding:'utf8',maxBuffer:64*1024*1024});
  assert.equal(listing.status,0);const files=listing.stdout.split('\n');
  assert.ok(files.includes('usr/bin/todo'));
  for(const f of ['bin/sh','bin/bash','bin/busybox','usr/bin/node','usr/bin/cargo','usr/bin/npm'])assert.ok(!files.includes(f),`${f} must not enter the runtime`);
  const foreign=files.filter(file=>/(^|\/)python|fontconfig|(^|\/)fc-[a-z-]+$|(^|\/)fonts\.conf$|^app\/renderer\//i.test(file));
  assert.deepEqual(foreign,[],'Python, Fontconfig and the former renderer files must not enter the runtime');
  for(const notice of ['CPython-PSF-2.0.txt','d3-hierarchy-ISC.txt','musl-MIT.txt','NotoSans-OFL.txt'])assert.ok(files.includes(`usr/share/licenses/todo/${notice}`),`The image must carry the licence notice ${notice}`);
  const unpacked=spawnSync('tar',['-xf',path.join(temporary,'image.tar'),'-C',temporary,'usr/bin/todo'],{encoding:'utf8'});
  assert.equal(unpacked.status,0,unpacked.stderr);
  const binary=await readFile(path.join(temporary,'usr/bin/todo'));
  assert.ok(binary.includes('Minified React error'),'The embedded React bundle must be the production build');
  assert.ok(!binary.includes('Each child in a list should have a unique'),'The embedded React bundle must not contain the development warnings');
  const spec=docker(['run','--rm','--pull=never','mwaeckerlin/todo','--openapi']);
  assert.ok(JSON.parse(spec).paths['/api/projects/{project}/tasks/{task}/revert']);
  const fonts={};
  for(const name of ['NotoSans-Regular.ttf','NotoSans-Bold.ttf'])fonts[name]=(await readFile(path.join('renderer/fonts',name))).toString('base64');
  const expand=text=>Object.entries(fonts).reduce((value,[name,data])=>value.replaceAll(`{{${name}}}`,data),text);
  const fixtures=[];
  for(const directory of ['tests/fixtures/renderer','artifacts/renderer-reference']){
    let names=[];try{names=await readdir(directory);}catch(error){if(error.code!=='ENOENT')throw error;}
    for(const name of names.filter(name=>name.endsWith('.json')).sort())fixtures.push(path.join(directory,name));
  }
  assert.ok(fixtures.length>=19,'The renderer fixtures are missing');
  for(const fixture of fixtures){
    const source=await readFile(fixture,'utf8'),record=JSON.parse(source);
    const drawing=JSON.parse(docker(['run','--rm','--pull=never','-i','--read-only','mwaeckerlin/todo','--render'],recordedInput(source)));
    for(const format of ['svg','html']){
      const expected=expand(record[format]),actual=drawing[format];
      if(actual===expected)continue;
      let index=0;while(index<actual.length&&actual[index]===expected[index])index++;
      assert.fail(`${fixture} ${format} differs at ${index}: ${JSON.stringify(actual.slice(Math.max(0,index-60),index+100))} versus ${JSON.stringify(expected.slice(Math.max(0,index-60),index+100))}`);
    }
  }
  console.log(`F9 headless non-root image, generated OpenAPI and ${fixtures.length} byte-identical task-tree drawings passed`);
} finally { docker(['rm',id]);await rm(temporary,{recursive:true,force:true}); }
