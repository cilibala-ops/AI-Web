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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <div className="hud-card w-full max-w-md rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-white">添加场外监控基金</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              服务端将实时向天天基金核验代码并拉取限购状态与额度
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              6 位基金代码 *
            </label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="例如 018044 / 017030 / 006479"
              className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                追踪指数归属
              </label>
              <select
                value={indexType}
                onChange={(e) => setIndexType(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="auto">自动识别（推荐）</option>
                <option value="nasdaq100">纳斯达克 100</option>
                <option value="sp500">标普 500</option>
                <option value="other">其他 QDII / 宽基</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                份额类型
              </label>
              <select
                value={shareClass}
                onChange={(e) => setShareClass(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="auto">自动识别</option>
                <option value="A">A 类</option>
                <option value="C">C 类</option>
                <option value="USD">美元份额</option>
                <option value="OTHER">其他</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              个人备注（可选）
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：支付宝可买 / 长期定投底仓"
              className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2 text-sm text-white placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={starred}
              onChange={(e) => setStarred(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-slate-900 accent-amber-400"
            />
            加入重点星标关注
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 px-4 py-2 text-sm text-slate-300 hover:bg-white/5"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  核验并拉取中...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  确认加入监控
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
