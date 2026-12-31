const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface User {
  id: string;
  name: string | null;
  username: string;
  email: string;
  // Role name for display, isAdmin decides the admin dashboard.
  role: string;
  roleId: string | null;
  isAdmin: boolean;
  timezone: string;
}

export interface Role {
  id: string;
  name: string;
  slug: string;
  isAdmin: boolean;
  showOnSignup: boolean;
  userCount: number;
  createdAt: string;
}

export interface SignupRole {
  id: string;
  name: string;
  slug: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorUsername: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityName: string | null;
  oldValue: string | null;
  newValue: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  eventCount?: number;
  children: Category[];
}

export interface EventPhoto {
  id: string;
  url: string;
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface EventItem {
  id: string;
  title: string;
  description: string;
  category: { id: string; name: string };
  // Root-first breadcrumb, present on the detail response.
  categoryPath?: { id: string; name: string }[];
  createdBy: { id: string; username: string; email: string };
  photos: EventPhoto[];
  publishAtUtc: string;
  publishAtViewerTimezone: string;
  publishAtCreatorTimezone?: string;
  creatorTimezone?: string;
  viewerTimezone: string;
  isPublished: boolean;
  isDeleted: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface EventDetail {
  timezone: string;
  event: EventItem;
  relatedEvents: EventItem[];
}

export interface AdminStats {
  totalEvents: number;
  publishedEvents: number;
  unpublishedEvents: number;
  deletedEvents: number;
  totalCategories: number;
  totalUsers: number;
  totalPhotos: number;
}

export interface AdminUser {
  id: string;
  name: string | null;
  username: string;
  email: string;
  role: string;
  roleId: string | null;
  isAdmin: boolean;
  timezone: string;
  createdAt: string;
  eventCount: number;
}

export function getToken() {
  return localStorage.getItem("token");
}
export function getSessionId() {
  return localStorage.getItem("sessionId");
}
export function saveAuth(token: string, sessionId: string, user: User) {
  localStorage.setItem("token", token);
  localStorage.setItem("sessionId", sessionId);
  localStorage.setItem("user", JSON.stringify(user));
}
export function clearAuth() {
  localStorage.removeItem("token");
  localStorage.removeItem("sessionId");
  localStorage.removeItem("user");
}
export function savedUser(): User | null {
  const raw = localStorage.getItem("user");
  return raw ? (JSON.parse(raw) as User) : null;
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; form?: FormData } = {}
): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.form ?? (options.body ? JSON.stringify(options.body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? "Request failed");
  }
  return data as T;
}

export const browserTimezone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

export const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

// Photo URLs come back relative ("/uploads/...", "/seed-assets/...").
// Prefix the API origin so images load even when the frontend is
// served from a different port than the backend.
export function photoUrl(url: string): string {
  if (url.startsWith("http") || url.startsWith("blob:") || url.startsWith("data:")) {
    return url;
  }
  return `${API_URL}${url.startsWith("/") ? url : `/${url}`}`;
}

export interface RecentEvent {
  id: string;
  title: string;
  category: string;
  createdBy: string;
  photoCount: number;
  publishAtUtc: string;
  isPublished: boolean;
}
