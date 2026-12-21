import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Check,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import {
  api,
  formatCurrencyCompact,
  setStoredAdminSecret,
  type AuthMe,
  type FundItem,
  type NoteMeta,
  type ProjectMeta,
  type SaveNotePayload,
  type SaveProjectPayload,
  type SiteConfig,
} from '../lib/api';
import { MarkdownRenderer } from '../components/notes/MarkdownRenderer';

type Tab = 'notes' | 'projects' | 'site' | 'funds';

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
      return 'Google 令牌交换失败，请检查 Client Secret 或回调 URI 配置。';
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

const emptyProject = (): SaveProjectPayload => ({
  slug: '',
  title: '',
  subtitle: '',
  date: new Date().toISOString().slice(0, 10),
  status: 'ACTIVE',
  accent: 'mono',
  tags: [],
  summary: '',
  highlights: [],
  demoUrl: '',
  repoUrl: '',
  featured: true,
  content: '## 背景与架构\n\n在这里介绍项目亮点...',
});

export function AdminPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [auth, setAuth] = useState<AuthMe | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [secretInput, setSecretInput] = useState('');
  const [secretErr, setSecretErr] = useState('');

  const [tab, setTab] = useState<Tab>('notes');
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState(false);

  // Notes state
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [noteForm, setNoteForm] = useState<SaveNotePayload>(emptyNote());
  const [notePreview, setNotePreview] = useState<'edit' | 'split' | 'preview'>('split');
  const [noteTagsText, setNoteTagsText] = useState('');
  const [noteRelatedText, setNoteRelatedText] = useState('');

  // Projects state
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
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

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  };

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

  const loadAllData = useCallback(async () => {
    const [notesRes, projsRes, siteRes, fundsRes] = await Promise.all([
      api.getNotes(),
      api.getProjects(),
      api.getSite(),
      api.getFunds(false),
    ]);
    setNotes(notesRes.notes);
    setProjects(projsRes.projects);
    setSiteForm(siteRes);
    setSkillsText(siteRes.skills.join(', '));
    setFunds(fundsRes.funds);
  }, []);

  useEffect(() => {
    if (auth?.authenticated) {
      loadAllData().catch(() => {});
    }
  }, [auth?.authenticated, loadAllData]);

  const selectNote = async (slug: string) => {
    const res = await api.getNote(slug);
    const n = res.note;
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
  };

  const selectProject = async (slug: string) => {
    const res = await api.getProject(slug);
    const p = res.project;
    setProjForm({
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle,
      date: p.date,
      status: p.status,
      accent: p.accent,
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
  };

  const handleSaveNote = async () => {
    setSaving(true);
    try {
      const payload: SaveNotePayload = {
        ...noteForm,
        tags: noteTagsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        related: noteRelatedText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
      };
      await api.adminSaveNote(payload);
      api.invalidateBootstrap();
      await loadAllData();
      showToast(`笔记「${payload.title}」已保存并立即生效`);
    } catch (err) {
      showToast(`保存失败：${(err as Error).message}`);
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
      setNoteForm(emptyNote());
      setNoteTagsText('');
      setNoteRelatedText('');
      await loadAllData();
      showToast(`已删除笔记 ${slug}`);
    } catch (err) {
      showToast(`删除失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProject = async () => {
    setSaving(true);
    try {
      const payload: SaveProjectPayload = {
        ...projForm,
        tags: projTagsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        highlights: projHighlightsText.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      await api.adminSaveProject(payload);
      api.invalidateBootstrap();
      await loadAllData();
      showToast(`作品「${payload.title}」已保存`);
    } catch (err) {
      showToast(`保存失败：${(err as Error).message}`);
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
      setProjForm(emptyProject());
      setProjTagsText('');
      setProjHighlightsText('');
      await loadAllData();
      showToast(`已删除作品 ${slug}`);
    } catch (err) {
      showToast(`删除失败：${(err as Error).message}`);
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
        skills: skillsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
      };
      await api.adminSaveSite(next);
      api.invalidateBootstrap();
      setSiteForm(next);
      showToast('站点个人资料已保存并生效');
    } catch (err) {
      showToast(`保存失败：${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleAddFundQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(newFundCode.trim())) {
      showToast('请输入 6 位基金代码');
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
      await loadAllData();
      showToast('基金已加入监控池');
    } catch (err) {
      showToast(`添加失败：${(err as Error).message}`);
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

  if (loadingAuth) {
    return (
      <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C] px-6 py-24 text-center font-mono text-xs text-[#6E6E6A]">
        VERIFYING SESSION...
      </div>
    );
  }

  const errCode = searchParams.get('error');
  const errEmail = searchParams.get('email');
  const errText = errorMessage(errCode, errEmail);

  // Login Gate
  if (!auth?.authenticated) {
    return (
      <div className="mx-auto flex min-h-[75vh] max-w-[1280px] items-center justify-center border-x border-[#1C1C1C] px-4 py-16">
        <div className="w-full max-w-md border border-[#2A2A2A] bg-[#0B0B0B] p-8">
          <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#6E6E6A]">
            RESTRICTED ACCESS
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#F3F3EF]">
            内容管理后台
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[#8A8A85]">
            仅放行白名单内已授权的 Google 管理员账号。
          </p>

          {errText && (
            <div className="mt-5 flex items-start gap-2.5 border border-red-500/40 bg-red-950/30 p-3 text-xs leading-relaxed text-red-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errText}</span>
            </div>
          )}

          <div className="mt-6 space-y-4">
            {auth?.googleEnabled ? (
              <a
                href="/api/auth/google/login"
                className="flex w-full items-center justify-center gap-2.5 bg-[#F3F3EF] px-5 py-3 text-xs font-semibold text-[#080808] transition-opacity hover:opacity-90"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.47-1.69 4.31-5.27 4.31-3.17 0-5.76-2.63-5.76-5.89s2.59-5.89 5.76-5.89c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.05 3.2 2.9 7.36 2.9 12.5s4.15 9.3 9.27 9.3c5.35 0 8.9-3.76 8.9-9.05 0-.61-.07-1.08-.15-1.65z"
                  />
                </svg>
                使用 Google 账号登录
              </a>
            ) : (
              <div className="border border-[#262626] bg-[#080808] p-4 font-mono text-[11px] leading-relaxed text-[#8A8A85]">
                Google OAuth 尚未配置完成。请在服务器 <code className="text-[#F3F3EF]">/opt/observatory/.env</code> 填入：
                <pre className="mt-2 overflow-x-auto text-[10px] text-[#B5B5AF]">
{`PUBLIC_BASE_URL=https://tekaopu.duckdns.org
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
ALLOWED_GOOGLE_EMAILS=your@gmail.com`}
                </pre>
              </div>
            )}

            {auth?.secretEnabled && (
              <form
                onSubmit={handleSecretLogin}
                className="space-y-3 border-t border-[#1D1D1D] pt-4"
              >
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E6E6A]">
                  BACKUP SECRET
                </div>
                <input
                  type="password"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="输入备用管理口令"
                  className="w-full border border-[#2B2B2B] bg-[#080808] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
                {secretErr && <div className="text-xs text-red-400">{secretErr}</div>}
                <button
                  type="submit"
                  className="w-full border border-[#333] py-2 text-xs text-[#D6D6D0] hover:border-[#F3F3EF] hover:text-[#F3F3EF]"
                >
                  使用备用口令进入
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Authenticated Admin Workspace
  return (
    <div className="mx-auto max-w-[1280px] border-x border-[#1C1C1C]">
      {/* Admin Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232323] bg-[#0B0B0B] px-6 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-semibold tracking-[0.16em] text-[#F3F3EF]">
            ADMIN CONSOLE
          </span>
          {auth.user && (
            <div className="flex items-center gap-2 border-l border-[#262626] pl-3 text-xs text-[#8A8A85]">
              {auth.user.picture && (
                <img
                  src={auth.user.picture}
                  alt=""
                  className="h-5 w-5 rounded-full grayscale"
                />
              )}
              <span className="font-mono text-[11px] text-[#D6D6D0]">{auth.user.email}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          {toast && (
            <span className="inline-flex items-center gap-1.5 border border-emerald-500/40 bg-emerald-950/30 px-3 py-1 text-xs text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              {toast}
            </span>
          )}
          <Link
            to="/"
            className="inline-flex items-center gap-1 border border-[#2B2B2B] px-3 py-1.5 font-mono text-[11px] text-[#8A8A85] hover:border-[#F3F3EF] hover:text-[#F3F3EF]"
          >
            前台
            <ArrowUpRight className="h-3 w-3" />
          </Link>
          {auth.protected && (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 border border-[#2B2B2B] px-3 py-1.5 font-mono text-[11px] text-[#8A8A85] hover:border-red-400 hover:text-red-300"
            >
              <LogOut className="h-3 w-3" />
              退出
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[#232323] bg-[#080808] px-6 sm:px-8">
        {(
          [
            ['notes', `笔记 (${notes.length})`],
            ['projects', `作品 (${projects.length})`],
            ['site', '个人资料'],
            ['funds', `QDII 基金池 (${funds.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`relative px-5 py-3.5 text-xs transition-colors ${
              tab === id
                ? 'font-semibold text-[#F3F3EF]'
                : 'text-[#777772] hover:text-[#F3F3EF]'
            }`}
          >
            {label}
            {tab === id && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F3F3EF]" />}
          </button>
        ))}
      </div>

      {/* TAB 1: NOTES CMS */}
      {tab === 'notes' && (
        <div className="grid min-h-[72vh] lg:grid-cols-12">
          <div className="border-b border-[#232323] lg:col-span-3 lg:border-r lg:border-b-0">
            <div className="flex items-center justify-between border-b border-[#1D1D1D] p-4">
              <span className="font-mono text-[11px] text-[#6E6E6A]">MARKDOWN NOTES</span>
              <button
                type="button"
                onClick={() => {
                  setNoteForm(emptyNote());
                  setNoteTagsText('');
                  setNoteRelatedText('');
                }}
                className="inline-flex items-center gap-1 bg-[#F3F3EF] px-2.5 py-1 text-[11px] font-semibold text-[#080808]"
              >
                <Plus className="h-3 w-3" />
                新建
              </button>
            </div>
            <div className="divide-y divide-[#1A1A1A]">
              {notes.map((n) => (
                <button
                  key={n.slug}
                  type="button"
                  onClick={() => selectNote(n.slug)}
                  className={`block w-full px-4 py-3 text-left transition-colors hover:bg-[#111] ${
                    noteForm.slug === n.slug ? 'bg-[#141414]' : ''
                  }`}
                >
                  <div className="truncate text-xs font-medium text-[#F3F3EF]">{n.title}</div>
                  <div className="mt-1 flex justify-between font-mono text-[10px] text-[#6E6E6A]">
                    <span>{n.category}</span>
                    <span>{n.date}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 p-6 lg:col-span-9">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">
                  SLUG（英文网址标识）*
                </label>
                <input
                  value={noteForm.slug}
                  onChange={(e) =>
                    setNoteForm({ ...noteForm, slug: e.target.value.toLowerCase() })
                  }
                  placeholder="my-note-slug"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">标题 *</label>
                <input
                  value={noteForm.title}
                  onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
                  placeholder="文章标题"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">日期</label>
                <input
                  value={noteForm.date}
                  onChange={(e) => setNoteForm({ ...noteForm, date: e.target.value })}
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">分类</label>
                <input
                  value={noteForm.category}
                  onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value })}
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">
                  标签（逗号分隔）
                </label>
                <input
                  value={noteTagsText}
                  onChange={(e) => setNoteTagsText(e.target.value)}
                  placeholder="Go, QDII, 思考"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">摘要</label>
                <input
                  value={noteForm.summary}
                  onChange={(e) => setNoteForm({ ...noteForm, summary: e.target.value })}
                  placeholder="一句话摘要"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">
                  关联笔记 Slug（逗号分隔）
                </label>
                <input
                  value={noteRelatedText}
                  onChange={(e) => setNoteRelatedText(e.target.value)}
                  placeholder="slug-a, slug-b"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-y border-[#1D1D1D] py-2">
              <div className="flex gap-1 font-mono text-[11px]">
                {(['edit', 'split', 'preview'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setNotePreview(m)}
                    className={`px-2.5 py-1 uppercase ${
                      notePreview === m ? 'bg-[#F3F3EF] text-[#080808]' : 'text-[#777772]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {noteForm.slug && (
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(noteForm.slug)}
                    className="inline-flex items-center gap-1 border border-red-500/40 px-3 py-1.5 text-xs text-red-400 hover:bg-red-950/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveNote}
                  className="inline-flex items-center gap-1.5 bg-[#F3F3EF] px-4 py-1.5 text-xs font-semibold text-[#080808] disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  保存发布
                </button>
              </div>
            </div>

            <div className={`grid gap-4 ${notePreview === 'split' ? 'lg:grid-cols-2' : ''}`}>
              {notePreview !== 'preview' && (
                <textarea
                  value={noteForm.content}
                  onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })}
                  rows={18}
                  className="w-full border border-[#262626] bg-[#0A0A0A] p-4 font-mono text-xs leading-relaxed text-[#E5E5E0] focus:border-[#F3F3EF] focus:outline-none"
                />
              )}
              {notePreview !== 'edit' && (
                <div className="max-h-[460px] overflow-y-auto border border-[#232323] bg-[#0B0B0B] p-5">
                  <MarkdownRenderer content={noteForm.content} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PROJECTS CMS */}
      {tab === 'projects' && (
        <div className="grid min-h-[72vh] lg:grid-cols-12">
          <div className="border-b border-[#232323] lg:col-span-3 lg:border-r lg:border-b-0">
            <div className="flex items-center justify-between border-b border-[#1D1D1D] p-4">
              <span className="font-mono text-[11px] text-[#6E6E6A]">PROJECTS</span>
              <button
                type="button"
                onClick={() => {
                  setProjForm(emptyProject());
                  setProjTagsText('');
                  setProjHighlightsText('');
                }}
                className="inline-flex items-center gap-1 bg-[#F3F3EF] px-2.5 py-1 text-[11px] font-semibold text-[#080808]"
              >
                <Plus className="h-3 w-3" />
                新建
              </button>
            </div>
            <div className="divide-y divide-[#1A1A1A]">
              {projects.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => selectProject(p.slug)}
                  className={`block w-full px-4 py-3 text-left transition-colors hover:bg-[#111] ${
                    projForm.slug === p.slug ? 'bg-[#141414]' : ''
                  }`}
                >
                  <div className="truncate text-xs font-medium text-[#F3F3EF]">{p.title}</div>
                  <div className="mt-1 flex justify-between font-mono text-[10px] text-[#6E6E6A]">
                    <span>{p.status}</span>
                    <span>{p.date}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 p-6 lg:col-span-9">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">SLUG *</label>
                <input
                  value={projForm.slug}
                  onChange={(e) =>
                    setProjForm({ ...projForm, slug: e.target.value.toLowerCase() })
                  }
                  placeholder="my-project"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">作品名称 *</label>
                <input
                  value={projForm.title}
                  onChange={(e) => setProjForm({ ...projForm, title: e.target.value })}
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">副标题</label>
                <input
                  value={projForm.subtitle}
                  onChange={(e) => setProjForm({ ...projForm, subtitle: e.target.value })}
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">状态</label>
                <input
                  value={projForm.status}
                  onChange={(e) => setProjForm({ ...projForm, status: e.target.value })}
                  placeholder="ONLINE / ACTIVE"
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">演示 URL</label>
                <input
                  value={projForm.demoUrl}
                  onChange={(e) => setProjForm({ ...projForm, demoUrl: e.target.value })}
                  placeholder="/funds 或 https://..."
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">仓库 URL</label>
                <input
                  value={projForm.repoUrl}
                  onChange={(e) => setProjForm({ ...projForm, repoUrl: e.target.value })}
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">
                  技术标签（逗号分隔）
                </label>
                <input
                  value={projTagsText}
                  onChange={(e) => setProjTagsText(e.target.value)}
                  className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">简介摘要</label>
                <textarea
                  value={projForm.summary}
                  onChange={(e) => setProjForm({ ...projForm, summary: e.target.value })}
                  rows={3}
                  className="w-full border border-[#262626] bg-[#0B0B0B] p-3 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">
                  核心亮点（每行一条）
                </label>
                <textarea
                  value={projHighlightsText}
                  onChange={(e) => setProjHighlightsText(e.target.value)}
                  rows={3}
                  className="w-full border border-[#262626] bg-[#0B0B0B] p-3 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] text-[#6E6E6A]">项目详情 MARKDOWN</span>
                <div className="flex gap-2">
                  {projForm.slug && (
                    <button
                      type="button"
                      onClick={() => handleDeleteProject(projForm.slug)}
                      className="inline-flex items-center gap-1 border border-red-500/40 px-3 py-1.5 text-xs text-red-400 hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveProject}
                    className="inline-flex items-center gap-1.5 bg-[#F3F3EF] px-4 py-1.5 text-xs font-semibold text-[#080808] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    保存作品
                  </button>
                </div>
              </div>
              <textarea
                value={projForm.content}
                onChange={(e) => setProjForm({ ...projForm, content: e.target.value })}
                rows={12}
                className="w-full border border-[#262626] bg-[#0A0A0A] p-4 font-mono text-xs leading-relaxed text-[#E5E5E0] focus:border-[#F3F3EF] focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SITE PROFILE */}
      {tab === 'site' && siteForm && (
        <div className="max-w-3xl space-y-5 p-6 sm:p-10">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">品牌 / 站点标识</label>
              <input
                value={siteForm.brand}
                onChange={(e) => setSiteForm({ ...siteForm, brand: e.target.value })}
                className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">副标识</label>
              <input
                value={siteForm.brandSub}
                onChange={(e) => setSiteForm({ ...siteForm, brandSub: e.target.value })}
                className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">个人称呼</label>
              <input
                value={siteForm.ownerName}
                onChange={(e) => setSiteForm({ ...siteForm, ownerName: e.target.value })}
                className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">所在城市</label>
              <input
                value={siteForm.location}
                onChange={(e) => setSiteForm({ ...siteForm, location: e.target.value })}
                className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">职业头衔</label>
            <input
              value={siteForm.role}
              onChange={(e) => setSiteForm({ ...siteForm, role: e.target.value })}
              className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">首页主标题</label>
            <input
              value={siteForm.heroTitle}
              onChange={(e) => setSiteForm({ ...siteForm, heroTitle: e.target.value })}
              className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">首页介绍文案</label>
            <textarea
              value={siteForm.heroDesc}
              onChange={(e) => setSiteForm({ ...siteForm, heroDesc: e.target.value })}
              rows={3}
              className="w-full border border-[#262626] bg-[#0B0B0B] p-3 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">关于我简介</label>
            <textarea
              value={siteForm.bio}
              onChange={(e) => setSiteForm({ ...siteForm, bio: e.target.value })}
              rows={3}
              className="w-full border border-[#262626] bg-[#0B0B0B] p-3 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">
              技能标签（逗号分隔）
            </label>
            <input
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] text-[#6E6E6A]">页脚文字</label>
            <input
              value={siteForm.footerNote}
              onChange={(e) => setSiteForm({ ...siteForm, footerNote: e.target.value })}
              className="w-full border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSite}
            className="inline-flex items-center gap-1.5 bg-[#F3F3EF] px-5 py-2.5 text-xs font-semibold text-[#080808] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            保存个人资料
          </button>
        </div>
      )}

      {/* TAB 4: QDII FUNDS */}
      {tab === 'funds' && (
        <div className="space-y-6 p-6 sm:p-8">
          <form onSubmit={handleAddFundQuick} className="flex flex-wrap items-center gap-2">
            <input
              value={newFundCode}
              onChange={(e) => setNewFundCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="输入 6 位基金代码"
              className="w-44 border border-[#262626] bg-[#0B0B0B] px-3 py-2 font-mono text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
            <input
              value={newFundNote}
              onChange={(e) => setNewFundNote(e.target.value)}
              placeholder="个人备注（可选）"
              className="w-64 border border-[#262626] bg-[#0B0B0B] px-3 py-2 text-xs text-[#F3F3EF] focus:border-[#F3F3EF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 bg-[#F3F3EF] px-4 py-2 text-xs font-semibold text-[#080808]"
            >
              <Plus className="h-3.5 w-3.5" />
              加入监控
            </button>
            <button
              type="button"
              onClick={async () => {
                await api.getFunds(true);
                await loadAllData();
                showToast('已强制刷新全部基金限购数据');
              }}
              className="ml-auto inline-flex items-center gap-1.5 border border-[#2B2B2B] px-3.5 py-2 text-xs text-[#D6D6D0] hover:border-[#F3F3EF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              立即同步东方财富
            </button>
          </form>

          <div className="divide-y divide-[#1B1B1B] border border-[#232323]">
            {funds.map((f) => (
              <div
                key={f.code}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-[#0F0F0F]"
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      await api.updateFund(f.code, { starred: !f.starred });
                      await loadAllData();
                    }}
                    className="text-[#555550] hover:text-[#F3F3EF]"
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${f.starred ? 'fill-[#F3F3EF] text-[#F3F3EF]' : ''}`}
                    />
                  </button>
                  <span className="font-mono text-[#8A8A85]">{f.code}</span>
                  <span className="text-[#F3F3EF]">{f.name}</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-mono text-[#A3A39E]">
                    {f.status === 'suspended'
                      ? '暂停申购'
                      : f.status === 'open'
                        ? '不限额'
                        : `限额 ${formatCurrencyCompact(f.effectiveDailyLimit)}`}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(`移除 ${f.name} (${f.code})？`)) return;
                      await api.deleteFund(f.code);
                      api.invalidateBootstrap();
                      await loadAllData();
                      showToast(`已移除 ${f.code}`);
                    }}
                    className="text-[#555550] hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
