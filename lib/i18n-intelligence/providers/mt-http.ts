/**
 * HTTP errors for machine-translation providers.
 * The message is a stable code, never a URL or an API key.
 */
export class MtHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'MtHttpError';
    this.status = status;
  }
}

/** Network failures retry (503). DNS does not. The cause text is not copied. */
export function networkError(provider: string, cause: unknown): MtHttpError {
  const code =
    (cause as { code?: string; cause?: { code?: string } } | null)?.code ||
    (cause as { cause?: { code?: string } } | null)?.cause?.code ||
    '';
  if (code === 'ENOTFOUND') return new MtHttpError(`${provider}_dns`, 400);
  return new MtHttpError(`${provider}_network`, 503);
}
