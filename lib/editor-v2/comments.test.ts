import { describe, expect, it } from 'vitest';
import {
  COMMENT_MAX,
  commentChange,
  commentWebhookData,
  openCommentCounts,
  parseCommentCreate,
  parseCommentPatch,
  rowOpenComments,
} from './comments';

describe('comments (ED-17)', () => {
  it('parses a new comment', () => {
    expect(parseCommentCreate({ keyId: ' k1 ', body: ' Wat betekent dit? ' })).toEqual({
      keyId: 'k1',
      languageCode: null,
      body: 'Wat betekent dit?',
    });
    expect(parseCommentCreate({ keyId: 'k1', languageCode: 'nl', body: 'x' })).toMatchObject({
      languageCode: 'nl',
    });
    expect(parseCommentCreate(null)).toEqual({ error: 'keyId required' });
    expect(parseCommentCreate({ keyId: 'k1', body: '  ' })).toEqual({ error: 'body required' });
    expect(parseCommentCreate({ keyId: 'k1', body: 3 })).toEqual({ error: 'body required' });
    expect(parseCommentCreate({ keyId: 'k1', body: 'x'.repeat(COMMENT_MAX + 1) })).toEqual({
      error: 'body longer than 5000 characters',
    });
  });

  it('parses edit / resolve / reopen', () => {
    expect(parseCommentPatch({ commentId: 'c1', body: ' Nieuw ' })).toEqual({
      commentId: 'c1',
      body: 'Nieuw',
    });
    expect(parseCommentPatch({ commentId: 'c1', resolved: true })).toEqual({
      commentId: 'c1',
      resolved: true,
    });
    expect(parseCommentPatch(undefined)).toEqual({ error: 'commentId required' });
    expect(parseCommentPatch({ commentId: 'c1' })).toEqual({ error: 'body or resolved required' });
    expect(parseCommentPatch({ commentId: 'c1', body: '' })).toEqual({ error: 'body required' });
    expect(parseCommentPatch({ commentId: 'c1', resolved: 'yes' })).toEqual({
      error: 'resolved must be a boolean',
    });
  });

  it('counts open comments per language; a row adds the key-level ones', () => {
    const counts = openCommentCounts([
      { languageCode: null },
      { languageCode: 'nl', resolvedAt: null },
      { languageCode: 'nl' },
      { languageCode: 'de', resolvedAt: new Date() },
    ]);
    expect(counts).toEqual({ '': 1, nl: 2 });
    expect(rowOpenComments(counts, 'nl')).toBe(3);
    expect(rowOpenComments(counts, 'de')).toBe(1);
    expect(rowOpenComments(undefined, 'de')).toBe(0);
  });

  it('change + webhook data', () => {
    const now = new Date('2026-12-06T12:00:00Z');
    expect(commentChange({ body: 'b' }, now)).toEqual({
      data: { body: 'b', editedAt: now },
      action: 'edited',
    });
    expect(commentChange({ resolved: true }, now)).toEqual({
      data: { resolvedAt: now },
      action: 'resolved',
    });
    expect(commentChange({ resolved: false }, now)).toEqual({
      data: { resolvedAt: null },
      action: 'reopened',
    });
    expect(
      commentWebhookData(
        'created',
        { id: 'c1', keyId: 'k1', languageCode: null, body: 'Hoi' },
        { identifier: 'title', namespace: 'common' },
        { userId: 'u1', email: 'a@x.nl' },
      ),
    ).toEqual({
      action: 'created',
      commentId: 'c1',
      keyId: 'k1',
      key: 'title',
      namespace: 'common',
      languageCode: null,
      body: 'Hoi',
      actorEmail: 'a@x.nl',
    });
    expect(
      commentWebhookData(
        'deleted',
        { id: 'c1', keyId: 'k1', languageCode: 'nl', body: 'Hoi' },
        { identifier: 'title', namespace: 'common' },
        { userId: 'u1', email: 'a@x.nl' },
      ).action,
    ).toBe('deleted');
  });
});
