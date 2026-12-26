import {
  Cloud,
  Flame,
  Footprints,
  type LucideIcon,
  MessageCircle,
  MessageCircleOff,
  Moon,
  Music,
  Smile,
  Sparkles,
  Terminal,
  Utensils,
  Wind,
  Zap,
} from 'lucide-react';
import { type RefObject, useEffect, useRef } from 'react';
import { getPetFormMeta, getPetSkills, LUFFY_LOCOMOTION_LABEL } from './petEngine';
import type { PetActionId, PetCharacterSpec, PetFormId, PetSkillId, PetViewport } from './types';

interface Props {
  character: PetCharacterSpec;
  characters: readonly PetCharacterSpec[];
  form: PetFormId;
  muted: boolean;
  x: number;
  y: number;
  viewport: PetViewport;
  trigger: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onAction: (action: PetActionId) => void;
  onSkill: (skillId: PetSkillId) => void;
  onSelectCharacter: (characterId: string) => void;
  onToggleMute: () => void;
  showTerminal: boolean;
}

const SKILL_ICONS: Record<PetSkillId, LucideIcon> = {
  'luffy-eat-meat': Utensils,
  'luffy-g2-steam': Flame,
  'luffy-g2-jet-pistol': Wind,
  'luffy-g3-gigant-pistol': Zap,
  'luffy-g3-balloon': Cloud,
  'luffy-g4-kong-gun': Flame,
  'luffy-g4-kong-organ': Zap,
  'luffy-g4-culverin': Wind,
  'luffy-g4-leo-bazooka': Sparkles,
  'luffy-g5-drums': Music,
  'luffy-g5-lightning': Zap,
  'luffy-g5-bajrang': Flame,
  'luffy-g5-jump-rope': Cloud,
  'luffy-g5-toon-pop': Smile,
};

export function PetActionMenu({
  character,
  characters,
  form,
  muted,
  x,
  y,
  viewport,
  trigger,
  onClose,
  onAction,
  onSkill,
  onSelectCharacter,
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

  const skills = getPetSkills(character.id, form);
  const width = Math.min(skills.length ? 232 : 214, viewport.width - 24);
  const left = Math.max(
    12,
    Math.min(x + viewport.petWidth / 2 - width / 2, viewport.width - width - 12)
  );
  const crownOffset = skills.length
    ? form === 3
      ? 46
      : form === 2
        ? 48
        : 34
    : form === 3
      ? 16
      : form === 2
        ? 8
        : 0;
  const above = viewport.height - y - viewport.petHeight - 10 - crownOffset;
  const below = y - 10;
  // Keep top edge clear of the 64px sticky navbar even on short landscape viewports.
  const topClearance = 68;
  const availAbove = Math.max(0, above - topClearance);
  const availBelow = Math.max(0, below - 12);
  const openAbove = availAbove >= availBelow;
  const position = openAbove
    ? { bottom: viewport.height - above }
    : { top: viewport.height - below };
  const maxHeight = Math.max(120, openAbove ? availAbove : availBelow);
  const BubbleIcon = muted ? MessageCircleOff : MessageCircle;
  const formMeta = getPetFormMeta(character.id, form);

  return (
    <div
      ref={panel}
      role="group"
      aria-label={character.name + ' 快捷操作'}
      className="site-pet-menu site-pet-glass pointer-events-auto absolute overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-surface p-1.5 text-xs text-ink shadow-xl"
      style={{ left, width, maxHeight, ...position }}
    >
      {characters.length > 1 && (
        <div className="site-pet-char-switch" role="group" aria-label="切换桌宠形象">
          {characters.map((item) => {
            const active = item.id === character.id;
            const CharIcon = item.icon;
            return (
              <button
                type="button"
                key={item.id}
                aria-pressed={active}
                data-active={active ? 'true' : undefined}
                onClick={() => onSelectCharacter(item.id)}
              >
                {CharIcon && <CharIcon />}
                <span>{item.name}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-2 py-1">
        <span className="font-mono text-[11px] tracking-wider text-ink-muted">{formMeta.code}</span>
        <span className="site-pet-form-badge" data-form={form}>
          {formMeta.name}
        </span>
      </div>

      {skills.length > 0 ? (
        <>
          <button type="button" className="site-pet-skill-btn" onClick={() => onAction('walk')}>
            <Footprints />
            <span className="truncate">{LUFFY_LOCOMOTION_LABEL[form]}</span>
            <span className="site-pet-skill-tag" data-form={form}>
              移动
            </span>
          </button>
          <div className="site-pet-section-label">招牌动作</div>
          <div className="site-pet-skill-list">
            {skills.map((skill) => {
              const SkillIcon = SKILL_ICONS[skill.id];
              return (
                <button
                  type="button"
                  key={skill.id}
                  className="site-pet-skill-btn"
                  onClick={() => onSkill(skill.id)}
                >
                  <SkillIcon />
                  <span className="truncate">{skill.label}</span>
                  <span className="site-pet-skill-tag" data-form={form}>
                    {skill.shortTag}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        character.actions.map(({ id, label, icon: Icon }) => (
          <button type="button" key={id} onClick={() => onAction(id)}>
            <Icon />
            {label}
          </button>
        ))
      )}

      <button
        type="button"
        className="site-pet-transform-btn"
        onClick={() => onAction('transform')}
      >
        <Sparkles />
        <span className="truncate">{formMeta.nextActionLabel}</span>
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
