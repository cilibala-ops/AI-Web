import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { api, readSWRCache, type BootstrapPayload } from './lib/api';
import { ThemeProvider } from './lib/theme';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { PageSkeleton, TopProgressBar } from './components/layout/MotionPrimitives';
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

function AnimatedRoutes({ bootstrap }: { bootstrap: BootstrapPayload | null }) {
  const { pathname } = useLocation();
  return (
    <div key={pathname} className="animate-page-enter">
      <Suspense fallback={<PageSkeleton />}>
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
    </div>
  );
}

export default function App() {
  // Hydrate immediately from localStorage SWR snapshot (0ms paint on revisit), then refresh live
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(() =>
    readSWRCache<BootstrapPayload>('bootstrap')
  );

  useEffect(() => {
    api.getBootstrap().then(setBootstrap).catch(() => {});
  }, []);

  const site = bootstrap?.site ?? null;

  return (
    <ThemeProvider>
      <BrowserRouter>
        <div className="flex min-h-screen flex-col bg-bg text-ink">
          <Navbar site={site} />
          <TopProgressBar />
          <main className="flex-1">
            <AnimatedRoutes bootstrap={bootstrap} />
          </main>
          <Footer site={site} />
        </div>
      </BrowserRouter>
    </ThemeProvider>
  );
}
