export { download } from '@mrw/ui/browser-download';

let csrf = '';
let generation = 0;
const basePath = document.querySelector<HTMLMetaElement>('meta[name="app-base"]')?.content ?? '';
export function appPath(path:string) { return basePath && path.startsWith('/') && path!==basePath && !path.startsWith(`${basePath}/`) ? `${basePath}${path}` : path; }
const sessionChannel = new BroadcastChannel('todo-session');
export function clearSession(broadcast=true,redirect=true) {
  csrf='';generation++;
  window.dispatchEvent(new CustomEvent('todo-session-ended',{detail:{redirect}}));
  if(broadcast)sessionChannel.postMessage('ended');
}
sessionChannel.onmessage=event=>{if(event.data==='ended')clearSession(false);};
export function setCsrf(value: string) { csrf = value; }
export class ApiError extends Error { constructor(message:string,readonly status:number){super(message);} }
export class SessionEnded extends Error {}
export async function sessionFetch(path: string, options?: RequestInit) {
  const current = generation;
  const response = await fetch(appPath(path), options);
  if (current !== generation) throw new SessionEnded();
  if (response.status === 401) {
    clearSession();
    throw new SessionEnded();
  }
  return response;
}
export async function api<T>(path: string, data?: unknown, method=data===undefined?'GET':'POST'): Promise<T> {
  const headers={ 'content-type':'application/json', 'x-csrf-token':csrf };
  if(path==='/auth/logout')clearSession(true,false);
  const current=generation;
  const response = await sessionFetch(path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(25000) });
  if (!response.ok) {
    if (current !== generation) throw new SessionEnded();
    if (path === '/api/me' && response.status === 403) clearSession(true, false);
    const errorGeneration = generation;
    const fallback = `Request failed (${response.status})`;
    const value = await response.json().catch(() => ({ error: fallback }));
    if (errorGeneration !== generation) throw new SessionEnded();
    throw new ApiError(value.error ?? fallback, response.status);
  }
  const result = await response.json();
  if (current !== generation) throw new SessionEnded();
  return result;
}
