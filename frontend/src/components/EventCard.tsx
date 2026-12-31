import { photoUrl, type EventItem } from "../api";

// One event card, used in the public grid and in "Related events" on
// the detail page. The whole card opens the detail page; the title is
// a real button so keyboard users can open it too.
export default function EventCard({
  event,
  onOpen,
}: {
  event: EventItem;
  onOpen: (eventId: string) => void;
}) {
  return (
    <article
      className="card event-card clickable"
      onClick={() => onOpen(event.id)}
    >
      <div className="event-media">
        {event.photos[0] ? (
          <img
            className="event-photo"
            src={photoUrl(event.photos[0].url)}
            alt={event.title}
            loading="lazy"
          />
        ) : (
          <div className="event-photo placeholder" aria-hidden="true">
            {event.category.name}
          </div>
        )}
        <span className="chip">{event.category.name}</span>
        {event.photos.length > 1 && (
          <span className="photo-count">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="18" height="15" rx="2" />
              <circle cx="8.5" cy="10" r="1.6" />
              <path d="m21 16-5-5-9 9" />
            </svg>
            {event.photos.length}
          </span>
        )}
      </div>
      <div className="event-body">
        <span className="event-date">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="17" rx="2" />
            <path d="M8 2v4M16 2v4M3 9h18" />
          </svg>
          {event.publishAtViewerTimezone}
        </span>
        <h3>
          <button
            type="button"
            className="event-title-btn"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(event.id);
            }}
          >
            {event.title}
          </button>
        </h3>
        <p className="event-desc">{event.description}</p>
        <div className="event-foot">
          <span className="avatar" aria-hidden="true">
            {event.createdBy.username.charAt(0)}
          </span>
          <span>
            by <strong>{event.createdBy.username}</strong>
          </span>
          <span className="spacer" />
          <span className={event.isDeleted ? "badge red" : event.isPublished ? "badge green" : "badge amber"}>
            {event.isDeleted ? "Deleted" : event.isPublished ? "Published" : "Scheduled"}
          </span>
        </div>
      </div>
    </article>
  );
}
