import { useState } from 'react';
import { KeyRound, Loader2, X } from 'lucide-react';
import { api, setStoredAdminSecret } from '../../lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export function AdminAuthModal({ open, onClose, onUnlocked }: Props) {
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.verifyAuth(secret.trim());
      setStoredAdminSecret(secret.trim());
      setSecret('');
      onUnlocked();
      onClose();
    } catch (err) {
      setError((err as Error).message || '口令验证失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <div className="hud-card w-full max-w-sm rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-white">
            <KeyRound className="h-5 w-5 text-amber-400" />
            <h3 className="font-bold">输入管理员口令</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          当前服务端开启了 ADMIN_SECRET 写保护，验证通过后即可在本浏览器增删改自选监控基金。
        </p>

        <form onSubmit={submit} className="mt-4 space-y-3">
          <input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="输入 ADMIN_SECRET"
            className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
            autoFocus
          />
          {error && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 px-3.5 py-2 text-xs text-slate-300 hover:bg-white/5"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={loading || !secret.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              解锁写权限
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
