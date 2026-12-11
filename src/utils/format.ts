export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatRuntime(minutes?: number): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatEpisodeCode(season?: number, episode?: number, episodeEnd?: number): string {
  const s = `S${String(season ?? 1).padStart(2, '0')}`;
  if (episode === undefined) return s;
  const e = `E${String(episode).padStart(2, '0')}`;
  if (episodeEnd && episodeEnd > episode) {
    return `${s} · ${e}-E${String(episodeEnd).padStart(2, '0')}`;
  }
  return `${s} · ${e}`;
}

export function isRecentlyAdded(addedAt: number): boolean {
  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
  return Date.now() - addedAt <= SEVEN_DAYS;
}

export function formatRelativeDate(timestamp?: number): string {
  if (!timestamp) return 'Never';
  const diffMin = Math.floor((Date.now() - timestamp) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
