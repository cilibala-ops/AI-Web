import type { PetFormId, PetViewport } from './types';

interface Props {
  text: string;
  form?: PetFormId;
  x: number;
  y: number;
  viewport: PetViewport;
  onDismiss: () => void;
}

export function PetSpeechBubble({ text, form = 1, x, y, viewport, onDismiss }: Props) {
  const { width, petWidth, petHeight } = viewport;
  const center = x + petWidth / 2;
  const align = center < width / 3 ? 'left' : center > (2 * width) / 3 ? 'right' : 'center';
  const span = Math.min(224, width - 24);
  const offset =
    align === 'left' ? petWidth / 2 : align === 'right' ? span - petWidth / 2 : span / 2;
  const left = Math.max(12, Math.min(center - offset, width - span - 12));
  const crownOffset = form === 3 ? 16 : form === 2 ? 8 : 0;

  return (
    <div
      className="absolute flex"
      role="status"
      style={{
        left,
        width: span,
        bottom: y + petHeight + 10 + crownOffset,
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
