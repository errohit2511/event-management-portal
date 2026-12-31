import { useEffect, useMemo, useState } from "react";
import {
  api,
  browserTimezone,
  photoUrl,
  type Category,
  type EventItem,
} from "../api";
import { ErrorAlert, SuccessAlert } from "../components/ui";

function flatten(categories: Category[], depth = 0): { id: string; label: string }[] {
  return categories.flatMap((c) => [
    { id: c.id, label: `${"— ".repeat(depth)}${c.name}` },
    ...flatten(c.children, depth + 1),
  ]);
}

const MAX_PHOTOS = 5;
const MAX_PHOTO_MB = 5;

// UTC instant -> value for <input type="datetime-local"> in the
// browser's timezone, so an edited event shows its current publish
// time exactly as the user would have picked it.
function toLocalInputValue(isoUtc: string): string {
  const d = new Date(isoUtc);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// One form for both jobs: without `event` it creates, with `event`
// it edits that event (prefilled, existing photos can be removed,
// new ones added, total stays within the 5-photo limit).
export default function CreateEventPage({
  event,
  onDone,
  onCancel,
}: {
  event?: EventItem;
  onDone: (message: string) => void;
  onCancel?: () => void;
}) {
  const isEdit = Boolean(event);
  const [categories, setCategories] = useState<Category[]>([]);
  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [categoryId, setCategoryId] = useState(event?.category.id ?? "");
  const [publishLocal, setPublishLocal] = useState(
    event ? toLocalInputValue(event.publishAtUtc) : ""
  );
  // Publish now, or schedule for a date and time. Editing a
  // scheduled event starts on Schedule, a published one on Now.
  const [publishMode, setPublishMode] = useState<"now" | "schedule">(
    event && !event.isPublished ? "schedule" : "now"
  );
  const [photos, setPhotos] = useState<File[]>([]);
  const [removedPhotoIds, setRemovedPhotoIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const timezone = browserTimezone();

  useEffect(() => {
    api<{ categories: Category[] }>("/api/categories")
      .then((d) => {
        setCategories(d.categories);
        if (!isEdit) {
          const flat = flatten(d.categories);
          if (flat[0]) setCategoryId(flat[0].id);
        }
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load categories")
      );
  }, [isEdit]);

  const previews = useMemo(
    () => photos.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [photos]
  );
  useEffect(
    () => () => previews.forEach((p) => URL.revokeObjectURL(p.url)),
    [previews]
  );

  const keptPhotos = (event?.photos ?? []).filter(
    (p) => !removedPhotoIds.includes(p.id)
  );
  const totalPhotos = keptPhotos.length + photos.length;
  const isScheduled =
    publishMode === "schedule" &&
    publishLocal !== "" &&
    new Date(publishLocal).getTime() > Date.now();

  function pickPhotos(list: FileList | null) {
    setError("");
    if (!list || list.length === 0) return;
    const files = [...photos, ...Array.from(list)];
    if (keptPhotos.length + files.length > MAX_PHOTOS) {
      setError(
        `An event can have up to ${MAX_PHOTOS} photos. Remove one first, then add.`
      );
      return;
    }
    const bad = files.find(
      (f) => !f.type.startsWith("image/") || f.size > MAX_PHOTO_MB * 1024 * 1024
    );
    if (bad) {
      setError(`"${bad.name}" is not an image or is larger than ${MAX_PHOTO_MB} MB.`);
      return;
    }
    setPhotos(files);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const form = new FormData();
      form.append("title", title.trim());
      form.append("description", description.trim());
      form.append("categoryId", categoryId);
      // datetime-local is in the browser's timezone; converting with
      // Date gives the correct UTC instant for the server.
      form.append(
        "publishAt",
        publishMode === "now"
          ? new Date().toISOString()
          : new Date(publishLocal).toISOString()
      );
      form.append("timezone", timezone);
      photos.forEach((file) => form.append("photos", file));
      let message: string;
      if (isEdit && event) {
        form.append("removePhotoIds", JSON.stringify(removedPhotoIds));
        await api(`/api/events/${event.id}`, { method: "PUT", form });
        message = isScheduled
          ? `"${title.trim()}" was updated. It is scheduled and will appear in the public list at the publish time.`
          : `"${title.trim()}" was updated and is visible in the events list.`;
      } else {
        await api("/api/events", { method: "POST", form });
        message = isScheduled
          ? `"${title.trim()}" is scheduled. It will appear in the public list at the publish time.`
          : `"${title.trim()}" is published and visible in the events list.`;
      }
      setSuccess(message);
      onDone(message);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEdit
            ? "Could not save the changes"
            : "Could not create event"
      );
    } finally {
      setBusy(false);
    }
  }

  const selectedCategory =
    flatten(categories).find((c) => c.id === categoryId)?.label.replace(/— /g, "") ??
    event?.category.name ??
    "Category";
  const coverUrl = keptPhotos[0]
    ? photoUrl(keptPhotos[0].url)
    : previews[0]?.url;

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>{isEdit ? "Edit event" : "Create event"}</h2>
          <p>
            {isEdit
              ? "Update the details, photos or publish time. Moving the publish time to the future hides the event again until then."
              : "The event stays hidden from the public list until its publish date and time is reached."}
          </p>
        </div>
      </div>
      <ErrorAlert message={error} />
      <SuccessAlert message={success} />
      <div className="create-layout">
        <form onSubmit={submit}>
          <div className="card form-section">
            <div className="form-section-head">
              <h3>Event details</h3>
              <p>Title, description and category shown on the website.</p>
            </div>
            <div className="form">
              <label>
                Title
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  minLength={3}
                  maxLength={160}
                  placeholder="e.g. Node.js Backend Conference"
                />
              </label>
              <label>
                Description
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  minLength={5}
                  maxLength={5000}
                  rows={4}
                  placeholder="What is this event about?"
                />
              </label>
              <label>
                Category
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                >
                  {flatten(categories).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="card form-section">
            <div className="form-section-head">
              <h3>Photos</h3>
              <p>
                Up to {MAX_PHOTOS} images, {MAX_PHOTO_MB} MB each. The first
                photo is the cover. {totalPhotos} of {MAX_PHOTOS} used.
              </p>
            </div>
            <div className="form">
              {isEdit && (event?.photos.length ?? 0) > 0 && (
                <div>
                  <span className="field-label">Current photos</span>
                  <div className="photo-edit-grid">
                    {event!.photos.map((ph) => {
                      const removed = removedPhotoIds.includes(ph.id);
                      return (
                        <div
                          key={ph.id}
                          className={`photo-edit${removed ? " removed" : ""}`}
                        >
                          <img src={photoUrl(ph.url)} alt={ph.filename} />
                          <button
                            type="button"
                            className={removed ? "" : "danger"}
                            onClick={() =>
                              setRemovedPhotoIds((ids) =>
                                removed
                                  ? ids.filter((id) => id !== ph.id)
                                  : [...ids, ph.id]
                              )
                            }
                          >
                            {removed ? "Undo remove" : "Remove"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {removedPhotoIds.length > 0 && (
                    <span className="field-hint">
                      Removed photos are deleted when you save.
                    </span>
                  )}
                </div>
              )}
              <label>
                {isEdit ? "Add more photos" : "Event photos"}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    pickPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
              {previews.length > 0 && (
                <div className="photo-edit-grid">
                  {previews.map((ph, i) => (
                    <div key={ph.url} className="photo-edit">
                      <img src={ph.url} alt={ph.file.name} />
                      <button
                        type="button"
                        className="danger"
                        onClick={() =>
                          setPhotos((files) => files.filter((_, j) => j !== i))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card form-section">
            <div className="form-section-head">
              <h3>Publish</h3>
              <p>Choose when the event becomes visible in the public list.</p>
            </div>
            <div className="form">
              <div className="publish-modes" role="radiogroup" aria-label="When to publish">
                <label className={`publish-mode${publishMode === "now" ? " selected" : ""}`}>
                  <input
                    type="radio"
                    name="publishMode"
                    checked={publishMode === "now"}
                    onChange={() => setPublishMode("now")}
                  />
                  <span>
                    Publish now
                    <small>The event shows in the public list straight away.</small>
                  </span>
                </label>
                <label className={`publish-mode${publishMode === "schedule" ? " selected" : ""}`}>
                  <input
                    type="radio"
                    name="publishMode"
                    checked={publishMode === "schedule"}
                    onChange={() => setPublishMode("schedule")}
                  />
                  <span>
                    Schedule for later
                    <small>Hidden until the date and time you pick.</small>
                  </span>
                </label>
              </div>
              {publishMode === "schedule" && (
                <label>
                  Publish date and time ({timezone})
                  <input
                    type="datetime-local"
                    value={publishLocal}
                    onChange={(e) => setPublishLocal(e.target.value)}
                    required
                  />
                  {publishLocal && (
                    <span className="field-hint">
                      {isScheduled
                        ? "This is in the future, so the event will be scheduled and hidden until then."
                        : "This time has passed, so the event will be published right away."}
                    </span>
                  )}
                </label>
              )}
            </div>
          </div>

          <div className="create-actions">
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving..."
                : publishMode === "now"
                  ? isEdit
                    ? "Save and publish now"
                    : "Publish now"
                  : isEdit
                    ? "Save changes"
                    : "Schedule event"}
            </button>
            {onCancel && (
              <button type="button" onClick={onCancel} disabled={busy}>
                Cancel
              </button>
            )}
          </div>
        </form>

        <aside className="create-preview" aria-label="Event preview">
          <div className="preview-label">Preview</div>
          <article className="card event-card">
            <div className="event-media">
              {coverUrl ? (
                <img className="event-photo" src={coverUrl} alt="" />
              ) : (
                <div className="event-photo placeholder" aria-hidden="true">
                  Cover photo
                </div>
              )}
              <span className="chip">{selectedCategory}</span>
            </div>
            <div className="event-body">
              <span className="event-date">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="17" rx="2" />
                  <path d="M8 2v4M16 2v4M3 9h18" />
                </svg>
                {publishMode === "now"
                  ? "Publishes right away"
                  : publishLocal
                    ? new Date(publishLocal).toLocaleString(undefined, {
                      day: "numeric", month: "short", year: "numeric",
                        hour: "2-digit", minute: "2-digit",
                      })
                    : "Publish time not set"}
              </span>
              <h3>{title.trim() || "Your event title"}</h3>
              <p className="event-desc">
                {description.trim() || "Your event description will appear here."}
              </p>
              <div className="event-foot">
                <span className="spacer" />
                <span className={isScheduled ? "badge amber" : "badge green"}>
                  {isScheduled ? "Scheduled" : "Published"}
                </span>
              </div>
            </div>
          </article>
        </aside>
      </div>
    </section>
  );
}
