const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Tue 9:15 AM" style used in the scheduled-time pill. */
export function formatPillTime(iso: string): string {
  const d = new Date(iso);
  const day = WEEKDAYS[d.getDay()];
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${day} ${time}`;
}

/** "Nov 3, 10:23 AM" style used in the detail view header. */
export function formatFullDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Strips HTML tags and collapses whitespace for the one-line list preview. */
export function toPreviewText(html: string, maxLen = 80): string {
  const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
}

export function initialsOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?';
}
