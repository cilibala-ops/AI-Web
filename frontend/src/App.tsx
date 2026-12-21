import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { api, type BootstrapPayload } from './lib/api';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { HomePage } from './pages/HomePage';

const FundsPage = lazy(() =>
  import('./pages/FundsPage').then((m) => ({ default: m.FundsPage }))
);
const NotesPage = lazy(() =>
  import('./pages/NotesPage').then((m) => ({ default: m.NotesPage }))
);
const NoteDetailPage = lazy(() =>
  import('./pages/NoteDetailPage').then((m) => ({ default: m.NoteDetailPage }))
);
const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const ProjectDetailPage = lazy(() =>
  import('./pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);

function PageFallback() {
  return (
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C] px-6 py-16 sm:px-10">
      <div className="h-40 animate-pulse bg-[#0E0E0E]" />
    </div>
  );
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);

  useEffect(() => {
    api.getBootstrap().then(setBootstrap).catch(() => {});
  }, []);

  const site = bootstrap?.site ?? null;

  return (
    <BrowserRouter>
      <div className="flex min-h-screen flex-col bg-[#080808] text-[#F3F3EF]">
        <Navbar site={site} />
        <main className="flex-1">
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<HomePage bootstrap={bootstrap} />} />
              <Route path="/funds" element={<FundsPage />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/notes/:slug" element={<NoteDetailPage />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/:slug" element={<ProjectDetailPage />} />
              <Route path="/admin" element={<AdminPage />} />
            </Routes>
          </Suspense>
        </main>
        <Footer site={site} />
      </div>
    </BrowserRouter>
  );
}
