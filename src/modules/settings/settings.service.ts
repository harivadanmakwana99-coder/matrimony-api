import {
  CONTENT_SLUGS,
  DEFAULT_ACCESS_REQUEST_SETTINGS,
  type AccessRequestSettings,
  type ContentPageDto,
  type ContentPageInput,
  type ContentSlug,
  type Language,
  type TranslationOverridesDto,
} from '@/shared';
import type { KeyValueRepository } from '@/modules/misc/misc.types';

const KEYS = {
  accessRequests: 'accessRequests',
  content: (slug: ContentSlug) => `content.${slug}`,
  translations: (locale: Language) => `translations.${locale}`,
};

/** Admin-configurable settings, CMS pages and translation overrides (key/value backed). */
export class SettingsService {
  private cache: { value: AccessRequestSettings; at: number } | null = null;

  constructor(private readonly kv: KeyValueRepository) {}

  async getAccessRequestSettings(): Promise<AccessRequestSettings> {
    // short cache: these are read on every request-related call
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.value;
    const entry = await this.kv.get<Partial<AccessRequestSettings>>(KEYS.accessRequests);
    const value = { ...DEFAULT_ACCESS_REQUEST_SETTINGS, ...(entry?.value ?? {}) };
    this.cache = { value, at: Date.now() };
    return value;
  }

  async setAccessRequestSettings(value: AccessRequestSettings, by: string): Promise<AccessRequestSettings> {
    await this.kv.set(KEYS.accessRequests, value, by);
    this.cache = null;
    return value;
  }

  async getContent(slug: ContentSlug): Promise<ContentPageDto> {
    const entry = await this.kv.get<ContentPageInput>(KEYS.content(slug));
    return {
      slug,
      title: entry?.value.title ?? { gu: '', en: '' },
      body: entry?.value.body ?? { gu: '', en: '' },
      updatedAt: entry?.updatedAt.toISOString() ?? null,
    };
  }

  async setContent(slug: ContentSlug, page: ContentPageInput, by: string): Promise<ContentPageDto> {
    const entry = await this.kv.set(KEYS.content(slug), page, by);
    return { slug, ...entry.value, updatedAt: entry.updatedAt.toISOString() };
  }

  async getTranslations(locale: Language): Promise<TranslationOverridesDto> {
    const entry = await this.kv.get<Record<string, string>>(KEYS.translations(locale));
    return { locale, overrides: entry?.value ?? {}, updatedAt: entry?.updatedAt.toISOString() ?? null };
  }

  async setTranslations(locale: Language, overrides: Record<string, string>, by: string): Promise<TranslationOverridesDto> {
    const entry = await this.kv.set(KEYS.translations(locale), overrides, by);
    return { locale, overrides: entry.value, updatedAt: entry.updatedAt.toISOString() };
  }

  static readonly slugs = CONTENT_SLUGS;
}
