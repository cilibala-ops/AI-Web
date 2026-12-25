import { Footprints, Hand, Rocket } from 'lucide-react';
import { DEFAULT_PET_CHARACTER_ID } from '../petEngine';
import type { PetCharacterSpec } from '../types';
import { AstroBotSvg } from './AstroBotSvg';

export { DEFAULT_PET_CHARACTER_ID };

export const PET_CHARACTERS: readonly PetCharacterSpec[] = [
  {
    id: DEFAULT_PET_CHARACTER_ID,
    name: 'Astro-Bot',
    model: 'Astro-01',
    actions: [
      { id: 'walk', label: '散步巡逻', icon: Footprints },
      { id: 'wave', label: '打招呼', icon: Hand },
      { id: 'jetpack', label: '喷火起飞', icon: Rocket },
    ],
    Renderer: AstroBotSvg,
  },
];

export function getPetCharacter(id: string) {
  return PET_CHARACTERS.find((character) => character.id === id) ?? PET_CHARACTERS[0];
}
