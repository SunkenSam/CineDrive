import { ensureToken } from '../auth/firebaseAuth';
import { buildDriveStreamUrl } from '../drive/client';
import { FileVersion, MediaItem, TitleRecord } from '../types';

export interface PlayerOption {
  id: string;
  name: string;
  subtitle: string;
  pkg?: string;
}

export const PLAYER_OPTIONS: PlayerOption[] = [
  { id: 'chooser', name: 'Choose app', subtitle: 'Android system video player picker' },
  { id: 'vlc', name: 'VLC', subtitle: 'Software DTS-HD MA, TrueHD & Atmos', pkg: 'org.videolan.vlc' },
  { id: 'mx_pro', name: 'MX Player Pro', subtitle: 'Hardware acceleration & custom codecs', pkg: 'com.mxtech.videoplayer.pro' },
  { id: 'mx_free', name: 'MX Player', subtitle: 'Popular Android media player', pkg: 'com.mxtech.videoplayer.ad' },
  { id: 'kodi', name: 'Kodi', subtitle: 'Home theater playback & passthrough', pkg: 'org.xbmc.kodi' },
  { id: 'mpv', name: 'mpv', subtitle: 'High-precision anime & ASS subtitle rendering', pkg: 'is.xyz.mpv' },
  { id: 'just', name: 'Just Player', subtitle: 'Lightweight ExoPlayer with HDR & DV', pkg: 'com.brouken.player' },
];

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

export function buildIntent(url: string, title: string, pkg?: string): string {
  const u = new URL(url);
  return (
    `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;` +
    `action=android.intent.action.VIEW;type=video/*;` +
    (pkg ? `package=${pkg};` : '') +
    `S.title=${encodeURIComponent(title)};end`
  );
}

export async function prepareStreamUrl(fileId: string): Promise<string> {
  // Ensure at least 35 minutes of token lifetime before launching playback
  const token = await ensureToken(35 * 60);
  return buildDriveStreamUrl(fileId, token);
}

export function launchPlayerIntent(url: string, displayTitle: string, pkg?: string): { launched: boolean; isAndroid: boolean } {
  const android = isAndroidDevice();
  if (android) {
    const intentUrl = buildIntent(url, displayTitle, pkg);
    window.location.href = intentUrl;
    return { launched: true, isAndroid: true };
  }

  // On desktop browsers, download a 1-entry .m3u playlist or open VLC scheme when VLC selected
  if (pkg === 'org.videolan.vlc') {
    downloadM3U([{ title: displayTitle, url }], `${sanitizeFilename(displayTitle)}.m3u`);
    return { launched: true, isAndroid: false };
  }

  return { launched: false, isAndroid: false };
}

export function downloadM3U(entries: { title: string; url: string; durationSec?: number }[], filename: string): void {
  const lines = ['#EXTM3U'];
  for (const e of entries) {
    const dur = e.durationSec ? Math.round(e.durationSec) : -1;
    lines.push(`#EXTINF:${dur},${e.title}`);
    lines.push(e.url);
  }
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'audio/x-mpegurl' });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
}

export async function downloadSeasonPlaylist(
  title: TitleRecord,
  items: MediaItem[],
  seasonNumber?: number
): Promise<number> {
  const token = await ensureToken(35 * 60);
  const filtered = seasonNumber !== undefined
    ? items.filter((i) => (i.season ?? 1) === seasonNumber)
    : items;

  const sorted = [...filtered].sort((a, b) => {
    const sDiff = (a.season ?? 0) - (b.season ?? 0);
    if (sDiff !== 0) return sDiff;
    return (a.episode ?? 0) - (b.episode ?? 0);
  });

  const entries: { title: string; url: string; durationSec?: number }[] = [];

  for (const item of sorted) {
    // If multi-part movie, include every part in order; otherwise include primary version
    const isMultiPart = item.versions.length > 1 && item.versions.every((v) => v.part !== undefined);
    const chosenVersions: FileVersion[] = isMultiPart ? item.versions : item.versions.slice(0, 1);

    for (const ver of chosenVersions) {
      const epTag =
        item.season !== undefined && item.episode !== undefined
          ? ` S${String(item.season).padStart(2, '0')}E${String(item.episode).padStart(2, '0')}`
          : ver.part !== undefined
            ? ` Part ${ver.part}`
            : '';
      entries.push({
        title: `${title.name}${epTag}`,
        url: buildDriveStreamUrl(ver.fileId, token),
        durationSec: ver.durationMs ? ver.durationMs / 1000 : undefined,
      });
    }
  }

  const suffix = seasonNumber !== undefined ? `_S${String(seasonNumber).padStart(2, '0')}` : '';
  downloadM3U(entries, `${sanitizeFilename(title.name)}${suffix}.m3u`);
  return entries.length;
}

function sanitizeFilename(s: string): string {
  return s.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'playlist';
}
