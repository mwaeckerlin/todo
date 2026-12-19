# TODO

**Plan nested tasks, share a status board and keep every revision.**

TODO gives teams three views of the same task tree: Bubbles for hierarchy, Board for status and List for an indented Markdown outline. Sprints, dependencies and permanent history keep planning and changes in one self-hosted service, with sign-in through Authentik.

The Tasks header and browser tab use the 3D MRW logo adapted for TODO.

![Bubbles](doc/screenshots/bubbles.png)

The screenshots show one sample project in all three views.

| Board | List |
| --- | --- |
| [![Board](doc/screenshots/board.png)](doc/screenshots/board.png) | [![List](doc/screenshots/list.png)](doc/screenshots/list.png) |

- [Use](#use): task views, editing, history, sprints, imports and exports.
- [Administration](#administration): local demonstration, authentication, permissions, configuration and security.
- [Development](#development): implementation, builds, API and verification.

[Features](FEATURES.md) · [Tests](TESTS.md) · [Architecture](ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Changes](CHANGELOG.md)

The account menu offers English, German, French and Italian. ToDo opens in English until you choose a language. The browser remembers your choice. Project names, tasks and administrator-defined workflow labels keep their stored wording.

The shared startup page uses the same language and offers a retry if the browser cannot load the application. A saved link opens an available project view when your account lacks access to its requested view.

## Use

### Planning overview

TODO combines a status board with a task hierarchy. An initiative, a repository and an implementation task can remain related while each keeps its own status, priority and history. Switch between Bubbles, Board and List to inspect the same tasks. Open a parent through its bubble or a board card's child-title list; the breadcrumb returns to ancestors.

The bubble view shows several hierarchy levels at once. Enclosing circles reveal which work belongs together; their area reflects complexity, so substantial branches remain visible among small tasks. Fill shows the configured status and border thickness shows priority. The same colors and borders appear in Board, its child lists and List. Mixed progress inside a parent stays visible. This helps review scope and distribution before opening individual cards. Complexity indicates relative work, not a delivery-date estimate.

Markdown keeps the hierarchy readable outside the service and suitable for version control. JSON additionally retains sprints, dependencies and full history. Every text save and property change can be inspected and restored as a new revision. Self-hosted Docker deployment and existing OIDC identities keep storage and access under the operator's control. The board supports status changes through drag and drop; the list supports moving complete branches.

Trello import and synchronisation, comments, attachments, WIP limits and notification delivery remain proposed additions in the [development backlog](TODO.md). Consider these requirements when evaluating TODO for an existing workflow.

### Task views

Opening TODO without an active session takes you directly to Authentik. Once signed in, create a project, add tasks or load a `TODO.md` file. The header links to **Bubbles**, **Board**, **List**, **Sprints**, **History** and **Members**. The left sidebar contains project selection, actions, search and filters. Open the account menu for settings and the API reference. On small screens, **Expand sidebar** opens the sidebar.

The first level-one heading before the task list supplies the project name in project selection, the breadcrumb and the browser tab. **Rename** updates that heading and records the change in History. Load requires a Markdown document heading or a JSON project title. The legacy project import API retains the current name for a heading-free document, or adopts the exported JSON name. A document heading takes precedence over an obsolete JSON name.

#### Bubbles

Click a circle to descend. Click the background or press Escape to ascend. The opened parent retains its status fill behind its children. Double-click a title to edit it; double-click another circle region to open all fields. A right-click opens owner, status, priority and date controls. Circle controls also support Enter, F2 and the context-menu key.

In Bubbles, Board and List, hover over a task to read its description and formatted details in a popup. Move into the popup to scroll long text. Click inside to keep it open; Escape, an outside click or its close control dismisses it. Keyboard focus opens a preview, and Alt+ArrowDown keeps it open. On touch screens, hold a task for a preview; a regular tap performs that view's navigation or editing action.

On narrow screens, Board presents the configured status groups vertically with full-width cards. Bubbles use the full width with an expandable **Legend** below the drawing. **Task level** selects the project or an ancestor; **Up** returns one level. The sidebar remains collapsible. Editor fields, tables, code, History and planning fit within the screen; navigation needs vertical scrolling only.

#### Board

Each Board column represents a configured status. Defaults are Open, Planned, In Work, Merged, Staged, Deployed, Waiting and Dropped. Empty columns remain drop targets and occupy half the width of occupied columns. Click a card to edit it; double-click it or click its child-title list to open the child board. Cards and child titles use the status fills and priority borders of Bubbles and List. Drag a card to change its status. The breadcrumb returns to ancestors. Search and owner, status, priority, date and sprint filters work across task views.

#### Status and priority

Complexity remains fixed at zero through nine. It determines circle area within one hierarchy level. Settings define status order, labels, Markdown markers, completion flags and colors, and priority order, letter/digit codes, labels and border widths. Priorities default to H (High), M (Medium), L (Low). All views use the configured border color. Weekly markers and due-date warning colors are removed; their redesign remains in the backlog under planning and milestones.

### Move branches in List

Open an existing task through its bubble, list row, board card or a double-click on its breadcrumb title.

Select **List** between Board and Sprints to see the complete indented Markdown task list. Drag a left handle before, after or into another task to move its whole branch. The top and bottom quarters of a row insert beside it; its centre nests the branch. The Project root area places it at the end of the document. Touch uses the same handles. With a focused handle, Space picks up, Up/Down choose sibling order, Right nests, Left moves out, Enter saves and Escape cancels. Search retains matching ancestors. Dates align at the right edge in the browser locale's short format; title and description use an ellipsis when space is limited. The full text remains stored and available in the editor and exports.

Moves preserve task contents and descendants, record changed parents and order in History and update other clients. Concurrent changes reject the entire move and reload the current tree. Readers inspect the list with disabled handles. Double-click a title to edit it, double-click another part of a row for all details, or right-click for the existing property menu.

The selected task keeps a tinted row and an accent marker through view switches and incoming changes. The pointer hover remains a separate visual state.

### Edit tasks and read history

The **Clear** control beside **Due date** empties the editor's date. **Save task** persists the removal and records it in History; **Cancel** permits discarding that draft. The context menu's **Clear due date** saves immediately. Both actions are disabled for readers and when no date is set.

The editor contains title, description, details, status, priority, complexity, date, parent, identifier, owners, sprint, dependencies and archive flag. Search owners and dependencies by their full names and remove selected entries individually.

The details toolbar offers headings, lists, code, tables, undo, redo and links. **Markdown source** switches to the source. Headings inside details start at level two. Raw HTML is not executed. On desktop, long details scroll within the editor.

The identifier starts read-only. **Change identifier** enables editing and explains the import consequence: loading an older Markdown reference can create another task. New drafts receive a stable UUID so retrying creation preserves one task.

Choose **Save task** to persist changes or **Cancel** to discard the draft. Saving and switching editor modes use the current formatted document. Closing an edited task asks whether to retain or discard its draft.

Archiving a parent hides its subtree until archived tasks are included or the parent is restored. JSON retains the complete subtree and history.

#### History

The project History tab lists author, timestamp, operation and changed properties. Task history retains a complete snapshot of every save, including saves that change no field. Select a revision to read its title, description and details and compare the changes. Restore selected fields or the whole task to create a new revision. Readers can inspect formatted details, source and history; editors can restore. Pagination loads older revisions with their complete text. During saving or restoration, editing and closing remain disabled until the request completes.

Imported JSON revisions retain their source author and time and are marked as imported, with the importing user recorded. These are records supplied in the import file; ordinary service-authored revisions are recorded directly by the server.

History initially displays the newest revision. Further changes display **Show new revisions** while retaining the current revision list, selected revision, loaded older pages and scroll position. That action explicitly loads the latest revisions. Imports, changed Markdown preambles and project renames are recorded alongside task-property edits.

Live updates preserve the open popup, draft, focus, cursor, text selection, diagram level, zoom and scroll positions. A conflicting save keeps the draft and reports the conflict. **Reload current version** or **Reload current sprint** replaces it with the saved version. Task conflict and validation messages have their own row above the form, keeping editor controls available.

Signing out or losing the session clears project data, popups and unsaved drafts from the browser. Sign-out also clears other open tabs. Returning to a background tab rechecks the session. A project permission error is reported separately from an invalid session.

Restoring owners requires every selected identity to have signed in to this installation. A historical revision with unknown owners remains readable; restore its text fields separately or sign in with those identities first. A rejected restoration leaves the task and history unchanged.

### Sprints and dependencies

Create a sprint with a goal, dates and status. Its default duration is fourteen days; `SPRINT_DAYS` changes that default. One sprint may be active per project. Tasks without a sprint remain in the backlog. Assigning a sprint retains the task's status. Concurrent sprint edits retain their original sequence and draft; reload the current sprint before reconciling a conflict.

Sprint defaults and due-date filters use the browser's local calendar day. Dates remain calendar dates; History timestamps use local time. Due dates no longer override status fills. Weekly boundary parameters and week-marker controls are removed.

Dependencies reference tasks in the same project. Cycles are rejected. With `ENFORCE_DEPENDENCIES=true`, immediate prerequisites must have a status configured as completed (excluding Dropped) before the dependent task can enter In Work or a completed status. No dependent status changes automatically. Reopening a prerequisite blocks subsequent start/completion attempts. Set the option to `false` for advisory dependencies.

### Load Markdown and JSON

Two-space indentation, status markers, optional single letter/digit priority, complexity, date and identifier remain supported. Settings define the markers and priority codes. Legacy Done maps to Deployed and legacy next-week flags can be read for compatibility; the current UI and exports omit weekly markers. Owners follow the description in brackets, before the identifier:

| Icon | Status |
| --- | --- |
| ⬜ | Open |
| 📄 | Planned |
| ⏳ | In Work |
| 🔀 | Merged |
| 🧪 | Staged |
| ✅ | Deployed |
| ⏸ | Waiting |
| ❌ | Dropped |

```markdown
# Example Project

- ⏳H5 20261115 Dashboard - Improve Navigation [alice,bob] #dashboard
  - ⬜M2 Links - Add Section Links #links

# Dashboard (#dashboard)

## Acceptance Criteria

- Navigation works on desktop and mobile.
```

Explicit IDs remain stable when titles or positions change. Tasks without IDs receive them on import or creation. For unchanged imported entries, generated IDs remain consistent across repeated imports; description edits do not change them. Retain exported IDs when renaming or moving entries in an external file so their identity remains explicit. Detail chapters follow the whole task list and start with `# Title (#ID)`; headings within the chapter start with `##`. Existing files using `# ID Title` remain readable and export in the current format. Code fences, indented code, literal HTML examples, lists and Markdown hard breaks inside details remain content. Markdown export checks its own round trip and refuses content whose unfinished Markdown blocks would consume another task's chapter; complete those blocks or use JSON export to preserve the source.

An extra space after complexity distinguishes an undated title beginning with eight digits from a due date. The exporter preserves this distinction; keep the spacing when editing such entries by hand:

```markdown
- ⬜M1  20261101 Campaign - No Due Date #campaign
```

The **Load** action opens the browser's file chooser and detects Markdown or JSON from the contents. The document title selects the project. Users with `tasks.update` can load into their assigned projects. Loading an existing title merges tasks by identifier and preserves tasks absent from the file. Markdown requires a heading before the task list; JSON uses its document heading or project name. Creating a missing project also requires `projects.create`; renaming requires `projects.update`, and deletion requires `projects.delete`. The default Project Manager can create and rename projects; the default Administrator can also delete them. Configured roles determine the available actions.

Selecting a file applies it after validation and records every change in History. Cancelling changes nothing. Unknown owners must first sign in, or their names in the file must be corrected. A name in a file grants no access. Invalid input preserves the project and its history; a concurrent project change requires selecting the file again. Integrations can request API dry-run validation. Deleting a project requires confirmation of its name and removes its tasks, sprints and history together; a concurrent edit requires reloading the confirmation.

Different identities can have the same remembered username after a provider account is renamed or its name is reused. Assignment controls and History distinguish such names with a short stable user ID. Markdown import and export reject ambiguous owner names; JSON preserves the stable IDs. Signing in again with a renamed account refreshes its display name while preserving its assignments and project access.

Markdown represents the task-tree fields above. JSON additionally represents sprints, dependencies, archived tasks and complete history. JSON import validates schema version one, task graphs, saved snapshots and sprint constraints before applying the file. The legacy import API retains merge/replace, project and sprint history as well as task revisions, deduplicates imported source revisions and preserves the target project's access controls. Importing membership or roles from a file is prohibited. Keep JSON exports protected as they contain the entire saved text history.

### Export project data and diagrams

The **Save MD** and **Save JSON** actions download the complete project immediately. **Images** in the sidebar contains **Export scope**, **Save SVG**, **Save PNG** and **Save HTML**. The scope selector chooses the complete filtered diagram or the current subtree for picture exports. The HTML has embedded task data, drawing and navigation code and requires no server. SVG and PNG use the same circle renderer as the application. Task and history JSON exports cover the complete project.

Printing uses the diagram's original SVG and complete legend, fitted to one page. **Export scope** also controls the printed diagram. Board task titles and saved revision entries remain in printed output.

Database backup and restore operations belong to the deployment operator and are outside this project. Exporting project data is separate from backing up the database, identity configuration or sessions.


## Administration

### Local demonstration

Install Docker Compose and Node.js with npm. Start the complete local demonstration:

```bash
npm start
```

This builds the headless application, Traefik and an Authentik image containing the local application blueprint and groups `todo-admin`, `todo-manager`, `todo-editor` and `todo-reader`. Compose starts both databases, Authentik server and worker. Traefik publishes the single port `8326`: `/todo/` serves TODO and `/auth/` serves Authentik. Open `http://localhost:8326/todo/`; unauthenticated visitors go directly to Authentik. Sign in with `akadmin` and `local-test-password`. Initial migration and blueprint installation take longer than subsequent starts.

The example is exclusively a local test environment: it binds to loopback and uses published demonstration credentials. It explicitly permits HTTP. Deployments require their own database credentials, OIDC client, signing configuration and HTTPS.

```bash
npm run start:daemon
npm stop
```

Stopping retains data. `npm run clean` removes the local named volumes and their contents. Set `TODO_PORT` in the shell or Compose environment to change the single published port. `BIND_ADDRESS` defaults to `127.0.0.1`; exposing the demonstration stack on another interface exposes its known test credentials. The application, Authentik and databases have no direct published ports. Traefik uses an image-contained file configuration and has no Docker socket or enabled dashboard.

Open [Authentik administration](http://localhost:8326/auth/if/admin/) with `akadmin` and `local-test-password`. Under **Directory → Groups**, select **todo-admin**, open **Users**, and add the existing user. Default application roles are **Viewer**, **Developer**, **Project Manager** and **Administrator**. Their group assignments and permissions can be changed in TODO **Settings**; TODO groups do not grant Authentik administration. After changing provider groups, sign out and sign in again to refresh claims. Create accounts under **Directory → Users**. Users additionally need project membership unless their application grants allow access to all projects.

Sign-in errors retain **Try sign-in again** and **Sign out of Authentik**. The latter opens the discovered provider end-session endpoint; confirm **Log out of authentik** to switch accounts. Every signed-in user has a **My profile** link to Authentik. Authentik administrators also have **User management**. TODO **Sign out** immediately clears project data and drafts and revokes the application session, even after role removal. Deleting local volumes resets provider accounts and project data; the bootstrap account is `akadmin`.

### Populated sample

The complex example is [tests/fixtures/opensource.md](tests/fixtures/opensource.md). Select **Load** to create **Open Source Projects**, or merge its stable references into a project with that title. It demonstrates nested tasks, priorities, complexities, illustrative dates and Markdown detail chapters. Legacy Done entries load as Deployed; legacy week flags remain import-compatible but are no longer displayed. The sample refers to actual repository names without claiming to represent their current backlog.

Create a populated local sample with real Authentik sign-in:

```bash
npm ci
npm run setup:browsers
npm run demo
```

The command builds missing images and starts a separate Compose project with its own data volumes, signs in through Authentik and fills an empty **Demo** project with fifteen tasks, nested views, varied statuses, owners, dates, Markdown details, saved revisions, a sprint and dependencies. It prints the project address at `http://localhost:8326/todo/` and saves a screenshot under `artifacts/demo.png`. `DEMO_PROJECT_NAME` selects another project name. Repeating the command retains populated project data and previously completed setup steps; its recorded project ID also retains a renamed sample. Demo startup uses the local database and loopback interfaces, independently of inherited deployment database/binding settings. `npm run build` refreshes existing images after source changes.

With that demo running, reproduce the README screenshots:

```bash
npm run screenshots
```

This command reads the demo address from `artifacts/demo.json`, signs in to its test provider and loads **Open Source Projects**. It captures Bubbles, Board and List under `doc/screenshots/` at a desktop viewport. Existing projects retain their data; repeating the command merges the sample by its identifiers.

```bash
npm run demo:stop
```

Stopping the sample retains its data. Its resolved Compose configuration is kept in a separate temporary runtime directory, with the directory recorded under `artifacts/demo-runtime.json`. This separates the running sample from build and test environments in the checkout. The regular `npm stop` command controls the normal Compose example.

### Authentication and permissions

Configure an Authentik confidential OAuth2/OIDC provider with Authorization Code, PKCE, signed ID tokens and an exact callback URL of `<APP_ORIGIN><APP_BASE_PATH>/auth/callback`. Enable `openid` and `profile` and include the configured role claim in the ID token. The service checks signature, algorithm, issuer, audience, expiry, state and nonce. User identity is the configured issuer and immutable subject; the username is its display name.

The role claim defaults to `groups`. `OIDC_ROLE_MAP` defaults to:

```json
{"todo-admin":"admin","todo-manager":"manager","todo-editor":"editor","todo-reader":"reader"}
```

`OIDC_SUBJECT_ROLES` defaults to `{}` and maps immutable subjects from the configured issuer to application role IDs. A direct subject assignment overrides claim mappings. Otherwise permissions are the union of all matching configured roles. Unmapped users are refused; login order grants no privilege. The local blueprint idempotently creates `todo-admin`, `todo-manager`, `todo-editor` and `todo-reader`, plus the aliases `todo-developer` and `todo-viewer`. Reapplying it preserves memberships. The example Compose configuration explicitly maps the provider group `authentik Admins` to the application role `admin`.

When moving the same provider to another public address, set `OIDC_IDENTITY_ISSUER` to its previous issuer URL before sign-in. Token validation continues to require the new `OIDC_ISSUER`; the previous URL retains the existing identity digest and therefore assignments, memberships and historical authors. This setting trusts the operator's assertion that both addresses identify the same provider and subject namespace. Leave it unset for new installations and different providers. The demo command retains its recorded identity namespace automatically when moving an existing sample behind Traefik.

An authenticated user's `/api/me` response includes `identity.subject` for explicit subject mappings. The local Authentik image follows the vendor release recorded in its Dockerfile because that registry publishes no `latest` tag; `docker compose build --build-arg AUTHENTIK_TAG=<release>` selects another vendor release.

By default, Viewers read the tasks and members of their projects and export them; Developers also create, change and delete tasks; Project Managers also create and rename projects and change their membership; Administrators hold every permission, delete projects, assign permissions to roles and access all projects. Roles, their groups and their permissions reach only users with `configuration.read` or `administration.update`; `/api/me` gives every user the statuses, priorities and border colour, and `/api/users`, revision history and JSON exports show other users with id, name and role label only. Project membership restricts scope; configured role grants determine allowed operations. Settings expose the fixed CRUD permissions for Tasks, Projects, Configuration, User-Management and Administration. Holders of `administration.update` can assign these permissions to freely configurable roles. Changing roles requires that permission; changing styles requires `configuration.update`. Validation rejects conflicting configuration saves, removal of values still used by tasks and changes that remove the current administrator's own access. Provider group changes take effect at sign-in; saved application grants are re-evaluated on each request. `AUTHENTIK_PROFILE_URL` and `AUTHENTIK_USERS_URL` optionally override the provider links.

Opening Members, a task editor or a context menu refreshes the known-user list, so newly signed-in users become available for membership and assignment without reloading the application.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite://todo.db?mode=rwc` | SeaORM connection URL; production uses PostgreSQL, MySQL or MariaDB |
| `DATABASE_URL_FILE` | unset | Read the database URL from a runtime secret file |
| `APP_ORIGIN` | `http://localhost:8080` | Exact public origin; Compose uses `TODO_PORT`, default `8326` |
| `APP_BASE_PATH` | empty | Public path prefix; Compose uses `/todo`; the proxy strips this prefix before forwarding |
| `OIDC_ISSUER` | required | Exact public issuer, including the application path |
| `OIDC_IDENTITY_ISSUER` | `OIDC_ISSUER` | Stable identity namespace when the same provider moves address; token validation still uses OIDC_ISSUER |
| `OIDC_INTERNAL_ORIGIN` | unset | Optional internal origin for back-channel calls to that same provider |
| `OIDC_CLIENT_ID` | `todo` | Confidential client identifier |
| `OIDC_CLIENT_SECRET` | required | Client secret; prefer its file option in production |
| `OIDC_CLIENT_SECRET_FILE` | unset | Read the client secret from a runtime secret file |
| `OIDC_ROLES_CLAIM` | `groups` | Array claim containing identity-provider roles |
| `OIDC_ROLE_MAP` | shown above | JSON object mapping claim values to application roles |
| `OIDC_SUBJECT_ROLES` | `{}` | JSON object assigning roles to immutable subjects |
| `SESSION_SECONDS` | `28800` | Session lifetime; lower values reduce the cached provider-role lifetime |
| `ALLOW_INSECURE_HTTP` | `false` | Explicit local-test exception for HTTP and non-Secure cookies |
| `SPRINT_DAYS` | `14` | Initial duration in the sprint form |
| `ENFORCE_DEPENDENCIES` | `true` | Require completed prerequisites before starting/completing work |
| `MAX_REQUEST_BYTES` | `16777216` | Maximum request body size |
| `MAX_TREE_DEPTH` | `64` | Maximum task-tree depth, including a moved task’s descendants; the diagram draws at most 10000 levels |
| `RENDER_SECONDS` | `60` | Time limit in whole seconds, at least one, of one task-tree drawing; a longer drawing answers HTTP 503, and any other value stops the start with an error naming the setting |
| `MAX_WEBSOCKETS` | `1000` | Connection budget per application process |
| `REQUESTS_PER_MINUTE` | `6000` | Request budget per peer IP and application process |
| `LISTEN_ADDRESS` | `0.0.0.0:8080` | Listener; container port mapping controls external exposure |
| `RUST_LOG` | `info` in the image | Server log level |

Application data, history and sessions persist in the selected SQL database. The example mounts PostgreSQL's data under `/var/lib/postgresql` and Authentik media under `/media` using named volumes. The runtime image has a read-only filesystem and no database volume of its own. SQLite's fallback is intended for development with an explicitly writable data location, rather than the read-only production image.

### Operations

The service's `GET /health` endpoint queries the database and returns `{"status":"ready"}` when that query succeeds. Through a proxy that removes `APP_BASE_PATH`, its public path is `<APP_BASE_PATH>/health`. Use it to monitor the application and database connection. Verify the normal sign-in flow separately after changing the identity provider.

The container writes startup and runtime diagnostics to its standard output and error streams. `RUST_LOG` controls the log level. Successful startup includes `Task service ready` and the listening address; a startup failure begins with `Task service failed` and exits with status 1.

Back up the SQL database with the selected database system's backup tools and verify restoration into a separate database before relying on the backup. Retain the deployment configuration and the identity provider's configuration and secrets through their corresponding backup procedures. The database contains application configuration, users, sessions, projects and revision events. Project JSON exports cover individual projects; a complete recovery also needs the other database records and the identity provider's stable issuer and subject identities.

Stopping the application retains the external database and named volumes. The service handles termination signals and lets active HTTP requests finish during shutdown. After an update, check readiness and sign-in, then open an existing project and verify that its tasks, members and history remain available.

### Security

Use HTTPS/WSS behind a reverse proxy, configure exact public origins and permit WebSocket upgrades. The internal OIDC origin rewrites only the configured provider's back-channel origin and preserves its public issuer and host. It is useful for the loopback-only Compose example; normal production DNS can leave it unset.

Tokens remain on the server during the code exchange. The browser receives an opaque HttpOnly, SameSite session cookie; production requires Secure cookies. Mutations require a matching Origin and session-bound CSRF token. WebSocket handshakes require that same origin and session. Access is checked again while the socket remains open. Logout removes the session and closes its connections. Event delivery has bounded messages and send timeouts. Session records store hashed opaque session identifiers.

The application sends a restrictive Content Security Policy, clickjacking protection, content-type protection and no-store responses. The standalone diagram page permits its embedded renderer module by its SHA-256 digest. All application and diagram responses deny framing. Other inline scripts and raw Markdown HTML are blocked. Inline styles remain permitted for the editor and pointer-positioned menus; this permits a wider style policy while retaining the same-origin script restriction. HTTP mode and demonstration credentials are local-test exceptions and must not reach production.

The authentication design uses Authorization Code and PKCE as covered by [OAuth 2.0 Security Best Current Practice, RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html). WebSocket has no built-in application authentication; the session, exact-Origin check, encrypted transport, connection limits and continuing access checks address the controls described in the [OWASP WebSocket Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html). Task mutations use CSRF-protected REST requests; the WebSocket connection only delivers change notices.


## Development

### Stack

Rust with Axum/Tokio handles the API and live connections; SeaORM provides PostgreSQL, MySQL and MariaDB drivers. React with Vite builds browser assets that the Rust executable embeds. Its task-tree renderer produces Bubbles and the diagram exports. Tower supplies middleware and utoipa generates the OpenAPI contract. The [architecture](ARCHITECTURE.md) describes the component boundaries and design decisions.

### Build and publish

The root npm commands match the Docker-image family. Install Rust, Node.js and npm for local development:

```bash
npm install
npm run prepare:rust
npm run build:app
```

`npm run update:rust` updates the Rust dependencies in `Cargo.lock` to the newest versions `Cargo.toml` allows; `npm run update:rust -- -p <crate>` updates one crate.

When this checkout is itself a workspace inside another npm project, install its dependencies with `npm --prefix . ci`. Internal frontend builds, checks and dependency audits select this checkout explicitly so they use its own workspaces and lockfile.

The React assets are embedded into the Rust binary at build time. React and its external-store adapter share a bundle to preserve their dependency order. `npm run build` builds the actual Docker deliverable. The frontend stage builds on `mwaeckerlin/nodejs-build`, the Rust stage on `mwaeckerlin/very-base`. The final stage inherits `mwaeckerlin/scratch`; it contains only the application binary with its embedded assets and fonts, runs as the inherited unprivileged user, and contains no shell, Node.js, compiler or package manager.

The interface uses shared semantic colours, typography and spacing definitions. It retains the browser's preferred root font size; wider screens provide more room at that same text size. The formatted editor uses these same definitions. Sidebar actions wrap according to their content; its complete navigation and account controls share one vertical scroll area when height is limited. `npm run test:styles` checks the stylesheet contracts, while the browser journeys measure their rendered effect. The sidebar journeys inspect every visible control and text range across the complete viewport and font-size matrix and retain captures throughout its vertical scroll range.

The server handles Docker's SIGTERM and an interactive SIGINT through graceful HTTP shutdown. Signal registration errors stop startup before readiness is reported.

The GitHub caller uses the family's reusable `mwaeckerlin/scratch` workflow for native amd64 and arm64 builds on pushes to `master`, manual runs and hourly source checks. Its CI test command installs the runner's diagram tools and browser dependencies before the complete suite. Successful architecture builds publish Docker Hub tags through the shared workflow, including `latest`, the package version and dated tags. Publishing requires the repository's `DOCKERHUB_TOKEN` secret. Set a Docker Hub access token with read/write permission through the interactive prompt:

```bash
gh secret set DOCKERHUB_TOKEN --repo mwaeckerlin/todo
```

The Docker Hub username defaults to the GitHub owner, `mwaeckerlin`. A different account can be selected explicitly:

```bash
gh variable set DOCKERHUB_USERNAME --repo mwaeckerlin/todo --body ACCOUNT_NAME
```

After the Docker Hub repository and secret exist, a manual run can be started with:

```bash
gh workflow run docker.yml --repo mwaeckerlin/todo --ref master
```

The local Traefik image packages its file configuration. Only the application has a published image name; the local Authentik services are built under Compose-generated local names. `npm run deploy` pushes the application service. No registry publishing occurs during local verification.

All application SQL is accessed through SeaORM using portable statements. Each project holds its current task and sprint document with a compare-and-swap revision; immutable history lives in separate indexed event rows. This keeps an edit and its event atomic across the supported databases. Concurrent writes to one project can conflict; the client retains its draft for explicit reconciliation. Large or especially write-intensive projects may eventually require finer-grained rows, while retaining the existing API and event contract.

The full MySQL SHA-256 password exchange requires TLS. The local matrix uses `ssl-mode=required`; production should verify the server certificate and hostname. [Security Workarounds](SECURITY-WORKAROUNDS.md) describes the minimal upstream driver patch and the editor dependency override, their review dates and removal conditions.

### Rendering and live updates

The bubble drawing and standalone HTML use the same `task-tree-view` custom element, including packing, curved parent labels, colours, fonts, borders, legends and navigation. React imports that element from `mrw-tree`. The renderer in `mrw-tree` measures labels with the bundled Noto Sans fonts, which the executable embeds. The library includes the fonts' SIL Open Font License. The browser bridge adds editing gestures. Every fitted SVG label remains in the shared HTML element, including small leaves. Enlarging the browser increases the detail visible in this complete vector text. Rust verifies project access for every diagram request. `todo --render` reads the diagram input as JSON on standard input and writes the SVG and HTML as JSON to standard output. The service draws one tree at a time. A drawing that takes longer than `RENDER_SECONDS` stops and the request answers 503 with that limit named. Tasks that cannot be drawn as stored, such as a status the workflow no longer defines, answer 422 with the reason. A renderer fault answers 500. The service keeps the eight most recent drawings in memory. Each holds one SVG and one HTML, and each HTML embeds both font files as base64, about 1.31MB, so a full cache holds about 10.5MB of font data plus the eight drawn task trees.

`npm run prepare:renderer` generates the React module from the custom element and browser bridge in `mrw-tree`. `npm run build:app` also compiles the navigation in `mrw-ui` to WebAssembly before the Rust service embeds the frontend. Cargo resolves the shared dependencies from this checkout. `npm run test:renderer` compares the SVG and HTML of every recorded drawing in `tests/fixtures/renderer/` and checks the embedded font bytes against the recorded SHA-256 hashes.

Live updates preserve the open popup, draft, focus, cursor, text selection, diagram level and zoom, and scroll positions. The shared diagram element stays mounted across view switches while its task elements update. Unchanged circles and labels retain their DOM identity. Task and sprint drafts retain their saved baseline even before typing; **Reload current version** or **Reload current sprint** explicitly replaces a conflicting draft. A stale save preserves the text and reports the conflict. Task conflict and validation messages occupy their own row above the form, keeping editor mode controls reachable.

A separate authenticated session connection covers tabs without a selected project and uses close code `4001` for an invalid session. The browser schedules local clearing at the server-provided expiry and validates sessions on foreground return. Responses from an ended session cannot restore old data.

### Build artifacts

`npm run image:save` writes the built image to `artifacts/todo-image.tar`, its SHA-256 and image ID to `artifacts/image.json`, and the generated contract to `artifacts/openapi.json`. The full test run also creates these files. Load the image archive with `docker load --input artifacts/todo-image.tar`.

### API

Open `/api/docs` for the generated operation list and same-origin request executor. `/api/openapi.json` is generated by utoipa from the Rust handlers and request/response types. With a session, obtain the CSRF token from `/api/me` and send it as `X-CSRF-Token` with the exact `Origin` on POST requests. The executor does this automatically.

```bash
npm run openapi
```

WebSocket events at `/api/projects/{project}/events?after=<sequence>` identify committed changes. Reconnect with the last received sequence; then read the current project snapshot, which includes tasks, sprints, membership and Markdown preamble at one sequence. The browser closes its connection when it reports offline and reconnects when it reports online, recovering missed changes. Every task save includes its expected version. A stale version returns HTTP 409 and preserves the browser's draft. Project imports, renames, membership changes and sprint changes similarly require the expected project sequence. Rename uses POST `/api/projects/{project}` with `name` and `expected_sequence`.

### Verification

Automated validation creates its own Compose project and uses that project's SQL services. It overrides inherited `TODO_DATABASE_URL` and `BIND_ADDRESS` values to keep the initial database local and published test ports on loopback; the database matrix then selects its own MySQL and MariaDB services. A failed environment build stops dependent checks immediately and records the failure in `artifacts/results.json`, with available service logs in `artifacts/compose-failure.log`. Normal deployment commands retain their configurable environment values.

```bash
npm test
```

The runner checks browser-test discovery before building, the feature registry, Compose configuration, TypeScript, Rust parser tests, dependency audits, the built headless image, real Authentik sign-in and browser journeys in Chromium and Firefox. Journeys operate task properties, hierarchy changes, sprint dates, scoped exports, offline recovery and the generated API executor. They also verify retained scroll positions on populated boards and the rows and cells inserted by the editor's table command. It starts a dedicated test stack and removes only that stack on completion. The database matrix repeats persistence and API behaviour against PostgreSQL, MySQL and MariaDB. Independent browser and database journeys continue after a failed browser case. Each phase retains its report and browser diagnostics under `artifacts/<phase>-results/`. Architecture diagrams are generated from the embedded PlantUML blocks with `npm run build:docs`; local verification additionally requires PlantUML and Graphviz.

`npm run test:visual` restores the preserved runtime baseline, creates an isolated authenticated visual fixture and captures each application view with the webdesign scanner. Scanner output and failure logs remain under `artifacts/diagnostic/`; independent views continue after a failure. The final suite writes fresh captures under `artifacts/final/`. Bubble print verification requires one complete diagram page in A3, A4, A5 and Letter, in both orientations. `npm run test:lifecycle` starts a separate read-only container, waits for readiness and verifies clean termination on Docker's default stop signal.

`npm run test:runtime-proof` alternates the preserved runtime baseline and current image twice, verifies the expected termination and print-pagination failures and successes, then runs the complete database matrix and visual scan. Saved image identities and per-phase diagnostics identify exactly which image each result measured.

`npm run test:workspace-proof` additionally compares the compact workspace, project renaming, native file interchange, editor toolbar and non-disruptive live updates in Chromium and Firefox against that baseline twice before the complete matrix. Its separate print fixture uses real OIDC and authenticated API operations supported by both images.

`npm run test:visual-identity` needs the baseline recorded first with `npm run test:baseline -- <image> runtime` and a freshly built current image; it refuses to run when both are the same image or the current one contains Python. It starts its own Compose project, loads the public sample into the preserved runtime baseline image and into the current image, captures Bubbles, Board, List and the SVG, PNG and HTML exports in Chromium and Firefox, and compares every capture pixel for pixel. Results and captures remain under `artifacts/visual-identity/`.

Preserve the image before a runtime correction with `npm run test:baseline -- mwaeckerlin/todo runtime`. This records a separate runtime baseline and leaves the reported-import/rendering baseline intact. The visual diagnostic restores the recorded runtime image; the runtime proof builds the corrected image before comparing them.

`npm run image:load` checks the saved archive against its recorded SHA-256 and image identity before loading it. `npm run demo -- --archive` starts that exact verified image, preserves the existing sample data and records the running image identity with the sample result.

Database restart checks retain an active sprint and its task assignment alongside the complete task and revision snapshots. Browser cleanup preserves these fixture projects for the restart checks and subsequent visual captures. The visual fixture creates this planning data through the actual forms before the scanner captures the Sprints view.

