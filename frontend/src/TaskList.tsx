import { useText } from '@mrw/ui/shared-text';
import { HierarchyList, type Destination } from '@mrw/ui/shared-hierarchy';
import { shortDate } from '@mrw/ui/shared-fields';
import { useTaskPreviewTargets } from './TaskPreview';
import { useWorkflow } from './Workflow';
import type { Task, Person } from './types';

interface Props {
  tasks: Task[];
  users: Person[];
  selected: string | null;
  sequence: number;
  canEdit: boolean;
  onMove: (task: Task, destination: Destination, sequence: number) => Promise<void>;
  onEdit: (task: Task, titleOnly?: boolean) => void;
  onFocus: (id: string | null) => void;
  onContext: (task: Task, x: number, y: number) => void;
}

export function TaskList({ users, ...props }: Props) {
  const t = useText();
  const workflow = useWorkflow();
  const preview = useTaskPreviewTargets();
  return <HierarchyList {...props} moveAllowed={task => !task.archived}
    labels={{ list: t("Markdown task list"), empty: t("No matching tasks"), root: t("Project root"), busy: t("Saving task order…") }}
    describe={task => ({
      status: workflow.status(task.status)?.id ?? task.status,
      priority: task.priority,
      metadata: [
        { label: task.status, value: workflow.status(task.status)?.marker },
        { label: t("Priority"), value: task.priority },
        { label: t("Complexity"), value: task.complexity },
      ],
      annotation: task.owners.length ? `[${task.owners.map(id => users.find(user => user.id === id)?.username ?? id).join(',')}]` : undefined,
      date: task.due_date ? { value: task.due_date, label: shortDate(task.due_date) } : undefined,
      anchor: preview(task),
    })} />;
}
