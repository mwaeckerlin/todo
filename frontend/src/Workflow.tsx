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
export function useWorkflow(){
  const configuration=useContext(Workflow);
  if(!configuration)throw new Error('The application configuration has not loaded.');
  const status=(id:string)=>workflowStatus(configuration,id);
  const priority=(code:string)=>configuration.priorities.find(item=>item.code===code);
  /** The attributes that select a task's colours from the shared palette. */
  const marks=(task:Task)=>({'data-item-style':'','data-status':status(task.status)?.id??task.status,'data-priority':task.priority});
  return{configuration,status,priority,marks,statusName:(id:string)=>status(id)?.label??id,priorityName:(code:string)=>priority(code)?.label||code};
}
