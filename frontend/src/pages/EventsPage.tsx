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

function categoryPath(categories: Category[], id: string): Category[] {
  for (const category of categories) {
    if (category.id === id) return [category];
    const childPath = categoryPath(category.children, id);
    if (childPath.length > 0) return [category, ...childPath];
  }
  return [];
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

  const activePath = categoryPath(categories, categoryId);
  const activeCategory = activePath[activePath.length - 1];
  const activeParent = activePath[activePath.length - 2];
  // Two chip rows instead of one flattened tree. The first row is
  // always the top-level categories. Choosing one reveals its
  // subcategories in a second row, so the relationship is clear
  // without tree symbols on the chips themselves.
  const subcategoryParent = activeCategory?.children.length
    ? activeCategory
    : activeParent;
  const subcategoryOptions = subcategoryParent?.children ?? [];
  const hasFilters = Boolean(search.trim() || categoryId || sort !== "newest");
  const clearFilters = () => {
    setSearch("");
    setCategoryId("");
    setSort("newest");
  };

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
              placeholder="Search events by name or description"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search events"
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                ×
              </button>
            )}
          </div>
          <label className="hero-select">
            Sort
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label="Sort events"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="title">Title A to Z</option>
            </select>
          </label>
          <label className="hero-select">
            Timezone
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
        </div>
        {categories.length > 0 && (
          <div className="category-filter">
            <div className="category-filter-head">
              <span>Category</span>
              {activePath.length > 0 && (
                <span className="category-filter-path">
                  {activePath.map((category) => category.name).join(" / ")}
                </span>
              )}
            </div>
            <div className="category-chips" role="group" aria-label="Filter by category">
              <button
                type="button"
                aria-pressed={categoryId === ""}
                className={categoryId === "" ? "active" : ""}
                onClick={() => setCategoryId("")}
              >
                {categoryId === "" && <span className="chip-check" aria-hidden="true">✓</span>}
                All categories
              </button>
              {categories.map((category) => {
                const isActive = activePath[0]?.id === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={isActive}
                    className={isActive ? "active" : ""}
                    onClick={() => setCategoryId(isActive && categoryId === category.id ? "" : category.id)}
                  >
                    {isActive && <span className="chip-check" aria-hidden="true">✓</span>}
                    {category.name}
                  </button>
                );
              })}
            </div>
            {subcategoryParent && subcategoryOptions.length > 0 && (
              <div className="subcategory-filter">
                <span className="subcategory-filter-label">
                  Within {subcategoryParent.name}
                </span>
                <div
                  className="category-chips subcategory-chips"
                  role="group"
                  aria-label={`Filter within ${subcategoryParent.name}`}
                >
                  <button
                    type="button"
                    aria-pressed={categoryId === subcategoryParent.id}
                    className={categoryId === subcategoryParent.id ? "active" : ""}
                    onClick={() => setCategoryId(subcategoryParent.id)}
                  >
                    {categoryId === subcategoryParent.id && (
                      <span className="chip-check" aria-hidden="true">✓</span>
                    )}
                    All {subcategoryParent.name}
                  </button>
                  {subcategoryOptions.map((category) => {
                    const isActive = categoryId === category.id;
                    return (
                      <button
                        key={category.id}
                        type="button"
                        aria-pressed={isActive}
                        className={isActive ? "active" : ""}
                        onClick={() => setCategoryId(isActive ? subcategoryParent.id : category.id)}
                      >
                        {isActive && <span className="chip-check" aria-hidden="true">✓</span>}
                        {category.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="filter-summary" aria-live="polite">
        <span>
          <strong>{events.length}</strong> event{events.length === 1 ? "" : "s"}
          {activeCategory
            ? ` in ${activePath.map((category) => category.name).join(" / ")}`
            : ""}
          {search.trim() ? ` matching "${search.trim()}"` : ""}
        </span>
        {hasFilters && (
          <button type="button" className="clear-filters" onClick={clearFilters}>
            Clear filters
          </button>
        )}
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
                onClick={clearFilters}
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
