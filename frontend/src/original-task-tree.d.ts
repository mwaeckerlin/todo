import type { DetailedHTMLProps, HTMLAttributes, Ref } from 'react';
export interface TreeEvent {action:string;taskId?:string;reference?:string;x?:number;y?:number;pinned?:boolean;titleOnly?:boolean;message?:string}
export interface TreeHostState {reference:string;navigation:number;url:string;identities:{id:string;reference:string;hasDescription?:boolean}[]}
export interface TreeConnection {sync(state:TreeHostState):void;dispose():void}
export class TaskTreeElement extends HTMLElement {renderer?:unknown;setDocument(data:unknown):unknown;dispose():void}
export function connectOriginalTree(host:TaskTreeElement,environment:{url:string;emit:(event:TreeEvent)=>void}):TreeConnection;
export const applicationTreeStyles:string;
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'task-tree-view':DetailedHTMLProps<HTMLAttributes<TaskTreeElement>,TaskTreeElement> & {ref?:Ref<TaskTreeElement>};
    }
  }
}

export interface TreePanel {
  update(state: TreeHostState & { printUrl?: string }): void;
  dispose(): void;
}
export function mountTreePanel(host: HTMLElement, options: {
  label: string; drawingLabel: string; printLabel: string; emptyPrintLabel: string;
  retryLabel: string; loadError: string; missingData: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  onEvent: (event: TreeEvent) => void;
  translate?: (message: string, args?: Readonly<Record<string, string | number>>) => string;
}): TreePanel;
