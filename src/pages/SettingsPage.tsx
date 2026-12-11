import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  AlertTriangle,
  Check,
  Download,
  Folder,
  KeyRound,
  LogOut,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ensureToken, googleSignIn, logout } from '../auth/firebaseAuth';
import {
  clearEntireLibrary,
  clearMetadataCache,
  db,
  exportBackupJson,
  getSettings,
  importBackupJson,
  updateSettings,
} from '../db/schema';
import { probeStreamUrl } from '../drive/client';
import { benchmarkFolderTreeText } from '../drive/scanner';
import { testTmdbToken } from '../match/tmdb';
import { PLAYER_OPTIONS } from '../play/intent';
import { invalidateSearchIndex } from '../search/searchIndex';
import { useAppStore } from '../state/store';
import { GoogleSignInButton } from '../ui/GoogleSignInButton';
import { formatRelativeDate } from '../utils/format';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const needsAuth = useAppStore((s) => s.needsAuth);
  const isLoggingIn = useAppStore((s) => s.isLoggingIn);
  const setAuthState = useAppStore((s) => s.setAuthState);
  const scan = useAppStore((s) => s.scan);
  const startScan = useAppStore((s) => s.startScan);
  const pushToast = useAppStore((s) => s.pushToast);

  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const counts = useLiveQuery(async () => {
    const [titles, files, needsMatch, overrides] = await Promise.all([
      db.titles.count(),
      db.files.count(),
      db.titles
        .filter((t) => t.matchConfidence === 'unmatched' || t.matchConfidence === 'low_confidence')
        .count(),
      db.overrides.count(),
    ]);
    return { titles, files, needsMatch, overrides };
  }, []);

  const [tmdbInput, setTmdbInput] = useState('');
  const [tmdbMsg, setTmdbMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingTmdb, setTestingTmdb] = useState(false);

  // Phase 0 Diagnostics state
  const [probeStatus, setProbeStatus] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [benchResult, setBenchResult] = useState<ReturnType<typeof benchmarkFolderTreeText> | null>(
    null
  );
  const [confirmReset, setConfirmReset] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getSettings().then((s) => {
      if (s.tmdbToken) setTmdbInput(s.tmdbToken);
    });
  }, []);

  const handleSignIn = async () => {
    setAuthState({ isLoggingIn: true });
    try {
      const session = await googleSignIn();
      setAuthState({ user: session.user, needsAuth: false });
      pushToast(`Signed in as ${session.user.email}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Sign-in failed.', 'error');
    } finally {
      setAuthState({ isLoggingIn: false });
    }
  };

  const handleSignOut = async () => {
    await logout();
    setAuthState({ user: null, needsAuth: true });
    pushToast('Signed out of Google Drive.');
  };

  const handleSaveTmdb = async () => {
    if (!tmdbInput.trim()) return;
    setTestingTmdb(true);
    const res = await testTmdbToken(tmdbInput.trim());
    setTmdbMsg({ ok: res.ok, text: res.message });
    setTestingTmdb(false);
    if (res.ok) {
      await updateSettings({ tmdbToken: tmdbInput.trim() });
      pushToast('TMDB token saved.', 'success');
    }
  };

  const handleExportBackup = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cinedrive-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    pushToast('Backup JSON downloaded.', 'success');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importBackupJson(text);
      pushToast(`Restored ${res.states} watch states and ${res.overrides} match overrides.`, 'success');
    } catch {
      pushToast('Invalid backup JSON file.', 'error');
    }
    e.target.value = '';
  };

  const handleProbeStream = async () => {
    setProbing(true);
    setProbeStatus(null);
    try {
      const firstVideo = await db.files.filter((f) => !f.isSubtitle).first();
      if (!firstVideo) {
        setProbeStatus('No indexed video files yet. Scan your Drive folder first.');
        setProbing(false);
        return;
      }
      const token = await ensureToken(300);
      const res = await probeStreamUrl(firstVideo.targetId || firstVideo.id, token);
      setProbeStatus(`${firstVideo.name}: ${res.message}`);
    } catch (err) {
      setProbeStatus(err instanceof Error ? err.message : 'Stream probe failed.');
    } finally {
      setProbing(false);
    }
  };

  const handleRunParserBenchmark = async () => {
    try {
      const res = await fetch('/assets/aistudio/Movies_Tv_Folder_Tree_d076513d.txt');
      if (!res.ok) throw new Error('Could not load sample folder tree file.');
      const text = await res.text();
      setBenchResult(benchmarkFolderTreeText(text));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Benchmark failed.', 'error');
    }
  };

  return (
    <div className="px-5 md:px-10 py-6 md:py-8 max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage your Google Drive connection, playback preferences, backups, and diagnostics.
        </p>
      </div>

      {/* Account */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6">
        <h2 className="font-display text-base font-semibold text-white">Google Drive Account</h2>
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {needsAuth ? (
            <>
              <p className="text-sm text-slate-400">
                Sign in to scan your Drive folder or stream videos to external players.
              </p>
              <GoogleSignInButton onClick={handleSignIn} loading={isLoggingIn} />
            </>
          ) : (
            <>
              <div>
                <p className="text-sm font-medium text-white">{user?.displayName || 'Signed in'}</p>
                <p className="text-xs text-slate-400">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-slate-200 hover:bg-white/[0.12] inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign out</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* Library & Drive Folder */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">Drive Media Folder</h2>
            <p className="mt-1 text-sm text-slate-300 flex items-center gap-2">
              <Folder className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{settings?.rootFolderName || 'Not configured'}</span>
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {counts?.titles ?? 0} titles · {counts?.files ?? 0} files · Last scanned:{' '}
              {formatRelativeDate(settings?.lastScanAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={scan.active}
              onClick={() => startScan()}
              className="min-h-[42px] px-4 rounded-xl bg-white text-[#080B12] text-xs font-semibold inline-flex items-center gap-2 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scan.active ? 'animate-spin' : ''}`} />
              <span>{scan.active ? 'Scanning...' : 'Rescan Now'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/setup')}
              className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white hover:bg-white/[0.12] cursor-pointer"
            >
              Change Folder
            </button>
          </div>
        </div>

        {(counts?.needsMatch ?? 0) > 0 && (
          <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-sm text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{counts?.needsMatch} titles need manual metadata verification</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/needs-match')}
              className="min-h-[38px] px-3.5 rounded-lg bg-amber-400/15 text-amber-300 text-xs font-semibold hover:bg-amber-400/25 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Wrench className="w-3.5 h-3.5" />
              Review
            </button>
          </div>
        )}
      </section>

      {/* Preferred External Player */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6">
        <h2 className="font-display text-base font-semibold text-white">Preferred Video Player</h2>
        <p className="mt-1 text-xs text-slate-400">
          Highlighted at the top of the Play sheet on your Samsung Tab S9 FE+.
        </p>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {PLAYER_OPTIONS.map((p) => {
            const active = (settings?.preferredPlayer || 'chooser') === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  updateSettings({ preferredPlayer: p.id });
                  pushToast(`Preferred player set to ${p.name}`);
                }}
                className={`min-h-[52px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-400/12 border-amber-400/60 text-white'
                    : 'bg-[#080B12]/60 border-white/[0.07] text-slate-300 hover:border-white/20'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{p.name}</p>
                  <p className="text-xs text-slate-400 truncate">{p.subtitle}</p>
                </div>
                {active && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* TMDB Token */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6">
        <h2 className="font-display text-base font-semibold text-white">TMDB API Credentials</h2>
        <p className="mt-1 text-xs text-slate-400">
          Paste your TMDB v4 Read Access Token or v3 API key. Stored locally in IndexedDB only.
        </p>
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={tmdbInput}
              onChange={(e) => {
                setTmdbInput(e.target.value);
                setTmdbMsg(null);
              }}
              placeholder="TMDB Read Access Token or API Key"
              className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#080B12] border border-white/10 text-sm text-white font-mono focus:outline-none focus:border-amber-400"
            />
          </div>
          <button
            type="button"
            disabled={testingTmdb}
            onClick={handleSaveTmdb}
            className="h-11 px-5 rounded-xl bg-white text-[#080B12] text-xs font-semibold hover:bg-slate-100 cursor-pointer shrink-0 disabled:opacity-50"
          >
            {testingTmdb ? 'Verifying...' : 'Verify & Save'}
          </button>
        </div>
        {tmdbMsg && (
          <p className={`mt-2 text-xs ${tmdbMsg.ok ? 'text-amber-400' : 'text-red-400'}`}>
            {tmdbMsg.text}
          </p>
        )}
      </section>

      {/* Backup, Cache & Storage */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-white">Backup & Local Cache</h2>
        <p className="text-xs text-slate-400">
          Export or restore your Favorites, Watchlist, watched episodes, and {counts?.overrides ?? 0} manual metadata overrides as JSON.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleExportBackup}
            className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white hover:bg-white/[0.12] inline-flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Backup JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white hover:bg-white/[0.12] inline-flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Import Backup JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportBackup}
            className="hidden"
          />

          <button
            type="button"
            onClick={async () => {
              await clearMetadataCache();
              pushToast('Cleared TMDB/AniList metadata cache.');
            }}
            className="min-h-[42px] px-4 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-medium text-slate-300 hover:bg-white/[0.1] cursor-pointer"
          >
            Clear Metadata Cache
          </button>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-[42px] px-4 rounded-xl bg-red-500/10 border border-red-500/25 text-xs font-medium text-red-300 hover:bg-red-500/20 inline-flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear Indexed Library</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await clearEntireLibrary();
                  invalidateSearchIndex();
                  setConfirmReset(false);
                  pushToast('Cleared local library index. Your Google Drive files are untouched.');
                }}
                className="min-h-[42px] px-4 rounded-xl bg-red-600 text-xs font-semibold text-white cursor-pointer"
              >
                Confirm Clear Local Index
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[42px] px-3 rounded-xl bg-white/[0.06] text-xs text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Phase 0 Diagnostics (Spikes S2 & S6) */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-amber-400" />
          <h2 className="font-display text-base font-semibold text-white">
            Playback & Parser Diagnostics
          </h2>
        </div>
        <p className="text-xs text-slate-400">
          Verify direct Drive byte-range streaming on your tablet or benchmark the parser against your Movies/TV folder tree.
        </p>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={probing || needsAuth}
            onClick={handleProbeStream}
            className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white hover:bg-white/[0.12] inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <Play className="w-3.5 h-3.5 text-amber-400" />
            <span>{probing ? 'Probing Drive...' : 'Test Drive Stream URL'}</span>
          </button>

          <button
            type="button"
            onClick={handleRunParserBenchmark}
            className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white hover:bg-white/[0.12] cursor-pointer"
          >
            Run Folder Tree Parser Test
          </button>
        </div>

        {probeStatus && (
          <p className="p-3 rounded-xl bg-[#080B12] border border-white/[0.07] font-mono text-xs text-slate-200">
            {probeStatus}
          </p>
        )}

        {benchResult && (
          <div className="p-4 rounded-xl bg-[#080B12] border border-white/[0.07] space-y-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-200">
              <span>Videos: {benchResult.totalVideos}</span>
              <span>Movies: {benchResult.movies}</span>
              <span>TV: {benchResult.tv}</span>
              <span>Anime: {benchResult.anime}</span>
              <span className="text-amber-400">Unclassified: {benchResult.unclassified}</span>
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-white/[0.05] text-[11px] font-mono">
              {benchResult.samples.slice(0, 15).map((s, idx) => (
                <div key={idx} className="py-1.5 flex items-center justify-between gap-3">
                  <span className="text-slate-300 truncate">{s.parsed.title}</span>
                  <span className="text-slate-500 shrink-0">
                    {[
                      s.parsed.kind.toUpperCase(),
                      s.parsed.year,
                      s.parsed.tags.resolution,
                      s.parsed.tags.audio[0],
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* About & Required TMDB / AniList Attribution */}
      <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-white">About & Attribution</h2>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="px-3.5 py-2 rounded-lg bg-[#032541] border border-[#01B4E4]/30 inline-flex items-center gap-2 shrink-0 w-fit">
            <span className="font-display font-bold text-sm tracking-wider bg-gradient-to-r from-[#90CEA1] to-[#01B4E4] bg-clip-text text-transparent">
              TMDB
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            This product uses the TMDB API but is not endorsed or certified by TMDB. Anime metadata and cover artwork are provided via the AniList GraphQL API.
          </p>
        </div>
      </section>
    </div>
  );
};
