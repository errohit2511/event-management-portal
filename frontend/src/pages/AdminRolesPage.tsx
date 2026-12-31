import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Role } from "../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Loading,
  SuccessAlert,
  type ConfirmState,
} from "../components/ui";

// Roles are controlled from here: which roles exist, which ones show
// on the signup form, and which ones get the admin dashboard. A role
// with admin access can never show on signup, the server refuses it
// too, so nobody can sign themselves up as an admin.
export default function AdminRolesPage() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Role | null>(null);
  const [name, setName] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [showOnSignup, setShowOnSignup] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const load = useCallback(() => {
    setLoading(true);
    api<{ roles: Role[] }>("/api/admin/roles")
      .then((d) => {
        setRoles(d.roles);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load roles")
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  function openAdd() {
    setEditing(null);
    setName("");
    setIsAdmin(false);
    setShowOnSignup(true);
    setError("");
    setSuccess("");
    setFormOpen(true);
  }

  function startEdit(role: Role) {
    setEditing(role);
    setName(role.name);
    setIsAdmin(role.isAdmin);
    setShowOnSignup(role.showOnSignup);
    setError("");
    setSuccess("");
    setFormOpen(true);
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setName("");
    setIsAdmin(false);
    setShowOnSignup(false);
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const body = { name: name.trim(), isAdmin, showOnSignup };
      if (editing) {
        await api(`/api/admin/roles/${editing.id}`, {
          method: "PUT",
          body,
        });
        setSuccess(`Role "${name.trim()}" was updated.`);
      } else {
        await api("/api/admin/roles", { method: "POST", body });
        setSuccess(`Role "${name.trim()}" was added.`);
      }
      closeForm();
      load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editing
            ? "Could not update role"
            : "Could not add role"
      );
    } finally {
      setBusy(false);
    }
  }

  function askDelete(role: Role) {
    setConfirm({
      title: "Delete role?",
      message:
        role.userCount > 0
          ? `${role.userCount} user(s) have the "${role.name}" role, so it cannot be deleted until they are moved to another role.`
          : `The "${role.name}" role will be deleted.`,
      confirmLabel: "Delete role",
      danger: true,
      onConfirm: () => void remove(role),
    });
  }

  async function remove(role: Role) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(`/api/admin/roles/${role.id}`, { method: "DELETE" });
      setConfirm(null);
      if (editing?.id === role.id) closeForm();
      setSuccess(`Role "${role.name}" was deleted.`);
      load();
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  const isBuiltInAdmin = editing?.slug === "admin";

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Roles</h2>
          <p className="muted">
            Decide which roles exist, which ones people can pick at
            signup, and which ones get the admin dashboard.
          </p>
        </div>
        {!formOpen && (
          <button className="primary" onClick={openAdd}>
            Add role
          </button>
        )}
      </div>
      <ErrorAlert message={error} />
      <SuccessAlert message={success} />

      {formOpen && (
        <form className="card form users-form" onSubmit={submit} ref={formRef}>
          <div className="form-section-head" style={{ marginBottom: 0 }}>
            <h3>{editing ? "Edit role" : "Add role"}</h3>
            <p>
              A role with admin access never shows on signup, so nobody
              can make themselves an admin.
            </p>
          </div>
          <div className="users-form-grid">
            <label>
              Role name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={40}
                placeholder="e.g. Organizer"
              />
            </label>
            <label className="inline role-check">
              <input
                type="checkbox"
                checked={showOnSignup}
                disabled={isAdmin}
                onChange={(e) => setShowOnSignup(e.target.checked)}
              />
              Show on signup form
            </label>
            <label className="inline role-check">
              <input
                type="checkbox"
                checked={isAdmin}
                disabled={isBuiltInAdmin}
                onChange={(e) => {
                  setIsAdmin(e.target.checked);
                  if (e.target.checked) setShowOnSignup(false);
                }}
              />
              Admin dashboard access
            </label>
          </div>
          {isAdmin && (
            <p className="muted small">
              This role gets the admin dashboard, so it stays off the
              signup form. Only an admin can give this role to someone.
            </p>
          )}
          {isBuiltInAdmin && (
            <p className="muted small">
              The Admin role keeps dashboard access and cannot be deleted.
            </p>
          )}
          <div className="users-form-actions">
            <button className="primary" disabled={busy}>
              {busy ? "Saving..." : editing ? "Save changes" : "Add role"}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={closeForm}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <Loading label="Loading roles..." />
      ) : roles.length === 0 ? (
        <EmptyState title="No roles yet" />
      ) : (
        <div className="card table-wrap responsive">
          <table className="users-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Admin dashboard</th>
                <th>On signup form</th>
                <th>Users</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.id}>
                  <td className="cell-main">
                    <strong>{r.name}</strong>
                    <small className="user-handle">/{r.slug}</small>
                  </td>
                  <td data-label="Admin dashboard">
                    <span className={r.isAdmin ? "badge green" : "badge neutral"}>
                      {r.isAdmin ? "Yes" : "No"}
                    </span>
                  </td>
                  <td data-label="On signup form">
                    <span
                      className={r.showOnSignup ? "badge amber" : "badge neutral"}
                    >
                      {r.showOnSignup ? "Shown" : "Hidden"}
                    </span>
                  </td>
                  <td data-label="Users">{r.userCount}</td>
                  <td className="cell-actions">
                    <span className="row-actions">
                      <button className="small-btn" onClick={() => startEdit(r)}>
                        Edit
                      </button>
                      <button
                        className="danger small-btn"
                        disabled={r.slug === "admin"}
                        title={
                          r.slug === "admin"
                            ? "The Admin role cannot be deleted"
                            : undefined
                        }
                        onClick={() => askDelete(r)}
                      >
                        Delete
                      </button>
                    </span>
                    {r.slug === "admin" && (
                      <small className="muted">
                        The Admin role cannot be deleted.
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        state={confirm}
        busy={busy}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
