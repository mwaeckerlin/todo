import { createContext, useContext } from 'react';
import type { Task } from './types';

export interface WorkflowStatus { id:string;label:string;color:string;marker:string;completed:boolean }
export interface WorkflowPriority { code:string;label:string;border_width:number }
export interface WorkflowRole { id:string;label:string;groups:string[];permissions:string[] }
/** What every signed-in user receives: statuses, priorities and the border colour. */
export interface Workflow { version:number;statuses:WorkflowStatus[];priorities:WorkflowPriority[];border_color:string }
/** The complete settings, which only configuration readers and administrators receive. */
export interface Configuration extends Workflow { roles:WorkflowRole[] }
export const Workflow=createContext<Workflow|null>(null);
export function workflowStatus(configuration:Workflow|null,id:string){return configuration?.statuses.find(item=>item.id===id)??(id==='done'?configuration?.statuses.find(item=>item.id==='deployed'):undefined);}
/** The text colour that reads on a status background: dark above a relative luminance of 0.179, as the renderer decides it. */
export function ink(color:string){
  const channels=color.slice(1).match(/../g)?.map(value=>parseInt(value,16)/255)??[1,1,1];
  const luminance=channels.map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
  return luminance>.179?'#111111':'#ffffff';
}
const painted=':is(.task-card,.card-children li,.list-row)';
/** The status fills and priority borders as variables that task cards, board children and list rows select by their data attributes. */
export function WorkflowStyles(){
  const configuration=useContext(Workflow);
  if(!configuration)return null;
  const rule=(attribute:string,value:string,declarations:string)=>`${painted}[${attribute}=${JSON.stringify(value)}]{${declarations}}`;
  return <style data-workflow-styles={configuration.version}>{[
    `${painted}{--task-fill:#ffffff;--task-ink:${ink('#ffffff')};--task-border:${configuration.border_color};--task-border-width:${.9/16}rem}`,
    ...configuration.statuses.map(status=>rule('data-status',status.id,`--task-fill:${status.color};--task-ink:${ink(status.color)}`)),
    ...configuration.priorities.map(priority=>rule('data-priority',priority.code,`--task-border-width:${priority.border_width/16}rem`)),
  ].join('\n')}</style>;
}
export function useWorkflow(){
  const configuration=useContext(Workflow);
  if(!configuration)throw new Error('The application configuration has not loaded.');
  const status=(id:string)=>workflowStatus(configuration,id);
  const priority=(code:string)=>configuration.priorities.find(item=>item.code===code);
  /** The attributes that select a task's colours from WorkflowStyles. */
  const marks=(task:Task)=>({'data-status':status(task.status)?.id??task.status,'data-priority':task.priority});
  return{configuration,status,priority,marks,statusName:(id:string)=>status(id)?.label??id,priorityName:(code:string)=>priority(code)?.label||code};
}
