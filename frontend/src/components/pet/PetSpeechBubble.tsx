import { LUFFY_CHARACTER_ID } from './petEngine';
import type { PetFormId, PetSkillId, PetViewport } from './types';

interface Props {
  text: string;
  characterId?: string;
  form?: PetFormId;
  skillId?: PetSkillId;
  x: number;
  y: number;
  viewport: PetViewport;
  onDismiss: () => void;
}

export function PetSpeechBubble({
  text,
  characterId,
  form = 1,
  skillId,
  x,
  y,
  viewport,
  onDismiss,
}: Props) {
  const { width, petWidth, petHeight } = viewport;
  const center = x + petWidth / 2;
  const align = center < width / 3 ? 'left' : center > (2 * width) / 3 ? 'right' : 'center';
  const span = Math.min(224, width - 24);
  const offset =
    align === 'left' ? petWidth / 2 : align === 'right' ? span - petWidth / 2 : span / 2;
  const left = Math.max(12, Math.min(center - offset, width - span - 12));
  const isLuffy = characterId === LUFFY_CHARACTER_ID;
  const tallSkill =
    skillId === 'luffy-g5-bajrang' ||
    skillId === 'luffy-g5-lightning' ||
    skillId === 'luffy-g5-toon-pop';
  const crownOffset = isLuffy
    ? tallSkill
      ? 56
      : form === 3
        ? 46
        : form === 2
          ? 48
          : 34
    : form === 3
      ? 16
      : form === 2
        ? 8
        : 0;

  const clearance = skillId === 'luffy-g5-bajrang' ? 72 : skillId === 'luffy-g4-culverin' ? 24 : 0;
  const preferredBottom = y + petHeight + 10 + crownOffset + (clearance * petHeight) / 78;
  const bottom = Math.min(preferredBottom, Math.max(12, viewport.height - 76));

  return (
    <div
      className="absolute flex"
      role="status"
      style={{
        left,
        width: span,
        bottom,
        justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
      }}
    >
      <button
        type="button"
        onClick={onDismiss}
        title="收起气泡"
        className="site-pet-glass site-pet-bubble pointer-events-auto cursor-pointer rounded-2xl border border-line-strong bg-surface px-3 py-2 text-left text-xs text-ink shadow-lg"
        data-align={align}
      >
        {text}
      </button>
    </div>
  );
}
