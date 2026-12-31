import { useCallback, useEffect, useState } from "react";
import {
  api,
  browserTimezone,
  TIMEZONES,
  type Category,
  type EventItem,
} from "../api";
import EventCard from "../components/EventCard";
import { CardSkeleton, EmptyState, ErrorAlert } from "../components/ui";

function flatten(categories: Category[], depth = 0): { id: string; label: string }[] {
  return categories.flatMap((c) => [
    { id: c.id, label: `${"— ".repeat(depth)}${c.name}` },
    ...flatten(c.children, depth + 1),
  ]);
}

export default function EventsPage({
  onOpen,
}: {
  onOpen: (eventId: string) => void;
}) {
  const [timezone, setTimezone] = useState(browserTimezone());
  const [events, setEvents] = useState<EventItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ categories: Category[] }>("/api/categories")
      .then((d) => setCategories(d.categories))
      .catch(() => undefined);
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ timezone });
    if (search.trim()) params.set("search", search.trim());
    if (categoryId) params.set("categoryId", categoryId);
    if (sort !== "newest") params.set("sort", sort);
    api<{ events: EventItem[] }>(`/api/events?${params.toString()}`)
      .then((d) => {
        setEvents(d.events);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load events")
      )
      .finally(() => setLoading(false));
  }, [timezone, search, categoryId, sort]);

  // Small debounce so typing in search does not fire a request per key.
  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <section>
      <div className="hero">
        <span className="eyebrow">Event Management Portal</span>
        <h2>Find your next event</h2>
        <p>
          Conferences, meetups and festivals, published by the community.
          Times are shown in the timezone you select.
        </p>
        <div className="hero-bar">
          <div className="search-field">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              placeholder="Search events"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search events"
            />
          </div>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {flatten(categories).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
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
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort events"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title A to Z</option>
          </select>
        </div>
        {categories.length > 0 && (
          <div className="category-chips" aria-label="Browse by category">
            <button
              type="button"
              className={categoryId === "" ? "active" : ""}
              onClick={() => setCategoryId("")}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={categoryId === c.id ? "active" : ""}
                onClick={() => setCategoryId(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div className="hero-meta">
          <span><strong>{events.length}</strong> published event{events.length === 1 ? "" : "s"}</span>
          <span>Timezone: <strong>{timezone}</strong></span>
        </div>
      </div>

      <ErrorAlert message={error} />
      {loading ? (
        <CardSkeleton />
      ) : events.length === 0 ? (
        <EmptyState
          title="No events found"
          hint={
            search || categoryId
              ? "Try a different search or category."
              : "Published events will appear here."
          }
          action={
            search || categoryId ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCategoryId("");
                }}
              >
                Clear search and filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid">
          {events.map((event) => (
            <EventCard key={event.id} event={event} onOpen={onOpen} />
          ))}
        </div>
      )}
    </section>
  );
}
