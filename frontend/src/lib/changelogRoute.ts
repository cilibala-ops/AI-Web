import { api } from './api';

export function loadChangelogPage() {
  return import('../pages/ChangelogPage').then((m) => ({ default: m.ChangelogPage }));
}

function saveData() {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

function prefetchChangelogPage() {
  if (saveData()) return;
  void loadChangelogPage().catch(() => {});
  void api.prefetchChangelog();
}

export const changelogIntent = {
  onPointerEnter: prefetchChangelogPage,
  onFocus: prefetchChangelogPage,
};

export function prefetchAdminChangelog() {
  if (!saveData()) void api.prefetchAdminChangelog();
}
