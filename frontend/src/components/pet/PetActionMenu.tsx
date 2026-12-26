import { MessageCircle, MessageCircleOff, Moon, Sparkles, Terminal } from 'lucide-react';
import { type RefObject, useEffect, useRef } from 'react';
import { PET_FORM_META } from './petEngine';
import type { PetActionId, PetCharacterSpec, PetFormId, PetViewport } from './types';

interface Props {
  character: PetCharacterSpec;
  form: PetFormId;
  muted: boolean;
  x: number;
  y: number;
  viewport: PetViewport;
  trigger: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onAction: (action: PetActionId) => void;
  onToggleMute: () => void;
  showTerminal: boolean;
}

export function PetActionMenu({
  character,
  form,
  muted,
  x,
  y,
  viewport,
  trigger,
  onClose,
  onAction,
  onToggleMute,
  showTerminal,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector('button')?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      const node = event.target as Node;
      if (!panel.current?.contains(node) && !trigger.current?.contains(node)) onClose();
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
        trigger.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [onClose, trigger]);

  const width = Math.min(208, viewport.width - 24);
  const left = Math.max(
    12,
    Math.min(x + viewport.petWidth / 2 - width / 2, viewport.width - width - 12)
  );
  const crownOffset = form === 3 ? 16 : form === 2 ? 8 : 0;
  const above = viewport.height - y - viewport.petHeight - 10 - crownOffset;
  const below = y - 10;
  const position =
    above >= below ? { bottom: viewport.height - above } : { top: viewport.height - below };
  const BubbleIcon = muted ? MessageCircleOff : MessageCircle;
  const formMeta = PET_FORM_META[form];

  return (
    <div
      ref={panel}
      role="group"
      aria-label={character.name + ' 快捷操作'}
      className="site-pet-menu site-pet-glass pointer-events-auto absolute overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-surface p-1.5 text-xs text-ink shadow-xl"
      style={{ left, width, maxHeight: Math.max(above, below) - 12, ...position }}
    >
      <div className="flex items-center justify-between gap-2 px-2 py-1">
        <span className="font-mono text-[11px] tracking-wider text-ink-muted">{formMeta.code}</span>
        <span className="site-pet-form-badge" data-form={form}>
          {formMeta.name}
        </span>
      </div>
      {character.actions.map(({ id, label, icon: Icon }) => (
        <button type="button" key={id} onClick={() => onAction(id)}>
          <Icon />
          {label}
        </button>
      ))}
      <button type="button" onClick={() => onAction('transform')}>
        <Sparkles />
        {formMeta.nextActionLabel}
      </button>
      <div className="my-1 border-t border-line" />
      {showTerminal && (
        <button
          type="button"
          onClick={() => {
            onClose();
            window.dispatchEvent(new Event('observatory:toggle-terminal'));
          }}
        >
          <Terminal />
          打开终端 &gt;_
        </button>
      )}
      <button type="button" aria-pressed={!muted} onClick={onToggleMute}>
        <BubbleIcon />
        台词气泡<span className="ml-auto text-ink-muted">{muted ? '关' : '开'}</span>
      </button>
      <button type="button" onClick={() => onAction('sleep')}>
        <Moon />
        休眠收起
      </button>
    </div>
  );
}
