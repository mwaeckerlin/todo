import { download, svgToPng } from '@mrw/ui/browser-download';
import { diagramURL } from './diagram';
import { sessionFetch } from './api';
import { descendants, type Task } from './types';

export async function exportPicture(format: string, tasks: Task[], focus: string | null, project: string) {
  const scoped = descendants(tasks, focus);
  const response = await sessionFetch(diagramURL(project, scoped, format === 'HTML' ? 'html' : 'svg'), {
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'The task tree could not be exported. Try again.' }));
    throw new Error(error.error);
  }
  const serialized = await response.text();
  if (format === 'SVG') {
    download(serialized, 'tasks.svg', 'image/svg+xml');
    return;
  }
  if (format === 'HTML') {
    download(serialized, 'tasks.html', 'text/html');
    return;
  }
  const png = await svgToPng(serialized, 'The PNG could not be generated.');
  download(png, 'tasks.png', 'image/png');
}
