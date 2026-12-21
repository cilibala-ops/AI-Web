import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { api, type SiteConfig } from './lib/api';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { HomePage } from './pages/HomePage';
import { FundsPage } from './pages/FundsPage';
import { NotesPage } from './pages/NotesPage';
import { NoteDetailPage } from './pages/NoteDetailPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';

export default function App() {
  const [site, setSite] = useState<SiteConfig | null>(null);

  useEffect(() => {
    api.getSite().then(setSite).catch(() => {});
  }, []);

  return (
    <BrowserRouter>
      <div className="flex min-h-screen flex-col bg-[#080808] text-[#F3F3EF]">
        <Navbar site={site} />
        <main className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage site={site} />} />
            <Route path="/funds" element={<FundsPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/notes/:slug" element={<NoteDetailPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/projects/:slug" element={<ProjectDetailPage />} />
          </Routes>
        </main>
        <Footer site={site} />
      </div>
    </BrowserRouter>
  );
}
