import { useCallback, useEffect, useState } from "react";
import {
  api,
  browserTimezone,
  photoUrl,
  TIMEZONES,
  type EventDetail,
  type EventItem,
  type User,
} from "../api";
import EventCard from "../components/EventCard";
import { EventCoverPlaceholder } from "../components/EventCover";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Loading,
  SuccessAlert,
  type ConfirmState,
} from "../components/ui";

function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusBadge(event: EventItem) {
  if (event.isDeleted) return <span className="badge red">Deleted</span>;
  if (event.isPublished) return <span className="badge green">Published</span>;
  return <span className="badge amber">Not published yet</span>;
}

// Event detail page, opened by clicking any event card or table row,
// and directly from a shared link (#/event/<id>). Layout follows a
// real event portal: photo gallery, date and organiser, full
// description, an info card on the side, related events below.
// There are no tickets or payments in this portal, so the side card
// carries the publish time, category, organiser and share link
// instead, plus edit/delete actions for the owner and admins.
export default function EventDetailPage({
  eventId,
  currentUser,
  backLabel,
  onBack,
  onOpen,
  onEdit,
}: {
  eventId: string;
  currentUser: User;
  backLabel: string;
  onBack: () => void;
  onOpen: (eventId: string) => void;
  onEdit: (event: EventItem) => void;
}) {
  const [timezone, setTimezone] = useState(browserTimezone());
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [brokenPhotos, setBrokenPhotos] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api<EventDetail>(
      `/api/events/${eventId}?timezone=${encodeURIComponent(timezone)}`
    )
      .then((d) => {
        setDetail(d);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load this event")
      )
      .finally(() => setLoading(false));
  }, [eventId, timezone]);

  useEffect(load, [load]);
  useEffect(() => {
    setPhotoIndex(0);
    setCopied(false);
    window.scrollTo({ top: 0 });
  }, [eventId]);

  const event = detail?.event;
  const photos = event?.photos ?? [];
  const isAdmin = currentUser.isAdmin;
  const isOwner = event?.createdBy.id === currentUser.id;
  const canManage = Boolean(event) && (isAdmin || isOwner);

  const stepPhoto = useCallback(
    (delta: number) => {
      if (photos.length < 2) return;
      setPhotoIndex((i) => (i + delta + photos.length) % photos.length);
    },
    [photos.length]
  );

  // Left/right arrows move through the gallery.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") stepPhoto(-1);
      if (e.key === "ArrowRight") stepPhoto(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepPhoto]);

  async function copyLink() {
    const url = `${window.location.origin}${window.location.pathname}#/event/${eventId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Copy this link: ${url}`);
    }
  }

  function askDelete(mode: "soft" | "permanent") {
    if (!event) return;
    setConfirm({
      title: mode === "permanent" ? "Delete permanently?" : "Delete event?",
      message:
        mode === "permanent"
          ? `"${event.title}" and its photos will be removed for good. This cannot be undone.`
          : `"${event.title}" will be hidden from all lists. An admin can restore it later.`,
      confirmLabel: mode === "permanent" ? "Delete permanently" : "Delete",
      danger: mode === "permanent",
      onConfirm: () => void remove(mode),
    });
  }

  async function remove(mode: "soft" | "permanent") {
    if (!event) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(
        `/api/events/${event.id}?mode=${mode}${mode === "permanent" ? "&confirm=true" : ""}`,
        { method: "DELETE" }
      );
      setConfirm(null);
      if (mode === "permanent") {
        onBack();
        return;
      }
      setSuccess(`"${event.title}" was deleted. It is hidden from public lists now.`);
      load();
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!event) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(`/api/events/${event.id}/restore`, { method: "POST" });
      setSuccess(`"${event.title}" was restored.`);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !detail) return <Loading label="Loading event..." />;
  if (!event) {
    return (
      <section>
        <button className="ghost back-btn" onClick={onBack}>
          ← {backLabel}
        </button>
        <ErrorAlert message={error} />
        <EmptyState
          title="Event not found"
          hint="It may have been deleted, or it is not published yet."
        />
      </section>
    );
  }

  const paragraphs = event.description.split(/\n\s*\n/).filter(Boolean);

  return (
    <section className="detail-page">
      <div className="detail-top">
        <button className="ghost back-btn" onClick={onBack}>
          ← {backLabel}
        </button>
        <nav className="breadcrumb detail-crumb" aria-label="Category">
          {(event.categoryPath ?? [event.category]).map((c, i, arr) => (
            <span key={c.id}>
              {i > 0 && <span className="sep" aria-hidden="true"> / </span>}
              {i === arr.length - 1 ? <strong>{c.name}</strong> : c.name}
            </span>
          ))}
        </nav>
      </div>

      <ErrorAlert message={error} />
      <SuccessAlert message={success} />

      <div className="detail-head">
        <span className="event-date">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="17" rx="2" />
            <path d="M8 2v4M16 2v4M3 9h18" />
          </svg>
          {event.publishAtViewerTimezone} ({timezone})
        </span>
        <h2 className="detail-title">{event.title}</h2>
        <div className="detail-meta">
          <span className="avatar" aria-hidden="true">
            {event.createdBy.username.charAt(0)}
          </span>
          <span>
            Organised by <strong>{event.createdBy.username}</strong>
          </span>
          {statusBadge(event)}
        </div>
      </div>

      <div className="detail-layout">
        <div className="detail-main">
          <div className="gallery">
            {photos.length > 0 ? (
              <>
                {brokenPhotos.has(photos[Math.min(photoIndex, photos.length - 1)].id) ? (
                  <EventCoverPlaceholder
                    title={event.title}
                    categoryName={event.category.name}
                    className="gallery-photo placeholder"
                  />
                ) : (
                  <img
                    className="gallery-photo"
                    src={photoUrl(photos[Math.min(photoIndex, photos.length - 1)].url)}
                    alt={event.title}
                    onError={() =>
                      setBrokenPhotos((prev) =>
                        new Set(prev).add(photos[Math.min(photoIndex, photos.length - 1)].id)
                      )
                    }
                  />
                )}
                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="gallery-nav prev"
                      aria-label="Previous photo"
                      onClick={() => stepPhoto(-1)}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m14.5 5.5-6 6.5 6 6.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="gallery-nav next"
                      aria-label="Next photo"
                      onClick={() => stepPhoto(1)}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m9.5 5.5 6 6.5-6 6.5" />
                      </svg>
                    </button>
                    <span className="gallery-count num">
                      {Math.min(photoIndex, photos.length - 1) + 1} / {photos.length}
                    </span>
                  </>
                )}
              </>
            ) : (
              <EventCoverPlaceholder
                title={event.title}
                categoryName={event.category.name}
                className="gallery-photo placeholder"
              />
            )}
          </div>
          {photos.length > 1 && (
            <div className="gallery-thumbs">
              {photos.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  className={i === photoIndex ? "active" : ""}
                  aria-label={`Photo ${i + 1}`}
                  aria-pressed={i === photoIndex}
                  onClick={() => setPhotoIndex(i)}
                >
                  <img src={photoUrl(p.url)} alt={p.filename} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                </button>
              ))}
            </div>
          )}

          <div className="card detail-about">
            <h3>About this event</h3>
            {paragraphs.map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>

          {canManage && photos.length > 0 && (
            <div className="card detail-media">
              <h3>Media</h3>
              <ul className="media-list">
                {photos.map((p) => (
                  <li key={p.id}>
                    <img src={photoUrl(p.url)} alt={p.filename} loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                    <span className="media-name">{p.filename}</span>
                    <span className="muted small">
                      {[p.mimeType, formatBytes(p.sizeBytes)].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <aside className="detail-side">
          <div className="card detail-info">
            <h3>Event details</h3>
            <dl className="info-list">
              <div>
                <dt>Publish time</dt>
                <dd>
                  {event.publishAtViewerTimezone}
                  <span className="muted small block">{timezone}</span>
                </dd>
              </div>
              {event.creatorTimezone && event.creatorTimezone !== timezone && (
                <div>
                  <dt>Organiser timezone</dt>
                  <dd>
                    {event.publishAtCreatorTimezone}
                    <span className="muted small block">{event.creatorTimezone}</span>
                  </dd>
                </div>
              )}
              <div>
                <dt>Category</dt>
                <dd>
                  {(event.categoryPath ?? [event.category])
                    .map((c) => c.name)
                    .join(" > ")}
                </dd>
              </div>
              <div>
                <dt>Organiser</dt>
                <dd>
                  {event.createdBy.username}
                  {isAdmin && (
                    <span className="muted small block">{event.createdBy.email}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{statusBadge(event)}</dd>
              </div>
              <div>
                <dt>Photos</dt>
                <dd className="num">{photos.length}</dd>
              </div>
            </dl>

            <label className="detail-tz">
              Show times in
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                aria-label="Timezone"
              >
                {[...new Set([browserTimezone(), ...TIMEZONES])].map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </label>

            <button type="button" className="detail-share" onClick={() => void copyLink()}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
                <path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
              </svg>
              {copied ? "Link copied" : "Copy event link"}
            </button>

            {canManage && (
              <div className="detail-actions">
                {!event.isDeleted && (
                  <button type="button" className="primary" onClick={() => onEdit(event)}>
                    Edit event
                  </button>
                )}
                {!event.isDeleted && (
                  <button type="button" disabled={busy} onClick={() => askDelete("soft")}>
                    Delete
                  </button>
                )}
                {event.isDeleted && isAdmin && (
                  <button type="button" disabled={busy} onClick={() => void restore()}>
                    Restore
                  </button>
                )}
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => askDelete("permanent")}
                >
                  Delete permanently
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>

      {detail && detail.relatedEvents.length > 0 && (
        <>
          <h3 className="section-title">Related events</h3>
          <div className="grid">
            {detail.relatedEvents.map((related) => (
              <EventCard key={related.id} event={related} onOpen={onOpen} />
            ))}
          </div>
        </>
      )}

      <ConfirmDialog state={confirm} busy={busy} onCancel={() => setConfirm(null)} />
    </section>
  );
}
