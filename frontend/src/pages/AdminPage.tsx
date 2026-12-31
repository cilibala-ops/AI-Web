import {
  ArrowUpRight,
  Check,
  Loader2,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AdminSidebar,
  type AdminTab,
  getAdminTabMeta,
  isAdminTab,
} from '../components/admin/AdminSidebar';
import { ThemeSwitcher } from '../components/layout/ThemeSwitcher';
import { WormholePanelGlass } from '../components/layout/WormholePanelGlass';
import {
  type AuthMe,
  api,
  DEFAULT_HOME_SECTIONS,
  type FundItem,
  formatCurrencyCompact,
  type HomeSections,
  type NoteMeta,
  type ProjectMeta,
  type SaveNotePayload,
  type SaveProjectPayload,
  type SiteConfig,
  setStoredAdminSecret,
} from '../lib/api';
import { loadMarkdownRenderer } from '../lib/routePrefetch';
import { isWormholeTheme, useTheme } from '../lib/theme';

const MarkdownRenderer = lazy(loadMarkdownRenderer);
const ChangelogPanel = lazy(() =>
  import('../components/admin/ChangelogPanel').then((m) => ({ default: m.ChangelogPanel }))
);
const RadarAdminPanel = lazy(() =>
  import('../components/admin/RadarAdminPanel').then((m) => ({ default: m.RadarAdminPanel }))
);
const IntelAdminPanel = lazy(() =>
  import('../components/admin/IntelAdminPanel').then((m) => ({ default: m.IntelAdminPanel }))
);
const EtfAdminPanel = lazy(() =>
  import('../components/admin/EtfAdminPanel').then((m) => ({ default: m.EtfAdminPanel }))
);
const ServerMonitorPanel = lazy(() =>
  import('../components/admin/ServerMonitorPanel').then((m) => ({ default: m.ServerMonitorPanel }))
);
const StocksAdminPanel = lazy(() =>
  import('../components/admin/StocksAdminPanel').then((m) => ({ default: m.StocksAdminPanel }))
);
const SubscribersPanel = lazy(() =>
  import('../components/admin/SubscribersPanel').then((m) => ({ default: m.SubscribersPanel }))
);
const VisitorsPanel = lazy(() =>
  import('../components/admin/VisitorsPanel').then((m) => ({ default: m.VisitorsPanel }))
);

const SIDEBAR_COLLAPSED_KEY = 'admin_sidebar_collapsed';
type CoreAdminTab = 'notes' | 'projects' | 'funds' | 'site';

function isCoreAdminTab(tab: AdminTab): tab is CoreAdminTab {
  return tab === 'notes' || tab === 'projects' || tab === 'funds' || tab === 'site';
}

function errorMessage(code: string | null, email: string | null): string {
  if (!code) return '';
  switch (code) {
    case 'forbidden':
      return `访问被拒绝：Google 账号 ${email || ''} 不在管理员白名单内。`;
    case 'google_not_configured':
      return '服务端尚未配置 Google OAuth（请在服务器 /opt/observatory/.env 填入 GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET 与 ALLOWED_GOOGLE_EMAILS）。';
    case 'invalid_state':
      return 'OAuth 校验状态已过期，请重新点击登录。';
    case 'token_exchange_failed':
      return 'Google 令牌交换失败，请检查客户端密钥或回调地址配置。';
    default:
      return `登录失败：${code}`;
  }
}

const emptyNote = (): SaveNotePayload => ({
  slug: '',
  title: '',
  date: new Date().toISOString().slice(0, 10),
  category: '随笔',
  tags: [],
  summary: '',
  related: [],
  featured: false,
  content: '## 标题\n\n在这里开始记录...',
});

const projectAccents = [
  ['mono', '单色'],
  ['cyan', '青色'],
  ['amber', '琥珀色'],
  ['violet', '紫色'],
] as const;

const emptyProject = (): SaveProjectPayload => ({
  slug: '',
  title: '',
  subtitle: '',
  date: new Date().toISOString().slice(0, 10),
  status: '运行中',
  accent: projectAccents[0][1],
  tags: [],
  summary: '',
  highlights: [],
  demoUrl: '',
  repoUrl: '',
  featured: true,
  content: '## 背景与架构\n\n在这里介绍项目亮点...',
});

const inputCls =
  'w-full border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none';
const monoInputCls =
  'w-full border border-line bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none';

export function AdminPage({ site }: { site?: SiteConfig | null }) {
  const { themeId } = useTheme();
  const wormhole = isWormholeTheme(themeId);
  const [searchParams, setSearchParams] = useSearchParams();
  const [auth, setAuth] = useState<AuthMe | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [secretInput, setSecretInput] = useState('');
  const [secretErr, setSecretErr] = useState('');

  const tabParam = searchParams.get('tab');
  const tab: AdminTab = isAdminTab(tabParam) ? tabParam : 'notes';
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<{
    id: number;
    type: 'ok' | 'error';
    message: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncingFunds, setSyncingFunds] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    tab: 'notes' | 'projects' | 'site';
    type: 'ok' | 'error';
    text: string;
    justSaved: boolean;
  } | null>(null);
  const justSavedTimerRef = useRef<number | null>(null);

  // Notes state
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const noteReqIdRef = useRef(0);
  const [editingNoteSlug, setEditingNoteSlug] = useState<string | null>(null);
  const [loadingNote, setLoadingNote] = useState(false);
  const [noteForm, setNoteForm] = useState<SaveNotePayload>(emptyNote());
  const [notePreview, setNotePreview] = useState<'edit' | 'split' | 'preview'>('split');
  const [noteTagsText, setNoteTagsText] = useState('');
  const [noteRelatedText, setNoteRelatedText] = useState('');

  // Projects state
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const projReqIdRef = useRef(0);
  const [editingProjSlug, setEditingProjSlug] = useState<string | null>(null);
  const [loadingProj, setLoadingProj] = useState(false);
  const [projForm, setProjForm] = useState<SaveProjectPayload>(emptyProject());
  const [projTagsText, setProjTagsText] = useState('');
  const [projHighlightsText, setProjHighlightsText] = useState('');

  // Site config state
  const [siteForm, setSiteForm] = useState<SiteConfig | null>(null);
  const [skillsText, setSkillsText] = useState('');

  // Funds state
  const [funds, setFunds] = useState<FundItem[]>([]);
  const [newFundCode, setNewFundCode] = useState('');
  const [newFundNote, setNewFundNote] = useState('');

  const showToast = useCallback((message: string, type: 'ok' | 'error' = 'ok') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, type, message });
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast((cur) => (cur?.id === id ? null : cur));
        toastTimerRef.current = null;
      },
      type === 'error' ? 5000 : 3800
    );
  }, []);

  const markSaved = useCallback(
    (targetTab: 'notes' | 'projects' | 'site', type: 'ok' | 'error', text: string) => {
      if (justSavedTimerRef.current !== null) {
        window.clearTimeout(justSavedTimerRef.current);
      }
      setSaveFeedback({ tab: targetTab, type, text, justSaved: type === 'ok' });
      if (type === 'ok') {
        justSavedTimerRef.current = window.setTimeout(() => {
          setSaveFeedback((cur) =>
            cur && cur.tab === targetTab ? { ...cur, justSaved: false } : cur
          );
          justSavedTimerRef.current = null;
        }, 2400);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (justSavedTimerRef.current !== null) window.clearTimeout(justSavedTimerRef.current);
    };
  }, []);

  const checkAuth = useCallback(async () => {
    setLoadingAuth(true);
    try {
      const me = await api.getAuthMe();
      setAuth(me);
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const mountedRef = useRef(true);
  const authEpochRef = useRef(0);
  const loadedTabsRef = useRef<Set<CoreAdminTab>>(new Set());
  const inflightTabsRef = useRef<Set<CoreAdminTab>>(new Set());
  const [loadedTabs, setLoadedTabs] = useState<Partial<Record<CoreAdminTab, boolean>>>({});
  const [loadingTabs, setLoadingTabs] = useState<Partial<Record<CoreAdminTab, boolean>>>({});
  const [failedTabs, setFailedTabs] = useState<Partial<Record<CoreAdminTab, boolean>>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!auth?.authenticated) {
      authEpochRef.current += 1;
      loadedTabsRef.current.clear();
      inflightTabsRef.current.clear();
      setLoadedTabs({});
      setLoadingTabs({});
      setFailedTabs({});
    }
  }, [auth?.authenticated]);

  const loadCoreTab = useCallback(
    (target: CoreAdminTab) => {
      if (loadedTabsRef.current.has(target) || inflightTabsRef.current.has(target)) return;
      const epoch = authEpochRef.current;
      const canCommit = () => mountedRef.current && authEpochRef.current === epoch;
      inflightTabsRef.current.add(target);
      setLoadingTabs((cur) => (cur[target] ? cur : { ...cur, [target]: true }));
      setFailedTabs((cur) => (cur[target] ? { ...cur, [target]: false } : cur));

      const markLoaded = () => {
        loadedTabsRef.current.add(target);
        setLoadedTabs((cur) => (cur[target] ? cur : { ...cur, [target]: true }));
      };

      const requestPromise =
        target === 'notes'
          ? api.getNotes({ force: true }).then((res) => {
              if (!canCommit()) return;
              setNotes(res.notes);
              markLoaded();
            })
          : target === 'projects'
            ? api.getProjects({ force: true }).then((res) => {
                if (!canCommit()) return;
                setProjects(res.projects);
                markLoaded();
              })
            : target === 'funds'
              ? api.adminGetFunds().then((res) => {
                  if (!canCommit()) return;
                  setFunds(res.funds);
                  markLoaded();
                })
              : api.getSite().then((res) => {
                  if (!canCommit()) return;
                  setSiteForm({
                    ...res,
                    socials: res.socials ?? [],
                    timeline: res.timeline ?? [],
                    homeSections: { ...DEFAULT_HOME_SECTIONS, ...res.homeSections },
                  });
                  setSkillsText((res.skills ?? []).join(', '));
                  markLoaded();
                });

      void requestPromise
        .catch((err) => {
          console.error(err);
          if (!canCommit()) return;
          setFailedTabs((cur) => ({ ...cur, [target]: true }));
          showToast('部分后台数据加载失败，请重试', 'error');
        })
        .finally(() => {
          inflightTabsRef.current.delete(target);
          if (!canCommit()) return;
          setLoadingTabs((cur) => (cur[target] ? { ...cur, [target]: false } : cur));
        });
    },
    [showToast]
  );

  // Load CMS/fund datasets on demand per active tab rather than firing 4 forced requests at once.
  useEffect(() => {
    if (!auth?.authenticated || !isCoreAdminTab(tab)) return;
    loadCoreTab(tab);
  }, [auth?.authenticated, tab, loadCoreTab]);

  const newNote = () => {
    noteReqIdRef.current++;
    setLoadingNote(false);
    setEditingNoteSlug(null);
    setNoteForm(emptyNote());
    setNoteTagsText('');
    setNoteRelatedText('');
    setSaveFeedback((cur) => (cur?.tab === 'notes' ? null : cur));
  };

  const selectNote = async (slug: string) => {
    const requestId = ++noteReqIdRef.current;
    setLoadingNote(true);
    setSaveFeedback((cur) => (cur?.tab === 'notes' ? null : cur));
    try {
      const { note: n } = await api.getNote(slug, { force: true });
      if (requestId !== noteReqIdRef.current) return;
      setEditingNoteSlug(n.slug);
      setNoteForm({
        slug: n.slug,
        title: n.title,
        date: n.date,
        category: n.category,
        tags: n.tags,
        summary: n.summary,
        related: n.related,
        featured: n.featured,
        content: n.content,
      });
      setNoteTagsText(n.tags.join(', '));
      setNoteRelatedText(n.related.join(', '));
    } catch (err) {
      if (requestId === noteReqIdRef.current) showToast((err as Error).message, 'error');
    } finally {
      if (requestId === noteReqIdRef.current) setLoadingNote(false);
    }
  };

  const newProject = () => {
    projReqIdRef.current++;
    setLoadingProj(false);
    setEditingProjSlug(null);
    setProjForm(emptyProject());
    setProjTagsText('');
    setProjHighlightsText('');
    setSaveFeedback((cur) => (cur?.tab === 'projects' ? null : cur));
  };

  const selectProject = async (slug: string) => {
    const requestId = ++projReqIdRef.current;
    setLoadingProj(true);
    setSaveFeedback((cur) => (cur?.tab === 'projects' ? null : cur));
    try {
      const { project: p } = await api.getProject(slug, { force: true });
      if (requestId !== projReqIdRef.current) return;
      setEditingProjSlug(p.slug);
      setProjForm({
        slug: p.slug,
        title: p.title,
        subtitle: p.subtitle,
        date: p.date,
        status: p.status,
        accent: projectAccents.find(([key]) => key === p.accent)?.[1] ?? p.accent,
        tags: p.tags,
        summary: p.summary,
        highlights: p.highlights,
        demoUrl: p.demoUrl,
        repoUrl: p.repoUrl,
        featured: p.featured,
        content: p.content,
      });
      setProjTagsText(p.tags.join(', '));
      setProjHighlightsText(p.highlights.join('\n'));
    } catch (err) {
      if (requestId === projReqIdRef.current) showToast((err as Error).message, 'error');
    } finally {
      if (requestId === projReqIdRef.current) setLoadingProj(false);
    }
  };

  const handleSaveNote = async () => {
    setSaving(true);
    try {
      const payload: SaveNotePayload = {
        ...noteForm,
        tags: noteTagsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        related: noteRelatedText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const { note } =
        editingNoteSlug === null
          ? await api.adminCreateNote(payload)
          : await api.adminUpdateNote(editingNoteSlug, payload);
      setEditingNoteSlug(note.slug);
      setNoteForm((form) => ({ ...form, slug: note.slug }));
      api.invalidateBootstrap();
      setNotes((await api.getNotes({ force: true })).notes);
      const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      markSaved('notes', 'ok', `已保存 (${timeStr})`);
      showToast(`笔记「${payload.title}」已保存并立即生效`, 'ok');
    } catch (err) {
      const msg = `保存失败：${(err as Error).message}`;
      markSaved('notes', 'error', msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (slug: string) => {
    if (!slug || !window.confirm(`确定永久删除笔记 ${slug}.md ？`)) return;
    setSaving(true);
    try {
      await api.adminDeleteNote(slug);
      api.invalidateBootstrap();
      newNote();
      setNotes((await api.getNotes({ force: true })).notes);
      showToast(`已删除笔记 ${slug}`, 'ok');
    } catch (err) {
      showToast(`删除失败：${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProject = async () => {
    setSaving(true);
    try {
      const payload: SaveProjectPayload = {
        ...projForm,
        // Keep custom colors intact and send the API key for a translated preset.
        accent:
          projectAccents.find(([, label]) => label === projForm.accent)?.[0] ?? projForm.accent,
        tags: projTagsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        highlights: projHighlightsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const { project } =
        editingProjSlug === null
          ? await api.adminCreateProject(payload)
          : await api.adminUpdateProject(editingProjSlug, payload);
      setEditingProjSlug(project.slug);
      setProjForm((form) => ({ ...form, slug: project.slug }));
      api.invalidateBootstrap();
      setProjects((await api.getProjects({ force: true })).projects);
      const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      markSaved('projects', 'ok', `已保存 (${timeStr})`);
      showToast(`作品「${payload.title}」已保存`, 'ok');
    } catch (err) {
      const msg = `保存失败：${(err as Error).message}`;
      markSaved('projects', 'error', msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async (slug: string) => {
    if (!slug || !window.confirm(`确定永久删除作品 ${slug}.md ？`)) return;
    setSaving(true);
    try {
      await api.adminDeleteProject(slug);
      api.invalidateBootstrap();
      newProject();
      setProjects((await api.getProjects({ force: true })).projects);
      showToast(`已删除作品 ${slug}`, 'ok');
    } catch (err) {
      showToast(`删除失败：${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSite = async () => {
    if (!siteForm) return;
    setSaving(true);
    try {
      const next: SiteConfig = {
        ...siteForm,
        timeline: siteForm.timeline.map((item) => ({
          ...item,
          tags: (item.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
        })),
        skills: skillsText
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await api.adminSaveSite(next);
      api.invalidateBootstrap();
      setSiteForm(next);
      const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      markSaved('site', 'ok', `已保存 (${timeStr})`);
      showToast('站点个人资料已保存并生效', 'ok');
    } catch (err) {
      const msg = `保存失败：${(err as Error).message}`;
      markSaved('site', 'error', msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFundQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(newFundCode.trim())) {
      showToast('请输入 6 位基金代码', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.addFund({
        code: newFundCode.trim(),
        indexType: 'auto',
        shareClass: 'auto',
        note: newFundNote.trim(),
        starred: false,
      });
      setNewFundCode('');
      setNewFundNote('');
      api.invalidateBootstrap();
      setFunds((await api.adminGetFunds()).funds);
      loadedTabsRef.current.add('funds');
      setLoadedTabs((cur) => (cur.funds ? cur : { ...cur, funds: true }));
      showToast('基金已加入监控池', 'ok');
    } catch (err) {
      showToast(`添加失败：${(err as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSecretLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecretErr('');
    try {
      await api.verifyAuth(secretInput.trim());
      setStoredAdminSecret(secretInput.trim());
      setSecretInput('');
      setSearchParams({});
      await checkAuth();
    } catch (err) {
      setSecretErr((err as Error).message || '口令错误');
    }
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setStoredAdminSecret('');
    await checkAuth();
  };

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const handleSelectTab = useCallback(
    (nextTab: AdminTab) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', nextTab);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const brand = siteForm?.brand?.trim() || site?.brand?.trim() || '靠谱档案';
  const activeTabMeta = getAdminTabMeta(tab);

  if (loadingAuth) {
    return (
      <div className="wormhole-admin flex min-h-screen flex-col bg-bg">
        <header className="flex h-14 items-center justify-between border-b border-line bg-bg-header px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold tracking-[0.14em] text-ink">{brand}</span>
            <span className="border-l border-line pl-2.5 font-mono text-xs text-ink-dim">
              管理后台
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <ThemeSwitcher />
            <Link
              to="/"
              className="inline-flex h-9 items-center gap-1 border border-line px-3 font-mono text-xs text-ink-muted hover:border-accent hover:text-ink"
            >
              前台
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center px-6 py-24 font-mono text-xs text-ink-dim">
          正在验证登录状态...
        </div>
      </div>
    );
  }

  const errCode = searchParams.get('error');
  const errEmail = searchParams.get('email');
  const errText = errorMessage(errCode, errEmail);

  // Login Gate
  if (!auth?.authenticated) {
    return (
      <div className="wormhole-admin flex min-h-screen flex-col bg-bg">
        <header className="flex h-14 items-center justify-between border-b border-line bg-bg-header px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold tracking-[0.14em] text-ink">{brand}</span>
            <span className="border-l border-line pl-2.5 font-mono text-xs text-ink-dim">
              管理后台
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <ThemeSwitcher />
            <Link
              to="/"
              className="inline-flex h-9 items-center gap-1 border border-line px-3 font-mono text-xs text-ink-muted hover:border-accent hover:text-ink"
            >
              前台
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center px-4 py-16">
          <div className="w-full max-w-md border border-line-strong bg-surface p-8">
            <div className="font-mono text-xs uppercase tracking-[0.2em] text-ink-dim">
              受限访问
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">内容管理后台</h1>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              {auth?.protected
                ? '请使用已配置的管理方式登录。'
                : '尚未配置管理员登录，管理功能已关闭。'}
            </p>

            {errText && (
              <div className="mt-5 flex items-start gap-2.5 border border-danger-border bg-danger-bg p-3 text-xs leading-relaxed text-danger">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errText}</span>
              </div>
            )}

            <div className="mt-6 space-y-4">
              {auth?.googleEnabled ? (
                <a
                  href="/api/auth/google/login"
                  className="flex w-full items-center justify-center gap-2.5 bg-accent px-5 py-3 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.47-1.69 4.31-5.27 4.31-3.17 0-5.76-2.63-5.76-5.89s2.59-5.89 5.76-5.89c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.05 3.2 2.9 7.36 2.9 12.5s4.15 9.3 9.27 9.3c5.35 0 8.9-3.76 8.9-9.05 0-.61-.07-1.08-.15-1.65z"
                    />
                  </svg>
                  使用 Google 账号登录
                </a>
              ) : null}

              {auth?.secretEnabled && (
                <form
                  onSubmit={handleSecretLogin}
                  className="space-y-3 border-t border-line-subtle pt-4"
                >
                  <div className="font-mono text-xs uppercase tracking-wider text-ink-dim">
                    备用管理口令
                  </div>
                  <input
                    type="password"
                    value={secretInput}
                    onChange={(e) => setSecretInput(e.target.value)}
                    placeholder="输入备用管理口令"
                    className="w-full border border-line bg-bg px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                  />
                  {secretErr && <div className="text-xs text-danger">{secretErr}</div>}
                  <button
                    type="submit"
                    className="w-full border border-line-strong py-2 text-xs text-ink-2 hover:border-accent hover:text-ink"
                  >
                    使用备用口令进入
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated Admin Workspace
  return (
    <div className="wormhole-admin flex min-h-screen w-full bg-bg text-ink">
      <AdminSidebar
        brand={brand}
        activeTab={tab}
        counts={{
          notes: loadedTabs.notes ? notes.length : undefined,
          projects: loadedTabs.projects ? projects.length : undefined,
          funds: loadedTabs.funds ? funds.length : undefined,
        }}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onSelectTab={handleSelectTab}
        onToggleCollapse={handleToggleSidebar}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Admin Top Header Bar */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-bg-header px-4 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="打开后台菜单"
              className="flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-xs text-ink-dim sm:inline">
                {activeTabMeta.groupLabel}
              </span>
              <span className="hidden text-ink-faint sm:inline">/</span>
              <h1 className="truncate font-semibold text-ink">{activeTabMeta.title}</h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <ThemeSwitcher />

            {auth.user && (
              <div className="hidden items-center gap-2 border-l border-line pl-3 text-xs text-ink-muted md:flex">
                {auth.user.picture && (
                  <img
                    src={auth.user.picture}
                    alt=""
                    className="h-5 w-5 rounded-full object-cover ring-1 ring-line"
                  />
                )}
                <span className="max-w-[180px] truncate font-mono text-xs text-ink-2">
                  {auth.user.email}
                </span>
              </div>
            )}

            <Link
              to="/"
              className="inline-flex h-9 items-center gap-1 border border-line bg-surface px-3 font-mono text-xs text-ink-muted transition-colors hover:border-accent hover:text-ink"
            >
              前台
              <ArrowUpRight className="h-3 w-3" />
            </Link>

            {auth.protected && (
              <button
                type="button"
                aria-label="退出登录"
                onClick={handleLogout}
                className="inline-flex h-9 items-center gap-1.5 border border-line bg-surface px-3 font-mono text-xs text-ink-muted transition-colors hover:border-danger-border hover:text-danger"
              >
                <LogOut className="h-3 w-3" />
                <span className="hidden sm:inline">退出</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        <div className="wormhole-admin-stage min-w-0 flex-1">
          {wormhole && <WormholePanelGlass />}
          <div className="wormhole-admin-content">
            {/* TAB 1: NOTES CMS */}
            {tab === 'notes' && (
              <div className="flex min-h-[calc(100vh-3.5rem)] flex-col lg:flex-row">
                <div className="admin-editor-list w-full shrink-0 border-b border-line lg:max-h-[calc(100vh-3.5rem)] lg:w-72 lg:overflow-y-auto lg:border-r lg:border-b-0 xl:w-80">
                  <div className="flex items-center justify-between border-b border-line-subtle p-4">
                    <span className="font-mono text-xs text-ink-dim">
                      笔记列表{loadedTabs.notes ? ` (${notes.length})` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={newNote}
                      className="inline-flex items-center gap-1 bg-accent px-2.5 py-1 text-xs font-semibold text-accent-ink"
                    >
                      <Plus className="h-3 w-3" />
                      新建
                    </button>
                  </div>
                  <div className="divide-y divide-line-subtle">
                    {loadingTabs.notes && !loadedTabs.notes ? (
                      <div className="px-4 py-8 text-center font-mono text-xs text-ink-dim">
                        正在加载笔记列表…
                      </div>
                    ) : failedTabs.notes && !loadedTabs.notes ? (
                      <div className="space-y-2 px-4 py-8 text-center text-xs text-ink-muted">
                        <div>笔记列表加载失败</div>
                        <button
                          type="button"
                          onClick={() => loadCoreTab('notes')}
                          className="border border-line-strong px-3 py-1 text-xs text-ink hover:border-accent"
                        >
                          重新加载
                        </button>
                      </div>
                    ) : loadedTabs.notes && notes.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-ink-dim">暂无笔记</div>
                    ) : (
                      notes.map((n) => (
                        <button
                          key={n.slug}
                          type="button"
                          disabled={saving}
                          onClick={() => selectNote(n.slug)}
                          className={`block w-full px-4 py-3 text-left transition-colors hover:bg-surface-hover ${
                            editingNoteSlug === n.slug ? 'bg-surface-2' : ''
                          }`}
                        >
                          <div className="truncate text-sm font-medium text-ink">{n.title}</div>
                          <div className="mt-1 flex justify-between font-mono text-xs text-ink-dim">
                            <span>{n.category}</span>
                            <span>{n.date}</span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <fieldset
                  disabled={saving || loadingNote}
                  className="min-w-0 flex-1 space-y-4 p-5 sm:p-6 disabled:opacity-60"
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        网址标识 *
                      </label>
                      <input
                        value={noteForm.slug}
                        onChange={(e) =>
                          setNoteForm({ ...noteForm, slug: e.target.value.toLowerCase() })
                        }
                        placeholder="例如 my-note"
                        className={monoInputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        标题 *
                      </label>
                      <input
                        value={noteForm.title}
                        onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
                        placeholder="文章标题"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        日期
                      </label>
                      <input
                        value={noteForm.date}
                        onChange={(e) => setNoteForm({ ...noteForm, date: e.target.value })}
                        className={monoInputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        分类
                      </label>
                      <input
                        value={noteForm.category}
                        onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        标签（逗号分隔）
                      </label>
                      <input
                        value={noteTagsText}
                        onChange={(e) => setNoteTagsText(e.target.value)}
                        placeholder="Go, QDII, 思考"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        摘要
                      </label>
                      <input
                        value={noteForm.summary}
                        onChange={(e) => setNoteForm({ ...noteForm, summary: e.target.value })}
                        placeholder="一句话摘要"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        关联笔记的网址标识（逗号分隔）
                      </label>
                      <input
                        value={noteRelatedText}
                        onChange={(e) => setNoteRelatedText(e.target.value)}
                        placeholder="例如 note-a, note-b"
                        className={monoInputCls}
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-ink-2">
                    <input
                      type="checkbox"
                      checked={noteForm.featured}
                      onChange={(e) => setNoteForm({ ...noteForm, featured: e.target.checked })}
                      className="accent-accent"
                    />
                    设为精选
                  </label>

                  <div className="admin-editor-actions flex items-center justify-between border-y border-line-subtle py-2">
                    <div
                      className="admin-segmented flex gap-1 font-mono text-xs"
                      role="group"
                      aria-label="笔记显示模式"
                    >
                      {(
                        [
                          ['edit', '编辑'],
                          ['split', '分栏'],
                          ['preview', '预览'],
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={notePreview === m}
                          onClick={() => setNotePreview(m)}
                          className={`px-2.5 py-1 uppercase ${
                            notePreview === m ? 'bg-accent text-accent-ink' : 'text-ink-dim'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {saveFeedback?.tab === 'notes' && (
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs ${
                            saveFeedback.type === 'error' ? 'text-danger' : 'text-ok'
                          }`}
                        >
                          {saveFeedback.type === 'error' ? (
                            <ShieldAlert className="h-3.5 w-3.5" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          {saveFeedback.text}
                        </span>
                      )}
                      {editingNoteSlug && (
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(editingNoteSlug)}
                          className="inline-flex items-center gap-1 border border-danger-border px-3 py-1.5 text-xs text-danger hover:bg-danger-bg"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleSaveNote}
                        className="inline-flex items-center gap-1.5 bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
                      >
                        {saving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : saveFeedback?.tab === 'notes' && saveFeedback.justSaved ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        {saving
                          ? '保存中...'
                          : saveFeedback?.tab === 'notes' && saveFeedback.justSaved
                            ? '已保存'
                            : '保存发布'}
                      </button>
                    </div>
                  </div>

                  <div
                    className={`grid grid-cols-1 gap-4 ${notePreview === 'split' ? 'lg:grid-cols-2' : ''}`}
                  >
                    {notePreview !== 'preview' && (
                      <textarea
                        value={noteForm.content}
                        onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })}
                        rows={18}
                        className="w-full border border-line bg-surface p-4 font-mono text-sm leading-relaxed text-ink-2 focus:border-accent focus:outline-none"
                      />
                    )}
                    {notePreview !== 'edit' && (
                      <div className="admin-card min-w-0 max-h-[460px] overflow-y-auto border border-line bg-surface p-5">
                        <Suspense
                          fallback={
                            <div className="py-8 text-center font-mono text-xs text-ink-dim">
                              正在加载预览组件…
                            </div>
                          }
                        >
                          <MarkdownRenderer content={noteForm.content} />
                        </Suspense>
                      </div>
                    )}
                  </div>
                </fieldset>
              </div>
            )}

            {/* TAB 2: PROJECTS CMS */}
            {tab === 'projects' && (
              <div className="flex min-h-[calc(100vh-3.5rem)] flex-col lg:flex-row">
                <div className="admin-editor-list w-full shrink-0 border-b border-line lg:max-h-[calc(100vh-3.5rem)] lg:w-72 lg:overflow-y-auto lg:border-r lg:border-b-0 xl:w-80">
                  <div className="flex items-center justify-between border-b border-line-subtle p-4">
                    <span className="font-mono text-xs text-ink-dim">
                      作品列表{loadedTabs.projects ? ` (${projects.length})` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={newProject}
                      className="inline-flex items-center gap-1 bg-accent px-2.5 py-1 text-xs font-semibold text-accent-ink"
                    >
                      <Plus className="h-3 w-3" />
                      新建
                    </button>
                  </div>
                  <div className="divide-y divide-line-subtle">
                    {loadingTabs.projects && !loadedTabs.projects ? (
                      <div className="px-4 py-8 text-center font-mono text-xs text-ink-dim">
                        正在加载作品列表…
                      </div>
                    ) : failedTabs.projects && !loadedTabs.projects ? (
                      <div className="space-y-2 px-4 py-8 text-center text-xs text-ink-muted">
                        <div>作品列表加载失败</div>
                        <button
                          type="button"
                          onClick={() => loadCoreTab('projects')}
                          className="border border-line-strong px-3 py-1 text-xs text-ink hover:border-accent"
                        >
                          重新加载
                        </button>
                      </div>
                    ) : loadedTabs.projects && projects.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-ink-dim">暂无作品</div>
                    ) : (
                      projects.map((p) => (
                        <button
                          key={p.slug}
                          type="button"
                          disabled={saving}
                          onClick={() => selectProject(p.slug)}
                          className={`block w-full px-4 py-3 text-left transition-colors hover:bg-surface-hover ${
                            editingProjSlug === p.slug ? 'bg-surface-2' : ''
                          }`}
                        >
                          <div className="truncate text-sm font-medium text-ink">{p.title}</div>
                          <div className="mt-1 flex justify-between font-mono text-xs text-ink-dim">
                            <span>{p.status}</span>
                            <span>{p.date}</span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <fieldset
                  disabled={saving || loadingProj}
                  className="min-w-0 flex-1 space-y-4 p-5 sm:p-6 disabled:opacity-60"
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        网址标识 *
                      </label>
                      <input
                        value={projForm.slug}
                        onChange={(e) =>
                          setProjForm({ ...projForm, slug: e.target.value.toLowerCase() })
                        }
                        placeholder="例如 my-project"
                        className={monoInputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        作品名称 *
                      </label>
                      <input
                        value={projForm.title}
                        onChange={(e) => setProjForm({ ...projForm, title: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        副标题
                      </label>
                      <input
                        value={projForm.subtitle}
                        onChange={(e) => setProjForm({ ...projForm, subtitle: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        状态
                      </label>
                      <input
                        value={projForm.status}
                        onChange={(e) => setProjForm({ ...projForm, status: e.target.value })}
                        placeholder="运行中 / 已上线"
                        className={monoInputCls}
                      />
                    </div>
                    <label className="text-xs font-medium text-ink-muted">
                      日期
                      <input
                        type="date"
                        value={projForm.date}
                        onChange={(e) => setProjForm({ ...projForm, date: e.target.value })}
                        className={monoInputCls + ' mt-1'}
                      />
                    </label>
                    <label className="text-xs font-medium text-ink-muted">
                      强调色
                      <input
                        list="project-accents"
                        value={projForm.accent}
                        onChange={(e) => setProjForm({ ...projForm, accent: e.target.value })}
                        className={monoInputCls + ' mt-1'}
                      />
                      <datalist id="project-accents">
                        {projectAccents.map(([key, label]) => (
                          <option key={key} value={label} />
                        ))}
                      </datalist>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-ink-2">
                      <input
                        type="checkbox"
                        checked={projForm.featured}
                        onChange={(e) => setProjForm({ ...projForm, featured: e.target.checked })}
                        className="accent-accent"
                      />
                      设为精选
                    </label>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        演示链接
                      </label>
                      <input
                        value={projForm.demoUrl}
                        onChange={(e) => setProjForm({ ...projForm, demoUrl: e.target.value })}
                        placeholder="/funds 或 https://..."
                        className={monoInputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        源码链接
                      </label>
                      <input
                        value={projForm.repoUrl}
                        onChange={(e) => setProjForm({ ...projForm, repoUrl: e.target.value })}
                        className={monoInputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        技术标签（逗号分隔）
                      </label>
                      <input
                        value={projTagsText}
                        onChange={(e) => setProjTagsText(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        简介摘要
                      </label>
                      <textarea
                        value={projForm.summary}
                        onChange={(e) => setProjForm({ ...projForm, summary: e.target.value })}
                        rows={3}
                        className="w-full border border-line bg-surface p-3 text-sm text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                        核心亮点（每行一条）
                      </label>
                      <textarea
                        value={projHighlightsText}
                        onChange={(e) => setProjHighlightsText(e.target.value)}
                        rows={3}
                        className="w-full border border-line bg-surface p-3 text-sm text-ink focus:border-accent focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="admin-editor-actions mb-2 flex items-center justify-between">
                      <span className="text-xs font-medium text-ink-muted">项目详情正文</span>
                      <div className="flex flex-wrap items-center gap-2">
                        {saveFeedback?.tab === 'projects' && (
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-xs ${
                              saveFeedback.type === 'error' ? 'text-danger' : 'text-ok'
                            }`}
                          >
                            {saveFeedback.type === 'error' ? (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            {saveFeedback.text}
                          </span>
                        )}
                        {editingProjSlug && (
                          <button
                            type="button"
                            onClick={() => handleDeleteProject(editingProjSlug)}
                            className="inline-flex items-center gap-1 border border-danger-border px-3 py-1.5 text-xs text-danger hover:bg-danger-bg"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleSaveProject}
                          className="inline-flex items-center gap-1.5 bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
                        >
                          {saving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : saveFeedback?.tab === 'projects' && saveFeedback.justSaved ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Save className="h-3.5 w-3.5" />
                          )}
                          {saving
                            ? '保存中...'
                            : saveFeedback?.tab === 'projects' && saveFeedback.justSaved
                              ? '已保存'
                              : '保存作品'}
                        </button>
                      </div>
                    </div>
                    <textarea
                      value={projForm.content}
                      onChange={(e) => setProjForm({ ...projForm, content: e.target.value })}
                      rows={12}
                      className="w-full border border-line bg-surface p-4 font-mono text-sm leading-relaxed text-ink-2 focus:border-accent focus:outline-none"
                    />
                  </div>
                </fieldset>
              </div>
            )}

            {/* TAB 3: SITE PROFILE */}
            {tab === 'site' && !siteForm && (
              <div className="p-8 text-center text-xs text-ink-muted">
                {failedTabs.site ? (
                  <div className="space-y-3">
                    <div>个人资料加载失败</div>
                    <button
                      type="button"
                      onClick={() => loadCoreTab('site')}
                      className="border border-line-strong px-3.5 py-1.5 text-xs text-ink hover:border-accent"
                    >
                      重新加载
                    </button>
                  </div>
                ) : (
                  <span className="font-mono text-ink-dim">正在加载个人资料…</span>
                )}
              </div>
            )}
            {tab === 'site' && siteForm && (
              <fieldset disabled={saving} className="min-w-0 max-w-3xl space-y-5 p-6 sm:p-10">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                      品牌 / 站点标识
                    </label>
                    <input
                      value={siteForm.brand}
                      onChange={(e) => setSiteForm({ ...siteForm, brand: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                      副标识
                    </label>
                    <input
                      value={siteForm.brandSub}
                      onChange={(e) => setSiteForm({ ...siteForm, brandSub: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                      个人称呼
                    </label>
                    <input
                      value={siteForm.ownerName}
                      onChange={(e) => setSiteForm({ ...siteForm, ownerName: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                      所在城市
                    </label>
                    <input
                      value={siteForm.location}
                      onChange={(e) => setSiteForm({ ...siteForm, location: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <label className="text-xs font-medium text-ink-muted">
                    当前状态
                    <input
                      value={siteForm.status}
                      onChange={(e) => setSiteForm({ ...siteForm, status: e.target.value })}
                      className={inputCls + ' mt-1'}
                    />
                  </label>
                  <label className="text-xs font-medium text-ink-muted">
                    站点标语
                    <input
                      value={siteForm.tagline}
                      onChange={(e) => setSiteForm({ ...siteForm, tagline: e.target.value })}
                      className={inputCls + ' mt-1'}
                    />
                  </label>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    职业头衔
                  </label>
                  <input
                    value={siteForm.role}
                    onChange={(e) => setSiteForm({ ...siteForm, role: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    首页主标题
                  </label>
                  <input
                    value={siteForm.heroTitle}
                    onChange={(e) => setSiteForm({ ...siteForm, heroTitle: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    首页介绍文案
                  </label>
                  <textarea
                    value={siteForm.heroDesc}
                    onChange={(e) => setSiteForm({ ...siteForm, heroDesc: e.target.value })}
                    rows={3}
                    className="w-full border border-line bg-surface p-3 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    关于我简介
                  </label>
                  <textarea
                    value={siteForm.bio}
                    onChange={(e) => setSiteForm({ ...siteForm, bio: e.target.value })}
                    rows={3}
                    className="w-full border border-line bg-surface p-3 text-sm text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    技能标签（逗号分隔）
                  </label>
                  <input
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    className={inputCls}
                  />
                </div>

                <ProfileLists site={siteForm} onChange={setSiteForm} />

                <section className="space-y-3 border-t border-line-subtle pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">首页模块标题</h3>
                    <span className="text-xs text-ink-dim">留空将使用默认标题</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        ['fundsTitle', '限购模块标题', DEFAULT_HOME_SECTIONS.fundsTitle],
                        ['fundsSubtitle', '限购模块副标题', DEFAULT_HOME_SECTIONS.fundsSubtitle],
                        ['projectsTitle', '作品模块标题', DEFAULT_HOME_SECTIONS.projectsTitle],
                        ['notesTitle', '笔记模块标题', DEFAULT_HOME_SECTIONS.notesTitle],
                        ['profileTitle', '简介模块标题', DEFAULT_HOME_SECTIONS.profileTitle],
                      ] as [keyof HomeSections, string, string][]
                    ).map(([field, label, placeholder]) => (
                      <label key={field} className="space-y-1 text-xs font-medium text-ink-muted">
                        <span>{label}</span>
                        <input
                          value={siteForm.homeSections?.[field] ?? ''}
                          placeholder={placeholder}
                          onChange={(e) =>
                            setSiteForm({
                              ...siteForm,
                              homeSections: {
                                ...DEFAULT_HOME_SECTIONS,
                                ...(siteForm.homeSections ?? {}),
                                [field]: e.target.value,
                              },
                            })
                          }
                          className={inputCls}
                        />
                      </label>
                    ))}
                  </div>
                </section>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    页脚文字
                  </label>
                  <input
                    value={siteForm.footerNote}
                    onChange={(e) => setSiteForm({ ...siteForm, footerNote: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveSite}
                    className="inline-flex items-center gap-1.5 bg-accent px-5 py-2.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : saveFeedback?.tab === 'site' && saveFeedback.justSaved ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {saving
                      ? '保存中...'
                      : saveFeedback?.tab === 'site' && saveFeedback.justSaved
                        ? '已保存'
                        : '保存个人资料'}
                  </button>
                  {saveFeedback?.tab === 'site' && (
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-xs ${
                        saveFeedback.type === 'error' ? 'text-danger' : 'text-ok'
                      }`}
                    >
                      {saveFeedback.type === 'error' ? (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      {saveFeedback.text}
                    </span>
                  )}
                </div>
              </fieldset>
            )}

            {/* TAB 4: QDII FUNDS */}
            {tab === 'funds' && (
              <div className="space-y-6 p-6 sm:p-8">
                <form onSubmit={handleAddFundQuick} className="flex flex-wrap items-center gap-2">
                  <input
                    value={newFundCode}
                    onChange={(e) => setNewFundCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="输入 6 位基金代码"
                    className="w-44 border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                  />
                  <input
                    value={newFundNote}
                    onChange={(e) => setNewFundNote(e.target.value)}
                    placeholder="个人备注（可选）"
                    className="w-64 border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 bg-accent px-4 py-2 text-xs font-semibold text-accent-ink disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {saving ? '添加中...' : '加入监控'}
                  </button>
                  <button
                    type="button"
                    disabled={syncingFunds}
                    onClick={async () => {
                      setSyncingFunds(true);
                      try {
                        const res = await api.refreshFunds();
                        api.invalidateBootstrap();
                        setFunds(res.dashboard.funds);
                        loadedTabsRef.current.add('funds');
                        setLoadedTabs((cur) => (cur.funds ? cur : { ...cur, funds: true }));
                        showToast(
                          res.skipped
                            ? '刚刚已完成同步（2 分钟冷却期内），已展示最新缓存'
                            : '已同步全市场 QDII 基金限购数据',
                          'ok'
                        );
                      } catch (err) {
                        showToast((err as Error).message || '同步失败', 'error');
                      } finally {
                        setSyncingFunds(false);
                      }
                    }}
                    className="ml-auto inline-flex items-center gap-1.5 border border-line-strong px-3.5 py-2 text-xs text-ink-2 hover:border-accent hover:text-ink disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingFunds ? 'animate-spin' : ''}`} />
                    {syncingFunds ? '同步中...' : '立即同步东方财富'}
                  </button>
                </form>

                <div className="admin-card divide-y divide-line-subtle border border-line">
                  {loadingTabs.funds && !loadedTabs.funds ? (
                    <div className="px-4 py-10 text-center font-mono text-xs text-ink-dim">
                      正在加载基金列表…
                    </div>
                  ) : failedTabs.funds && !loadedTabs.funds ? (
                    <div className="space-y-3 px-4 py-10 text-center text-xs text-ink-muted">
                      <div>基金列表加载失败</div>
                      <button
                        type="button"
                        onClick={() => loadCoreTab('funds')}
                        className="border border-line-strong px-3.5 py-1.5 text-xs text-ink hover:border-accent"
                      >
                        重新加载
                      </button>
                    </div>
                  ) : loadedTabs.funds && funds.length === 0 ? (
                    <div className="px-4 py-10 text-center text-xs text-ink-dim">暂无监控基金</div>
                  ) : (
                    funds.map((f) => (
                      <div
                        key={f.code}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-surface-hover"
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-ink-muted">{f.code}</span>
                          <span className="text-ink">{f.name}</span>
                          {f.note && (
                            <span className="break-all text-ink-muted">个人备注 · {f.note}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-4">
                          <span className="admin-badge font-mono text-ink-body">
                            {f.status === 'pending'
                              ? '等待同步'
                              : f.status === 'suspended'
                                ? '暂停申购'
                                : f.status === 'open'
                                  ? '不限额'
                                  : f.effectiveDailyLimit !== null &&
                                      f.effectiveDailyLimit !== undefined
                                    ? `限额 ${formatCurrencyCompact(f.effectiveDailyLimit)}`
                                    : '限大额（见直销/公告）'}
                          </span>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              if (saving || !window.confirm(`移除 ${f.name} (${f.code})？`)) return;
                              setSaving(true);
                              try {
                                await api.deleteFund(f.code);
                                api.invalidateBootstrap();
                                setFunds((await api.adminGetFunds()).funds);
                                showToast(`已移除 ${f.code}`, 'ok');
                              } catch (err) {
                                showToast(`移除失败：${(err as Error).message}`, 'error');
                              } finally {
                                setSaving(false);
                              }
                            }}
                            aria-label={`移除基金 ${f.name}（${f.code}）`}
                            className="text-ink-faint hover:text-danger disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <Suspense
              fallback={
                <div className="p-8 text-center font-mono text-xs text-ink-dim">
                  正在加载管理模块…
                </div>
              }
            >
              {tab === 'radar' && <RadarAdminPanel showToast={showToast} />}
              {tab === 'intel' && <IntelAdminPanel showToast={showToast} />}
              {tab === 'etf' && <EtfAdminPanel showToast={showToast} />}
              {tab === 'stocks' && <StocksAdminPanel showToast={showToast} />}
              {tab === 'subscribers' && <SubscribersPanel showToast={showToast} />}
              {tab === 'visitors' && <VisitorsPanel showToast={showToast} />}
              {tab === 'monitor' && <ServerMonitorPanel />}
              {tab === 'changelog' && <ChangelogPanel showToast={showToast} />}
            </Suspense>
          </div>
        </div>
      </div>

      {/* Viewport-Fixed Floating Toast (always visible regardless of scroll position) */}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`fixed right-5 bottom-5 z-50 flex max-w-md items-center gap-2.5 border px-4 py-3 text-xs shadow-lg backdrop-blur-sm ${
            toast.type === 'error'
              ? 'border-danger-border bg-danger-bg text-danger'
              : 'border-ok-border bg-ok-bg text-ok'
          }`}
        >
          {toast.type === 'error' ? (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          ) : (
            <Check className="h-4 w-4 shrink-0" />
          )}
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setToast(null)}
            className="ml-1 shrink-0 opacity-70 transition-opacity hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

function ProfileLists({
  site,
  onChange,
}: {
  site: SiteConfig;
  onChange: (site: SiteConfig) => void;
}) {
  const { socials, timeline } = site;
  const addCls =
    'inline-flex items-center gap-1 border border-line px-2 py-1 text-xs hover:border-accent';
  const removeCls = 'inline-flex items-center gap-1 text-xs text-ink-muted hover:text-danger';
  const labelCls = 'space-y-1.5 text-xs font-medium text-ink-muted';

  return (
    <>
      <section className="space-y-3 border-t border-line-subtle pt-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">社交链接</h3>
          <button
            type="button"
            className={addCls}
            onClick={() =>
              onChange({ ...site, socials: [...socials, { label: '', url: '', icon: '' }] })
            }
          >
            <Plus className="h-3 w-3" /> 添加链接
          </button>
        </div>
        {socials.map((link, index) => (
          <div
            key={index}
            className="admin-card grid items-end gap-2 border border-line p-3 sm:grid-cols-[1fr_2fr_1fr_auto]"
          >
            {(
              [
                ['label', '名称'],
                ['url', '链接地址'],
                ['icon', '图标'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className={labelCls}>
                <span>{label}</span>
                <input
                  className={inputCls}
                  value={link[field]}
                  onChange={(e) =>
                    onChange({
                      ...site,
                      socials: socials.map((item, i) =>
                        i === index ? { ...item, [field]: e.target.value } : item
                      ),
                    })
                  }
                />
              </label>
            ))}
            <button
              type="button"
              className={removeCls + ' py-2'}
              onClick={() => onChange({ ...site, socials: socials.filter((_, i) => i !== index) })}
            >
              <Trash2 className="h-3.5 w-3.5" /> 移除
            </button>
          </div>
        ))}
      </section>
      <section className="space-y-3 border-t border-line-subtle pt-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">经历时间线</h3>
          <button
            type="button"
            className={addCls}
            onClick={() =>
              onChange({
                ...site,
                timeline: [
                  ...timeline,
                  { period: '', role: '', org: '', description: '', tags: [] },
                ],
              })
            }
          >
            <Plus className="h-3 w-3" /> 添加经历
          </button>
        </div>
        {timeline.map((entry, index) => {
          const update = (patch: Partial<typeof entry>) =>
            onChange({
              ...site,
              timeline: timeline.map((item, i) => (i === index ? { ...item, ...patch } : item)),
            });
          return (
            <div
              key={index}
              className="admin-card grid gap-3 border border-line p-3 sm:grid-cols-3"
            >
              {(
                [
                  ['period', '时间段'],
                  ['role', '职位'],
                  ['org', '组织'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className={labelCls}>
                  <span>{label}</span>
                  <input
                    className={inputCls}
                    value={entry[field]}
                    onChange={(e) => update({ [field]: e.target.value })}
                  />
                </label>
              ))}
              <label className={labelCls + ' sm:col-span-3'}>
                <span>经历描述</span>
                <textarea
                  className={inputCls}
                  value={entry.description}
                  rows={2}
                  onChange={(e) => update({ description: e.target.value })}
                />
              </label>
              <label className={labelCls + ' sm:col-span-2'}>
                <span>标签（逗号分隔）</span>
                <input
                  className={inputCls}
                  value={(entry.tags ?? []).join(',')}
                  onChange={(e) => update({ tags: e.target.value.split(/[,，]/) })}
                />
              </label>
              <button
                type="button"
                className={removeCls + ' self-end justify-self-end py-2'}
                onClick={() =>
                  onChange({ ...site, timeline: timeline.filter((_, i) => i !== index) })
                }
              >
                <Trash2 className="h-3.5 w-3.5" /> 移除经历
              </button>
            </div>
          );
        })}
      </section>
    </>
  );
}
