import { Anchor, Bot, Footprints, Hand, Rocket } from 'lucide-react';
import { DEFAULT_PET_CHARACTER_ID, LUFFY_CHARACTER_ID, LUFFY_LOCOMOTION_LABEL } from '../petEngine';
import type { PetCharacterSpec } from '../types';
import { AstroBotSvg } from './AstroBotSvg';
import { LuffySvg } from './LuffySvg';

export { DEFAULT_PET_CHARACTER_ID, LUFFY_CHARACTER_ID };

export const PET_CHARACTERS: readonly PetCharacterSpec[] = [
  {
    id: DEFAULT_PET_CHARACTER_ID,
    name: 'Astro-Bot',
    shortName: '机甲',
    model: 'Astro-01',
    icon: Bot,
    actions: [
      { id: 'walk', label: '散步巡逻', icon: Footprints },
      { id: 'wave', label: '打招呼', icon: Hand },
      { id: 'jetpack', label: '喷火起飞', icon: Rocket },
    ],
    Renderer: AstroBotSvg,
  },
  {
    id: LUFFY_CHARACTER_ID,
    name: '路飞',
    shortName: '路飞',
    model: '草帽小子',
    icon: Anchor,
    // Luffy uses his own dedicated One Piece locomotion + form-specific skills (no Astro-Bot robot actions).
    actions: [{ id: 'walk', label: LUFFY_LOCOMOTION_LABEL[1], icon: Footprints }],
    Renderer: LuffySvg,
  },
];

export function getPetCharacter(id: string) {
  return PET_CHARACTERS.find((character) => character.id === id) ?? PET_CHARACTERS[0];
}
