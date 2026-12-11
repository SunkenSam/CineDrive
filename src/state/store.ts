import { User } from 'firebase/auth';
import { create } from 'zustand';
import { runDriveScan } from '../drive/scanner';
import { invalidateSearchIndex } from '../search/searchIndex';
import {
  LibraryFilters,
  MediaItem,
  MediaKind,
  ScanProgressState,
  SortOption,
  TitleRecord,
  WatchPromptState,
} from '../types';

export interface ToastMessage {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'error';
}

export interface PlaySheetRequest {
  title: TitleRecord;
  item: MediaItem;
  episodeLabel?: string;
  allItems?: MediaItem[];
}

export interface ManualMatchRequest {
  titleId: string;
  normalizedKey: string;
  defaultQuery: string;
  kind: MediaKind;
}

export const DEFAULT_FILTERS: LibraryFilters = {
  genres: [],
  resolutions: [],
  audio: [],
  videoCodecs: [],
  unwatchedOnly: false,
  favoritesOnly: false,
};

let activeAbortController: AbortController | null = null;

interface AppStore {
  user: User | null;
  needsAuth: boolean;
  isLoggingIn: boolean;
  setAuthState: (patch: { user?: User | null; needsAuth?: boolean; isLoggingIn?: boolean }) => void;

  scan: ScanProgressState;
  startScan: () => Promise<void>;
  cancelScan: () => void;

  playRequest: PlaySheetRequest | null;
  openPlaySheet: (req: PlaySheetRequest) => void;
  closePlaySheet: () => void;

  manualMatchRequest: ManualMatchRequest | null;
  openManualMatch: (req: ManualMatchRequest) => void;
  closeManualMatch: () => void;

  pendingWatchPrompt: WatchPromptState | null;
  setPendingWatchPrompt: (prompt: WatchPromptState | null) => void;

  sortBy: SortOption;
  setSortBy: (sort: SortOption) => void;
  filters: LibraryFilters;
  setFilters: (filters: LibraryFilters) => void;
  resetFilters: () => void;

  toasts: ToastMessage[];
  pushToast: (message: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppStore>((set, get) => ({
  user: null,
  needsAuth: true,
  isLoggingIn: false,
  setAuthState: (patch) => set((s) => ({ ...s, ...patch })),

  scan: {
    active: false,
    stage: 'idle',
    foldersScanned: 0,
    filesFound: 0,
    matchedCount: 0,
    totalToMatch: 0,
  },

  startScan: async () => {
    if (get().scan.active) return;
    activeAbortController = new AbortController();
    try {
      const result = await runDriveScan(
        (progress) => set({ scan: progress }),
        activeAbortController.signal
      );
      invalidateSearchIndex();
      get().pushToast(
        `Scan complete: ${result.totalTitles} titles from ${result.totalFiles} files.`,
        'success'
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        get().pushToast('Scan paused. You can resume anytime.', 'info');
      } else {
        const msg = err instanceof Error ? err.message : 'Scan failed.';
        set((s) => ({
          scan: { ...s.scan, active: false, stage: 'error', error: msg },
        }));
        get().pushToast(msg, 'error');
      }
    } finally {
      activeAbortController = null;
    }
  },

  cancelScan: () => {
    activeAbortController?.abort();
  },

  playRequest: null,
  openPlaySheet: (req) => set({ playRequest: req }),
  closePlaySheet: () => set({ playRequest: null }),

  manualMatchRequest: null,
  openManualMatch: (req) => set({ manualMatchRequest: req }),
  closeManualMatch: () => set({ manualMatchRequest: null }),

  pendingWatchPrompt: null,
  setPendingWatchPrompt: (prompt) => set({ pendingWatchPrompt: prompt }),

  sortBy: 'recent',
  setSortBy: (sortBy) => set({ sortBy }),
  filters: DEFAULT_FILTERS,
  setFilters: (filters) => set({ filters }),
  resetFilters: () => set({ filters: DEFAULT_FILTERS }),

  toasts: [],
  pushToast: (message, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
