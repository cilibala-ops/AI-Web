import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4">
      <div className="w-full max-w-sm border border-line-strong bg-surface p-6">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h3 className="text-sm font-semibold text-ink">管理员口令</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-ink-dim hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-ink-dim">
          服务端启用了写保护，输入 ADMIN_SECRET 后即可在本浏览器修改自选基金池。
        </p>

        <form onSubmit={submit} className="mt-4 space-y-3">
          <input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="ADMIN_SECRET"
            className="w-full border border-line bg-bg px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
            autoFocus
          />
          {error && (
            <div className="border border-danger-border bg-danger-bg px-3 py-1.5 text-xs text-danger">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-line px-3.5 py-1.5 text-xs text-ink-muted hover:text-ink"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={loading || !secret.trim()}
              className="inline-flex items-center gap-1.5 bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              验证
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
