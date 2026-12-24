import type { Character } from '@studio/ipc-client'

// Old roles used the description field for both the role description and its prompt.
// Preserve that text and seed only one prompt language. Explicit empty prompts stay empty.
export function normalizeCharacterPrompts(character: Character): Character {
  if (character.prompt_zh != null || character.prompt_en != null) return character

  const han = character.description.match(/\p{Script=Han}/gu)?.length ?? 0

  const latin = character.description.match(/[a-z]+/gi)?.length ?? 0

  const english = latin > han

  return { ...character, prompt_zh: english ? '' : character.description, prompt_en: english ? character.description : '' }
}
