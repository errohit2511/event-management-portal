import { useCallback, useEffect, useState, type ReactNode } from "react";
import { io } from "socket.io-client";
import {
  api,
  browserTimezone,
  clearAuth,
  getSessionId,
  getToken,
  saveAuth,
  savedUser,
  type EventItem,
  type SignupRole,
  type User,
} from "./api";
import EventsPage from "./pages/EventsPage";
import AdminDashboardPage, { type StatTarget } from "./pages/AdminDashboardPage";
import AdminEventsPage, { type AdminEventFilter } from "./pages/AdminEventsPage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminRolesPage from "./pages/AdminRolesPage";
import AdminAuditPage, { AUDIT_SECTIONS } from "./pages/AdminAuditPage";
import CategoriesPage from "./pages/CategoriesPage";
import CreateEventPage from "./pages/CreateEventPage";
import MyEventsPage from "./pages/MyEventsPage";
import EventDetailPage from "./pages/EventDetailPage";
import { SuccessAlert } from "./components/ui";

// The portal has two completely separate areas, like a real product:
//  - the public website (Events, Add Event) for normal users
//  - the admin dashboard (sidebar layout) for admins
// An admin never sees the website navbar, and a normal user never
// sees any admin page.
type WebsitePage = "events" | "create" | "mine" | "edit";
type AdminPage = "dashboard" | "events" | "create" | "edit" | "categories" | "users" | "roles" | "audit";

export default function App() {
  const [user, setUser] = useState<User | null>(savedUser());
  const [notice, setNotice] = useState("");

  const logout = useCallback((message = "") => {
    clearAuth();
    setUser(null);
    if (message) setNotice(message);
  }, []);

  // Single login at a time: if this account logs in from another
  // browser, the server pushes "force-logout" here in real time.
  useEffect(() => {
    if (!user) return;
    const socket = io(import.meta.env.VITE_API_URL ?? "http://localhost:4000", {
      auth: { token: getToken() },
    });
    socket.on(
      "force-logout",
      (payload: { message: string; newSessionId: string }) => {
        if (payload.newSessionId !== getSessionId()) {
          logout(payload.message);
        }
      }
    );
    return () => {
      socket.disconnect();
    };
  }, [user, logout]);

  const handleLogout = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    logout();
  }, [logout]);

  if (!user) {
    return <AuthPage notice={notice} onLogin={(u) => { setNotice(""); setUser(u); }} />;
  }

  if (user.isAdmin) {
    return <AdminLayout user={user} onLogout={handleLogout} />;
  }
  return <WebsiteLayout user={user} onLogout={handleLogout} />;
}

/* ---------------- Event detail deep link ---------------- */

// Event detail pages live at #/event/<id> so a copied link opens the
// same event again. Clicking a card sets the hash; Back clears it.
function detailIdFromHash(): string | null {
  const match = window.location.hash.match(/^#\/event\/(.+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function useEventDetailRoute() {
  const [detailId, setDetailId] = useState<string | null>(detailIdFromHash);
  useEffect(() => {
    const onHashChange = () => setDetailId(detailIdFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const openDetail = useCallback((eventId: string) => {
    window.location.hash = `/event/${encodeURIComponent(eventId)}`;
    setDetailId(eventId);
  }, []);
  const closeDetail = useCallback(() => {
    window.history.pushState(null, "", window.location.pathname + window.location.search);
    setDetailId(null);
  }, []);
  return { detailId, openDetail, closeDetail };
}

/* ---------------- Public website (normal users) ---------------- */

function WebsiteLayout({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [page, setPage] = useState<WebsitePage>("events");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<EventItem | null>(null);
  const { detailId, openDetail, closeDetail } = useEventDetailRoute();
  const goPage = (next: WebsitePage) => {
    closeDetail();
    setPage(next);
  };

  return (
    <div className="layout">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">E</span>
          <span>
            Event Portal
            <small>Event Management</small>
          </span>
        </div>
        <nav>
          <button className={page === "events" && !detailId ? "active" : ""} onClick={() => goPage("events")}>
            Events
          </button>
          <button className={page === "create" ? "active" : ""} onClick={() => goPage("create")}>
            Create event
          </button>
          <button className={page === "mine" || page === "edit" ? "active" : ""} onClick={() => goPage("mine")}>
            My events
          </button>
        </nav>
        <div className="userbox">
          <span className="user-chip">
            <span className="avatar" aria-hidden="true">{user.username.charAt(0)}</span>
            {user.username}
            <span className="role">{user.role}</span>
          </span>
          <button onClick={onLogout}>Logout</button>
        </div>
      </header>

      <main>
        <SuccessAlert message={notice} />
        {detailId && (
          <EventDetailPage
            eventId={detailId}
            currentUser={user}
            backLabel={page === "mine" ? "Back to my events" : "Back to events"}
            onBack={closeDetail}
            onOpen={openDetail}
            onEdit={(event) => {
              closeDetail();
              setEditing(event);
              setPage("edit");
            }}
          />
        )}
        {!detailId && page === "events" && <EventsPage onOpen={openDetail} />}
        {!detailId && page === "create" && (
          <CreateEventPage
            onDone={(message) => {
              setNotice(message);
              setPage("mine");
            }}
          />
        )}
        {!detailId && page === "mine" && (
          <MyEventsPage
            onOpen={openDetail}
            onCreate={() => setPage("create")}
            onEdit={(event) => {
              setEditing(event);
              setPage("edit");
            }}
          />
        )}
        {!detailId && page === "edit" && editing && (
          <CreateEventPage
            event={editing}
            onDone={(message) => {
              setNotice(message);
              setEditing(null);
              setPage("mine");
            }}
            onCancel={() => {
              setEditing(null);
              setPage("mine");
            }}
          />
        )}
      </main>
      <footer className="site-footer">
        <span>Event Management Portal</span>
        <span>Event times are shown in the timezone you select.</span>
      </footer>
    </div>
  );
}

/* ---------------- Admin dashboard (admins only) ---------------- */

// Small inline stroke icons (18px, currentColor) — one consistent set.
function NavIcon({ page }: { page: AdminPage }) {
  const paths: Record<AdminPage, ReactNode> = {
    dashboard: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    events: (
      <>
        <path d="M8 6h13M8 12h13M8 18h13" />
        <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" strokeWidth="2.4" />
      </>
    ),
    create: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),
    edit: (
      <>
        <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      </>
    ),
    categories: (
      <>
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" />
        <path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.3c2 .7 3.3 2.3 3.7 4.7" />
      </>
    ),
    roles: (
      <>
        <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    audit: (
      <>
        <path d="M6 3h9l4 4v14H6z" />
        <path d="M15 3v4h4M9 12h6M9 16h6" />
      </>
    ),
  };
  return (
    <svg
      className="admin-nav-svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[page]}
    </svg>
  );
}

const ADMIN_NAV: { section: string; items: { page: AdminPage; label: string }[] }[] = [
  {
    section: "Overview",
    items: [
      { page: "dashboard", label: "Dashboard" },
      { page: "events", label: "All Events" },
    ],
  },
  {
    section: "Manage",
    items: [
      { page: "create", label: "Create event" },
      { page: "categories", label: "Categories" },
      { page: "users", label: "Users" },
      { page: "roles", label: "Roles" },
    ],
  },
];

const ADMIN_TITLES: Record<AdminPage, string> = {
  dashboard: "Dashboard",
  events: "All Events",
  create: "Create event",
  edit: "Edit event",
  categories: "Categories",
  users: "Users",
  roles: "Roles",
  audit: "Audit",
};

function AdminLayout({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [page, setPage] = useState<AdminPage>("dashboard");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [auditEntity, setAuditEntity] = useState("");
  const [eventsFilter, setEventsFilter] = useState<AdminEventFilter>("all");
  const [eventsKey, setEventsKey] = useState(0);
  const { detailId, openDetail, closeDetail } = useEventDetailRoute();

  const go = (next: AdminPage) => {
    closeDetail();
    setPage(next);
    setMenuOpen(false);
  };

  // While the mobile menu is open the page behind it does not scroll.
  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [menuOpen]);

  return (
    <div className="admin-layout">
      {menuOpen && (
        <button
          className="admin-menu-overlay"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside className={`admin-sidebar${menuOpen ? " open" : ""}`}>
        <div className="admin-brand">
          <span className="brand-mark" aria-hidden="true">E</span>
          <span>
            Event Portal
            <small>Admin Dashboard</small>
          </span>
          <button
            className="admin-menu-toggle"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
        <button
          className="admin-menu-close"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
          Close
        </button>
        {/* Only this middle part scrolls. The brand stays at the top
            and the user chip with Logout stays at the bottom, so a
            long menu never spills past the dark sidebar. */}
        <div className="admin-sidebar-scroll">
        {ADMIN_NAV.map((group) => (
          <div key={group.section}>
            <div className="admin-nav-label">{group.section}</div>
            <nav className="admin-nav" aria-label={group.section}>
              {group.items.map((item) => (
                <button
                  key={item.page}
                  className={page === item.page ? "active" : ""}
                  onClick={() => go(item.page)}
                >
                  <NavIcon page={item.page} />
                  {item.label}
                </button>
              ))}
            </nav>
          </div>
        ))}
        <div>
          <div className="admin-nav-label">Audit</div>
          <nav className="admin-nav" aria-label="Audit">
            {AUDIT_SECTIONS.map((section) => (
              <button
                key={section.key || "all"}
                className={
                  page === "audit" && auditEntity === section.key
                    ? "active audit-sub"
                    : "audit-sub"
                }
                onClick={() => {
                  setAuditEntity(section.key);
                  go("audit");
                }}
              >
                {section.label}
              </button>
            ))}
          </nav>
        </div>
        </div>
        <div className="admin-sidebar-foot">
          <div className="admin-user">
            <span className="avatar" aria-hidden="true">{user.username.charAt(0)}</span>
            <span className="who">
              <strong>{user.username}</strong>
              <span>Administrator</span>
            </span>
          </div>
          <button className="admin-logout" onClick={onLogout}>
            Logout
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <button
            className="admin-topbar-menu"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <span>Admin</span>
            <span className="sep" aria-hidden="true">/</span>
            <strong>{detailId ? "Event details" : ADMIN_TITLES[page]}</strong>
          </nav>
          <form
            className="search-field"
            onSubmit={(e) => {
              e.preventDefault();
              go("events");
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              placeholder="Search events, users, categories"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search events"
            />
          </form>
          <button className="primary" onClick={() => go("create")}>
            Create event
          </button>
        </header>
        <main className="admin-content">
          <SuccessAlert message={notice} />
          {detailId && (
            <EventDetailPage
              eventId={detailId}
              currentUser={user}
              backLabel={page === "dashboard" ? "Back to dashboard" : "Back to all events"}
              onBack={closeDetail}
              onOpen={openDetail}
              onEdit={(event) => {
                closeDetail();
                setEditing(event);
                setPage("edit");
              }}
            />
          )}
          {!detailId && page === "dashboard" && (
            <AdminDashboardPage
              onOpenEvents={() => { setEventsFilter("all"); setEventsKey((k) => k + 1); go("events"); }}
              onOpenTarget={(target: StatTarget) => {
                if (target.page === "events") {
                  setEventsFilter(target.filter);
                  setEventsKey((k) => k + 1);
                }
                go(target.page);
              }}
              onOpen={openDetail}
            />
          )}
          {!detailId && page === "events" && (
            <AdminEventsPage
              key={eventsKey}
              initialFilter={eventsFilter}
              externalSearch={search}
              onOpen={openDetail}
              onEdit={(event) => {
                setEditing(event);
                go("edit");
              }}
            />
          )}
          {!detailId && page === "create" && (
            <CreateEventPage
              onDone={(message) => {
                setNotice(message);
                go("events");
              }}
              onCancel={() => go("events")}
            />
          )}
          {!detailId && page === "edit" && editing && (
            <CreateEventPage
              event={editing}
              onDone={(message) => {
                setNotice(message);
                setEditing(null);
                go("events");
              }}
              onCancel={() => {
                setEditing(null);
                go("events");
              }}
            />
          )}
          {!detailId && page === "categories" && <CategoriesPage />}
          {!detailId && page === "users" && <AdminUsersPage />}
          {!detailId && page === "roles" && <AdminRolesPage />}
          {!detailId && page === "audit" && (
            <AdminAuditPage
              entityType={auditEntity}
              onEntityTypeChange={setAuditEntity}
            />
          )}
        </main>
      </div>
    </div>
  );
}

/* ---------------- Sign in / sign up ---------------- */

// One split layout for both screens: brand panel on the left, form
// on the right. Signing up logs the new account in straight away,
// with the same single-session rules as a normal login.
function AuthPage({
  notice,
  onLogin,
}: {
  notice: string;
  onLogin: (user: User) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  return (
    <div className="login-wrap">
      <aside className="login-brand">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">E</span>
          <span>
            Event Portal
            <small>Event Management</small>
          </span>
        </div>
        <div>
          <h1>Events, organised properly.</h1>
          <p className="lede">
            Create events, schedule when they go live, and manage categories
            and users from one place.
          </p>
          <ul className="login-points">
            <li>
              <span className="tick" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              Scheduled publishing with timezone-aware listings
            </li>
            <li>
              <span className="tick" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              Nested categories and a separate admin dashboard
            </li>
            <li>
              <span className="tick" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              Single-session login, enforced in real time
            </li>
          </ul>
        </div>
        <div className="login-brand-foot">Event Management Portal</div>
      </aside>

      <div className="login-side">
        {mode === "login" ? (
          <LoginForm notice={notice} onLogin={onLogin} onShowSignup={() => setMode("signup")} />
        ) : (
          <SignupForm onLogin={onLogin} onShowLogin={() => setMode("login")} />
        )}
      </div>
    </div>
  );
}

function LoginForm({
  notice,
  onLogin,
  onShowSignup,
}: {
  notice: string;
  onLogin: (user: User) => void;
  onShowSignup: () => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api<{ token: string; sessionId: string; user: User }>(
        "/api/auth/login",
        {
          method: "POST",
          body: { username, password, timezone: browserTimezone() },
        }
      );
      saveAuth(data.token, data.sessionId, data.user);
      onLogin(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="login-head">
        <h2>Sign in</h2>
        <p>Use your account to continue to the portal.</p>
      </div>
      {notice && <div className="alert">{notice}</div>}
      {error && <div className="alert error">{error}</div>}
      <label>
        Username
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          autoComplete="username"
          placeholder="Your username"
        />
      </label>
      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
          placeholder="Your password"
        />
      </label>
      <button className="primary" disabled={busy}>
        {busy ? "Signing in..." : "Sign in"}
      </button>
      <p className="auth-switch">
        New to the portal?{" "}
        <button type="button" className="auth-link" onClick={onShowSignup}>
          Create an account
        </button>
      </p>
      <p className="login-demo">
        Demo accounts: <strong>admin / admin123</strong> for the admin
        dashboard, <strong>rohit / user123</strong> for the website.
      </p>
    </form>
  );
}

function SignupForm({
  onLogin,
  onShowLogin,
}: {
  onLogin: (user: User) => void;
  onShowLogin: () => void;
}) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [roles, setRoles] = useState<SignupRole[]>([]);
  const [roleId, setRoleId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Only roles the admin has opened for signup are listed here.
  // Admin is never one of them.
  useEffect(() => {
    api<{ roles: SignupRole[] }>("/api/auth/signup-roles")
      .then((d) => {
        setRoles(d.roles);
        setRoleId(d.roles[0]?.id ?? "");
      })
      .catch(() => setRoles([]));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError("Passwords do not match. Please type the same password twice.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await api<{ token: string; sessionId: string; user: User }>(
        "/api/auth/register",
        {
          method: "POST",
          body: { name, username, password, roleId: roleId || undefined, timezone: browserTimezone() },
        }
      );
      saveAuth(data.token, data.sessionId, data.user);
      onLogin(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create your account");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="login-head">
        <h2>Create your account</h2>
        <p>Sign up to create events and manage your own listings.</p>
      </div>
      {error && <div className="alert error">{error}</div>}
      <label>
        Full name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          minLength={2}
          maxLength={80}
          autoComplete="name"
          placeholder="Your full name"
        />
      </label>
      <label>
        Username
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          minLength={3}
          maxLength={30}
          pattern="[A-Za-z0-9][A-Za-z0-9_.-]*"
          title="Letters, numbers, dots, dashes and underscores"
          autoComplete="username"
          placeholder="Choose a username"
        />
        <small className="field-hint">
          3 to 30 characters. Letters, numbers, dots, dashes and underscores.
        </small>
      </label>
      {roles.length > 0 && (
        <label>
          I am joining as
          <select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <small className="field-hint">
            Pick the role that fits you. An admin can change it later.
          </small>
        </label>
      )}
      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          placeholder="At least 8 characters"
        />
      </label>
      <label>
        Confirm password
        <input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          placeholder="Type the password again"
        />
      </label>
      <button className="primary" disabled={busy}>
        {busy ? "Creating account..." : "Create account"}
      </button>
      <p className="auth-switch">
        Already have an account?{" "}
        <button type="button" className="auth-link" onClick={onShowLogin}>
          Sign in
        </button>
      </p>
    </form>
  );
}
