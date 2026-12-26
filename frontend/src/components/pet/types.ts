import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';

export type PetFormId = 1 | 2 | 3;
export type PetActionId =
  'idle' | 'walk' | 'wave' | 'jetpack' | 'transform' | 'dragged' | 'sleep' | 'dizzy';
export type PetDirection = 'left' | 'right';
export type PetJetpackVariant = 'misfire' | 'cruise' | 'overdrive';
export type PetFlameIntensity = 'none' | 'sputter' | 'normal' | 'overdrive';

export interface PetFormMeta {
  id: PetFormId;
  code: string;
  name: string;
  nextActionLabel: string;
}

export interface PetSpeechContext {
  pathname: string;
  themeId: string;
  hour: number;
  action: PetActionId;
  form?: PetFormId;
  transformFrom?: PetFormId;
  transformTo?: PetFormId;
  jetpackVariant?: PetJetpackVariant;
}

export interface PetActionSpec {
  id: PetActionId;
  label: string;
  icon: LucideIcon;
}

export interface PetCharacterSpec {
  id: string;
  name: string;
  model: string;
  actions: readonly PetActionSpec[];
  Renderer: ComponentType<PetCharacterRenderProps>;
}

export interface PetPrefs {
  sleeping: boolean;
  muted: boolean;
  characterId: string;
}

export interface PetViewport {
  width: number;
  height: number;
  petWidth: number;
  petHeight: number;
}

export interface PetBounce {
  /** Seconds relative to contact. Negative while braking. */
  elapsed: number;
  incoming: number;
  outgoing: number;
}

export interface PetState {
  x: number;
  /** Height above the floor in CSS pixels. */
  y: number;
  direction: PetDirection;
  form: PetFormId;
  formChangedAt: number;
  nextFormCheckAt: number;
  transformFrom?: PetFormId;
  transformTo?: PetFormId;
  transformSpoke?: boolean;
  action: PetActionId;
  previousAction?: PetActionId;
  actionStartedAt: number;
  actionEndsAt: number;
  startX: number;
  targetX: number;
  peakHeight: number;
  cruisePeakRatio?: number;
  jetpackVariant?: PetJetpackVariant;
  lastJetpackVariant?: PetJetpackVariant;
  vx: number;
  vy: number;
  tilt: number;
  flameIntensity: PetFlameIntensity;
  bounces: number;
  openingSkip?: boolean;
  bounceX?: PetBounce;
  bounceY?: PetBounce;
  angularVelocity?: number;
  isDragging: boolean;
  falling: boolean;
  fallSpeed: number;
  thrusterActive: boolean;
  speech: string | null;
  lastSpeech?: string;
  speechEndsAt: number;
}

export interface PetCharacterRenderProps {
  action: PetActionId;
  previousAction?: PetActionId;
  direction: PetDirection;
  form?: PetFormId;
  transformFrom?: PetFormId;
  transformTo?: PetFormId;
  y: number;
  petHeight: number;
  progress: number;
  thrusterActive: boolean;
  jetpackVariant?: PetJetpackVariant;
  tilt: number;
  flameIntensity: PetFlameIntensity;
  bounceX?: number;
  bounceY?: number;
}
