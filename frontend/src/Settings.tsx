import { useText } from '@mrw/ui/shared-text';
import { api } from './api';
import { useWorkflow, type Configuration, type Workflow } from './Workflow';
import type { User } from './types';
import { EditorField } from '@mrw/ui/shared-editor';
import { OrderedSettings, PermissionGrid, SettingsPanel } from '@mrw/ui/shared-settings';

const resources = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'projects', label: 'Projects' },
  { id: 'configuration', label: 'Configuration' },
  { id: 'user-management', label: 'User-Management' },
  { id: 'administration', label: 'Administration' },
];
const actions = [
  { id: 'create', label: 'Create' },
  { id: 'read', label: 'Read' },
  { id: 'update', label: 'Update' },
  { id: 'delete', label: 'Delete' },
];

export function Settings({ user, onSaved }: { user: User; onSaved: (value: Workflow) => void }) {
  const t = useText();
  const { configuration } = useWorkflow();
  const canEdit = user.permissions.includes('configuration.update');
  const canAdmin = user.permissions.includes('administration.update');

  return <SettingsPanel<Configuration>
    currentVersion={configuration.version}
    editable={canEdit || canAdmin}
    description={t("Status colors and priority borders apply to Bubbles, Board and List. Changes apply to every project.")}
    load={async () => (await api<{ configuration: Configuration }>('/api/settings')).configuration}
    save={draft => api<Configuration>('/api/settings', {
      ...draft,
      roles: draft.roles.map(role => ({ ...role, groups: role.groups.map(group => group.trim()).filter(Boolean) })),
    })}
    onSaved={onSaved}
    form={(draft, update, busy) => <>
      <OrderedSettings
        title={t("Statuses")} disabled={!canEdit || busy} rows={draft.statuses} change={statuses => update({ statuses })}
        addLabel={t("Add status")} create={() => ({ id: '', label: '', marker: '', color: '#ffffff', completed: false })}
        describe={(row, change) => ({ label: row.label, fields: [
          { kind: 'text', label: t("ID"), value: row.id, required: true, change: id => change({ id }) },
          { kind: 'text', label: t("Label"), value: row.label, required: true, change: label => change({ label }) },
          { kind: 'text', label: t("Markdown marker"), value: row.marker, required: true, change: marker => change({ marker }) },
          { kind: 'color', label: t("Background"), value: row.color, change: color => change({ color }) },
          { kind: 'checkbox', label: t("Completed"), value: row.completed, change: completed => change({ completed }) },
        ] })}
      />
      <OrderedSettings
        title={t("Priorities")} intro={t("One letter or digit is stored in Markdown. The label is shown in the interface. The first row has the highest priority.")}
        disabled={!canEdit || busy} rows={draft.priorities} change={priorities => update({ priorities })}
        addLabel={t("Add priority")} create={() => ({ code: '', label: '', border_width: 1 })}
        describe={(row, change) => ({ label: row.label || row.code, fields: [
          { kind: 'text', label: t("Code"), value: row.code, required: true, maxLength: 1, pattern: '[A-Za-z0-9]', change: code => change({ code }) },
          { kind: 'text', label: t("Label"), value: row.label, change: label => change({ label }) },
          { kind: 'number', label: t("Border width"), value: row.border_width, minimum: 0, maximum: 8, step: .5, change: border_width => change({ border_width }) },
        ] })}
      >
        <EditorField disabled={!canEdit || busy} field={{ kind: 'color', label: t("Border color"), value: draft.border_color, change: border_color => update({ border_color }) }}/>
      </OrderedSettings>
      <OrderedSettings
        title={t("Roles and permissions")} intro={t("Authentik group names assign these roles. A user receives the permissions of all matching roles. Permission definitions are fixed.")}
        disabled={!canAdmin || busy} rows={draft.roles} change={roles => update({ roles })}
        addLabel={t("Add role")} create={() => ({ id: '', label: '', groups: [], permissions: [] })}
        describe={(row, change) => ({
          label: row.label,
          fields: [
            { kind: 'text', label: t("ID"), value: row.id, required: true, change: id => change({ id }) },
            { kind: 'text', label: t("Label"), value: row.label, required: true, change: label => change({ label }) },
            { kind: 'textarea', label: t("Authentik groups"), rows: 2, value: row.groups.join('\n'), change: groups => change({ groups: groups.split('\n') }) },
          ],
          detail: <PermissionGrid role={row.label} resources={resources.map(resource => ({ ...resource, label: t(resource.label) }))} actions={actions.map(action => ({ ...action, label: t(action.label) }))} enabled={row.permissions} change={permissions => change({ permissions })}/>,
        })}
      />
    </>}
  />;
}
