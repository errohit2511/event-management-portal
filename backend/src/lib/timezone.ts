// Timezone helpers.
// Rule used across the app: publishAt is always stored in UTC.
// Clients send their IANA timezone (e.g. "Asia/Kolkata", "America/New_York")
// and the API returns the same instant formatted in that zone, so every
// user sees the correct local timing for the same event.

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function formatInTimezone(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(date);
}
