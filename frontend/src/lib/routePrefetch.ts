import { api } from './api';
import { changelogIntent, loadChangelogPage } from './changelogRoute';

function saveData(): boolean {
  return Boolean(
    typeof navigator !== 'undefined' &&
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  );
}

export function loadFundsPage() {
  return import('../pages/FundsPage').then((m) => ({ default: m.FundsPage }));
}

export function loadStocksPage() {
  return import('../pages/StocksPage').then((m) => ({ default: m.StocksPage }));
}

export function loadRadarPage() {
  return import('../pages/RadarPage').then((m) => ({ default: m.RadarPage }));
}

export function loadNotesPage() {
  return import('../pages/NotesPage').then((m) => ({ default: m.NotesPage }));
}

export function loadNoteDetailPage() {
  return import('../pages/NoteDetailPage').then((m) => ({ default: m.NoteDetailPage }));
}

export function loadProjectsPage() {
  return import('../pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage }));
}

export function loadProjectDetailPage() {
  return import('../pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage }));
}

export function loadLabPage() {
  return import('../pages/LabPage');
}

export function loadMonochromeField() {
  return import('../components/three/MonochromeField').then((m) => ({
    default: m.MonochromeField,
  }));
}

export function prefetchMonochromeField() {
  if (saveData()) return;
  void loadMonochromeField().catch(() => {});
}

export function prefetchFundsRoute() {
  if (saveData()) return;
  void loadFundsPage().catch(() => {});
  void api.prefetchFunds();
}

export function prefetchStocksRoute() {
  if (saveData()) return;
  void loadStocksPage().catch(() => {});
  void api.prefetchStocks13F();
  void api.prefetchStocksChains();
}

export function prefetchRadarRoute() {
  if (saveData()) return;
  void loadRadarPage().catch(() => {});
  void api.prefetchRadar();
}

export function prefetchNotesRoute() {
  if (saveData()) return;
  void loadNotesPage().catch(() => {});
  void api.prefetchNotes();
}

export function prefetchNoteDetailRoute(slug: string) {
  if (!slug || saveData()) return;
  void loadNoteDetailPage().catch(() => {});
  void api.prefetchNote(slug);
}

export function prefetchProjectsRoute() {
  if (saveData()) return;
  void loadProjectsPage().catch(() => {});
  void api.prefetchProjects();
}

export function prefetchProjectDetailRoute(slug: string) {
  if (!slug || saveData()) return;
  void loadProjectDetailPage().catch(() => {});
  void api.prefetchProject(slug);
}

export function prefetchLabRoute(tab?: string | null) {
  if (saveData()) return;
  void loadLabPage().catch(() => {});
  if (tab === 'ndx') {
    void api.prefetchNdxHistory();
  } else if (tab === 'kline') {
    void api.prefetchKlineStats();
  } else if (!tab || tab === 'globe') {
    void api.prefetchVisitorGlobe();
  }
}

function makeIntent(fn: () => void) {
  return {
    onPointerEnter: fn,
    onFocus: fn,
  };
}

export const fundsIntent = makeIntent(prefetchFundsRoute);
export const stocksIntent = makeIntent(prefetchStocksRoute);
export const radarIntent = makeIntent(prefetchRadarRoute);
export const notesIntent = makeIntent(prefetchNotesRoute);
export const projectsIntent = makeIntent(prefetchProjectsRoute);
export const labIntent = makeIntent(() => prefetchLabRoute());
export const labGlobeIntent = makeIntent(() => prefetchLabRoute('globe'));

export function noteDetailIntent(slug: string) {
  const trigger = () => prefetchNoteDetailRoute(slug);
  return { onPointerEnter: trigger, onFocus: trigger };
}

export function projectDetailIntent(slug: string) {
  const trigger = () => prefetchProjectDetailRoute(slug);
  return { onPointerEnter: trigger, onFocus: trigger };
}

export function navRouteIntent(to: string) {
  switch (to) {
    case '/funds':
      return fundsIntent;
    case '/stocks':
      return stocksIntent;
    case '/radar':
      return radarIntent;
    case '/notes':
      return notesIntent;
    case '/projects':
      return projectsIntent;
    case '/lab':
      return labIntent;
    case '/lab?tab=kline':
      return makeIntent(() => prefetchLabRoute('kline'));
    case '/changelog':
      return changelogIntent;
    default:
      return undefined;
  }
}

export { changelogIntent, loadChangelogPage };
