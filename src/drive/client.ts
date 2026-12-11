import { clearCachedToken, ensureToken, getAccessToken } from '../auth/firebaseAuth';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

export interface DriveApiFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  md5Checksum?: string;
  createdTime?: string;
  modifiedTime?: string;
  parents?: string[];
  shortcutDetails?: {
    targetId: string;
    targetMimeType: string;
  };
  videoMediaMetadata?: {
    width?: number;
    height?: number;
    durationMillis?: string;
  };
}

export interface DriveFolderItem {
  id: string;
  name: string;
  modifiedTime?: string;
  owners?: { displayName?: string; emailAddress?: string }[];
  shared?: boolean;
}

export class DriveApiError extends Error {
  status: number;
  reason?: string;

  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.reason = reason;
  }
}

export function extractFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match /folders/<id>
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];

  // Match ?id=<id> or &id=<id>
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch) return idParamMatch[1];

  // Raw Drive ID
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function driveFetch<T>(
  path: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
  retriedAuth = false
): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    throw new DriveApiError('Google Drive session expired. Please sign in again.', 401, 'authRequired');
  }

  const url = new URL(`${DRIVE_API_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  const backoffSeconds = [1, 2, 4, 8, 16];

  for (let attempt = 0; attempt <= backoffSeconds.length; attempt++) {
    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal,
    });

    if (res.ok) {
      return (await res.json()) as T;
    }

    let reason = '';
    let apiMessage = res.statusText;
    try {
      const errBody = await res.json();
      reason = errBody?.error?.errors?.[0]?.reason || '';
      apiMessage = errBody?.error?.message || apiMessage;
    } catch {
      // ignore JSON parse error
    }

    if (res.status === 401 && !retriedAuth) {
      clearCachedToken();
      try {
        await ensureToken(300);
        return driveFetch<T>(path, params, signal, true);
      } catch {
        throw new DriveApiError('Session expired. Tap Sign in with Google to continue.', 401, 'authRequired');
      }
    }

    const isRateLimited =
      res.status === 429 ||
      (res.status === 403 &&
        (reason === 'rateLimitExceeded' ||
          reason === 'userRateLimitExceeded' ||
          reason === 'sharingRateLimitExceeded'));

    if (isRateLimited && attempt < backoffSeconds.length) {
      const jitter = Math.random() * 500;
      await sleep(backoffSeconds[attempt] * 1000 + jitter);
      continue;
    }

    if (res.status === 403 && (reason === 'downloadQuotaExceeded' || /quota/i.test(apiMessage))) {
      throw new DriveApiError(
        'Google Drive temporarily limited downloads for this file due to high traffic. Try again later.',
        403,
        'downloadQuotaExceeded'
      );
    }

    if (res.status === 404) {
      throw new DriveApiError('This file or folder could not be found in Drive. Try rescanning your library.', 404, 'notFound');
    }

    throw new DriveApiError(apiMessage || `Drive API error (${res.status})`, res.status, reason);
  }

  throw new DriveApiError('Drive API rate limit exceeded. Please try again in a few minutes.', 429, 'rateLimitExceeded');
}

export async function listSharedFolders(): Promise<DriveFolderItem[]> {
  const data = await driveFetch<{ files: DriveFolderItem[] }>('/files', {
    q: "sharedWithMe = true and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name,modifiedTime,owners(displayName,emailAddress),shared)',
    orderBy: 'name',
  });
  return data.files || [];
}

export async function listMyDriveRootFolders(): Promise<DriveFolderItem[]> {
  const data = await driveFetch<{ files: DriveFolderItem[] }>('/files', {
    q: "'root' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name,modifiedTime,owners(displayName,emailAddress),shared)',
    orderBy: 'name',
  });
  return data.files || [];
}

export async function getFolderMetadata(folderId: string): Promise<DriveFolderItem> {
  return driveFetch<DriveFolderItem>(`/files/${encodeURIComponent(folderId)}`, {
    supportsAllDrives: 'true',
    fields: 'id,name,modifiedTime,owners(displayName,emailAddress),shared',
  });
}

export async function listFolderChildren(
  folderId: string,
  pageToken?: string,
  signal?: AbortSignal
): Promise<{ files: DriveApiFile[]; nextPageToken?: string }> {
  const params: Record<string, string> = {
    q: `'${folderId}' in parents and trashed = false`,
    pageSize: '1000',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields:
      'nextPageToken,files(id,name,mimeType,size,md5Checksum,createdTime,modifiedTime,parents,shortcutDetails(targetId,targetMimeType),videoMediaMetadata(width,height,durationMillis))',
  };
  if (pageToken) {
    params.pageToken = pageToken;
  }
  return driveFetch<{ files: DriveApiFile[]; nextPageToken?: string }>('/files', params, signal);
}

export async function getFileMetadata(fileId: string, signal?: AbortSignal): Promise<DriveApiFile> {
  return driveFetch<DriveApiFile>(
    `/files/${encodeURIComponent(fileId)}`,
    {
      supportsAllDrives: 'true',
      fields: 'id,name,mimeType,size,md5Checksum,createdTime,modifiedTime,parents,videoMediaMetadata(width,height,durationMillis)',
    },
    signal
  );
}

export function buildDriveStreamUrl(fileId: string, accessToken: string): string {
  return `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&access_token=${encodeURIComponent(accessToken)}`;
}

/**
 * Verifies Drive accepts range/media streaming on a file using the access_token query parameter (Phase 0 Spike S2).
 */
export async function probeStreamUrl(fileId: string, accessToken: string): Promise<{ ok: boolean; status: number; message: string }> {
  const url = buildDriveStreamUrl(fileId, accessToken);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-1023' },
    });
    if (res.status === 200 || res.status === 206) {
      return {
        ok: true,
        status: res.status,
        message: `Direct stream verified (HTTP ${res.status}, byte-range seeking supported).`,
      };
    }
    let detail = res.statusText;
    try {
      const json = await res.json();
      detail = json?.error?.message || detail;
    } catch {
      // ignore
    }
    return {
      ok: false,
      status: res.status,
      message: detail || `Stream rejected with HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : 'Network error probing stream URL',
    };
  }
}
