import { Bell, Check, MailCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type SubscriptionScope, subscriptionScopes } from '../../lib/api';

interface Props {
  watchedCodes: ReadonlySet<string>;
  onClose: () => void;
}

const primary =
  'w-full rounded-full bg-accent py-3 text-sm font-semibold text-accent-ink hover:opacity-90 disabled:opacity-45';
const field =
  'min-w-0 rounded-xl border border-line bg-bg px-3 py-3 text-sm outline-none focus:border-accent';

export function SubscribeModal({ watchedCodes, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPress = useRef(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [enabled, setEnabled] = useState<boolean>();
  const [scope, setScope] = useState<SubscriptionScope>('all');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [remaining, setRemaining] = useState(0);
  const resendAt = useRef(0);
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);
  const [success, setSuccess] = useState(false);
  const [submittedCount, setSubmittedCount] = useState(0);
  const [error, setError] = useState('');
  const normalized = email.trim().toLowerCase();
  const canWatch = watchedCodes.size > 0 && watchedCodes.size <= 200;

  useEffect(() => {
    if (scope === 'watched' && !canWatch) {
      setScope('all');
    }
  }, [scope, canWatch]);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    let live = true;
    api
      .getFundSubscriptionConfig()
      .then((config) => {
        if (live) setEnabled(config.enabled);
      })
      .catch((err) => {
        if (live) setError(err.message);
      });
    return () => {
      live = false;
      document.body.style.overflow = overflow;
      el.close();
    };
  }, []);

  useEffect(() => {
    if (!remaining || success) return;
    const tick = () => setRemaining(Math.max(0, Math.ceil((resendAt.current - Date.now()) / 1000)));
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [remaining, success]);

  async function send() {
    if (busy || remaining || !emailInput.current?.reportValidity()) return;
    setBusy('send');
    setError('');
    try {
      await api.sendFundSubscriptionCode(normalized);
      setSentTo(normalized);
      setCode('');
      resendAt.current = Date.now() + 60_000;
      setRemaining(60);
      codeInput.current?.focus();
    } catch (err) {
      setSentTo('');
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function verify() {
    if (busy || code.length !== 6) return;
    setBusy('verify');
    setError('');
    try {
      const codes = scope === 'watched' ? [...watchedCodes] : [];
      await api.verifyFundSubscription({
        email: normalized,
        code,
        scope,
        fundCodes: codes,
      });
      setSubmittedCount(codes.length);
      setSuccess(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="subscription-title"
      onCancel={onClose}
      onPointerDown={(e) => {
        backdropPress.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropPress.current && e.target === e.currentTarget) onClose();
        backdropPress.current = false;
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/55"
    >
      <div className="p-5 sm:p-7">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="subscription-title"
            className="flex items-center gap-2 text-lg font-semibold tracking-tight"
          >
            {success ? (
              <MailCheck className="h-5 w-5 text-status-open" />
            ) : (
              <Bell className="h-5 w-5 text-accent" />
            )}
            {success ? '订阅成功' : '订阅异动提醒'}
          </h2>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-full p-2 text-ink-muted hover:bg-surface-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {success ? (
          <div className="mt-5 space-y-5 text-sm leading-relaxed text-ink-muted" role="status">
            <p>
              已为 <strong className="break-all text-ink">{normalized}</strong> 开启提醒。
            </p>
            <p className="rounded-xl border border-line bg-bg p-4 text-ink">
              {subscriptionScopes[scope]} {scope === 'watched' && `· ${submittedCount} 只`}
            </p>
            <p>重新验证邮箱即可修改订阅范围，也可以随时通过邮件底部的链接退订。</p>
            <button className={primary} onClick={onClose}>
              完成
            </button>
          </div>
        ) : !enabled ? (
          <p role="status" className="mt-4 text-sm leading-relaxed text-ink-muted">
            {error ||
              (enabled === false
                ? '发信服务暂未启用。你仍可在基金列表中关注基金，查看最新异动。'
                : '正在检查发信服务…')}
          </p>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              每日北京时间 09:30、14:30
              定时汇总发送（有异动才发、夜间静默，窗口内先停后复原自动抵消），不含美元份额和封闭期基金。
            </p>
            <fieldset disabled={!!busy}>
              <legend className="mb-2 text-xs font-medium">订阅范围</legend>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(subscriptionScopes) as SubscriptionScope[]).map((key) => {
                  const disabled = key === 'watched' && !canWatch;
                  return (
                    <label
                      key={key}
                      className={`flex items-center justify-between gap-1 rounded-xl border px-3 py-3 text-xs focus-within:ring-1 focus-within:ring-accent ${
                        scope === key
                          ? 'border-accent bg-accent-soft text-ink'
                          : 'border-line text-ink-muted'
                      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-accent'}`}
                    >
                      <input
                        type="radio"
                        name="scope"
                        className="sr-only"
                        checked={scope === key}
                        disabled={disabled}
                        onChange={() => setScope(key)}
                      />
                      <span>
                        {subscriptionScopes[key]}
                        {key === 'watched' && ` (${watchedCodes.size})`}
                      </span>
                      {scope === key && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
                    </label>
                  );
                })}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-dim">
                {!watchedCodes.size
                  ? '先在基金列表中点亮星标，即可订阅关注列表。'
                  : !canWatch
                    ? '关注列表最多可订阅 200 只基金。'
                    : '关注列表以本次订阅为准。修改星标后，请重新验证以更新订阅。'}
              </p>
            </fieldset>
            <div>
              <label htmlFor="subscription-email" className="mb-2 block text-xs font-medium">
                接收邮箱
              </label>
              <div className="flex gap-2">
                <input
                  id="subscription-email"
                  ref={emailInput}
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  placeholder="you@example.com"
                  value={email}
                  readOnly={!!busy}
                  className={`${field} flex-1`}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError('');
                    setCode('');
                  }}
                />
                <button
                  type="button"
                  onClick={send}
                  disabled={!!busy || remaining > 0 || !normalized}
                  className="shrink-0 rounded-xl border border-line px-3 text-xs font-medium hover:border-accent disabled:opacity-50"
                >
                  {busy === 'send' ? '发送中…' : remaining ? `${remaining}s 后重发` : '发送验证码'}
                </button>
              </div>
              {sentTo && normalized === sentTo && (
                <p role="status" className="mt-2 text-xs text-ok">
                  验证码已发送，10 分钟内有效。
                </p>
              )}
            </div>
            <div>
              <label htmlFor="subscription-code" className="mb-2 block text-xs font-medium">
                邮箱验证码
              </label>
              <input
                id="subscription-code"
                ref={codeInput}
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                placeholder="6 位数字"
                value={code}
                readOnly={!!busy}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, ''));
                  setError('');
                }}
                className={`${field} w-full font-mono tracking-[0.25em] placeholder:tracking-normal`}
              />
            </div>
            {error && (
              <p role="alert" className="text-xs text-danger">
                {error}
              </p>
            )}
            <button
              type="submit"
              className={primary}
              disabled={!!busy || !normalized || code.length !== 6}
            >
              {busy === 'verify' ? '正在验证…' : '验证并订阅'}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}
