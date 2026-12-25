import { Terminal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { usePresence } from '../../lib/presence';
import { useTheme } from '../../lib/theme';
import { completions, help, parseCommand, routes } from './commands';

async function neofetch() {
  const s = await api.getSystemNeofetch();
  const minutes = Math.floor(s.uptimeSeconds / 60);
  return [
    '      ✦       OBSERVATORY  /  PUBLIC',
    '   ◌  ◎  ◌    ' + [s.os, s.arch, s.goVersion].join(' · '),
    `      ◇       在线 ${s.onlineCount}  /  累计访问 ${s.totalVisits}`,
    `Uptime    ${Math.floor(minutes / 60)}h ${minutes % 60}m ${s.uptimeSeconds % 60}s`,
    `Go        ${s.memAllocMB.toFixed(1)} MB alloc / ${s.memSysMB.toFixed(1)} MB sys · ${s.goroutines} goroutines`,
    `SQLite    ${s.dbSizeMB.toFixed(1)} MB`,
    `Archive   ${s.notesCount} notes · ${s.projectsCount} projects · ${s.fundsCount} funds`,
  ].join('\n');
}

export default function GeekTerminal({ onClose }: { onClose: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const history = useRef<string[]>([]);
  const cursor = useRef(0);
  const draft = useRef('');
  const backdropPress = useRef(false);
  const [value, setValue] = useState('');
  const [lines, setLines] = useState<string[]>(['已接入观测站。输入 help 查看命令。']);
  const [busy, setBusy] = useState(false);
  const { sendPing } = usePresence();
  const { themes, themeId, setTheme } = useTheme();
  const navigate = useNavigate();

  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    input.current?.focus();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines]);

  const print = (text: string) => setLines((prev) => [...prev.slice(-99), text]);
  async function execute() {
    if (!value.trim() || busy) return;
    const line = value.trim();
    history.current = [...history.current.slice(-79), line];
    cursor.current = history.current.length;
    setValue('');
    print('› ' + line);
    const cmd = parseCommand(line);
    if ('error' in cmd) return print(cmd.error);
    setBusy(true);
    try {
      switch (cmd.name) {
        case 'help':
          return print(help);
        case 'whoami':
          return print('guest@observatory · 匿名观测者');
        case 'neofetch':
          return print(await neofetch());
        case 'ls':
          return print(Object.keys(routes).join('   '));
        case 'open':
          navigate(routes[cmd.arg as keyof typeof routes]);
          return onClose();
        case 'theme': {
          if (!cmd.arg)
            return print(
              themes.map((t) => (t.id === themeId ? '* ' : '  ') + t.id + '  ' + t.name).join('\n')
            );
          const theme = themes.find((t) => t.id === cmd.arg);
          if (!theme) return print('未知主题，输入 theme 查看可选项');
          setTheme(theme.id);
          return print('已切换到' + theme.name);
        }
        case 'pet':
          window.dispatchEvent(new CustomEvent('observatory:pet-command', { detail: cmd.arg }));
          return print('Astro-Bot › ' + cmd.arg);
        case 'ping': {
          const start = performance.now();
          await sendPing(0.25 + Math.random() * 0.5, 0.65 + Math.random() * 0.25);
          return print(`✦ 脉冲已发送 · ${Math.round(performance.now() - start)} ms`);
        }
        case 'clear':
          return setLines([]);
        case 'exit':
          return onClose();
      }
    } catch (err) {
      print(err instanceof Error ? err.message : '连接失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={modal}
      aria-label="Observatory Terminal"
      onCancel={onClose}
      onPointerDown={(e) => {
        backdropPress.current = e.target === modal.current;
      }}
      onClick={(e) => {
        if (backdropPress.current && e.target === modal.current) onClose();
        backdropPress.current = false;
      }}
      className="mx-auto mt-[12dvh] w-[min(92vw,660px)] overflow-hidden rounded-2xl border border-white/20 bg-[#08131cf5] font-mono text-sm text-slate-100 shadow-2xl backdrop:bg-black/25"
    >
      <header className="flex items-center gap-3 border-b border-white/10 px-5 py-3">
        <Terminal size={17} className="text-teal-300" /> Observatory Terminal
        <button type="button" aria-label="关闭终端" className="ml-auto p-1" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div
        ref={log}
        role="log"
        className="h-[min(34dvh,300px)] overflow-auto overscroll-contain p-5 text-xs leading-6"
      >
        {lines.map((line, i) => (
          <pre
            key={i}
            className={`whitespace-pre-wrap break-words ${line.startsWith('›') ? 'text-teal-300' : ''}`}
          >
            {line}
          </pre>
        ))}
        {busy && <span>…</span>}
      </div>
      <form
        className="flex items-center gap-3 border-t border-white/10 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void execute();
        }}
      >
        <span className="text-teal-300">guest ~ $</span>
        <input
          ref={input}
          aria-label="终端命令"
          className="min-w-0 flex-1 bg-transparent text-base caret-teal-300 outline-none"
          maxLength={180}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={busy}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || busy) return;
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const end = history.current.length;
              if (cursor.current === end) draft.current = value;
              cursor.current = Math.max(
                0,
                Math.min(end, cursor.current + (e.key === 'ArrowUp' ? -1 : 1))
              );
              setValue(history.current[cursor.current] ?? draft.current);
            } else if (e.key === 'Tab' && !e.shiftKey) {
              e.preventDefault();
              const options = completions(
                value,
                themes.map((t) => t.id)
              );
              if (options.length === 1) setValue(options[0] + ' ');
              else print(options.join('  ') || '没有匹配的命令');
            }
          }}
        />
        <button type="submit" className="text-xs text-slate-400" aria-label="执行">
          ↵
        </button>
      </form>
    </dialog>
  );
}
