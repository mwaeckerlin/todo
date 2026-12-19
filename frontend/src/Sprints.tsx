import { useText } from '@mrw/ui/shared-text';
import { api } from './api';
import { PlanningPanel } from '@mrw/ui/shared-planning';
import { useWorkflow } from './Workflow';
import { dateString, type Sprint, type Task } from './types';

export function Sprints({ project, sprints, tasks, sequence, days, canEdit, onSaved }: {
  project: string; sprints: Sprint[]; tasks: Task[]; sequence: number; days: number; canEdit: boolean; onSaved: () => Promise<void>;
}) {
  const t = useText();
  const { status } = useWorkflow();
  function create(): Sprint {
    const today = new Date();
    const end = new Date(today);
    end.setDate(end.getDate() + days);
    return { id: '', title: '', goal: '', start_date: dateString(today), end_date: dateString(end), status: 'planned' };
  }

  return <PlanningPanel entries={sprints} sequence={sequence} editable={canEdit} create={create}
    labels={{ title: t("Sprints"), intro: t("Plan a goal and dates. Moving a task between sprints retains its status and history."),
      edit: t("Edit sprint"), create: t("New sprint"), save: t("Save sprint"), changed: t("The project changed elsewhere. Your sprint draft is retained."), reload: t("Reload current sprint") }}
    describe={sprint => {
      const included = tasks.filter(task => task.sprint_id === sprint.id && !task.archived);
      return { metadata: `${sprint.start_date} – ${sprint.end_date} · ${t(sprint.status)} · ${t("{done}/{total} done", { done: included.filter(task => status(task.status)?.completed).length, total: included.length })}`, description: sprint.goal };
    }}
    fields={(sprint, change) => [
      { kind: 'text', label: t("Sprint title"), value: sprint.title, required: true, change: title => change({ title }) },
      { kind: 'textarea', label: t("Sprint goal"), value: sprint.goal, change: goal => change({ goal }) },
      { kind: 'date', label: t("Sprint start"), value: sprint.start_date, required: true, change: date => change({ start_date: date ?? '' }) },
      { kind: 'date', label: t("Sprint end"), value: sprint.end_date, required: true, change: date => change({ end_date: date ?? '' }) },
      { kind: 'select', label: t("Sprint status"), value: sprint.status, options: [
        { id: 'planned', title: t("Planned") }, { id: 'active', title: t("Active") }, { id: 'closed', title: t("Closed") },
      ], change: status => change({ status }) },
    ]}
    onSave={async (sprint, baseline) => {
      await api(`/api/projects/${project}/sprints`, { sprint, expected_sequence: baseline });
      await onSaved();
    }}/>;
}
