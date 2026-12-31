import { useEffect, useState } from "react";
import { photoUrl, type EventItem } from "../api";

// Sober solid colours for events with no photo, or a photo file that
// is missing (for example an upload from an older copy of the code
// whose uploads folder did not come with the download). The card
// then shows the first letter of the title on a solid colour
// instead of a broken image.
const COVER_COLOURS = ["#7c2d12", "#365314", "#134e4a", "#713f12", "#581c87", "#831843"];

function colourFor(title: string): string {
  let sum = 0;
  for (const ch of title) sum += ch.charCodeAt(0);
  return COVER_COLOURS[sum % COVER_COLOURS.length];
}

export function EventCoverPlaceholder({
  title,
  categoryName,
  className = "event-photo placeholder",
}: {
  title: string;
  categoryName: string;
  className?: string;
}) {
  return (
    <div
      className={className}
      style={{ background: colourFor(title) }}
      aria-hidden="true"
    >
      <span className="cover-letter">{title.trim().charAt(0).toUpperCase() || "E"}</span>
      <span className="cover-category">{categoryName}</span>
    </div>
  );
}

// Cover photo with a fallback chain: if the first photo fails to
// load, try the next one, and if none load, show the placeholder.
// The solid placeholder stays behind the image and the image only
// becomes visible after it has loaded, so a missing file or an old
// database path can never flash a broken-image icon or alt text.
export default function EventCover({ event }: { event: EventItem }) {
  const [index, setIndex] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState("");
  const photo = event.photos[index];
  const src = photo ? photoUrl(photo.url) : "";

  useEffect(() => {
    setIndex(0);
    setLoadedSrc("");
  }, [event.id]);

  if (!photo) {
    return (
      <EventCoverPlaceholder title={event.title} categoryName={event.category.name} />
    );
  }

  return (
    <span className="event-cover-wrap">
      <EventCoverPlaceholder
        title={event.title}
        categoryName={event.category.name}
        className="event-photo placeholder event-cover-fallback"
      />
      <img
        key={`${photo.id}-${src}`}
        className={`event-photo event-cover-image${loadedSrc === src ? " is-loaded" : ""}`}
        src={src}
        alt=""
        loading="lazy"
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth > 0) {
            setLoadedSrc(src);
          } else {
            setLoadedSrc("");
            setIndex((i) => i + 1);
          }
        }}
        onError={() => {
          setLoadedSrc("");
          setIndex((i) => i + 1);
        }}
      />
    </span>
  );
}
