import React, { useEffect, useState } from "react";
import { api, type AdminStats, type RecentEvent } from "../api";
import { EmptyState, ErrorAlert, Loading } from "../components/ui";

const CARDS: {
  key: keyof AdminStats;
  label: string;
  hint: string;
  tone: string;
}[] = [
  { key: "totalEvents", label: "Total events", hint: "All live events in the portal", tone: "accent" },
  { key: "publishedEvents", label: "Published", hint: "Visible on the website now", tone: "green" },
  { key: "unpublishedEvents", label: "Not published", hint: "Waiting for publish time", tone: "amber" },
  { key: "totalCategories", label: "Categories", hint: "Including nested categories", tone: "accent" },
  { key: "totalUsers", label: "Users", hint: "Registered accounts", tone: "accent" },
  { key: "deletedEvents", label: "Deleted", hint: "Temporarily deleted, can be restored", tone: "red" },
];

const STAT_ICONS: Record<string, React.ReactNode> = {
  totalEvents: (<><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 9h18" /></>),
  publishedEvents: (<><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>),
  unpublishedEvents: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  totalCategories: (<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />),
  totalUsers: (<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" /><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.3c2 .7 3.3 2.3 3.7 4.7" /></>),
  deletedEvents: (<><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /></>),
};

function StatIcon({ name }: { name: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {STAT_ICONS[name]}
    </svg>
  );
}

export default function AdminDashboardPage({
  onOpenEvents,
  onOpen,
}: {
  onOpenEvents: () => void;
  onOpen: (eventId: string) => void;
}) {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recent, setRecent] = useState<RecentEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ stats: AdminStats; recentEvents: RecentEvent[] }>("/api/admin/stats")
      .then((d) => {
        setStats(d.stats);
        setRecent(d.recentEvents ?? []);
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load dashboard")
      )
      .finally(() => setLoading(false));
  }, []);

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Dashboard</h2>
          <p className="muted">Overview of the Event Management Portal</p>
        </div>
        <button className="primary" onClick={onOpenEvents}>
          View all events
        </button>
      </div>
      <ErrorAlert message={error} />
      {loading ? (
        <Loading label="Loading dashboard..." />
      ) : (
        <>
          <div className="stats-grid">
            {CARDS.map((card) => (
              <div key={card.key} className={`card stat-card ${card.tone}`}>
                <div className="stat-top">
                  <span className="stat-icon"><StatIcon name={card.key} /></span>
                  <span className="stat-label">{card.label}</span>
                </div>
                <span className="stat-value">{stats ? stats[card.key] : "–"}</span>
                <span className="stat-hint">{card.hint}</span>
              </div>
            ))}
          </div>

          <h3 className="section-title">Recent events</h3>
          {recent.length === 0 ? (
            <EmptyState title="No events yet" hint="New events will show up here." />
          ) : (
            <div className="card table-wrap responsive">
              <table className="recent-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Category</th>
                    <th>Created by</th>
                    <th>Photos</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((event) => (
                    <tr key={event.id}>
                      <td className="cell-main">
                        <button type="button" className="event-title-btn" onClick={() => onOpen(event.id)}>
                          {event.title}
                        </button>
                      </td>
                      <td data-label="Category">{event.category}</td>
                      <td data-label="Created by">{event.createdBy}</td>
                      <td data-label="Photos">{event.photoCount}</td>
                      <td data-label="Status">
                        <span className={event.isPublished ? "badge green" : "badge amber"}>
                          {event.isPublished ? "Published" : "Not published"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
