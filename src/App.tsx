import React, { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { initAuth } from './auth/firebaseAuth';
import { getSettings } from './db/schema';
import { HomePage } from './pages/HomePage';
import { LibraryGridPage } from './pages/LibraryGridPage';
import { NeedsMatchPage } from './pages/NeedsMatchPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupPage } from './pages/SetupPage';
import { TitleDetailPage } from './pages/TitleDetailPage';
import { useAppStore } from './state/store';
import { AppShell } from './ui/AppShell';

const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;

export default function App() {
  const setAuthState = useAppStore((s) => s.setAuthState);
  const startScan = useAppStore((s) => s.startScan);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setAuthState({ user, needsAuth: false });
        // Auto-rescan if last scan is older than 24 hours and user is online
        getSettings().then((settings) => {
          if (
            navigator.onLine &&
            settings.rootFolderId &&
            settings.lastScanAt &&
            Date.now() - settings.lastScanAt > TWENTY_FOUR_HOURS
          ) {
            startScan();
          }
        });
      },
      (user) => {
        setAuthState({ user, needsAuth: true });
      }
    );

    return () => unsubscribe();
  }, [setAuthState, startScan]);

  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/movies" element={<LibraryGridPage mode="movie" />} />
          <Route path="/tv" element={<LibraryGridPage mode="tv" />} />
          <Route path="/anime" element={<LibraryGridPage mode="anime" />} />
          <Route path="/favorites" element={<LibraryGridPage mode="favorites" />} />
          <Route path="/recent" element={<LibraryGridPage mode="recent" />} />
          <Route path="/watchlist" element={<LibraryGridPage mode="watchlist" />} />
          <Route path="/title/:id" element={<TitleDetailPage />} />
          <Route path="/needs-match" element={<NeedsMatchPage />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
