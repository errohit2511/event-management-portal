import { useCallback, useEffect, useRef, useState } from "react";
import { api, savedUser, type AdminUser, type Role } from "../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Loading,
  SuccessAlert,
  type ConfirmState,
} from "../components/ui";

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  // The form does both jobs: adding a new user, and editing an
  // existing one when Edit is clicked on a row.
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [roles, setRoles] = useState<Role[]>([]);
  const [roleId, setRoleId] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const me = savedUser();

  const load = useCallback(() => {
    setLoading(true);
    api<{ users: AdminUser[] }>("/api/admin/users")
      .then((d) => {
        setUsers(d.users);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load users")
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  // Every role is listed here, Admin included, because an admin is
  // giving the role. Signup only ever shows the open roles.
  useEffect(() => {
    api<{ roles: Role[] }>("/api/admin/roles")
      .then((d) => setRoles(d.roles))
      .catch(() => setRoles([]));
  }, []);

  function openAdd() {
    setEditing(null);
    setName("");
    setUsername("");
    setPassword("");
    setRoleId(roles.find((r) => r.slug === "user")?.id ?? roles[0]?.id ?? "");
    setError("");
    setSuccess("");
    setFormOpen(true);
  }

  function startEdit(user: AdminUser) {
    setEditing(user);
    setName(user.name ?? "");
    setUsername(user.username);
    setPassword("");
    setRoleId(user.roleId ?? "");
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
    setUsername("");
    setPassword("");
    setRoleId("");
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (editing) {
        await api(`/api/admin/users/${editing.id}`, {
          method: "PUT",
          body: { name: name.trim(), roleId: roleId || null },
        });
        setSuccess(`User "${name.trim()}" was updated.`);
      } else {
        await api("/api/admin/users", {
          method: "POST",
          body: {
            name: name.trim(),
            username: username.trim(),
            password,
            roleId: roleId || undefined,
          },
        });
        const picked = roles.find((r) => r.id === roleId);
        setSuccess(
          `User "${name.trim()}" was added${picked ? ` as ${picked.name}` : ""}.`
        );
      }
      closeForm();
      load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editing
            ? "Could not update user"
            : "Could not add user"
      );
    } finally {
      setBusy(false);
    }
  }

  function askDelete(user: AdminUser) {
    setConfirm({
      title: "Delete user?",
      message:
        user.eventCount > 0
          ? `"${user.name ?? user.username}" has created ${user.eventCount} event(s), so this account cannot be deleted until those events are deleted or moved.`
          : `"${user.name ?? user.username}" (@${user.username}) will be deleted and will not be able to sign in again.`,
      confirmLabel: "Delete user",
      danger: true,
      onConfirm: () => void remove(user),
    });
  }

  async function remove(user: AdminUser) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(`/api/admin/users/${user.id}`, { method: "DELETE" });
      setConfirm(null);
      if (editing?.id === user.id) closeForm();
      setSuccess(`User "${user.name ?? user.username}" was deleted.`);
      load();
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Users</h2>
          <p className="muted">
            All registered accounts. Add a user, edit a name or role, or
            remove an account.
          </p>
        </div>
        {!formOpen && (
          <button className="primary" onClick={openAdd}>
            Add user
          </button>
        )}
      </div>
      <ErrorAlert message={error} />
      <SuccessAlert message={success} />

      {formOpen && (
        <form
          className="card form users-form"
          onSubmit={submit}
          ref={formRef}
        >
          <div className="form-section-head" style={{ marginBottom: 0 }}>
            <h3>{editing ? "Edit user" : "Add user"}</h3>
            <p>
              {editing
                ? "Change the name or the role. A role change signs that user out, so they sign in again with the new role."
                : "The new user signs in with this username and password."}
            </p>
          </div>
          <div className="users-form-grid">
            <label>
              Full name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={80}
                placeholder="e.g. Priya Sharma"
              />
            </label>
            <label>
              Username
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
                maxLength={30}
                disabled={Boolean(editing)}
                placeholder="e.g. priya.sharma"
              />
              {editing && (
                <span className="field-hint">
                  Username stays the same while editing.
                </span>
              )}
            </label>
            {!editing && (
              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  maxLength={72}
                  placeholder="At least 8 characters"
                />
              </label>
            )}
            <label>
              Role
              <select
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                disabled={editing?.id === me?.id}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.isAdmin ? " (admin dashboard)" : ""}
                  </option>
                ))}
              </select>
              {editing?.id === me?.id && (
                <span className="field-hint">
                  You cannot change your own role.
                </span>
              )}
            </label>
          </div>
          <div className="users-form-actions">
            <button className="primary" disabled={busy}>
              {busy ? "Saving..." : editing ? "Save changes" : "Add user"}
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
        <Loading label="Loading users..." />
      ) : users.length === 0 ? (
        <EmptyState title="No users yet" />
      ) : (
        <div className="card table-wrap responsive">
          <table className="users-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Email</th>
                <th>Role</th>
                <th>Timezone</th>
                <th>Events created</th>
                <th>Joined</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isMe = u.id === me?.id;
                return (
                  <tr key={u.id}>
                    <td className="cell-main">
                      <span className="user-cell">
                        <span className="avatar" aria-hidden="true">
                          {(u.name ?? u.username).charAt(0)}
                        </span>
                        <span>
                          <strong>{u.name ?? u.username}</strong>
                          {u.name && (
                            <small className="user-handle">@{u.username}</small>
                          )}
                          {isMe && (
                            <small className="user-handle">Your account</small>
                          )}
                        </span>
                      </span>
                    </td>
                    <td data-label="Email">{u.email}</td>
                    <td data-label="Role">
                      <span
                        className={
                          u.isAdmin ? "badge green" : "badge amber"
                        }
                      >
                        {u.role}
                      </span>
                    </td>
                    <td data-label="Timezone">{u.timezone}</td>
                    <td data-label="Events created">{u.eventCount}</td>
                    <td data-label="Joined">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="cell-actions">
                      <span className="row-actions">
                        <button
                          className="small-btn"
                          onClick={() => startEdit(u)}
                        >
                          Edit
                        </button>
                        <button
                          className="danger small-btn"
                          disabled={isMe}
                          title={
                            isMe
                              ? "You cannot delete your own account"
                              : undefined
                          }
                          onClick={() => askDelete(u)}
                        >
                          Delete
                        </button>
                      </span>
                      {isMe && (
                        <small className="muted">
                          You cannot delete your own account.
                        </small>
                      )}
                    </td>
                  </tr>
                );
              })}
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
