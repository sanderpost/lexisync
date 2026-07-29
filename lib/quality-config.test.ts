import { describe, it, expect } from 'vitest';
import { parseQualityConfig, reviewRequiredFor, DEFAULT_QUALITY_CONFIG } from './quality-config';

describe('parseQualityConfig', () => {
  it('defaults', () => {
    const c = parseQualityConfig(null);
    expect(c.blockPublishOn).toContain('placeholder_mismatch');
    expect(c.review?.mode).toBe('off');
  });

  it('parses custom blockPublishOn', () => {
    const c = parseQualityConfig({ blockPublishOn: ['empty_value'] });
    expect(c.blockPublishOn).toEqual(['empty_value']);
  });
});

describe('reviewRequiredFor', () => {
  it('off never requires', () => {
    const config = parseQualityConfig({ review: { mode: 'off' } });
    expect(reviewRequiredFor({ config, languageCode: 'nl', origin: 'ai' })).toBe(false);
  });

  it('ai_only requires AI origins', () => {
    const config = parseQualityConfig({
      review: { mode: 'ai_only', aiGenerated: 'required' },
    });
    expect(reviewRequiredFor({ config, languageCode: 'nl', origin: 'ai' })).toBe(true);
    expect(reviewRequiredFor({ config, languageCode: 'nl', origin: 'human' })).toBe(false);
  });

  it('selected mode only listed languages', () => {
    const config = parseQualityConfig({
      review: { mode: 'selected', languages: ['nl'], humanEdited: 'required' },
    });
    expect(reviewRequiredFor({ config, languageCode: 'de', origin: 'human' })).toBe(false);
    expect(reviewRequiredFor({ config, languageCode: 'nl', origin: 'human' })).toBe(true);
  });

  it('production mode only when version is production', () => {
    const config = parseQualityConfig({
      review: { mode: 'production', production: 'required' },
    });
    expect(
      reviewRequiredFor({
        config,
        languageCode: 'nl',
        origin: 'human',
        publishVersion: 'staging',
      }),
    ).toBe(false);
    expect(
      reviewRequiredFor({
        config,
        languageCode: 'nl',
        origin: 'human',
        publishVersion: 'production',
      }),
    ).toBe(true);
  });

  it('all mode uses humanEdited/aiGenerated required', () => {
    const config = parseQualityConfig({
      review: { mode: 'all', humanEdited: 'required', aiGenerated: 'required' },
    });
    expect(reviewRequiredFor({ config, languageCode: 'nl', origin: 'human' })).toBe(true);
    expect(reviewRequiredFor({ config, languageCode: 'nl', origin: 'ai' })).toBe(true);
  });

  it('defaults object still parses', () => {
    expect(DEFAULT_QUALITY_CONFIG.review?.mode).toBe('off');
  });
});
