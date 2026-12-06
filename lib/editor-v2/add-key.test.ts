import { describe, expect, it } from 'vitest';
import { emptyAddKeyForm, focusLangAfterAdd, validateAddKey } from './add-key';

const form = (p: Partial<ReturnType<typeof emptyAddKeyForm>> = {}) => ({
  ...emptyAddKeyForm('common'),
  ...p,
});

describe('add key (ED-21)', () => {
  it('builds the request with description and maxLength', () => {
    expect(
      validateAddKey(
        form({
          identifier: ' home.title ',
          namespace: ' marketing ',
          description: ' Kop op de homepage ',
          maxLength: ' 40 ',
          source: 'Welcome',
        }),
      ),
    ).toEqual({
      ok: true,
      body: {
        identifier: 'home.title',
        namespace: 'marketing',
        description: 'Kop op de homepage',
        maxLength: 40,
      },
      source: 'Welcome',
    });
  });

  it('omits empty optional fields and defaults the namespace', () => {
    expect(validateAddKey(form({ identifier: 'a', namespace: ' ' }))).toEqual({
      ok: true,
      body: { identifier: 'a', namespace: 'common' },
      source: '',
    });
  });

  it('rejects invalid input per field', () => {
    expect(validateAddKey(form())).toMatchObject({
      ok: false,
      field: 'identifier',
      error: 'identifierRequired',
    });
    expect(validateAddKey(form({ identifier: 'a b' }))).toMatchObject({
      error: 'identifierSpaces',
    });
    expect(validateAddKey(form({ identifier: 'a', namespace: 'x/y' }))).toMatchObject({
      field: 'namespace',
      error: 'namespaceInvalid',
    });
    expect(validateAddKey(form({ identifier: 'a', description: 'x'.repeat(1001) }))).toMatchObject({
      field: 'description',
      error: 'descriptionTooLong',
    });
    for (const m of ['0', '-1', '1.5', 'abc', '100001'])
      expect(validateAddKey(form({ identifier: 'a', maxLength: m }))).toMatchObject({
        field: 'maxLength',
        error: 'maxLengthInvalid',
      });
  });

  it('focuses a target after a source value, else the source row', () => {
    const base = { source: 'en', visibleTargets: ['nl', 'de'], showSource: true };
    expect(focusLangAfterAdd({ ...base, hasSource: true })).toBe('nl');
    expect(focusLangAfterAdd({ ...base, hasSource: false })).toBe('en');
    expect(focusLangAfterAdd({ ...base, hasSource: false, showSource: false })).toBe('nl');
    expect(focusLangAfterAdd({ ...base, hasSource: true, visibleTargets: [] })).toBe('en');
  });
});
