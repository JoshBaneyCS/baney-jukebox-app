import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './lib/app-context';
import { Header } from './components/Header';
import { Spinner } from './components/ui';
import { Landing } from './pages/Landing';
import { Tos } from './pages/Tos';
import { Nickname } from './pages/Nickname';
import { Search } from './pages/Search';
import { Queue } from './pages/Queue';
import { Admin } from './pages/Admin';
import { Tv } from './pages/Tv';

function GuestLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app">
      <Header />
      <div className="container">{children}</div>
      <footer className="footer">The host may approve, skip, or reject songs. Keep it family-friendly. ★</footer>
    </div>
  );
}

export default function App() {
  const { loading, error } = useApp();

  if (loading) {
    return (
      <div className="app" style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <div className="container center" style={{ paddingTop: 80 }}>
          <Spinner />
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="app">
        <div className="container" style={{ paddingTop: 60 }}>
          <div className="notice error">Couldn’t load the jukebox: {error}</div>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      {/* TV + Admin own their full-screen layouts. */}
      <Route path="/tv" element={<Tv />} />
      <Route path="/admin" element={<Admin />} />

      <Route path="/" element={<GuestLayout><Landing /></GuestLayout>} />
      <Route path="/rules" element={<GuestLayout><Tos /></GuestLayout>} />
      <Route path="/name" element={<GuestLayout><Nickname /></GuestLayout>} />
      <Route path="/search" element={<GuestLayout><Search /></GuestLayout>} />
      <Route path="/queue" element={<GuestLayout><Queue /></GuestLayout>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
