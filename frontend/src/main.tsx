import { MessageProvider, headerLanguage, useText } from '@mrw/ui/shared-text';
import { appLanguage, messages, type Language } from './language';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Plus, Pencil, Trash2, Upload, FileJson, FileText } from 'lucide-react';
import { webSocketUrl } from '@mrw/ui/browser-socket';
import { Breadcrumbs, ContextActions, ContextFields, MountedViewPane, narrowWorkspace, SessionEntry, SharedHeader, ViewPane, Workspace, WorkspaceAssignments, WorkspaceButton, WorkspaceDialog, WorkspaceEmpty, WorkspaceExport, WorkspaceFilePicker, WorkspaceFilters, WorkspaceMessage, WorkspaceSelect, WorkspaceToolbar } from '@mrw/ui/shared-workspace';
import { api, setCsrf, download, clearSession, sessionFetch, appPath, ApiError, SessionEnded } from './api';
import { useTree } from './diagram';
import { TaskBoard } from './board';
import { Editor } from './Editor';
import { EditorField } from '@mrw/ui/shared-editor';
import { DateField } from '@mrw/ui/shared-fields';
import { History } from './History';
import { Sprints } from './Sprints';
import { TaskList } from './TaskList';
import { TaskPreviews } from './TaskPreview';
import { Workflow, workflowStatus } from './Workflow';
import { Settings } from './Settings';
import { exportPicture } from './exports';
import { blank, descendants, dateString, userLabel, type Project, type Task, type User, type Person, type Sprint } from './types';

const views = { Bubbles: 'overview', Board: 'layers', List: 'list', Sprints: 'calendar', History: 'history', Members: 'account', Settings: 'settings' } as const;
type View = keyof typeof views;
const defaultView: View = 'Bubbles';
const viewHref = (view: View) => `#${view.toLowerCase()}`;
const hashView = () => location.hash ? (Object.keys(views) as View[]).find(view => location.hash === viewHref(view)) : defaultView;

const authenticationError=document.querySelector<HTMLMetaElement>('meta[name="auth-error"]')?.content??'';
interface SessionInfo {user:User;csrf_token:string;configuration:Workflow;authentik:{profile:string;users:string|null};settings:{sprint_days:number};session_expires_at:number;server_time:number}
function TreeHost({ hidden, language, ...options }: Parameters<typeof useTree>[0] & { hidden: boolean; language: Language }) {
  const panel = useTree(options);
  return <MountedViewPane {...panel} identity={panel.identity + ":" + language} hidden={hidden}/>;
}
function App({ language, changeLanguage }: { language: Language; changeLanguage: (value: string) => void }) {
  const t = useText();
  const [configuration,setConfiguration]=useState<Workflow|null>(null);const [authentik,setAuthentik]=useState<{profile:string;users:string|null}|null>(null);
  const statuses=configuration?.statuses.map(item=>item.id)??[];const statusNames=Object.fromEntries(configuration?.statuses.map(item=>[item.id,item.label])??[]);
  const [identity,setIdentity]=useState<User|null|undefined>(undefined);const [projects,setProjects]=useState<Project[]>([]);const [project,setProject]=useState(new URLSearchParams(location.search).get('project')??'');
  const [tasks,setTasks]=useState<Task[]>([]);const [users,setUsers]=useState<Person[]>([]);const [tab,setTab]=useState<View>(()=>hashView()??defaultView);const [focus,setFocus]=useState<string|null>(null);const [editing,setEditing]=useState<{task:Task;titleOnly?:boolean}|null>(null);
  const [error,setError]=useState('');const [notice,setNotice]=useState('');const [connected,setConnected]=useState(false);const [tick,setTick]=useState(0);const [search,setSearch]=useState('');const [owner,setOwner]=useState('');const [priority,setPriority]=useState('');const [status,setStatus]=useState('');const [due,setDue]=useState('');const [archived,setArchived]=useState(false);
  const [newProject,setNewProject]=useState(false);const [deleting,setDeleting]=useState(false);const [renaming,setRenaming]=useState(false);const [newName,setNewName]=useState('');const [context,setContext]=useState<{task:Task;x:number;y:number}|null>(null);const [scope,setScope]=useState('all');const [members,setMembers]=useState<Record<string,string>>({});const [membersProject,setMembersProject]=useState('');const [membersSequence,setMembersSequence]=useState(0);
  const [sprints,setSprints]=useState<Sprint[]>([]);const [sprintFilter,setSprintFilter]=useState('');const [sprintDays,setSprintDays]=useState(14);
  const [sidebarOpen,setSidebarOpen]=useState(()=>!narrowWorkspace().matches);const [importBusy,setImportBusy]=useState(false);
  const [navigation,setNavigation]=useState(0);
  const [projectSequence,setProjectSequence]=useState(0);const [projectError,setProjectError]=useState('');const [projectBusy,setProjectBusy]=useState(false);
  const upload=useRef<HTMLInputElement>(null);const uploadTarget=useRef<Record<string,number>>({});
  const latest=useRef({project:'',sequence:0});const selectedProject=useRef(project);selectedProject.current=project;
  const active=projects.find(p=>p.id===project);const allows=(permission:string)=>!!identity?.permissions.includes(permission);const canEdit=!!active&&allows('tasks.update');
  const documentTitle=active?.name??'';
  const canConfigure=allows('configuration.read')||allows('administration.update');
  useEffect(()=>{
    if(!identity)return;
    if(!identity.permissions.includes('tasks.read')){setTasks([]);setSprints([]);setFocus(null);setEditing(null);setContext(null);setTab(canConfigure?'Settings':'Members');}
    if(!identity.permissions.includes('projects.read')){setProjects([]);setProject('');}
    if(!identity.permissions.includes('user-management.read'))setMembers({});
    if(!identity.permissions.includes('projects.create'))setNewProject(false);
    if(!identity.permissions.includes('projects.update'))setRenaming(false);
    if(!identity.permissions.includes('projects.delete'))setDeleting(false);
    if(identity.permissions.includes('projects.read')&&project)void refresh().catch(error=>setError(error.message));
  },[identity]);
  useEffect(()=>{
    function ended(event:Event){flushSync(()=>{setIdentity(null);setConfiguration(null);setAuthentik(null);setProjects([]);setProject('');selectedProject.current='';latest.current={project:'',sequence:0};setTasks([]);setUsers([]);setSprints([]);setMembers({});setMembersProject('');setMembersSequence(0);setFocus(null);setEditing(null);setContext(null);setNewProject(false);setRenaming(false);setDeleting(false);setNewName('');setError('');setNotice('');setSearch('');setOwner('');setPriority('');setStatus('');setDue('');setSprintFilter('');setConnected(false);uploadTarget.current={};if(upload.current)upload.current.value='';});const url=new URL(location.href);url.searchParams.delete('project');history.replaceState({},'',url);if((event as CustomEvent).detail?.redirect!==false)location.replace(appPath('/auth/login'));}
    window.addEventListener('todo-session-ended',ended);
    return()=>window.removeEventListener('todo-session-ended',ended);
  },[]);
  useEffect(()=>{
    if(!identity)return;
    let disposed=false,socket:WebSocket|undefined,retry:ReturnType<typeof setTimeout>|undefined,expiry:ReturnType<typeof setTimeout>|undefined;
    async function connect(){
      if(disposed||!navigator.onLine)return;
      try{const me=await api<SessionInfo>('/api/me');if(disposed)return;clearTimeout(expiry);expiry=setTimeout(()=>clearSession(),Math.max(0,me.session_expires_at-me.server_time));
        const current=new WebSocket(webSocketUrl(appPath('/api/session/events')));socket=current;
        current.onmessage=event=>{const message=JSON.parse(event.data);if(message.configuration)void api<SessionInfo>('/api/me').then(value=>{if(!disposed){setConfiguration(value.configuration);setAuthentik(value.authentik);setIdentity(old=>old&&JSON.stringify(old)!==JSON.stringify(value.user)?value.user:old);}}).catch(error=>setError(error.message));};
        current.onclose=event=>{if(disposed||socket!==current)return;socket=undefined;if(event.code===4001||event.code===4003){clearSession();return;}retry=setTimeout(()=>void connect(),1000);};
      }catch{if(!disposed)retry=setTimeout(()=>void connect(),1000);}
    }
    function resume(){if(!socket){clearTimeout(retry);void connect();}}
    function check(){if(document.visibilityState==='visible')void api('/api/me').catch(()=>{});}
    function pageHidden(){clearSession(false,false);}
    function pageShown(event:PageTransitionEvent){if(event.persisted)location.reload();}
    window.addEventListener('online',resume);window.addEventListener('focus',check);window.addEventListener('pagehide',pageHidden);window.addEventListener('pageshow',pageShown);document.addEventListener('visibilitychange',check);void connect();
    return()=>{disposed=true;clearTimeout(retry);clearTimeout(expiry);socket?.close();window.removeEventListener('online',resume);window.removeEventListener('focus',check);window.removeEventListener('pagehide',pageHidden);window.removeEventListener('pageshow',pageShown);document.removeEventListener('visibilitychange',check);};
  },[identity]);
  const refresh=useCallback(async()=>{if(!project)return;const p=await api<Project&{tasks:Task[];sprints:Sprint[];members:Record<string,string>;preamble?:string}>(`/api/projects/${project}`).catch(async(error)=>{if(error instanceof ApiError&&error.status===404&&selectedProject.current===project){setTasks([]);setSprints([]);setMembers({});setEditing(null);setContext(null);setFocus(null);setProject('');setProjects(await api<Project[]>('/api/projects'));setError('This project was deleted. Select another project.');return null;}throw error;});if(!p)return;if(selectedProject.current!==project||(latest.current.project===project&&p.sequence<latest.current.sequence))return;latest.current={project,sequence:p.sequence};setTasks(p.tasks);setSprints(p.sprints);setMembers(p.members);setMembersProject(p.id);setMembersSequence(p.sequence);setProjects(old=>old.map(v=>v.id===p.id?p:v));setTick(t=>t+1);},[project]);
  useEffect(() => {
    if (authenticationError) {
      setIdentity(null);
      return;
    }
    api<SessionInfo>('/api/me').then(async me => {
      setCsrf(me.csrf_token);
      setConfiguration(me.configuration);
      setAuthentik(me.authentik);
      setIdentity(me.user);
      setSprintDays(me.settings.sprint_days);
      const grants = me.user.permissions;
      const [ps, us] = await Promise.all([
        grants.includes('projects.read') ? api<Project[]>('/api/projects') : Promise.resolve([]),
        grants.includes('tasks.read') || grants.includes('user-management.read') ? api<Person[]>('/api/users') : Promise.resolve([]),
      ]);
      setProjects(ps);
      setUsers(us);
      setProject(old => ps.some(p => p.id === old) ? old : ps[0]?.id ?? '');
      if (!grants.includes('tasks.read')) setTab(grants.includes('configuration.read') || grants.includes('administration.update') ? 'Settings' : 'Members');
    }).catch(error => {
      if (error instanceof SessionEnded) return;
      setIdentity(null);
      setError(error.message);
    });
  }, []);
  useEffect(()=>{document.title=active?.name??t('Tasks');},[active?.name,t]);
  useEffect(()=>{if(!project)return;const url=new URL(location.href);url.searchParams.set('project',project);history.replaceState({},'',url);setFocus(null);setTasks([]);setSprints([]);setMembersProject('');setSprintFilter('');setContext(null);setError('');setNotice('');void refresh().catch(e=>setError(e.message));},[project,refresh]);
  useEffect(()=>{
    if(!identity||!project||!identity.permissions.includes('tasks.read'))return;
    let closed=false,socket:WebSocket|undefined,retry:ReturnType<typeof setTimeout>|undefined,refreshTimer:ReturnType<typeof setTimeout>|undefined,after=0;
    setConnected(false);
    function connect(){
      if(closed||!navigator.onLine||socket)return;
      clearTimeout(retry);
      const url=webSocketUrl(appPath(`/api/projects/${project}/events`));url.searchParams.set('after',String(after));
      const current=new WebSocket(url);socket=current;
      current.onopen=()=>{if(closed||socket!==current)return;setConnected(true);void refresh().catch(e=>setError(e.message));};
      current.onmessage=event=>{if(closed||socket!==current)return;const message=JSON.parse(event.data);after=Math.max(after,message.sequence);clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>void refresh().catch(e=>setError(e.message)),30);};
      current.onclose=event=>{if(socket!==current)return;socket=undefined;setConnected(false);if(event.code===4001||event.code===4003){clearSession();return;}if(!closed&&navigator.onLine)retry=setTimeout(connect,1000);};
    }
    function offline(){clearTimeout(retry);clearTimeout(refreshTimer);const current=socket;socket=undefined;setConnected(false);current?.close();}
    window.addEventListener('offline',offline);window.addEventListener('online',connect);connect();
    return()=>{closed=true;window.removeEventListener('offline',offline);window.removeEventListener('online',connect);clearTimeout(retry);clearTimeout(refreshTimer);const current=socket;socket=undefined;current?.close();};
  },[identity,project,refresh]);
  useEffect(()=>{if(tab!=='Members'&&!editing&&!context)return;let alive=true;api<Person[]>('/api/users').then(people=>{if(alive)setUsers(people);}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[tab,editing?.task.id,context?.task.id]);
  async function perform(action:()=>Promise<void>){setError('');try{await action();}catch(e){setError((e as Error).message);}}
  async function update(task:Task,patch:Partial<Task>){await api(`/api/projects/${project}/tasks/${task.id}`,{task:{...task,...patch},expected_version:task.version});await refresh();}
  const moveTask=useCallback(async(task:Task,destination:{parent_id:string|null;before_id:string|null},sequence:number)=>{try{await api(`/api/projects/${project}/tasks/${task.id}/move`,{parent_id:destination.parent_id,before_id:destination.before_id,expected_sequence:sequence});await refresh();}catch(error){await refresh();throw error;}},[project,refresh]);
  function edit(task:Task,titleOnly=false){setEditing({task,titleOnly});}
  function setCurrentFocus(id:string|null){setFocus(id);setSearch('');setNavigation(value=>value+1);}
  const excluded=new Set(tasks.filter(t=>t.archived).flatMap(t=>descendants(tasks,t.id)).map(t=>t.id));
  const filtered=tasks.filter(t=>(!sprintFilter||(sprintFilter==='backlog'?!t.sprint_id:t.sprint_id===sprintFilter))&&(archived||!excluded.has(t.id))&&(!search||`${t.title} ${t.description} ${t.details} ${t.reference}`.toLowerCase().includes(search.toLowerCase()))&&(!owner||t.owners.includes(owner))&&(!priority||t.priority===priority)&&(!status||(workflowStatus(configuration,t.status)?.id??t.status)===status)&&(!due||!!t.due_date&&(due==='any'||t.due_date<=dateString(new Date()))));
  const isLeaf=focus!==null&&!tasks.some(task=>task.parent_id===focus&&!task.archived);
  const visible=filtered.filter(t=>isLeaf?t.id===focus:t.parent_id===focus).sort((a,b)=>a.order-b.order);
  const shown=new Set(filtered.map(t=>t.id));for(let grow=true;grow;){grow=false;for(const t of tasks)if(shown.has(t.id)&&t.parent_id&&!shown.has(t.parent_id)){shown.add(t.parent_id);grow=true;}}
  const bubbleTasks=tasks.filter(t=>shown.has(t.id));
  const path:Task[]=[];let ancestor=focus?tasks.find(t=>t.id===focus):null;while(ancestor){path.unshift(ancestor);ancestor=tasks.find(t=>t.id===ancestor!.parent_id);}
  async function exportFile(format:string){if(['SVG','PNG','HTML'].includes(format)){await exportPicture(format,bubbleTasks,scope==='current'?focus:null,project);return;}const response=await sessionFetch(`/api/projects/${project}/export?format=${format==='MD'?'markdown':format.toLowerCase()}`,{signal:AbortSignal.timeout(25000)});if(!response.ok){const result=await response.json().catch(()=>({error:'The export could not be downloaded. Try again.'}));throw new Error(result.error);}download(await response.blob(),format==='JSON'?'tasks.json':'TODO.md',format==='JSON'?'application/json':'text/markdown');}
  function chooseFile(){uploadTarget.current=Object.fromEntries(projects.map(item=>[item.id,item.sequence]));upload.current?.click();}
  async function importFile(file:File){setImportBusy(true);setError('');setNotice('');try{
    const source=await file.text();const result=await api<{project:Project;created:boolean}>('/api/load',{source,expected_versions:uploadTarget.current});
    const ps=await api<Project[]>('/api/projects');setProjects(ps);
    if(result.project.id===project)await refresh();else{setEditing(null);setProject(result.project.id);}
    setNotice(result.created?'Project loaded':'Project changes loaded');
  }catch(error){setError((error as Error).message);try{setProjects(await api<Project[]>('/api/projects'));}catch{}}
  finally{setImportBusy(false);if(upload.current)upload.current.value='';}}
  async function deleteProject(){setProjectBusy(true);setProjectError('');try{
    await api(`/api/projects/${project}`,{expected_sequence:projectSequence},'DELETE');
    const ps=await api<Project[]>('/api/projects');setProjects(ps);setEditing(null);setContext(null);setFocus(null);setTasks([]);setSprints([]);setMembers({});setProject(ps[0]?.id??'');setDeleting(false);
  }catch(error){setProjectError((error as Error).message);}finally{setProjectBusy(false);}}
  async function saveProject(){setProjectBusy(true);setProjectError('');try{if(renaming){await api<Project>(`/api/projects/${project}`,{name:newName,expected_sequence:projectSequence});await refresh();}else{const created=await api<Project>('/api/projects',{name:newName});setProjects(old=>[...old,created]);setProject(created.id);}setNewProject(false);setRenaming(false);setNewName('');}catch(error){setProjectError((error as Error).message);}finally{setProjectBusy(false);}}
  const activeViews: View[] = [
    ...(project && allows('tasks.read') ? ['Bubbles', 'Board', 'List', 'Sprints', 'History'] as const : []),
    ...(project && allows('user-management.read') ? ['Members'] as const : []),
  ];
  const headerData = {
    brand: t("Tasks"), user: identity ? userLabel(identity, users) : '', current: viewHref(tab),
    navigation: activeViews.map(view => ({ label: t(view), href: viewHref(view), icon: views[view] })),
    account: [
      ...(canConfigure ? [{ label: t('Settings'), href: viewHref('Settings'), icon: 'settings' }] : []),
      ...(authentik?.profile ? [{ label: t("My profile"), href: authentik.profile, icon: 'account' }] : []),
      ...(authentik?.users ? [{ label: t("User management"), href: authentik.users, icon: 'external' }] : []),
      { label: t("API reference"), href: appPath('/api/docs'), icon: 'info' },
    ],
    palette: configuration,
    state: project ? (connected ? 'ok' : 'loading') : 'info',
    status: project ? (connected ? t("Live") : t("Reconnecting")) : t("Ready"),
  };
  useEffect(() => {
    if (!identity) return;
    const available = (view: View) => view === 'Settings' ? canConfigure : activeViews.includes(view);
    const fallback = canConfigure && !allows('tasks.read') ? 'Settings' : activeViews[0] ?? defaultView;
    function navigate(event?: HashChangeEvent) {
      const next = hashView();
      if (!next || !available(next)) {
        setTab(current => available(current) ? current : fallback);
        return;
      }
      setTab(next);
      if (event && narrowWorkspace().matches) setSidebarOpen(false);
    }
    navigate();
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, [identity, project, canConfigure]);
  const signInFailure = authenticationError || error;
  const ready = identity === null ? Boolean(signInFailure) : Boolean(identity && configuration);
  useLayoutEffect(() => {
    if (ready) window.dispatchEvent(new Event('mrw-startup-ready'));
  }, [ready]);
  if (identity === undefined || identity && !configuration) return null;
  if (identity === null) {
    return signInFailure
      ? <SessionEntry title={t("Sign-in could not be completed")} failure={t(signInFailure)} retry={{ href: appPath('/auth/login'), label: t("Try sign-in again") }}
          signOut={{ href: appPath('/auth/provider-logout'), label: t("Sign out of Authentik") }}/>
      : null;
  }
  const navigationHeader = <SharedHeader moduleUrl={appPath('/pkg/mrw_ui.js')} home={appPath('/')} icon={appPath('/mrw-todo.png')} model={headerData}
    language={language} languageChanged={changeLanguage}
    logout={() => void perform(async () => {
      try { await api('/auth/logout', {}); }
      finally { location.replace(appPath('/auth/provider-logout')); }
    })} failed={reason => setError(String(reason))}/>;
  const sidebar = <>
        <WorkspaceSelect label={t("Project")} accessibleLabel={t("Project")} className="project-picker" value={project} disabled={importBusy} onChange={setProject}
          options={projects.length ? projects.map(item => ({ id: item.id, title: item.name })) : [{ id: '', title: t("No projects") }]}/>
        <WorkspaceToolbar variant="selection" actions={[
          { id: 'new', icon: Plus, text: t("New"), label: t("New project"), hidden: !allows('projects.create'), disabled: importBusy, onClick: () => {
            setNewName(''); setProjectError(''); setNewProject(true);
          } },
          { id: 'rename', icon: Pencil, text: t("Rename"), label: t("Rename project"), hidden: !allows('projects.update'), disabled: !active || importBusy, onClick: () => {
            if (!active) return;
            setNewName(documentTitle); setProjectSequence(active.sequence); setProjectError(''); setRenaming(true);
          } },
          { id: 'delete', icon: Trash2, text: t("Delete"), label: t("Delete project"), hidden: !allows('projects.delete'), disabled: !active || importBusy, onClick: () => {
            if (!active) return;
            setProjectSequence(active.sequence); setProjectError(''); setDeleting(true);
          } },
        ]}/>
        <WorkspaceToolbar variant="document" actions={[
          { id: 'task', icon: Plus, text: t("Add task"), primary: true, disabled: !active || !allows('tasks.create') || importBusy, onClick: () => edit({
            ...blank(focus, tasks.length),
            status: statuses[0] ?? 'open',
            priority: configuration?.priorities.find(item => item.code === 'M')?.code ?? configuration?.priorities[0]?.code ?? '',
          }) },
          { id: 'load', icon: Upload, text: t("Load"), disabled: !allows('tasks.update') || importBusy, title: t("Load a project by its document title and merge changes"), onClick: chooseFile },
          ...['JSON', 'MD'].map(format => ({ id: format, icon: format === 'JSON' ? FileJson : FileText, text: t("Save {format}", { format }), disabled: !project || !allows('tasks.read') || importBusy, onClick: () => void perform(() => exportFile(format)) })),
        ]}/>
        <WorkspaceFilePicker input={upload} label={t("Choose task file")} accept=".md,.markdown,.json,text/markdown,application/json"
          onPick={file => void importFile(file)} pending={importBusy ? t("Loading project…") : undefined}/>
        {['Bubbles', 'Board', 'List'].includes(tab) && <WorkspaceFilters searchLabel={t("Search tasks")} search={search} onSearch={setSearch} fields={[
          { kind: 'select', label: t("Owner"), value: owner, change: setOwner, options: [{ id: '', title: t("All owners") }, ...users.map(user => ({ id: user.id, title: userLabel(user, users) }))] },
          { kind: 'select', label: t("Status filter"), value: status, change: setStatus, options: [{ id: '', title: t("All statuses") }, ...statuses.map(id => ({ id, title: statusNames[id] }))] },
          { kind: 'select', label: t("Priority filter"), value: priority, change: setPriority, options: [{ id: '', title: t("All priorities") }, ...(configuration?.priorities ?? []).map(item => ({ id: item.code, title: item.label || item.code }))] },
          { kind: 'select', label: t("Due filter"), value: due, change: setDue, options: [{ id: '', title: t("All dates") }, { id: 'any', title: t("Has due date") }, { id: 'overdue', title: t("Due or overdue") }] },
          { kind: 'select', label: t("Sprint filter"), value: sprintFilter, change: setSprintFilter, options: [{ id: '', title: t("All sprints") }, { id: 'backlog', title: t("Backlog") }, ...sprints] },
          { kind: 'checkbox', label: t("Include archived"), value: archived, change: setArchived },
        ]}/>}
        <WorkspaceExport title={t("Images")} hidden={!allows('tasks.read')}
          options={{ label: t("Export scope"), value: scope, onChange: setScope, options: [{ id: 'all', title: t("Whole project") }, { id: 'current', title: t("Current subtree") }] }}
          actions={['SVG', 'PNG', 'HTML'].map(format => ({ id: format, text: t("Save {format}", { format }), disabled: !project, onClick: () => void perform(() => exportFile(format)) }))}/>
  </>;
  const focused = path.at(-1);
  const heading = <Breadcrumbs label={t("Task path")} reference={focused?.reference ?? ''} root={documentTitle || t("Tasks")}
    items={path} current={focus} parent={focused?.parent_id ?? null} onSelect={setCurrentFocus}
    onEdit={id => { const task = path.find(item => item.id === id); if (task) edit(task); }}
    onContext={(id, x, y) => { const task = path.find(item => item.id === id); if (task) setContext({ task, x, y }); }}/>;
  const messages = <>
    {error && <WorkspaceMessage text={t(error)} dismiss={() => setError('')}/>}
    {notice && <WorkspaceMessage text={t(notice)} status dismiss={() => setNotice('')}/>}
  </>;
  const body = <>
      {tab==='Settings'&&canConfigure&&<Settings user={identity} onSaved={setConfiguration}/>}
      {project&&<>
      {allows('tasks.read')&&<TreeHost language={language} project={project} tasks={bubbleTasks} focus={focus} navigation={navigation} printFocus={scope==='current'?focus:null} workflowVersion={configuration!.version} hidden={tab!=='Bubbles'||!bubbleTasks.length} onFocus={setCurrentFocus} onEdit={edit} onContext={(task,x,y)=>setContext({task,x,y})}/>}
      {allows('tasks.read')&&tab==='Bubbles'&&!bubbleTasks.length&&<WorkspaceEmpty title={t("Build your task tree")} description={t("Add a task or load a TODO.md file.")}/>}
      {allows('tasks.read')&&tab==='Board'&&<TaskBoard visible={visible} tasks={tasks} users={users} includeArchived={archived} canEdit={canEdit}
        onEdit={edit} onOpen={setCurrentFocus} onContext={(task,x,y)=>setContext({task,x,y})}
        onMove={(task,status)=>void perform(()=>update(task,{status}))}/>}
      {allows('tasks.read')&&tab==='Sprints'&&<Sprints key={project} project={project} sprints={sprints} tasks={tasks} sequence={active?.sequence??0} days={sprintDays} canEdit={canEdit} onSaved={refresh}/>}
      {allows('tasks.read')&&<ViewPane hidden={tab!=='List'}><TaskList key={project} tasks={bubbleTasks} users={users} selected={focus} sequence={active?.sequence??0} canEdit={canEdit} onMove={moveTask} onFocus={setCurrentFocus} onEdit={edit} onContext={(task,x,y)=>setContext({task,x,y})}/></ViewPane>}
      {allows('tasks.read')&&tab==='History'&&<History key={project} project={project} tasks={tasks} sprints={sprints} canEdit={canEdit} refresh={tick}/>}
      {allows('user-management.read') && tab === 'Members' && <WorkspaceAssignments title={t("Project access")}
        description={t("Users appear after their first Authentik sign-in. Assigning a task grants no project access. Global administrators can access every project.")}
        pending={membersProject !== project ? t("Loading project access…") : undefined}
        entries={users.map(user => ({
          id: user.id, label: userLabel(user, users), value: members[user.id] ? 'member' : 'remove',
          disabled: !allows('user-management.update'), options: [{ id: 'remove', title: t("No access") }, { id: 'member', title: t("Member ({role})", { role: t(user.role) }) }],
          onChange: role => void perform(async () => {
            await api(`/api/projects/${project}/members`, { user_id: user.id, role, expected_sequence: membersSequence });
            await refresh();
          }),
        }))}/>}
      </>}
      {!project&&tab!=='Settings'&&<WorkspaceEmpty title={t("Create a project")} description={t("A project contains one task tree, its members and its complete history.")}/>}
  </>;
  const overlays = <>
    {allows('tasks.read') && context && <ContextActions label={t("Actions for {title}", { title: context.task.title })} title={context.task.title}
      x={context.x} y={context.y} dismiss={() => setContext(null)}>
      <WorkspaceButton text={t("Edit task")} menu onClick={() => { edit(context.task); setContext(null); }}/>
      <ContextFields title={t("Quick changes")} disabled={!canEdit}
        action={{
          text: context.task.owners.includes(identity.id) ? t("Remove me") : t("Assign to me"),
          onClick: () => quickUpdate(context.task, { owners: changedOwners(context.task, identity.id, !context.task.owners.includes(identity.id)) }),
        }}
        fields={[
          ...users.filter(user => user.id !== identity.id).map(user => ({
            kind: 'checkbox' as const, label: userLabel(user, users), value: context.task.owners.includes(user.id),
            change: (checked: boolean) => quickUpdate(context.task, { owners: changedOwners(context.task, user.id, checked) }),
          })),
          { kind: 'select', label: t("Status"), value: workflowStatus(configuration, context.task.status)?.id ?? context.task.status,
            options: statuses.map(id => ({ id, title: statusNames[id] })), change: status => quickUpdate(context.task, { status }) },
          { kind: 'select', label: t("Priority"), value: context.task.priority,
            options: [{ id: '', title: t("None") }, ...(configuration?.priorities ?? []).map(priority => ({ id: priority.code, title: priority.label || priority.code }))],
            change: priority => quickUpdate(context.task, { priority }) },
        ]}>
        <DateField menu label={t("Due date")} clearLabel={t("Clear due date")} clearText={t("Clear due date")} value={context.task.due_date}
          onChange={due_date => quickUpdate(context.task, { due_date })}/>
      </ContextFields>
    </ContextActions>}
    {allows('tasks.read')&&editing&&<Editor key={editing.task.id||'new'} project={project} initial={editing.task} tasks={tasks} users={users} sprints={sprints} readonly={editing.task.version===0?!allows('tasks.create'):!canEdit} titleOnly={editing.titleOnly} refresh={tick} onClose={()=>setEditing(null)} onSaved={task=>{setTasks(old=>old.some(t=>t.id===task.id)?old.map(t=>t.id===task.id?task:t):[...old,task]);void refresh();}}/>}
    {deleting && <WorkspaceDialog title={t("Delete project")} headingId="delete-project-title" submitLabel={t("Delete project")} busy={projectBusy} error={t(projectError)}
      onSubmit={() => void deleteProject()} onCancel={() => setDeleting(false)}
      recovery={{ label: t("Reload project"), onClick: () => reloadProject() }}
      description={t("Delete {title} and all its tasks, sprints and saved history?", { title: documentTitle })}/>}
    {(newProject || renaming) && <WorkspaceDialog title={renaming ? t("Rename project") : t("New project")}
      headingId="project-editor-title" submitLabel={renaming ? t("Save project") : t("Create project")}
      busy={projectBusy} error={t(projectError)} onSubmit={() => void saveProject()} onCancel={() => { setNewProject(false); setRenaming(false); }}
      recovery={renaming ? { label: t("Reload project title"), onClick: () => reloadProject(current => setNewName(current.name)) } : undefined}>
      <EditorField field={{ kind: 'text', label: t("Project name"), required: true, value: newName, change: setNewName }} disabled={projectBusy}/>
    </WorkspaceDialog>}
  </>;
  function quickUpdate(task: Task, patch: Partial<Task>) {
    setContext(null);
    void perform(() => update(task, patch));
  }
  function changedOwners(task: Task, user: string, selected: boolean) {
    return selected ? [...task.owners, user] : task.owners.filter(id => id !== user);
  }
  function reloadProject(onLoaded?: (current: Project) => void) {
    void api<Project>(`/api/projects/${project}`).then(current => {
      onLoaded?.(current);
      setProjectSequence(current.sequence); setProjectError('');
    }).catch(reason => setProjectError(reason.message));
  }
  return <Workflow.Provider value={configuration!}>
    <TaskPreviews tasks={tasks} location={`${project}:${tab}:${focus}:${editing?.task.id ?? ''}`}>
      <Workspace navigation={navigationHeader} sidebar={sidebar} sidebarOpen={sidebarOpen} sidebarLabel={t("Project sidebar")}
        sidebarStatus={active ? t("{role} access · {count} tasks", { role: t(active.role), count: tasks.length }) : undefined}
        toggleSidebar={setSidebarOpen} heading={heading} messages={messages} overlays={overlays}>
        {body}
      </Workspace>
    </TaskPreviews>
  </Workflow.Provider>;
}
function Application() {
  const [language, setLanguage] = useState<Language>(() => appLanguage(headerLanguage()));
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  return <MessageProvider messages={messages[language]}>
    <App language={language} changeLanguage={value => setLanguage(appLanguage(value))}/>
  </MessageProvider>;
}

createRoot(document.getElementById('root')!).render(<Application/>);
