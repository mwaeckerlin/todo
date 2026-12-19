import { useText } from '@mrw/ui/shared-text';
import { type ReactNode } from 'react';
import { createPreviews, MarkdownContent, PreviewMetadata } from '@mrw/ui/shared-preview';
import { DateText, shortDate } from '@mrw/ui/shared-fields';
import { type Task } from './types';
import { useWorkflow } from './Workflow';

const Preview = createPreviews<Task>();
export const useTaskPreview = Preview.useControls;
export const useTaskPreviewTargets = Preview.useTargets;

export function TaskPreviews({ tasks, location, children }: { tasks: Task[]; location: string; children: ReactNode }) {
  const t = useText();
  const { statusName, priorityName } = useWorkflow();
  return <Preview.Provider items={tasks} location={location} label={t("Task preview")} describe={task => ({
    title: task.title,
    description: task.description || undefined,
    details: task.details?.trim() ? <MarkdownContent source={task.details}/> : undefined,
    metadata: <PreviewMetadata items={[
      { label: t("Status"), value: statusName(task.status) },
      ...(task.priority ? [{ label: t("Priority"), value: priorityName(task.priority) }] : []),
      { label: t("Complexity"), value: task.complexity },
      ...(task.due_date ? [{ label: t("Due"), value: <DateText date={task.due_date} text={shortDate(task.due_date)}/> }] : []),
    ]}/>,
  })}>{children}</Preview.Provider>;
}
