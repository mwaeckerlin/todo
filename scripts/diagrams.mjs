import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
// `--check` renders every diagram into artifacts/docs only, so a test run leaves the versioned SVGs as committed;
// another PlantUML version draws the same diagram with different bytes.
const check=process.argv.includes('--check');
await mkdir('doc',{recursive:true});await mkdir('artifacts/docs',{recursive:true});
const source=await readFile('ARCHITECTURE.md','utf8');
for(const match of source.matchAll(/```plantuml\n(@startuml ([a-z-]+)[\s\S]*?@enduml)\n```/g)){
  for(const format of ['svg','png']){
    const result=spawnSync('plantuml',[`-t${format}`,'-pipe'],{input:match[1],maxBuffer:16*1024*1024,timeout:60000});
    if(result.status!==0)throw new Error(`Diagram ${match[2]} could not be rendered: ${result.stderr}`);
    const target=format==='svg'&&!check?`doc/${match[2]}.svg`:`artifacts/docs/${match[2]}.${format}`;
    // The versioned SVG is rewritten only when its drawing changed, so an unchanged diagram leaves the checkout untouched.
    const current=await readFile(target).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(!current?.equals(result.stdout))await writeFile(target,result.stdout);
  }
}
