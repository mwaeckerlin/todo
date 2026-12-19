import { useText } from '@mrw/ui/shared-text';
import { WorkflowBoard } from '@mrw/ui/shared-board';
import { DateText } from '@mrw/ui/shared-fields';
import { useTaskPreviewTargets } from './TaskPreview';
import { useWorkflow } from './Workflow';
import { userLabel, type Person, type Task } from './types';

interface Props {
  visible: Task[];
  tasks: Task[];
  users: Person[];
  includeArchived: boolean;
  canEdit: boolean;
  onEdit: (task: Task) => void;
  onOpen: (id: string) => void;
  onContext: (task: Task, x: number, y: number) => void;
  onMove: (task: Task, status: string) => void;
}

export function TaskBoard({ visible, tasks, users, includeArchived, canEdit, onEdit, onOpen, onContext, onMove }: Props) {
  const t = useText();
  const workflow = useWorkflow();
  const preview = useTaskPreviewTargets();
  const byId = new Map(tasks.map(task => [task.id, task]));
  const identify = (task: Task) => ({ id: task.id, title: task.title, status: workflow.status(task.status)?.id ?? task.status, priority: task.priority, anchor: preview(task) });
  const item = (task: Task) => {
    const dependencyTitles = task.depends_on.map(id => byId.get(id)?.title ?? id);
    const blocked = task.depends_on.some(id => {
      const status = workflow.status(byId.get(id)?.status ?? '');
      return !status?.completed || status.id === 'dropped';
    });
    return {
      ...identify(task), description: task.description || undefined,
      metadata: [
        { label: t("Priority"), value: workflow.priority(task.priority)?.label || task.priority || t("None") },
        { label: t("Complexity"), value: task.complexity },
        ...(task.due_date ? [{ label: t("Due"), value: <DateText text={task.due_date}/> }] : []),
      ],
      notice: dependencyTitles.length ? [t('Dependencies: {titles}', { titles: dependencyTitles.join(', ') }), ...(blocked ? [t('Blocked')] : [])].join(' · ') : undefined,
      annotation: task.owners.map(id => { const user = users.find(person => person.id === id); return user ? userLabel(user, users) : id; }).join(', '),
      children: tasks.filter(child => child.parent_id === task.id && (includeArchived || !child.archived)).sort((a, b) => a.order - b.order).map(identify),
      openChildrenLabel: t('Open children of {title}', { title: task.title }),
    };
  };
  const items = visible.map(item);
  const columns = workflow.configuration.statuses.map(status => ({ id: status.id, label: status.label, items: items.filter(item => item.status === status.id) }));

  return <WorkflowBoard label={t("Status board")} columns={columns} cardTestId="task-card" columnTestId={id => `column-${id}`}
    actions={{ editable: canEdit, open: onOpen, edit: id => { const task = byId.get(id); if (task) onEdit(task); },
      context: (id, x, y) => { const task = byId.get(id); if (task) onContext(task, x, y); } }}
    onMove={(id, status) => { const task = byId.get(id); if (task) onMove(task, status); }}/>;
}
