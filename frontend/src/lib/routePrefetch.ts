import { api } from './api';
import { changelogIntent, loadChangelogPage } from './changelogRoute';
import { etfApi } from './etfApi';
import { intelApi } from './intelApi';

function saveData(): boolean {
  return Boolean(
    typeof navigator !== 'undefined' &&
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  );
}

export function loadHomePage() {
  return import('../pages/HomePage').then((m) => ({ default: m.HomePage }));
}

export function loadFundsPage() {
  return import('../pages/FundsPage').then((m) => ({ default: m.FundsPage }));
}

export function loadStocksPage() {
  return import('../pages/StocksPage').then((m) => ({ default: m.StocksPage }));
}

export function loadSuperinvestor13F() {
  return import('../components/stocks/Superinvestor13F').then((m) => ({
    default: m.Superinvestor13F,
  }));
}

export function loadSupplyChainMap() {
  return import('../components/stocks/SupplyChainMap').then((m) => ({
    default: m.SupplyChainMap,
  }));
}

export function loadStockXRay() {
  return import('../components/stocks/StockXRay').then((m) => ({ default: m.StockXRay }));
}

export function loadRadarPage() {
  return import('../pages/RadarPage').then((m) => ({ default: m.RadarPage }));
}

export function loadEtfPage() {
  return import('../pages/EtfPage').then((m) => ({ default: m.EtfPage }));
}

export function loadIntelPage() {
  return import('../pages/IntelPage').then((m) => ({ default: m.IntelPage }));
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

export function loadMarkdownRenderer() {
  return import('../components/notes/MarkdownRenderer').then((m) => ({
    default: m.MarkdownRenderer,
  }));
}

export function loadLabPage() {
  return import('../pages/LabPage');
}

export function loadVisitorGlobe() {
  return import('../components/lab/VisitorGlobe').then((m) => ({ default: m.VisitorGlobe }));
}

export function loadNdxTimeMachine() {
  return import('../components/lab/NdxTimeMachine').then((m) => ({ default: m.NdxTimeMachine }));
}

export function loadLiquidGlassStudio() {
  return import('../components/lab/LiquidGlassStudio').then((m) => ({
    default: m.LiquidGlassStudio,
  }));
}

export function loadKlineTrainer() {
  return import('../components/lab/KlineTrainer').then((m) => ({ default: m.KlineTrainer }));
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

export function prefetchStocksTab(
  tab?: string | null,
  options?: { symbol?: string | null; peers?: string | null }
) {
  if (saveData()) return;
  if (tab === 'chain') {
    void loadSupplyChainMap().catch(() => {});
    void api.prefetchStocksChains();
    void api.prefetchStocksEarnings();
    return;
  }
  if (tab === 'xray') {
    void loadStockXRay().catch(() => {});
    const peerList = (options?.peers || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (peerList.length >= 2) {
      void api.prefetchStockComparison(peerList);
    } else {
      const sym = options?.symbol?.trim() || peerList[0] || 'sh600519';
      void api.prefetchStockXRay(sym);
    }
    return;
  }
  void loadSuperinvestor13F().catch(() => {});
  void api.prefetchStocks13F();
}

export function prefetchStocksRoute(
  tab?: string | null,
  options?: { symbol?: string | null; peers?: string | null }
) {
  if (saveData()) return;
  void loadStocksPage().catch(() => {});
  prefetchStocksTab(tab, options);
}

export function prefetchRadarRoute() {
  if (saveData()) return;
  void loadRadarPage().catch(() => {});
  void api.prefetchRadar();
}

export function prefetchEtfRoute() {
  if (saveData()) return;
  void loadEtfPage().catch(() => {});
  etfApi.prefetch();
}

export function prefetchIntelRoute() {
  if (saveData()) return;
  void loadIntelPage().catch(() => {});
  void intelApi.prefetch();
}

export function prefetchNotesRoute() {
  if (saveData()) return;
  void loadNotesPage().catch(() => {});
  void api.prefetchNotes();
}

export function prefetchNoteDetailRoute(slug: string) {
  if (!slug || saveData()) return;
  void loadNoteDetailPage().catch(() => {});
  void loadMarkdownRenderer().catch(() => {});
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
  void loadMarkdownRenderer().catch(() => {});
  void api.prefetchProject(slug);
}

export function prefetchLabTab(tab?: string | null) {
  if (saveData()) return;
  if (tab === 'ndx') {
    void loadNdxTimeMachine().catch(() => {});
    void api.prefetchNdxHistory();
  } else if (tab === 'glass') {
    void loadLiquidGlassStudio().catch(() => {});
  } else if (tab === 'kline') {
    void loadKlineTrainer().catch(() => {});
    void api.prefetchKlineStats();
    void api.prefetchKlineLeaderboard();
  } else {
    void loadVisitorGlobe().catch(() => {});
    void api.prefetchVisitorGlobe();
  }
}

export function prefetchLabRoute(tab?: string | null) {
  if (saveData()) return;
  void loadLabPage().catch(() => {});
  prefetchLabTab(tab);
}

function makeIntent(fn: () => void) {
  return {
    onPointerEnter: fn,
    onFocus: fn,
  };
}

export const homeIntent = makeIntent(() => {
  if (!saveData()) void loadHomePage().catch(() => {});
});
export const fundsIntent = makeIntent(prefetchFundsRoute);
export const stocksIntent = makeIntent(() => prefetchStocksRoute('13f'));
export const stocksChainIntent = makeIntent(() => prefetchStocksRoute('chain'));
export const stocksXRayDefaultIntent = makeIntent(() => prefetchStocksRoute('xray'));
export const radarIntent = makeIntent(prefetchRadarRoute);
export const etfIntent = makeIntent(prefetchEtfRoute);
export const intelIntent = makeIntent(prefetchIntelRoute);
export const notesIntent = makeIntent(prefetchNotesRoute);
export const projectsIntent = makeIntent(prefetchProjectsRoute);
export const labIntent = makeIntent(() => prefetchLabRoute());
export const labGlobeIntent = makeIntent(() => prefetchLabRoute('globe'));
export const labNdxIntent = makeIntent(() => prefetchLabRoute('ndx'));
export const labGlassIntent = makeIntent(() => prefetchLabRoute('glass'));
export const labKlineIntent = makeIntent(() => prefetchLabRoute('kline'));

export function stockXRayIntent(symbol: string) {
  const trigger = () => prefetchStocksRoute('xray', { symbol });
  return { onPointerEnter: trigger, onFocus: trigger };
}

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
    case '/':
      return homeIntent;
    case '/funds':
      return fundsIntent;
    case '/stocks':
    case '/stocks?tab=13f':
      return stocksIntent;
    case '/stocks?tab=chain':
      return stocksChainIntent;
    case '/stocks?tab=xray':
      return stocksXRayDefaultIntent;
    case '/radar':
      return radarIntent;
    case '/etf':
      return etfIntent;
    case '/intel':
      return intelIntent;
    case '/notes':
      return notesIntent;
    case '/projects':
      return projectsIntent;
    case '/lab':
      return labIntent;
    case '/lab?tab=globe':
      return labGlobeIntent;
    case '/lab?tab=ndx':
      return labNdxIntent;
    case '/lab?tab=glass':
      return labGlassIntent;
    case '/lab?tab=kline':
      return labKlineIntent;
    case '/changelog':
      return changelogIntent;
    default:
      return undefined;
  }
}

export { changelogIntent, loadChangelogPage };
