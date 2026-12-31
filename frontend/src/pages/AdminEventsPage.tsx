import { useCallback, useEffect, useMemo, useState } from "react";
import { api, browserTimezone, photoUrl, type EventItem } from "../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Loading,
  SuccessAlert,
  type ConfirmState,
} from "../components/ui";
import RowActions from "../components/RowActions";

export type AdminEventFilter = "all" | "published" | "unpublished" | "deleted";
type Filter = AdminEventFilter;

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "published", label: "Published" },
  { value: "unpublished", label: "Not published" },
  { value: "deleted", label: "Deleted" },
];

export default function AdminEventsPage({
  externalSearch = "",
  initialFilter = "all",
  onEdit,
  onOpen,
}: {
  externalSearch?: string;
  initialFilter?: Filter;
  onEdit: (event: EventItem) => void;
  onOpen: (eventId: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [search, setSearch] = useState(externalSearch);

  useEffect(() => setSearch(externalSearch), [externalSearch]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const timezone = browserTimezone();

  const load = useCallback(() => {
    setLoading(true);
    api<{ events: EventItem[] }>(
      `/api/events/admin?filter=${filter}&timezone=${encodeURIComponent(timezone)}`
    )
      .then((d) => {
        setEvents(d.events);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load events")
      )
      .finally(() => setLoading(false));
  }, [filter, timezone]);

  useEffect(load, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.createdBy.username.toLowerCase().includes(q) ||
        e.category.name.toLowerCase().includes(q)
    );
  }, [events, search]);

  function askDelete(event: EventItem, mode: "soft" | "permanent") {
    setConfirm({
      title: mode === "permanent" ? "Delete permanently?" : "Delete event?",
      message:
        mode === "permanent"
          ? `"${event.title}" and its photos will be removed for good. This cannot be undone.`
          : `"${event.title}" will be hidden from all lists. You can restore it later from this page.`,
      confirmLabel: mode === "permanent" ? "Delete permanently" : "Delete",
      danger: mode === "permanent",
      onConfirm: () => void remove(event, mode),
    });
  }

  async function remove(event: EventItem, mode: "soft" | "permanent") {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(
        `/api/events/${event.id}?mode=${mode}${mode === "permanent" ? "&confirm=true" : ""}`,
        { method: "DELETE" }
      );
      setConfirm(null);
      setSuccess(
        mode === "permanent"
          ? `"${event.title}" was permanently deleted.`
          : `"${event.title}" was deleted. Use Restore to bring it back.`
      );
      load();
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }


  function askPublish(event: EventItem, publish: boolean) {
    setConfirm({
      title: publish ? "Publish now?" : "Unpublish event?",
      message: publish
        ? `"${event.title}" will show in the public list straight away.`
        : `"${event.title}" will be hidden from the public list. You can publish it again any time.`,
      confirmLabel: publish ? "Publish now" : "Unpublish",
      danger: !publish,
      onConfirm: () => void togglePublish(event, publish),
    });
  }

  async function togglePublish(event: EventItem, publish: boolean) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(`/api/events/${event.id}/${publish ? "publish" : "unpublish"}`, {
        method: "POST",
      });
      setConfirm(null);
      setSuccess(
        publish
          ? `"${event.title}" is published and visible in the events list.`
          : `"${event.title}" is unpublished and hidden from the public list.`
      );
      load();
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : "Could not change publish state");
    } finally {
      setBusy(false);
    }
  }

  async function restore(event: EventItem) {
    setError("");
    setSuccess("");
    try {
      await api(`/api/events/${event.id}/restore`, { method: "POST" });
      setSuccess(`"${event.title}" was restored.`);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed");
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>All events</h2>
          <p className="muted">
            Every event in the portal, with the user who created it and its
            media.
          </p>
        </div>
        <div className="segmented" role="tablist" aria-label="Publish filter">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              role="tab"
              aria-selected={filter === f.value}
              className={filter === f.value ? "active" : ""}
              onClick={() => setFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="toolbar">
        <div className="search-field" style={{ maxWidth: 380 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            placeholder="Search by title, user or category"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search events"
          />
        </div>
        <span className="muted small num">{visible.length} event{visible.length === 1 ? "" : "s"}</span>
      </div>

      <ErrorAlert message={error} />
      <SuccessAlert message={success} />
      {loading ? (
        <Loading label="Loading events..." />
      ) : visible.length === 0 ? (
        <EmptyState
          title="No events in this view"
          hint="Try another filter, or clear the search."
        />
      ) : (
        <div className="card table-wrap responsive">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Category</th>
                <th>Created by</th>
                <th>Media</th>
                <th>Publish time ({timezone})</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((event) => (
                <tr key={event.id}>
                  <td className="cell-main">
                    <button type="button" className="event-title-btn" onClick={() => onOpen(event.id)}>
                      {event.title}
                    </button>
                    <div className="muted small clamp">{event.description}</div>
                  </td>
                  <td data-label="Category">{event.category.name}</td>
                  <td data-label="Created by">
                    {event.createdBy.username}
                    <div className="muted small">{event.createdBy.email}</div>
                  </td>
                  <td data-label="Media">
                    <span className="small">
                      {event.photos.length} photo{event.photos.length === 1 ? "" : "s"}
                    </span>
                    {event.photos.length > 0 && (
                      <div className="thumbs">
                        {event.photos.map((p) => (
                          <img
                            key={p.id}
                            src={photoUrl(p.url)}
                            alt={p.filename}
                            loading="lazy"
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                          />
                        ))}
                      </div>
                    )}
                  </td>
                  <td data-label="Publish time">{event.publishAtViewerTimezone}</td>
                  <td data-label="Status">
                    <span className={event.isPublished ? "badge green" : "badge amber"}>
                      {event.isPublished ? "Published" : "Not published"}
                    </span>
                    {event.isDeleted && <span className="badge red">Deleted</span>}
                  </td>
                  <td className="cell-actions">
                    <RowActions
                      label={event.title}
                      actions={[
                        { label: "View", icon: "view", inline: true, onClick: () => onOpen(event.id) },
                        ...(!event.isDeleted
                          ? [{ label: "Edit", icon: "edit" as const, inline: true, onClick: () => onEdit(event) }]
                          : []),
                        ...(!event.isDeleted && !event.isPublished
                          ? [{ label: "Publish", icon: "publish" as const, inline: true, showLabel: true, tone: "primary" as const, onClick: () => askPublish(event, true) }]
                          : []),
                        ...(!event.isDeleted && event.isPublished
                          ? [{ label: "Unpublish", icon: "unpublish" as const, inline: true, showLabel: true, tone: "neutral" as const, onClick: () => askPublish(event, false) }]
                          : []),
                        ...(event.isDeleted
                          ? [{ label: "Restore", icon: "restore" as const, inline: true, showLabel: true, tone: "neutral" as const, onClick: () => void restore(event) }]
                          : []),
                        ...(!event.isDeleted
                          ? [{ label: "Delete", icon: "delete" as const, danger: true, onClick: () => askDelete(event, "soft") }]
                          : []),
                        { label: "Delete permanently", icon: "delete", danger: true, onClick: () => askDelete(event, "permanent") },
                      ]}
                    />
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
