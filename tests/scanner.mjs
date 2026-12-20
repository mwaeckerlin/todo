import { spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
const url=(await readFile('artifacts/visual-url.txt','utf8')).trim();
function docker(args,allowed=false){const r=spawnSync('docker',args,{encoding:'utf8',maxBuffer:16*1024*1024});if(r.status!==0&&!allowed)throw new Error(r.stderr||r.stdout);if(r.stdout)console.log(r.stdout.slice(-2000));return r.stdout.trim();}
const click=css=>({action:'click',target:{css}});
const clickIfVisible = css => ({ ...click(css), when: { visible: { css } } });
const expand = clickIfVisible('button[aria-label="Expand sidebar"]');
const collapse = clickIfVisible('button[aria-label="Collapse sidebar"]');
const visible = (css, label) => ({ action: 'waitForSelector', target: { css }, state: 'visible', label });
const headerReady = {
  action: 'waitForSelector',
  target: { css: 'header.top:is([data-inline-groups], [data-layout="compact"], [data-layout="tight"])' },
  state: 'visible',
};
const navigation = view => [
  headerReady,
  clickIfVisible('header.top button.menu-button[aria-expanded="false"]'),
  click(`header.top #primary-navigation a[href="#${view}"]`),
];
const accountMenu = [headerReady, clickIfVisible('header.top button.account-button[aria-expanded="false"]')];
const apiReference = 'header.top .account-panel a[href$="/api/docs"]';
const live = visible('header.top button.status[data-state="ok"]', 'Project live connection');
const moveDelivery = '.markdown-list [data-reference="delivery"] > .list-row > .list-handle';
const edit={action:'press',target:{css:'[aria-label="Bubble Delivery updated"]'},key:'F2'};
const states={
  list:[expand,...navigation('list')],
  listmove:[
    expand,...navigation('list'),
    visible(`${moveDelivery}:enabled`, 'Editable list move handle'),
    {action:'press',target:{css:moveDelivery},key:'Space',label:'Pick up the Delivery branch'},
  ],
  bubbles:[],legend:[clickIfVisible('details.tree-legend > summary')],board:[expand,...navigation('board')],history:[expand,...navigation('history')],
  children:[expand,...navigation('board'),click('[role=link][aria-label="Open children of Delivery updated"]')],
  editor:[edit],dependencies:[edit,click('button[aria-label="Show dependencies"]')],markdown:[edit,click('button:has-text("Markdown source")')],
  revisions:[edit,click('[role="tab"]:has-text("Task history")')],
  sprints:[expand,...navigation('sprints')],members:[expand,...navigation('members')],settings:[expand,...accountMenu,click('header.top .account-panel a[href="#settings"]')],
  sidebar:[expand],collapsed:[expand,click('button[aria-label="Collapse sidebar"]')],
  filters:[expand,click('.filters summary')],
  rename:[expand,click('button[aria-label="Rename project"]')],
  link:[edit,click('.milkdown-top-bar button:has(svg[aria-label="Link"])')],
  importerror:[expand,click('.file-actions button:text-is("Load")'),{action:'upload',target:{css:'input[type="file"]'},files:['/tmp/invalid.md']}],
  context:[{action:'press',target:{css:'[aria-label="Bubble Delivery updated"]'},key:'Shift+F10'}],
  hover:[{action:'hover',target:{css:'[aria-label="Bubble Task 1.1"]'}}],
  conflict:[
    expand,...accountMenu,
    {action:'expectPopup',name:'remote',trigger:{...click(apiReference),button:'middle'},label:'Open the API reference in a second tab'},
    visible('#operations article:first-child', 'API reference in the second tab'),
    {action:'goto',url,waitUntil:'domcontentloaded'},
    visible(edit.target.css, 'Delivery task in the second tab'),
    live,
    {action:'usePage',name:'main'},
    clickIfVisible('header.top button.account-button[aria-expanded="true"]'),
    collapse,
    live,
    edit,
    {action:'fill',target:{label:'Title',exact:true,within:{css:'dialog.task-editor[open]'}},value:'Retained conflict draft',label:'Enter the first-tab draft'},
    {action:'usePage',name:'remote'},
    edit,
    {action:'fill',target:{role:'textbox',name:'Description',exact:true,within:{css:'dialog.task-editor[open]'}},value:'Changed from the second tab',label:'Edit the task in the second tab'},
    click('dialog.task-editor[open] button:text-is("Save task")'),
    {action:'expectHidden',target:{css:'dialog.task-editor'},label:'Wait for the second-tab save'},
    {action:'usePage',name:'main'},
    visible('dialog.task-editor > .notice:has-text("The task changed elsewhere. Your draft is retained.")', 'First-tab draft conflict'),
    {action:'closePage',name:'remote'}
  ],
  api:[expand,...accountMenu,click(apiReference)],
  signin:[],signinerror:[]
};
const readySelectors={bubbles:'.task-tree-host',board:'.board',history:'.history-list > li:first-child > button',editor:'.milkdown .ProseMirror',markdown:'label:has-text("Details Markdown") textarea',revisions:'.history-list > li:first-child > button',sprints:'label:has-text("Sprint title") input',members:'.members label:first-of-type select',sidebar:'.project-sidebar',collapsed:'button[aria-label="Expand sidebar"]',filters:'.filter-fields',rename:'.project-dialog',link:'.milkdown-link-edit[data-show="true"] input',context:'.context-menu',hover:'[role="tooltip"]',api:'#operations article:first-child'};
const label=process.argv[2]??'final';if(!/^[a-z0-9-]+$/.test(label))throw new Error('Invalid scanner output label.');
readySelectors.children='.board';
readySelectors.dependencies='[role="listbox"]';
readySelectors.settings='.settings form';
readySelectors.list='.markdown-list';
readySelectors.listmove=`${moveDelivery}[aria-pressed="true"]`;
readySelectors.legend='.task-tree-host';
readySelectors.importerror='.workspace-message[role="alert"]:has-text("invalid due date")';
readySelectors.conflict='dialog.task-editor > .notice';
readySelectors.hover='aside.task-preview';
readySelectors.signin='input[name="uidField"]';
readySelectors.signinerror='.entry [role="alert"]:has-text("Sign-in was declined")';
const printOnly=process.argv.includes('--print-only');const failures=[];
const config={version:1,stabilize:{settleMs:0,scrollSettleMs:100,networkIdle:false,preScroll:false},diagnostics:{captureConsole:true,failOnPageError:true,failOnHttpError:true}};
if(printOnly)Object.assign(config,{viewports:{presets:['full-hd'],derived:false},screenshots:{enabled:false}});
await writeFile('artifacts/scanner-invalid.md','- ⬜H2 20260230 Invalid - Keep the Existing Data #invalid');
for(const [state,steps]of Object.entries(states)){
  if(printOnly&&state!=='bubbles')continue;
  const signedOut=state==='signin'||state==='signinerror';const target=new URL(url);
  if(state==='signinerror'){target.pathname=target.pathname.replace(/\/$/,'')+'/auth/callback';target.search='?error=access_denied';}
  await writeFile('artifacts/scanner-config.json',JSON.stringify({...config,navigation:{failOnErrorStatus:state!=='signinerror'},diagnostics:{...config.diagnostics,failOnHttpError:!signedOut&&state!=='importerror'}}));
  const workflow={version:1,name:state,defaults:{timeout:20000},steps:[{action:'waitForSelector',target:{css:signedOut?readySelectors[state]:'[aria-label="Bubble Delivery updated"]'},state:'visible'},...steps,{action:'waitForSelector',target:{css:readySelectors[state]},state:'visible'},{action:'ready'}]};
  await writeFile('artifacts/scanner-workflow.json',JSON.stringify(workflow));
  const name=`todo-scan-${process.pid}-${state}`;const out=path.resolve(`artifacts/${label}/scan-${state}`);await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
  let id;
  try{
    let run,info,log,logPath;
    // The scanner shares the host network; a network interface another process adds or removes aborts its requests, and one more attempt repeats that state.
    for(let attempt=1;attempt<=2;attempt++){
      if(id){docker(['rm','-f',id],true);id=undefined;}
      id=docker(['create','--name',`${name}-${attempt}`,'--network','host','--shm-size','1g','-e',`TARGET_URL=${target.href}`,...(signedOut?[]:['-e','STORAGE_STATE=/tmp/state.json']),'-e','WORKFLOW_FILE=/tmp/workflow.json','-e','CONFIG_FILE=/tmp/config.json','-e','ON_EXISTING=overwrite','mwaeckerlin/webdesign-scanner']);
      for(const [source,target]of [...(signedOut?[]:[['artifacts/visual-session.json','state.json']]),['artifacts/scanner-workflow.json','workflow.json'],['artifacts/scanner-config.json','config.json'],['artifacts/scanner-invalid.md','invalid.md']])docker(['cp',source,`${id}:/tmp/${target}`]);
      run=spawnSync('docker',['start','-a',id],{encoding:'utf8',maxBuffer:32*1024*1024});
      log=(run.stdout??'')+(run.stderr??'');
      logPath=path.join(out,attempt===1?'scanner.log':`scanner-${attempt}.log`);
      await writeFile(logPath,log);
      info=JSON.parse(docker(['inspect',id]))[0];
      if((run.status===0&&info.State.ExitCode===0)||!log.includes('net::ERR_NETWORK_CHANGED'))break;
    }
    docker(['cp',`${id}:/out/.`,out],true);
    if(run.status!==0||info.State.ExitCode!==0){
      const reason = log.split('\n').find(line => line.startsWith('[error]'));
      throw new Error(`Scanner ${state} failed: ${run.status}/${info.State.ExitCode}. ${reason ? `${reason}\n` : ''}See ${logPath}.`);
    }
    if(state==='bubbles'){
      const pages=await readdir(path.join(out,'print','png'));
      for(const format of ['a3','a4','a5','letter'])for(const orientation of ['portrait','landscape']){
        const matches=pages.filter(name=>name.startsWith(`${format}-${orientation}-p`)&&name.endsWith('.png'));
        if(matches.length!==1)failures.push(`${format} ${orientation}: expected one complete bubble diagram page, received ${matches.length}`);
      }
    }
    console.log(`Scanner ${label}/${state}: captured`);
  }catch(error){failures.push(error.message);
  }finally{if(id)docker(['rm','-f',id],true);}
}
await writeFile(`artifacts/${label}/scanner-results.json`,JSON.stringify({failures,at:new Date().toISOString()},null,2));
if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}
