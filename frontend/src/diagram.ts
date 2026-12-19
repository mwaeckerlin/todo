import { useText } from '@mrw/ui/shared-text';
import { useMemo, useRef } from 'react';
import { dateString, descendants, type Task } from './types';
import { sessionFetch, appPath } from './api';
import { useTaskPreview } from './TaskPreview';
import { mountTreePanel, type TreeEvent } from './original-task-tree';

interface Options {
  project: string;
  tasks: Task[];
  focus: string | null;
  navigation: number;
  printFocus: string | null;
  workflowVersion: number;
  onFocus: (id: string | null) => void;
  onEdit: (task: Task, titleOnly?: boolean) => void;
  onContext: (task: Task, x: number, y: number) => void;
}

export function diagramURL(project: string, tasks: Task[], format: string) {
  const query = new URLSearchParams({ format, tasks: tasks.map(task => task.id).join(','), today: dateString(new Date()), version: tasks.map(task => task.version).join('.') });
  return appPath(`/api/projects/${project}/diagram?${query}`);
}

export function useTree(options: Options) {
  const t = useText();
  const preview = useTaskPreview();
  const current = useRef({ options, preview });
  current.current = { options, preview };

  function mount(host: HTMLDivElement) {
    function onEvent(event: TreeEvent) {
      const { options, preview } = current.current;
      const task = options.tasks.find(item => item.id === event.taskId)
        ?? options.tasks.find(item => `#${item.reference}` === event.reference);
      if (event.action === 'focus') options.onFocus(task?.id ?? null);
      else if (event.action === 'up') options.onFocus(options.tasks.find(item => item.id === options.focus)?.parent_id ?? null);
      else if (event.action === 'edit' && task) options.onEdit(task, Boolean(event.titleOnly));
      else if (event.action === 'context' && task) options.onContext(task, event.x ?? 0, event.y ?? 0);
      else if (event.action === 'preview' && task) preview.show(task, event.x ?? 0, event.y ?? 0, Boolean(event.pinned));
      else if (event.action === 'preview-leave') preview.leave();
    }
    return mountTreePanel(host, {
      label: t("Bubble view"), drawingLabel: t("Task tree"), printLabel: t("Task tree and legend"),
      emptyPrintLabel: t("No tasks in the selected export scope."), retryLabel: t("Retry drawing"),
      loadError: t("The task drawing could not load. Retry the drawing."),
      missingData: t("The task drawing contains no task data. Retry the drawing."),
      fetch: sessionFetch, onEvent, translate: t,
    });
  }

  const readState = useMemo(() => () => {
    const { project, tasks, focus, navigation, printFocus, workflowVersion } = options;
    const printed = descendants(tasks, printFocus);
    return {
      url: `${diagramURL(project, tasks, 'interactive')}&configuration=${workflowVersion}`,
      reference: tasks.find(task => task.id === focus)?.reference ?? '',
      identities: tasks.map(task => ({ id: task.id, reference: `#${task.reference}`, hasDescription: Boolean(task.details?.trim()) })),
      navigation,
      printUrl: printed.length ? `${diagramURL(project, printed, 'svg')}&configuration=${workflowVersion}` : undefined,
    };
  }, [options.project, options.tasks, options.focus, options.navigation, options.printFocus, options.workflowVersion]);
  return { identity: options.project, mount, readState };
}
