export type IntelCategory = 'tech' | 'ai' | 'finance';
export type IntelSourceId = 'github_trending' | 'hacker_news' | 'ai_frontier' | 'finance_major';
export type IntelSyncMode = 'all' | 'sources' | 'briefing' | IntelSourceId;

export interface IntelItem {
  id: string;
  dateKey: string;
  category: IntelCategory;
  sourceId: string;
  sourceName: string;
  title: string;
  titleZh: string;
  summary: string;
  url: string;
  score: number;
  metricLabel: string;
  important: boolean;
  matchedKeywords: string[];
  publishedAt: string;
  fetchedAt: string;
}

export interface IntelBriefingHighlight {
  category: IntelCategory;
  text: string;
  itemId: string;
  url: string;
}

export interface IntelBriefing {
  dateKey: string;
  mode: 'llm' | 'rules';
  headline: string;
  highlights: IntelBriefingHighlight[];
  model: string;
  generatedAt: string;
}

export interface IntelPublicSource {
  id: string;
  name: string;
  category: string;
  enabled: boolean;
  status: 'ok' | 'error' | 'idle';
  lastOkAt: string;
}

export interface IntelPublicPayload {
  date: string;
  availableDates: string[];
  briefing: IntelBriefing | null;
  items: IntelItem[];
  categoryCounts: Record<IntelCategory, number>;
  lastSyncAt: string;
  sources: IntelPublicSource[];
  focusKeywords: string[];
}

export interface IntelHomePreview {
  enabled: boolean;
  date: string;
  totalCount: number;
  headline: string;
  topItemTitle: string;
  topItemCategory: string;
  briefingMode: string;
  lastSyncAt: string;
}

interface IntelConfig {
  enabledSources: Record<string, boolean>;
  categoryLimits: Record<IntelCategory, number>;
  focusKeywords: string[];
  muteKeywords: string[];
  showOnHome: boolean;
  syncIntervalMinutes: number;
  llmBaseUrl: string;
  llmModel: string;
}

export interface IntelAdminConfigView extends IntelConfig {
  llmApiKeyMasked: string;
  llmApiKeyConfigured: boolean;
  llmKeySource: 'db' | 'env' | '';
  llmEnabled: boolean;
}

export interface IntelConfigUpdate extends IntelConfig {
  llmApiKey?: string;
  clearLlmApiKey?: boolean;
}

export interface IntelSourceStatus extends IntelPublicSource {
  id: IntelSourceId;
  lastSyncAt: string;
  itemCount: number;
  lastError: string;
  consecutiveFailures: number;
}

export interface IntelAdminOverview {
  config: IntelAdminConfigView;
  sources: IntelSourceStatus[];
  latestDate: string;
  availableDates: string[];
  totalArchivedItems: number;
  latestBriefing: IntelBriefing | null;
  lastSyncAt: string;
  syncing: boolean;
}

export interface IntelLLMTestResult {
  latencyMs: number;
  model: string;
}
