import { useCallback, useEffect, useState } from "react";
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

// The signed-in user's own events in every state, with delete actions.
export default function MyEventsPage({
  onCreate,
  onEdit,
  onOpen,
}: {
  onCreate: () => void;
  onEdit: (event: EventItem) => void;
  onOpen: (eventId: string) => void;
}) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const timezone = browserTimezone();

  const load = useCallback(() => {
    setLoading(true);
    api<{ events: EventItem[] }>(
      `/api/events/mine?timezone=${encodeURIComponent(timezone)}`
    )
      .then((d) => {
        setEvents(d.events);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load your events")
      )
      .finally(() => setLoading(false));
  }, [timezone]);

  useEffect(load, [load]);

  function askDelete(event: EventItem, mode: "soft" | "permanent") {
    setConfirm({
      title: mode === "permanent" ? "Delete permanently?" : "Delete event?",
      message:
        mode === "permanent"
          ? `"${event.title}" and its photos will be removed for good. This cannot be undone.`
          : `"${event.title}" will be hidden from all lists. An admin can restore it later.`,
      confirmLabel: mode === "permanent" ? "Delete permanently" : "Delete",
      danger: mode === "permanent",
      onConfirm: () => void remove(event, mode),
    });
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
          : `"${event.title}" was deleted.`
      );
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
          <h2>My events</h2>
          <p className="muted">
            Events you created, including scheduled and deleted ones.
          </p>
        </div>
        <button className="primary" onClick={onCreate}>
          Create event
        </button>
      </div>

      <ErrorAlert message={error} />
      <SuccessAlert message={success} />
      {loading ? (
        <Loading label="Loading your events..." />
      ) : events.length === 0 ? (
        <EmptyState
          title="No events yet"
          hint="Create your first event and it will show up here."
        />
      ) : (
        <div className="card table-wrap responsive">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Category</th>
                <th>Photos</th>
                <th>Publish time ({timezone})</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td className="cell-main">
                    <button type="button" className="event-title-btn" onClick={() => onOpen(event.id)}>
                      {event.title}
                    </button>
                    <div className="muted small clamp">{event.description}</div>
                  </td>
                  <td data-label="Category">{event.category.name}</td>
                  <td data-label="Photos">
                    {event.photos.length > 0 ? (
                      <div className="thumbs">
                        {event.photos.map((p) => (
                          <img key={p.id} src={photoUrl(p.url)} alt={p.filename} onError={(e) => { e.currentTarget.style.display = "none"; }} />
                        ))}
                      </div>
                    ) : (
                      <span className="muted small">No photos</span>
                    )}
                  </td>
                  <td data-label="Publish time">{event.publishAtViewerTimezone}</td>
                  <td data-label="Status">
                    {event.isDeleted ? (
                      <span className="badge red">Deleted</span>
                    ) : event.isPublished ? (
                      <span className="badge green">Published</span>
                    ) : (
                      <span className="badge amber">Scheduled</span>
                    )}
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
