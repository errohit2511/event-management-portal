import { Fragment, useCallback, useEffect, useState } from "react";
import { api, type AuditLog } from "../api";
import { EmptyState, ErrorAlert, Loading } from "../components/ui";
import RowActions from "../components/RowActions";

export const AUDIT_SECTIONS = [
  { key: "", label: "All activity" },
  { key: "event", label: "Events" },
  { key: "user", label: "Users" },
  { key: "category", label: "Categories" },
  { key: "role", label: "Roles" },
  { key: "auth", label: "Login" },
] as const;

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Logged in",
  "auth.signup": "Signed up",
  "event.create": "Created event",
  "event.update": "Edited event",
  "event.publish": "Published event",
  "event.unpublish": "Unpublished event",
  "event.delete": "Deleted event (temporary)",
  "event.delete_permanent": "Deleted event permanently",
  "event.restore": "Restored event",
  "category.create": "Added category",
  "category.update": "Edited category",
  "category.delete": "Deleted category",
  "user.create": "Added user",
  "user.update": "Edited user",
  "user.role_change": "Changed user role",
  "user.delete": "Deleted user",
  "role.create": "Added role",
  "role.update": "Edited role",
  "role.delete": "Deleted role",
};

function prettyValue(value: string | null): string {
  if (!value) return "Nothing recorded";
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return Object.entries(parsed)
      .map(([key, val]) => `${key}: ${String(val)}`)
      .join(", ");
  } catch {
    return value;
  }
}

// Admin audit trail. The section (Events, Users, and so on) comes
// from the sidebar sub menu; filters here narrow it further.
export default function AdminAuditPage({
  entityType,
  onEntityTypeChange,
}: {
  entityType: string;
  onEntityTypeChange: (entityType: string) => void;
}) {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [action, setAction] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), limit: "25" });
      if (entityType) params.set("entityType", entityType);
      if (action) params.set("action", action);
      if (search.trim()) params.set("search", search.trim());
      if (from) params.set("from", new Date(`${from}T00:00:00`).toISOString());
      if (to) params.set("to", new Date(`${to}T23:59:59`).toISOString());
      const data = await api<{
        logs: AuditLog[];
        total: number;
        pages: number;
      }>(`/api/admin/audit?${params.toString()}`);
      setLogs(data.logs);
      setTotal(data.total);
      setPages(data.pages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load audit log");
    } finally {
      setLoading(false);
    }
  }, [entityType, action, search, from, to, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const hasFilters = Boolean(action || search.trim() || from || to);
  const clearFilters = () => {
    setAction("");
    setSearch("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  // Signups sit in two sections: Login (with logins) and Users
  // (a new account is a user being created). The backend does the
  // same, so the action list here has to match.
  const actionOptions = Object.entries(ACTION_LABELS).filter(
    ([key]) =>
      !entityType ||
      key.startsWith(`${entityType}.`) ||
      (entityType === "user" && key === "auth.signup")
  );

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Audit</h2>
          <p>
            Who did what, and when. Event create, edit, publish and
            delete, user and role changes, category changes, logins
            and signups are all recorded here.
          </p>
        </div>
      </div>

      <div className="segmented audit-sections" role="group" aria-label="Audit section">
        {AUDIT_SECTIONS.map((section) => (
          <button
            key={section.key || "all"}
            type="button"
            aria-pressed={entityType === section.key}
            className={entityType === section.key ? "active" : ""}
            onClick={() => {
              onEntityTypeChange(section.key);
              setAction("");
              setPage(1);
            }}
          >
            {section.label}
          </button>
        ))}
      </div>

      <div className="card toolbar audit-toolbar">
        <div className="search-field">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            placeholder="Search by person or event name"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search audit log"
          />
        </div>
        <label className="audit-filter">
          Action
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by action"
          >
            <option value="">All actions</option>
            {actionOptions.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="audit-filter">
          From
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
          />
        </label>
        <label className="audit-filter">
          To
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
          />
        </label>
        {hasFilters && (
          <button type="button" className="clear-filters" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>

      <p className="muted audit-count" aria-live="polite">
        {total} record{total === 1 ? "" : "s"} found
        {pages > 1 ? `, page ${page} of ${pages}` : ""}
      </p>

      <ErrorAlert message={error} />
      {loading ? (
        <Loading label="Loading audit log" />
      ) : logs.length === 0 ? (
        <EmptyState
          title="No activity found"
          hint={
            hasFilters
              ? "Nothing matches these filters. Try clearing them."
              : "Actions will appear here as people use the portal."
          }
        />
      ) : (
        <div className="card table-wrap responsive">
          <table className="audit-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>What</th>
                <th>On</th>
                <th aria-label="Detail" />
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <Fragment key={log.id}>
                  <tr
                    key={log.id}
                    className="audit-row"
                    onClick={() => setOpenId(openId === log.id ? null : log.id)}
                  >
                    <td data-label="When">
                      {new Date(log.createdAt).toLocaleString(undefined, {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td data-label="Who" className="cell-main">
                      <strong>{log.actorName ?? log.actorUsername ?? "System"}</strong>
                      {log.actorUsername && (
                        <div className="muted small">@{log.actorUsername}</div>
                      )}
                    </td>
                    <td data-label="What">
                      {ACTION_LABELS[log.action] ?? log.action}
                    </td>
                    <td data-label="On">
                      {log.entityName ?? "-"}
                      <div className="muted small">
                        {log.action === "auth.signup" ? "user" : log.entityType}
                      </div>
                    </td>
                    <td className="cell-actions">
                      <RowActions
                        label={log.entityName ?? log.action}
                        actions={[
                          {
                            label: openId === log.id ? "Hide detail" : "Detail",
                            icon: "detail",
                            inline: true,
                            onClick: () => setOpenId(openId === log.id ? null : log.id),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                  {openId === log.id && (
                    <tr key={`${log.id}-detail`} className="audit-detail-row">
                      <td colSpan={5}>
                        <dl className="audit-detail">
                          <div>
                            <dt>Before</dt>
                            <dd>{prettyValue(log.oldValue)}</dd>
                          </div>
                          <div>
                            <dt>After</dt>
                            <dd>{prettyValue(log.newValue)}</dd>
                          </div>
                          <div>
                            <dt>IP address</dt>
                            <dd>{log.ipAddress ?? "Not recorded"}</dd>
                          </div>
                          <div>
                            <dt>Browser</dt>
                            <dd>{log.userAgent ?? "Not recorded"}</dd>
                          </div>
                          <div>
                            <dt>Record id</dt>
                            <dd>{log.entityId ?? "Not recorded"}</dd>
                          </div>
                        </dl>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="audit-pager">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span className="muted">
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage((p) => Math.min(pages, p + 1))}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
