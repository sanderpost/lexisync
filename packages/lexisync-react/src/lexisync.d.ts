declare module 'lexisync' {
  type Callback = (err: Error | null, data: Record<string, string> | null) => void;

  class LexiSyncBackend {
    static type: string;
    type: string;
    constructor(services?: unknown, options?: Record<string, unknown>, i18nOptions?: unknown);
    init(services?: unknown, options?: Record<string, unknown>, i18nOptions?: unknown): void;
    read(language: string, namespace: string, callback: Callback): void;
    create(
      languages: string | string[],
      namespace: string,
      key: string,
      fallbackValue: string,
    ): void;
  }

  export default LexiSyncBackend;
}
