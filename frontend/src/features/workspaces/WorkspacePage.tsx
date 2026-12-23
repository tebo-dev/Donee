import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft } from '@phosphor-icons/react/dist/csr/ArrowLeft';

import { GearSix } from '@phosphor-icons/react/dist/csr/GearSix';
import { useWorkspace, useWorkspaces } from './queries';
import { isTemporaryError } from '../../lib/api';
import { createdDate } from './contracts';
import { WorkspaceError } from './WorkspaceError';
import { DeleteWorkspace } from './DeleteWorkspace';
import { RenameWorkspace } from './RenameWorkspace';
import { TaskBoard } from '../tasks/TaskBoard';
import { useWorkspaceTaskPrefetch } from '../tasks/queries';

export function WorkspacePage({ settings = false }: { settings?: boolean }) {
  const { workspaceId = '' } = useParams();
  const query = useWorkspace(workspaceId);
  useWorkspaceTaskPrefetch(
    workspaceId,
    query.valid && !settings && !query.isError,
  );
  const owned = useWorkspaces();
  const location = useLocation();
  const created = Boolean(
    (location.state as { created?: boolean } | null)?.created,
  );
  if (!query.valid) return <WorkspaceError />;
  if (query.isPending)
    return (
      <p className="workspace-loading" role="status">
        Loading workspace…
      </p>
    );
  if (query.isError && (!query.data || !isTemporaryError(query.error)))
    return (
      <WorkspaceError
        error={query.error}
        retry={() => {
          void query.refetch();
        }}
      />
    );
  const workspace = query.data;
  // The current list endpoint returns only owned workspaces. Detail responses do not expose a role or owner ID.
  const canRename =
    (owned.isSuccess || isTemporaryError(owned.error)) &&
    Boolean(owned.data?.workspaces.some((item) => item.id === workspace.id));
  return (
    <>
      <div className="workspace-breadcrumb">
        <Link to="/workspaces">~/spaces</Link>
        <span>/</span>
        <span className="breadcrumb-name">{workspace.name}</span>
        {settings && (
          <>
            <span>/</span>settings
          </>
        )}
      </div>
      {settings && (
        <header className="workspace-page-heading">
          <h2>Workspace settings</h2>
        </header>
      )}
      {created && !settings && (
        <p className="workspace-success" role="status">
          Workspace created.
        </p>
      )}
      <nav className="workspace-tabs" aria-label="Current workspace">
        <Link
          to={`/workspaces/${workspace.id}`}
          aria-current={settings ? undefined : 'page'}
        >
          Overview
        </Link>
        {(canRename || settings) && (
          <Link
            to={`/workspaces/${workspace.id}/settings`}
            aria-current={settings ? 'page' : undefined}
          >
            <GearSix size={15} aria-hidden="true" />
            Settings
          </Link>
        )}
      </nav>
      {settings ? (
        <section className="workspace-settings" aria-label="Workspace settings">
          <div className="settings-copy">
            <p className="eyebrow">01 / GENERAL</p>
            <h2>General</h2>
            <p>
              Change the name without changing the space. Your workspace address
              stays the same.
            </p>
          </div>
          <div className="settings-form-panel">
            {canRename ? (
              <>
                <RenameWorkspace key={workspace.id} workspace={workspace} />
                <DeleteWorkspace id={workspace.id} name={workspace.name} />
              </>
            ) : owned.isPending ? (
              <p role="status">Checking edit access…</p>
            ) : owned.isError ? (
              <>
                <p role="alert">
                  We couldn't confirm edit access. Your workspace hasn't been
                  changed.
                </p>
                <button
                  className="secondary"
                  onClick={() => {
                    void owned.refetch();
                  }}
                >
                  Check again
                </button>
              </>
            ) : (
              <p className="settings-readonly">
                You can view this workspace. Only its owner can change the name.
              </p>
            )}
          </div>
        </section>
      ) : (
        <TaskBoard
          key={workspace.id}
          workspaceId={workspace.id}
          canEdit={canRename}
        />
      )}
      {settings && (
        <dl className="workspace-facts">
          <div>
            <dt>Created</dt>
            <dd>{createdDate(workspace.created_at)}</dd>
          </div>
          <div>
            <dt>Workspace ID</dt>
            <dd>{workspace.id}</dd>
          </div>
        </dl>
      )}
      <Link className="workspace-back" to="/workspaces">
        <ArrowLeft size={15} aria-hidden="true" />
        Back to all spaces
      </Link>
    </>
  );
}
