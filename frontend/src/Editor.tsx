import { useText } from '@mrw/ui/shared-text';
import { api } from './api';
import { History } from './History';
import { RecordEditor } from '@mrw/ui/shared-editor';
import { useWorkflow } from './Workflow';
import { descendants, userLabel, type Person, type Sprint, type Task } from './types';

interface Props {
  project: string;
  initial: Task;
  tasks: Task[];
  users: Person[];
  sprints: Sprint[];
  readonly: boolean;
  onClose: () => void;
  onSaved: (task: Task) => void;
  refresh: number;
  titleOnly?: boolean;
}

export function Editor({ project, initial, tasks, users, sprints, readonly, onClose, onSaved, refresh, titleOnly }: Props) {
  const t = useText();
  const { configuration, status } = useWorkflow();
  const taskPath = `/api/projects/${project}/tasks`;
  const labels = {
    create: t("New task"), edit: t("Edit task"), history: t("Task history"), properties: t("Task properties"),
    discard: t("Discard unsaved changes to this task?"), changed: t("The task changed elsewhere. Your draft is retained."), save: t("Save task"),
  };
  return <RecordEditor initial={initial} current={tasks.find(task => task.id === initial.id)} readonly={readonly} focus={titleOnly ? 'title' : undefined} labels={labels}
    details={{ text: task => task.details, set: (task, details) => ({ ...task, details }) }}
    fields={(task, change) => {
      const invalidParents = new Set((task.id ? descendants(tasks, task.id) : []).map(item => item.id));
      return [
        { kind: 'text', label: t("Title"), name: 'title', value: task.title, required: true, change: title => change({ title }) },
        { kind: 'textarea', label: t("Description"), name: 'description', value: task.description, rows: 2, required: true, change: description => change({ description }) },
        { kind: 'select', label: t("Status"), value: status(task.status)?.id ?? task.status,
          options: configuration.statuses.map(item => ({ id: item.id, title: item.label })), change: status => change({ status }) },
        { kind: 'select', label: t("Priority"), value: task.priority,
          options: [{ id: '', title: t("None") }, ...configuration.priorities.map(item => ({ id: item.code, title: item.label || item.code }))], change: priority => change({ priority }) },
        { kind: 'number', label: t("Complexity"), value: task.complexity, minimum: 0, maximum: 9, required: true, change: complexity => change({ complexity }) },
        { kind: 'date', label: t("Due date"), value: task.due_date, clearLabel: t("Clear due date"), clearText: t("Clear"), change: due_date => change({ due_date }) },
        { kind: 'select', label: t("Parent"), value: task.parent_id ?? '', options: [
          { id: '', title: t("Project root") }, ...tasks.filter(item => item.id === task.parent_id || !invalidParents.has(item.id) && !item.archived),
        ], change: parent => change({ parent_id: parent || null }) },
        { kind: 'identifier', label: t("Identifier"), value: task.reference, placeholder: t("Generated when saved"), unlock: t("Change identifier"), lock: t("Lock identifier"),
          hint: t("Loading an older Markdown file with the previous identifier can create another task."), change: reference => change({ reference }) },
        { kind: 'multiple', label: t("Owners"), value: task.owners, options: users.map(user => ({ id: user.id, title: userLabel(user, users) })), change: owners => change({ owners }) },
        { kind: 'select', label: t("Sprint"), value: task.sprint_id ?? '', options: [{ id: '', title: t("Backlog") }, ...sprints], change: sprint => change({ sprint_id: sprint || null }) },
        { kind: 'multiple', label: t("Dependencies"), value: task.depends_on, options: tasks.filter(item => item.id !== task.id), change: depends_on => change({ depends_on }) },
        { kind: 'checkbox', label: t("Archived"), value: task.archived, change: archived => change({ archived }) },
      ];
    }}
    history={({ value, canRestore, restore }) => <History project={project} task={value} tasks={tasks} sprints={sprints} canEdit={canRestore} refresh={refresh}
      onRestore={(revision, fields) => restore((task, baseline) => api<Task>(`${taskPath}/${task.id}/revert`, { revision_id: revision.id, fields, expected_version: baseline.version }))}/>}
    onSave={(task, baseline) => api<Task>(baseline.version === 0 ? taskPath : `${taskPath}/${task.id}`, { task, expected_version: baseline.version })}
    onAccepted={onSaved} onClose={onClose}/>;
}
