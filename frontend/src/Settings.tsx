import { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, Plus, Trash2 } from 'lucide-react';
import { api } from './api';
import { useWorkflow, type Configuration, type Workflow } from './Workflow';
import type { User } from './types';

const resources=['tasks','projects','configuration','user-management','administration'];
const actions=['create','read','update','delete'];
const resourceNames=['Tasks','Projects','Configuration','User-Management','Administration'];
export function Settings({user,onSaved}:{user:User;onSaved:(value:Workflow)=>void}){
  const {configuration}=useWorkflow();
  const [draft,setDraft]=useState<Configuration|null>(null);
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [saved,setSaved]=useState(false);
  const reload=()=>api<{configuration:Configuration}>('/api/settings').then(value=>{setDraft(value.configuration);setError('');}).catch(failure=>setError((failure as Error).message));
  useEffect(()=>{void reload();},[]);
  if(!draft)return <section className="settings" aria-label="Settings"><h2>Settings</h2>{error?<p role="alert">{error}</p>:<p role="status">Loading settings…</p>}</section>;
  const canEdit=user.permissions.includes('configuration.update');const canAdmin=user.permissions.includes('administration.update');
  const stale=configuration.version!==draft.version;
  function change<K extends keyof Configuration>(key:K,value:Configuration[K]){setDraft(previous=>previous&&{...previous,[key]:value});setSaved(false);}
  const move=<K extends 'statuses'|'priorities'|'roles'>(key:K,index:number,delta:number)=>{const items=[...draft[key]];[items[index],items[index+delta]]=[items[index+delta],items[index]];change(key,items as Configuration[K]);}
  const order=(key:'statuses'|'priorities'|'roles',index:number,length:number,label:string)=>{return <span className="settings-order"><button type="button" aria-label={`Move ${label} up`} disabled={index===0} onClick={()=>move(key,index,-1)}><ArrowUp aria-hidden="true"/></button><button type="button" aria-label={`Move ${label} down`} disabled={index===length-1} onClick={()=>move(key,index,1)}><ArrowDown aria-hidden="true"/></button><button type="button" aria-label={`Remove ${label}`} onClick={()=>change(key,draft[key].filter((_item,i)=>i!==index) as Configuration[typeof key])}><Trash2 aria-hidden="true"/></button></span>;}
  const save=async()=>{setBusy(true);setError('');try{const value=await api<Configuration>('/api/settings',{...draft,roles:draft.roles.map(role=>({...role,groups:role.groups.map(group=>group.trim()).filter(Boolean)}))});setDraft(value);onSaved(value);setSaved(true);}catch(error){setError((error as Error).message);}finally{setBusy(false);}}
  return <section className="settings" aria-label="Settings"><h2>Settings</h2><p>Status colors and priority borders apply to Bubbles, Board and List. Changes apply to every project.</p>
    {error&&<p role="alert">{error}</p>}{saved&&<p role="status">Settings saved</p>}
    {stale&&<aside className="notice"><p>Settings changed elsewhere. Your changes are retained.</p><button type="button" onClick={()=>void reload()}>Reload current settings</button></aside>}
    <form onSubmit={event=>{event.preventDefault();void save();}} aria-busy={busy}>
      <fieldset disabled={!canEdit||busy}><legend>Statuses</legend>
        <div className="settings-rows">{draft.statuses.map((status,index)=><div className="settings-row" key={index}>
          <label>ID<input value={status.id} required onChange={event=>change('statuses',draft.statuses.map((item,i)=>i===index?{...item,id:event.target.value}:item))}/></label>
          <label>Label<input value={status.label} required onChange={event=>change('statuses',draft.statuses.map((item,i)=>i===index?{...item,label:event.target.value}:item))}/></label>
          <label>Markdown marker<input value={status.marker} required onChange={event=>change('statuses',draft.statuses.map((item,i)=>i===index?{...item,marker:event.target.value}:item))}/></label>
          <label>Background<input type="color" value={status.color} onChange={event=>change('statuses',draft.statuses.map((item,i)=>i===index?{...item,color:event.target.value}:item))}/></label>
          <label className="check"><input type="checkbox" checked={status.completed} onChange={event=>change('statuses',draft.statuses.map((item,i)=>i===index?{...item,completed:event.target.checked}:item))}/>Completed</label>
          {order('statuses',index,draft.statuses.length,status.label)}
        </div>)}</div>
        <button type="button" onClick={()=>change('statuses',[...draft.statuses,{id:'',label:'',marker:'',color:'#ffffff',completed:false}])}><Plus aria-hidden="true"/>Add status</button>
      </fieldset>
      <fieldset disabled={!canEdit||busy}><legend>Priorities</legend><p>One letter or digit is stored in Markdown. The label is shown in the interface. The first row has the highest priority.</p>
        <div className="settings-rows">{draft.priorities.map((priority,index)=><div className="settings-row" key={index}>
          <label>Code<input value={priority.code} maxLength={1} required pattern="[A-Za-z0-9]" onChange={event=>change('priorities',draft.priorities.map((item,i)=>i===index?{...item,code:event.target.value}:item))}/></label>
          <label>Label<input value={priority.label} onChange={event=>change('priorities',draft.priorities.map((item,i)=>i===index?{...item,label:event.target.value}:item))}/></label>
          <label>Border width<input type="number" min={0} max={8} step={.5} value={priority.border_width} onChange={event=>change('priorities',draft.priorities.map((item,i)=>i===index?{...item,border_width:Number(event.target.value)}:item))}/></label>
          {order('priorities',index,draft.priorities.length,priority.label||priority.code)}
        </div>)}</div>
        <label>Border color<input type="color" value={draft.border_color} onChange={event=>change('border_color',event.target.value)}/></label>
        <button type="button" onClick={()=>change('priorities',[...draft.priorities,{code:'',label:'',border_width:1}])}><Plus aria-hidden="true"/>Add priority</button>
      </fieldset>
      <fieldset disabled={!canAdmin||busy}><legend>Roles and permissions</legend><p>Authentik group names assign these roles. A user receives the permissions of all matching roles. Permission definitions are fixed.</p>
        {draft.roles.map((role,index)=><section className="settings-role" key={index}>
          <div className="settings-row"><label>ID<input value={role.id} required onChange={event=>change('roles',draft.roles.map((item,i)=>i===index?{...item,id:event.target.value}:item))}/></label><label>Label<input value={role.label} required onChange={event=>change('roles',draft.roles.map((item,i)=>i===index?{...item,label:event.target.value}:item))}/></label><label>Authentik groups<textarea rows={2} value={role.groups.join('\n')} onChange={event=>change('roles',draft.roles.map((item,i)=>i===index?{...item,groups:event.target.value.split('\n')}:item))}/></label>{order('roles',index,draft.roles.length,role.label)}</div>
          <div className="permission-grid" role="group" aria-label={`${role.label} permissions`}><span/><span>Create</span><span>Read</span><span>Update</span><span>Delete</span>{resources.map((resource,row)=><div className="permission-row" key={resource}><span>{resourceNames[row]}</span>{actions.map(action=>{const permission=`${resource}.${action}`;return <label key={action}><input type="checkbox" aria-label={`${role.label} ${resource} ${action}`} checked={role.permissions.includes(permission)} onChange={event=>change('roles',draft.roles.map((item,i)=>i===index?{...item,permissions:event.target.checked?[...item.permissions,permission]:item.permissions.filter(value=>value!==permission)}:item))}/></label>;})}</div>)}</div>
        </section>)}
        <button type="button" onClick={()=>change('roles',[...draft.roles,{id:'',label:'',groups:[],permissions:[]}])}><Plus aria-hidden="true"/>Add role</button>
      </fieldset>
      <footer><button className="primary" disabled={(!canEdit&&!canAdmin)||busy||stale}>Save settings</button></footer>
    </form>
  </section>;
}
