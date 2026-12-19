import de from './locales/de.json';
import fr from './locales/fr.json';
import it from './locales/it.json';

export const messages = { en: {}, de, fr, it };
export type Language = keyof typeof messages;

export function appLanguage(value: string): Language {
  return Object.hasOwn(messages, value) ? value as Language : 'en';
}
