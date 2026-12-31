import { useEffect, useState } from "react";
import { api, type AdminUser } from "../api";
import { EmptyState, ErrorAlert, Loading } from "../components/ui";

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ users: AdminUser[] }>("/api/admin/users")
      .then((d) => setUsers(d.users))
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load users")
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Users</h2>
          <p className="muted">All registered accounts on the portal</p>
        </div>
      </div>
      <ErrorAlert message={error} />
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
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="cell-main">
                    <span className="user-cell">
                      <span className="avatar" aria-hidden="true">
                        {(u.name ?? u.username).charAt(0)}
                      </span>
                      <span>
                        <strong>{u.name ?? u.username}</strong>
                        {u.name && <small className="user-handle">@{u.username}</small>}
                      </span>
                    </span>
                  </td>
                  <td data-label="Email">{u.email}</td>
                  <td data-label="Role">
                    <span className={u.role === "ADMIN" ? "badge green" : "badge amber"}>
                      {u.role}
                    </span>
                  </td>
                  <td data-label="Timezone">{u.timezone}</td>
                  <td data-label="Events created">{u.eventCount}</td>
                  <td data-label="Joined">{new Date(u.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
