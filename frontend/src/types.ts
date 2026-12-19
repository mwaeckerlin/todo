export { dateString, userLabel } from '@mrw/ui/shared-fields';

export const statuses = ['open','planned','in_work','merged','done','waiting','dropped'] as const;
export const statusNames: Record<string, string> = { open:'Open', planned:'Planned', in_work:'In Work', merged:'Merged', done:'Done', waiting:'Waiting', dropped:'Dropped' };
export interface Task {
  id: string; parent_id: string | null; title: string; description: string; details: string;
  status: string; priority: string; complexity: number; due_date: string | null;
  owners: string[]; reference: string; next_week: boolean; archived: boolean;
  order: number; version: number; updated_at: string; sprint_id:string|null; depends_on:string[];
}
/** What the server shows of another person; roles, permissions and provider administration come only with the user's own session. */
export interface Person { id: string; username: string; role:string }
export interface User extends Person { roles:string[];permissions:string[];authentik_admin:boolean }
export interface Sprint { id:string;title:string;goal:string;start_date:string;end_date:string;status:string }
export interface Project { id: string; name: string; role: string; sequence: number }
export interface ImportChange { id:string;reference:string;title:string;kind:'added'|'removed'|'changed';fields:string[];before:Task|null;after:Task }
export interface Revision { id:string; sequence:number; task_id:string; actor:Person; at:string; action:string; fields:string[]; before:(Partial<Task>&{name?:string;preamble?:string;sprints?:Sprint[]})|null; after:(Partial<Task>&{name?:string;preamble?:string;sprints?:Sprint[];format?:string;changes?:ImportChange[]})|null;imported_by?:Person|null;source_revision_id?:string|null }
export const taskFields = ['title','description','details','parent_id','status','priority','complexity','due_date','owners','reference','archived','order','sprint_id','depends_on'];
export function blank(parent_id: string | null, order: number): Task { const id=crypto.randomUUID();return { id,parent_id,title:'',description:'',details:'',status:'open',priority:'M',complexity:1,due_date:null,owners:[],reference:`task-${id}`,next_week:false,archived:false,order,version:0,updated_at:'',sprint_id:null,depends_on:[] }; }
export { descendants } from '@mrw/ui/shared-hierarchy';
