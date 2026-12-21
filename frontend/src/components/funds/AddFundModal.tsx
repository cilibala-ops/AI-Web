import { useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { api } from '../../lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
  onNeedAuth: () => void;
}

export function AddFundModal({ open, onClose, onAdded, onNeedAuth }: Props) {
  const [code, setCode] = useState('');
  const [indexType, setIndexType] = useState('auto');
  const [shareClass, setShareClass] = useState('auto');
  const [note, setNote] = useState('');
  const [starred, setStarred] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(code.trim())) {
      setError('请输入有效的 6 位公募基金代码（例如 270042 或 018065）');
      return;
    }

    setSubmitting(true);
    try {
      await api.addFund({
        code: code.trim(),
        indexType,
        shareClass,
        note: note.trim(),
        starred,
      });
      setCode('');
      setNote('');
      setStarred(false);
      onAdded();
      onClose();
    } catch (err) {
      const typed = err as Error & { needAuth?: boolean };
      if (typed.needAuth) {
        onNeedAuth();
      }
      setError(typed.message || '添加失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4">
      <div className="w-full max-w-md border border-line-strong bg-surface p-6">
        <div className="flex items-start justify-between border-b border-line pb-4">
          <div>
            <h3 className="text-base font-semibold text-ink">添加监控基金</h3>
            <p className="mt-1 text-xs text-ink-dim">
              输入 6 位代码，后端实时拉取最新限购状态与单日限额。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-ink-dim transition-colors hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              基金代码 *
            </label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="例如 018044 / 017030"
              className="w-full border border-line bg-bg px-3 py-2 font-mono text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                追踪指数
              </label>
              <select
                value={indexType}
                onChange={(e) => setIndexType(e.target.value)}
                className="w-full border border-line bg-bg px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="auto">自动识别</option>
                <option value="nasdaq100">纳斯达克 100</option>
                <option value="sp500">标普 500</option>
                <option value="other">其他</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                份额类型
              </label>
              <select
                value={shareClass}
                onChange={(e) => setShareClass(e.target.value)}
                className="w-full border border-line bg-bg px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="auto">自动识别</option>
                <option value="A">A 类</option>
                <option value="C">C 类</option>
                <option value="D">D 类</option>
                <option value="E">E 类</option>
                <option value="F">F 类</option>
                <option value="I">I 类</option>
                <option value="T">T 类</option>
                <option value="USD">美元</option>
                <option value="OTHER">其他</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              备注（可选）
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="渠道或定投说明"
              className="w-full border border-line bg-bg px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-body">
            <input
              type="checkbox"
              checked={starred}
              onChange={(e) => setStarred(e.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            标记为重点关注
          </label>

          {error && (
            <div className="border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={onClose}
              className="border border-line px-4 py-2 text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  查询中...
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  确认添加
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
