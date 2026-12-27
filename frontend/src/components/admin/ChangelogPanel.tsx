import { GitCommitHorizontal, Orbit, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  api,
  type ChangelogEntry,
  type ChangelogLevel,
  type SaveChangelogPayload,
} from '../../lib/api';
import { createOrbit } from './changelogOrbit';

const levels = { milestone: '里程碑', major: '大改动', minor: '小改动' };
const pad = (n: number) => String(n).padStart(2, '0');

type Props = {
  readOnly?: boolean;
  showToast?: (message: string, type?: 'ok' | 'error') => void;
};

function sameEntries(a: ChangelogEntry[], b: ChangelogEntry[]) {
  return a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b));
}

export function ChangelogPanel({ readOnly = false, showToast }: Props) {
  const [initial] = useState(
    () => (readOnly ? api.readCachedChangelog() : api.readCachedAdminChangelog())?.entries
  );
  const [entries, setEntries] = useState<ChangelogEntry[]>(initial ?? []);
  const [loading, setLoading] = useState(!initial);
  const [pending, setPending] = useState<ChangelogEntry[] | null>(null);
  const orbit = useRef<ReturnType<typeof createOrbit>>();
  const readVersion = useRef(0);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [editor, setEditor] = useState<ChangelogEntry | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const active = entries[index];

  useEffect(() => {
    const version = ++readVersion.current;
    const hasInitial = !!initial && !attempt;
    const requestSilent = readOnly ? api.hasSessionChangelog() && !attempt : hasInitial;
    setLoading(!hasInitial);
    setLoadError('');
    const get = readOnly ? api.getChangelog : api.adminGetChangelog;
    get({ silent: requestSilent, force: attempt > 0 })
      .then(({ entries: next }) => {
        if (version !== readVersion.current || sameEntries(entries, next)) return;
        if (hasInitial && entries.length) setPending(next);
        else setEntries(next);
      })
      .catch((error) => {
        if (version === readVersion.current && !hasInitial) setLoadError(error.message);
      })
      .finally(() => {
        if (version === readVersion.current) setLoading(false);
      });
    return () => {
      ++readVersion.current;
    };
  }, [attempt, readOnly, initial]);

  // A changed snapshot must not replace the active card or release pointer capture.
  useEffect(() => {
    if (!pending || open || editor || busy) return;
    let frame = 0;
    function apply(next: ChangelogEntry[]) {
      if (orbit.current?.hasPointer) {
        frame = requestAnimationFrame(() => apply(next));
        return;
      }
      const target = index ? next.findIndex((e) => e.id === active?.id) : 0;
      setIndex(target >= 0 ? target : Math.max(0, Math.min(index, next.length - 1)));
      setEntries(next);
      setPending(null);
    }
    apply(pending);
    return () => cancelAnimationFrame(frame);
  }, [pending, open, editor, busy, index, active]);

  function go(to: number, inspect = open) {
    if (busy || editor || !entries[to]) return;
    setIndex(to);
    setConfirm(false);
    setOpen(inspect);
  }

  async function mutate(input?: SaveChangelogPayload) {
    if (readOnly || busy) return;
    ++readVersion.current;
    setPending(null);
    setBusy(true);
    setSaveError('');
    try {
      let saved: ChangelogEntry | undefined;
      if (input && editor) {
        saved =
          editor === 'new'
            ? await api.adminCreateChangelog(input)
            : await api.adminUpdateChangelog(editor.id, input);
      } else {
        await api.adminDeleteChangelog(active.id);
      }
      setEditor(null);
      setConfirm(false);
      // A failed read after a successful POST must not invite a duplicate submission.
      let next: ChangelogEntry[];
      try {
        next = (await api.adminGetChangelog({ force: true })).entries;
        showToast?.(saved ? '改动记录已保存' : '改动记录已删除');
      } catch {
        next = entries.filter((e) => e.id !== (saved?.id ?? active.id));
        if (saved) next.push(saved);
        next.sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            b.sortOrder - a.sortOrder ||
            b.createdAt.localeCompare(a.createdAt) ||
            b.id.localeCompare(a.id)
        );
        showToast?.('操作已生效，暂时无法刷新完整日志', 'error');
      }
      const target = next.findIndex((e) => e.id === saved?.id);
      if (!sameEntries(entries, next)) setEntries(next);
      setIndex(target >= 0 ? target : Math.max(0, Math.min(index, next.length - 1)));
      setOpen(target >= 0);
    } catch (error) {
      const message = (error as Error).message;
      setSaveError(message);
      showToast?.(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function edit(value: ChangelogEntry | 'new') {
    if (readOnly) return;
    setSaveError('');
    setConfirm(false);
    setEditor(value);
  }

  return (
    <section className="change-log" aria-label="改动日志">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4 sm:px-8">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Orbit size={16} />
          改动日志
        </h2>
        <div className="flex gap-4 text-xs text-ink-muted">
          {Object.entries(levels).map(([key, label]) => (
            <span key={key} data-level={key}>
              <i className="log-dot" />
              {label}
            </span>
          ))}
        </div>
        <div className="ml-auto flex gap-3">
          <button className="log-action" disabled={!active || busy} onClick={() => go(0, false)}>
            <RotateCcw size={13} />
            回到最新
          </button>
          {!readOnly && (
            <button
              className="log-action log-primary"
              disabled={busy || loading || !!loadError}
              onClick={() => edit('new')}
            >
              ＋ 记录改动
            </button>
          )}
        </div>
      </header>
      {active ? (
        <Flight
          orbit={orbit}
          entries={entries}
          index={index}
          open={open}
          go={go}
          paused={(!readOnly && !!editor) || busy}
        >
          {open && (
            <article aria-label="改动详情" className="log-detail">
              <header className="flex items-center gap-3 border-b border-line font-mono tabular-nums text-xs text-ink-2">
                <span className="log-badge">{levels[active.level]}</span>
                <time>{active.date}</time>
                <button
                  aria-label="关闭详情"
                  className="ml-auto p-1 hover:text-ink"
                  onClick={() => go(index, false)}
                >
                  <X size={16} />
                </button>
              </header>
              <div className="log-body" tabIndex={0}>
                <h3 className="text-lg font-semibold leading-snug">{active.title}</h3>
                {(!readOnly || active.commitRef) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs text-ink-muted">
                    {!readOnly && (
                      <span className="admin-badge border border-line px-1.5 py-0.5">
                        {active.source === 'release' ? '内置发布' : '手动记录'}
                      </span>
                    )}
                    {active.commitRef ? (
                      <>
                        <GitCommitHorizontal size={15} />
                        {active.commitRef}
                      </>
                    ) : (
                      !readOnly && (
                        <>
                          <GitCommitHorizontal size={15} />
                          未关联提交
                        </>
                      )
                    )}
                  </div>
                )}
                {active.summary && (
                  <p className="mt-5 whitespace-pre-wrap text-sm leading-6 text-ink-2">
                    {active.summary}
                  </p>
                )}
                <ul className="mt-3 space-y-2 text-[13px] leading-6 text-ink-body">
                  {active.details.map((detail, i) => (
                    <li key={i}>{detail}</li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-3 text-xs text-ink-muted">
                  {active.tags.map((tag, i) => (
                    <span key={i}>#{tag}</span>
                  ))}
                </div>
              </div>
              <footer className="flex flex-wrap items-center gap-3 border-t border-line">
                {readOnly ? (
                  <>
                    <button
                      className="log-action"
                      disabled={index === 0}
                      onClick={() => go(index - 1)}
                    >
                      ← 上一节点
                    </button>
                    <button
                      className="log-action ml-auto text-accent"
                      disabled={index === entries.length - 1}
                      onClick={() => go(index + 1)}
                    >
                      前往下一节点 →
                    </button>
                  </>
                ) : confirm ? (
                  <>
                    <span className="text-xs text-danger">确认删除此记录？</span>
                    <button
                      className="log-action ml-auto"
                      disabled={busy}
                      onClick={() => setConfirm(false)}
                    >
                      取消
                    </button>
                    <button
                      className="log-action text-danger"
                      disabled={busy}
                      onClick={() => mutate()}
                    >
                      确认删除
                    </button>
                  </>
                ) : (
                  <>
                    <button className="log-action" disabled={busy} onClick={() => edit(active)}>
                      <Pencil size={13} />
                      编辑
                    </button>
                    <button
                      className="log-action hover:text-danger"
                      disabled={busy}
                      onClick={() => setConfirm(true)}
                    >
                      <Trash2 size={13} />
                      删除
                    </button>
                    <button
                      className="log-action ml-auto text-accent"
                      disabled={busy || index === entries.length - 1}
                      onClick={() => go(index + 1)}
                    >
                      前往下一节点 →
                    </button>
                  </>
                )}
              </footer>
            </article>
          )}
        </Flight>
      ) : (
        <div
          className="grid min-h-72 place-content-center gap-4 text-center text-sm text-ink-muted"
          role="status"
        >
          {loading
            ? '正在读取改动日志…'
            : loadError ||
              (readOnly ? '暂无改动记录。' : '暂无改动记录，点击「记录改动」添加起点。')}
          {loadError && <button onClick={() => setAttempt((a) => a + 1)}>重试</button>}
        </div>
      )}
      {!readOnly && editor && (
        <Editor
          entries={entries}
          entry={editor === 'new' ? undefined : editor}
          busy={busy}
          error={saveError}
          cancel={() => setEditor(null)}
          save={mutate}
        />
      )}
    </section>
  );
}

type FlightProps = {
  orbit: React.MutableRefObject<ReturnType<typeof createOrbit> | undefined>;
  entries: ChangelogEntry[];
  index: number;
  open: boolean;
  paused: boolean;
  go: (to: number, inspect?: boolean) => void;
  children: React.ReactNode;
};

function Flight({ orbit, entries, index, open, paused, go, children }: FlightProps) {
  const stage = useRef<HTMLDivElement>(null);
  const goRef = useRef(go);
  const wheel = useRef({ delta: 0, last: 0, lock: 0 });
  useLayoutEffect(() => {
    goRef.current = go;
  }, [go]);
  useLayoutEffect(() => {
    const scene = createOrbit(stage.current!, (to, inspect = false) => goRef.current(to, inspect));
    orbit.current = scene;
    return () => {
      orbit.current = undefined;
      scene.destroy();
    };
  }, [orbit]);
  useLayoutEffect(() => {
    orbit.current?.setView(entries, index, open, paused);
  }, [entries, index, open, paused]);

  useEffect(() => {
    if (paused) return;
    const el = stage.current!;
    function key(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      if (e.key === 'Escape') go(index, false);
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (
        e.target instanceof HTMLElement &&
        e.target.matches('.log-body') &&
        e.target.scrollHeight > e.target.clientHeight
      )
        return;
      e.preventDefault();
      if (!orbit.current?.dragging) go(index + (e.key === 'ArrowDown' ? 1 : -1));
    }
    function scroll(e: WheelEvent) {
      if (
        e.ctrlKey ||
        (e.target as Element).closest('.log-detail') ||
        Math.abs(e.deltaX) >= Math.abs(e.deltaY)
      )
        return;
      if (orbit.current?.dragging) {
        e.preventDefault();
        return;
      }
      const state = wheel.current;
      const now = performance.now();
      const direction = Math.sign(e.deltaY);
      if (now - state.last > 160 || direction !== Math.sign(state.delta)) state.delta = 0;
      state.last = now;
      if (now < state.lock) {
        e.preventDefault();
        return;
      }
      if (!entries[index + direction]) return;
      e.preventDefault();
      state.delta += e.deltaY * (e.deltaMode ? 32 : 1);
      if (Math.abs(state.delta) < 42) return;
      state.lock = now + 430;
      state.delta = 0;
      go(index + direction);
    }
    window.addEventListener('keydown', key);
    el.addEventListener('wheel', scroll, { passive: false });
    return () => {
      window.removeEventListener('keydown', key);
      el.removeEventListener('wheel', scroll);
    };
  }, [entries, index, go, paused]);

  return (
    <div ref={stage} className="log-stage">
      <canvas className="log-webgl" aria-hidden="true" />
      <canvas
        className="log-overlay"
        aria-hidden="true"
        data-draggable={!paused && entries.length > 1}
      />
      <div className="log-hud font-mono" aria-hidden="true">
        <span>
          {index === 0 ? '最新' : index === entries.length - 1 ? '最早' : '航点'}
          {' · '}
          {entries[index].date}
        </span>
        <span className="log-position" />
        <div className="log-scale">
          <svg width="9" height="6" viewBox="0 0 9 6" fill="currentColor">
            <path d="M0 0h9L4.5 6Z" />
          </svg>
        </div>
      </div>
      <div className="log-nodes">
        {entries.map((e, i) => (
          <div
            key={e.id}
            className="log-node"
            data-level={e.level}
            aria-current={i === index ? 'step' : undefined}
            data-expanded={open && i === index}
          >
            <button
              className="log-tag"
              title={e.title}
              aria-expanded={open && i === index}
              onClick={() => go(i, true)}
            >
              <time className="font-mono tabular-nums">{e.date}</time>
              <span>{e.title}</span>
            </button>
            {open && i === index && children}
          </div>
        ))}
      </div>
    </div>
  );
}

function Editor({
  entries,
  entry,
  busy,
  error,
  save,
  cancel,
}: {
  entries: ChangelogEntry[];
  entry?: ChangelogEntry;
  busy: boolean;
  error: string;
  save: (input: SaveChangelogPayload) => void;
  cancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '').trim();
    const split = (name: string, by: RegExp) =>
      field(name)
        .split(by)
        .map((v) => v.trim())
        .filter(Boolean);
    const date = field('date');
    const last = entries.reduce((n, e) => (e.date === date ? Math.max(e.sortOrder, n) : n), 0);
    const order = field('sortOrder');
    save({
      title: field('title'),
      date,
      level: field('level') as ChangelogLevel,
      sortOrder: order ? Number(order) : last + 10,
      version: entry?.version ?? '',
      summary: field('summary'),
      details: split('details', /\n/),
      tags: split('tags', /[,，]/),
      commitRef: field('commitRef'),
    });
  }
  return (
    <dialog
      className="log-editor"
      ref={dialog}
      aria-labelledby="log-editor-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) cancel();
      }}
    >
      <form onSubmit={submit}>
        <header className="mb-5 flex items-center justify-between">
          <h3 id="log-editor-title" className="font-semibold">
            {entry ? '编辑改动' : '记录改动'}
          </h3>
          <button type="button" disabled={busy} aria-label="关闭" onClick={cancel}>
            <X size={17} />
          </button>
        </header>
        <fieldset disabled={busy} className="grid grid-cols-2 gap-4">
          <label className="col-span-2">
            标题
            <input name="title" required pattern=".*\S.*" defaultValue={entry?.title} />
          </label>
          <label>
            日期
            <input name="date" type="date" required defaultValue={entry?.date ?? today} />
          </label>
          <label>
            改动级别
            <select name="level" defaultValue={entry?.level ?? 'minor'}>
              {Object.entries(levels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            当日顺序
            <input
              name="sortOrder"
              type="number"
              step="1"
              placeholder="默认排在最前"
              defaultValue={entry?.sortOrder}
            />
          </label>
          <label className="col-span-2">
            摘要
            <textarea name="summary" rows={2} defaultValue={entry?.summary} />
          </label>
          <label className="col-span-2">
            详情（每行一条）
            <textarea name="details" rows={4} defaultValue={entry?.details.join('\n')} />
          </label>
          <label>
            标签（逗号分隔）
            <input name="tags" defaultValue={entry?.tags.join(', ')} />
          </label>
          <label>
            提交引用
            <input name="commitRef" defaultValue={entry?.commitRef} />
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <footer className="mt-5 flex justify-end gap-4">
          <button type="button" className="log-action" disabled={busy} onClick={cancel}>
            取消
          </button>
          <button className="log-action log-primary" disabled={busy}>
            {busy ? '保存中…' : '保存改动'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
