import { useText } from '@mrw/ui/shared-text';
import { useEffect, useState } from 'react';
import { api } from './api';
import { taskFields, userLabel, type Revision, type Task, type Person, type Sprint } from './types';
import { useWorkflow } from './Workflow';
import { JsonSnapshot, PropertyChanges, RevisionDocument, RevisionGroups, RevisionHistory, RevisionSource } from '@mrw/ui/shared-history';

interface Props {
  project: string; task?: Task; tasks: Task[]; sprints: Sprint[]; canEdit: boolean; refresh: number;
  onRestore?: (revision: Revision, fields: string[]) => Promise<void>;
}

const groupNames = { added: "Added", removed: "Removed", changed: "Changed" };
const groupCounts = { added: "{count} added", removed: "{count} removed", changed: "{count} changed" };

const actions: Record<string, string> = {
  import_completed: 'Import changes', task_created: 'Task created', task_saved: 'Task saved', task_moved: 'Task moved',
  task_restored: 'Task restored', task_imported: 'Task imported', task_json_imported: 'Task imported from JSON',
  project_created: 'Project created', project_renamed: 'Project renamed', project_json_imported: 'Project imported from JSON',
  members_changed: 'Project access changed', sprint_saved: 'Sprint saved',
};

export function History({ project, task, tasks, sprints, canEdit, refresh, onRestore }: Props) {
  const t = useText();
  const { statusName } = useWorkflow();
  const fieldLabel = (name: string) => t(name.replaceAll("_", " "));
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState('');
  const endpoint = `/api/projects/${project}/history${task ? `?task_id=${encodeURIComponent(task.id)}` : ''}`;
  useEffect(() => { api<Person[]>('/api/users').then(setPeople).catch(reason => setError(reason.message)); }, []);

  function display(field: string, value: unknown): string {
    if (value === null || value === undefined || value === '') return t("None");
    if (field === 'owners' && Array.isArray(value)) return value.map(id => {
      const user = people.find(person => person.id === id);
      return user ? userLabel(user, people) : String(id);
    }).join(', ') || t("None");
    if (field === 'depends_on' && Array.isArray(value)) return value.map(id => tasks.find(item => item.id === id)?.title ?? String(id)).join(', ') || t("None");
    if (field === 'parent_id') return tasks.find(item => item.id === value)?.title ?? String(value);
    if (field === 'sprint_id') return sprints.find(item => item.id === value)?.title ?? String(value);
    if (field === 'status') return statusName(String(value));
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  function changes(fields: string[], before?: Partial<Task> | null, after?: Partial<Task> | null) {
    return fields.map(field => ({ label: fieldLabel(field), before: display(field, before?.[field as keyof Task]), after: display(field, after?.[field as keyof Task]) }));
  }

  function detail(entry: Revision) {
    const after = entry.after;
    const imported = entry.imported_by ? <RevisionSource actorLabel={t("Imported by")} actor={userLabel(entry.imported_by, people)}
      revisionLabel={t("Source revision:")} revision={entry.source_revision_id}/> : null;
    if (after && 'description' in after) return <>{imported}
      <RevisionDocument title={after.title} description={after.description} details={after.details}/>
      <PropertyChanges changes={changes(entry.fields, entry.before, after)}/>
      <JsonSnapshot summary={t("Before and after")} value={{ before: entry.before, after }}/>
    </>;
    if (!after?.changes) return <>{imported}<JsonSnapshot value={after}/></>;
    const groups = (['added', 'removed', 'changed'] as const).map(kind => ({
      id: kind,
      title: t(groupNames[kind]),
      items: after.changes!.filter(change => change.kind === kind).map(change => ({
        id: change.id, reference: `#${change.reference}`, title: change.title,
        changes: changes(change.fields, change.before, change.after),
      })),
    }));
    const caption = [t('{format} import', { format: after.format?.toUpperCase() ?? '' }), ...groups.map(group => t(groupCounts[group.id], { count: group.items.length }))].join(' · ');
    return <>{imported}<RevisionGroups label={t("Import changes")} caption={caption} groups={groups}>
      {(['name', 'preamble', 'sprints'] as const).filter(field => JSON.stringify(entry.before?.[field]) !== JSON.stringify(after[field])).map(field =>
        <JsonSnapshot key={field} summary={t(field)} value={{ before: entry.before?.[field], after: after[field] }}/>)}
    </RevisionGroups></>;
  }

  return <RevisionHistory label={task ? t("Task edit history") : t("Project history")} feed={endpoint} revision={refresh} pageSize={100}
    load={before => api<Revision[]>(before === undefined ? endpoint : `${endpoint}${task ? '&' : '?'}before=${before}`)}
    summary={entry => ({
      title: entry.after?.title ?? entry.before?.title ?? entry.after?.name ?? entry.before?.name ?? t("Project"),
      actor: userLabel(entry.actor, people),
      action: entry.action.startsWith('history_imported:') ? t("Imported history") : t(actions[entry.action] ?? entry.action),
      fields: entry.fields.map(fieldLabel).join(', ') || t("Saved without field changes"),
    })}
    detail={detail} restoreFields={taskFields} fieldName={name => t(name)} restoreLabel={t("Select whole task")} error={t(error)}
    canRestore={entry => Boolean(task && canEdit && entry.after && 'description' in entry.after)} onRestore={onRestore}/>;
}
