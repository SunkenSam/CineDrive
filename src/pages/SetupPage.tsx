import React, { useEffect, useState } from 'react';
import {
  Check,
  Folder,
  KeyRound,
  Link2,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { googleSignIn } from '../auth/firebaseAuth';
import { getSettings, updateSettings } from '../db/schema';
import {
  DriveFolderItem,
  extractFolderId,
  getFolderMetadata,
  listMyDriveRootFolders,
  listSharedFolders,
} from '../drive/client';
import { testTmdbToken } from '../match/tmdb';
import { useAppStore } from '../state/store';
import { GoogleSignInButton } from '../ui/GoogleSignInButton';

export const SetupPage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const needsAuth = useAppStore((s) => s.needsAuth);
  const isLoggingIn = useAppStore((s) => s.isLoggingIn);
  const setAuthState = useAppStore((s) => s.setAuthState);
  const startScan = useAppStore((s) => s.startScan);
  const scan = useAppStore((s) => s.scan);
  const pushToast = useAppStore((s) => s.pushToast);

  const [sharedFolders, setSharedFolders] = useState<DriveFolderItem[]>([]);
  const [myFolders, setMyFolders] = useState<DriveFolderItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderTab, setFolderTab] = useState<'shared' | 'mydrive'>('shared');

  const [folderLink, setFolderLink] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [selectedFolderName, setSelectedFolderName] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);

  const [tmdbToken, setTmdbToken] = useState('');
  const [tmdbStatus, setTmdbStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingTmdb, setTestingTmdb] = useState(false);

  useEffect(() => {
    getSettings().then((s) => {
      if (s.rootFolderId) setSelectedFolderId(s.rootFolderId);
      if (s.rootFolderName) setSelectedFolderName(s.rootFolderName);
      if (s.tmdbToken) {
        setTmdbToken(s.tmdbToken);
        setTmdbStatus({ ok: true, message: 'TMDB token saved.' });
      }
    });
  }, []);

  const loadFolders = async () => {
    setLoadingFolders(true);
    setFolderError(null);
    try {
      const [shared, mine] = await Promise.all([
        listSharedFolders(),
        listMyDriveRootFolders(),
      ]);
      setSharedFolders(shared);
      setMyFolders(mine);
      if (shared.length === 0 && mine.length > 0) {
        setFolderTab('mydrive');
      }
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : 'Unable to load Drive folders.');
    } finally {
      setLoadingFolders(false);
    }
  };

  useEffect(() => {
    if (!needsAuth) {
      loadFolders();
    }
  }, [needsAuth]);

  const handleSignIn = async () => {
    setAuthState({ isLoggingIn: true });
    try {
      const session = await googleSignIn();
      setAuthState({ user: session.user, needsAuth: false });
      pushToast(`Signed in as ${session.user.email}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Google sign-in failed.', 'error');
    } finally {
      setAuthState({ isLoggingIn: false });
    }
  };

  const handleSelectFolder = async (folder: DriveFolderItem) => {
    setSelectedFolderId(folder.id);
    setSelectedFolderName(folder.name);
    setFolderError(null);
    await updateSettings({ rootFolderId: folder.id, rootFolderName: folder.name });
  };

  const handleUseFolderLink = async () => {
    const id = extractFolderId(folderLink);
    if (!id) {
      setFolderError('Paste a valid Google Drive folder URL (/folders/...) or folder ID.');
      return;
    }
    setFolderError(null);
    try {
      const meta = await getFolderMetadata(id);
      await handleSelectFolder(meta);
      pushToast(`Selected folder "${meta.name}"`, 'success');
    } catch {
      // Allow saving even if metadata check failed due to shortcut permissions
      setSelectedFolderId(id);
      setSelectedFolderName('Shared Media Folder');
      await updateSettings({ rootFolderId: id, rootFolderName: 'Shared Media Folder' });
      pushToast('Folder ID saved.', 'success');
    }
  };

  const handleVerifyTmdb = async () => {
    if (!tmdbToken.trim()) {
      setTmdbStatus({ ok: false, message: 'Paste your TMDB Read Access Token or v3 API Key.' });
      return;
    }
    setTestingTmdb(true);
    const res = await testTmdbToken(tmdbToken.trim());
    setTmdbStatus(res);
    setTestingTmdb(false);
    if (res.ok) {
      await updateSettings({ tmdbToken: tmdbToken.trim() });
      pushToast('TMDB token verified and saved.', 'success');
    }
  };

  const handleStartFirstScan = async () => {
    if (!selectedFolderId) {
      pushToast('Choose your Google Drive folder first.', 'error');
      return;
    }
    if (tmdbToken.trim()) {
      await updateSettings({ tmdbToken: tmdbToken.trim() });
    }
    await updateSettings({ rootFolderId: selectedFolderId, rootFolderName: selectedFolderName || 'Drive Library' });
    navigate('/');
    startScan();
  };

  const visibleFolders = folderTab === 'shared' ? sharedFolders : myFolders;

  return (
    <div className="max-w-3xl mx-auto px-5 md:px-8 py-8 md:py-12">
      <div className="mb-8">
        <p className="text-xs font-medium text-amber-400">First-Time Setup</p>
        <h1 className="mt-1 font-display text-3xl md:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
          Connect your Google Drive library
        </h1>
        <p className="mt-2.5 text-sm md:text-base text-slate-400 max-w-2xl leading-relaxed">
          CineDrive indexes only the movies, TV shows, and anime inside your chosen Drive folder, stores posters and episode metadata locally for offline browsing, and hands raw video streams directly to VLC, MX Player, Kodi, or mpv.
        </p>
      </div>

      <div className="space-y-6">
        {/* Step 1: Google Drive Sign-In */}
        <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                01. Sign in with Google Drive
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Read-only access. CineDrive never modifies, renames, or deletes any files in your Drive.
              </p>
            </div>
            {!needsAuth && user && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 shrink-0">
                <Check className="w-4 h-4" />
                Connected
              </span>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-4">
            {needsAuth ? (
              <GoogleSignInButton onClick={handleSignIn} loading={isLoggingIn} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 w-full p-3.5 rounded-xl bg-[#080B12] border border-white/[0.07]">
                <div className="flex items-center gap-3 min-w-0">
                  <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {user?.displayName || 'Google Account'}
                    </p>
                    <p className="text-xs text-slate-400 truncate">{user?.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 bg-white/[0.05] hover:bg-white/[0.1] cursor-pointer"
                >
                  Switch account
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Step 2: Choose Root Folder */}
        <section
          className={`rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6 transition-opacity ${
            needsAuth ? 'opacity-50 pointer-events-none' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                02. Choose your media folder
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Pick a folder shared with you (e.g. Movies/TV) or paste a Google Drive folder link.
              </p>
            </div>
            {selectedFolderId && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 shrink-0">
                <Check className="w-4 h-4" />
                {selectedFolderName || 'Selected'}
              </span>
            )}
          </div>

          {/* Folder Tabs + Refresh */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#080B12] border border-white/[0.07]">
              <button
                type="button"
                onClick={() => setFolderTab('shared')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  folderTab === 'shared'
                    ? 'bg-[#192136] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Shared with me ({sharedFolders.length})
              </button>
              <button
                type="button"
                onClick={() => setFolderTab('mydrive')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  folderTab === 'mydrive'
                    ? 'bg-[#192136] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                My Drive ({myFolders.length})
              </button>
            </div>

            <button
              type="button"
              onClick={loadFolders}
              disabled={loadingFolders}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFolders ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {/* Folder List */}
          <div className="mt-3 max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {loadingFolders ? (
              <div className="space-y-2 py-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-12 rounded-xl bg-white/[0.04] animate-pulse" />
                ))}
              </div>
            ) : visibleFolders.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">
                No folders found in this view. Paste a Drive folder link below instead.
              </p>
            ) : (
              visibleFolders.map((folder) => {
                const active = folder.id === selectedFolderId;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => handleSelectFolder(folder)}
                    className={`w-full min-h-[48px] flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-400/12 border-amber-400/60 text-white'
                        : 'bg-[#080B12]/70 border-white/[0.06] text-slate-200 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Folder className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                      <span className="text-sm font-medium truncate">{folder.name}</span>
                    </div>
                    {active && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Paste Folder URL / ID */}
          <div className="mt-4 pt-4 border-t border-white/[0.06]">
            <label className="block text-xs font-medium text-slate-400 mb-2">
              Or paste a Google Drive folder link / ID
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={folderLink}
                  onChange={(e) => setFolderLink(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#080B12] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              <button
                type="button"
                onClick={handleUseFolderLink}
                className="h-11 px-4 rounded-xl bg-white/[0.08] text-sm font-medium text-white hover:bg-white/[0.14] whitespace-nowrap cursor-pointer"
              >
                Use Folder
              </button>
            </div>
            {folderError && <p className="mt-2 text-xs text-red-400">{folderError}</p>}
          </div>
        </section>

        {/* Step 3: TMDB Token */}
        <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                03. Add TMDB API token
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Used to fetch posters, cast, ratings, and episode stills for Movies & TV shows. Anime uses AniList automatically (no key required). Stored only in your browser.
              </p>
            </div>
            {tmdbStatus?.ok && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 shrink-0">
                <Check className="w-4 h-4" />
                Verified
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={tmdbToken}
                onChange={(e) => {
                  setTmdbToken(e.target.value);
                  setTmdbStatus(null);
                }}
                placeholder="Paste TMDB Read Access Token (v4) or API Key (v3)"
                className="w-full h-11 pl-10 pr-3 rounded-xl bg-[#080B12] border border-white/10 text-sm text-white font-mono placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              type="button"
              onClick={handleVerifyTmdb}
              disabled={testingTmdb}
              className="h-11 px-5 rounded-xl bg-white/[0.08] text-sm font-medium text-white hover:bg-white/[0.14] whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {testingTmdb ? 'Testing...' : 'Verify Token'}
            </button>
          </div>
          {tmdbStatus && (
            <p className={`mt-2 text-xs ${tmdbStatus.ok ? 'text-amber-400' : 'text-red-400'}`}>
              {tmdbStatus.message}
            </p>
          )}
        </section>

        {/* Step 4: Start Scan */}
        <section className="rounded-2xl bg-[#0E131F] border border-white/[0.08] p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              04. Scan & Build Library
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Indexes all videos recursively, parses seasons and codecs, and downloads artwork locally.
            </p>
          </div>
          <button
            type="button"
            disabled={needsAuth || !selectedFolderId || scan.active}
            onClick={handleStartFirstScan}
            className="min-h-[48px] px-6 py-3 rounded-xl bg-white text-[#080B12] font-semibold text-sm inline-flex items-center gap-2 hover:bg-slate-100 active:scale-[0.99] transition-all disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-[#080B12]" />
            <span>{scan.active ? 'Scanning...' : 'Start First Scan'}</span>
          </button>
        </section>
      </div>
    </div>
  );
};
