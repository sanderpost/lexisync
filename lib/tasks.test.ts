import { describe, expect, it } from 'vitest';
import {
  TASK_KEY_LIMIT,
  assigneeMayTake,
  isTaskKeyDone,
  mayCloseTask,
  parseTaskBody,
  resolveTaskLanguage,
  taskProgress,
  taskVisible,
} from './tasks';

const body = {
  type: 'translate',
  languageCode: 'nl',
  assigneeId: 'user-1',
  deadline: '2026-12-31T18:00:00.000Z',
  keyIds: ['k1', 'k2'],
};

describe('parseTaskBody', () => {
  it('accepts a translate or review task and drops duplicate keys', () => {
    const parsed = parseTaskBody({ ...body, keyIds: ['k1', 'k1', 'k2'] });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.draft.type).toBe('translate');
    expect(parsed.draft.keyIds).toEqual(['k1', 'k2']);
    expect(parsed.draft.deadline.toISOString()).toBe('2026-12-31T18:00:00.000Z');
    expect(parseTaskBody({ ...body, type: 'review' }).ok).toBe(true);
  });

  it('trims the language and the assignee', () => {
    const parsed = parseTaskBody({ ...body, languageCode: 'nl', assigneeId: ' user-1 ' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.draft.assigneeId).toBe('user-1');
  });

  it('refuses a bad type, language, deadline or key list', () => {
    expect(parseTaskBody(null).ok).toBe(false);
    expect(parseTaskBody({ ...body, type: 'proof' }).ok).toBe(false);
    expect(parseTaskBody({ ...body, languageCode: 'n' }).ok).toBe(false);
    expect(parseTaskBody({ ...body, languageCode: 'nl_NL' }).ok).toBe(false);
    expect(parseTaskBody({ ...body, assigneeId: '' }).ok).toBe(false);
    expect(parseTaskBody({ ...body, deadline: 'tomorrow' }).ok).toBe(false);
    expect(parseTaskBody({ ...body, deadline: '' }).ok).toBe(false);
    expect(parseTaskBody({ ...body, keyIds: [] }).ok).toBe(false);
    expect(parseTaskBody({ ...body, keyIds: [''] }).ok).toBe(false);
    expect(parseTaskBody({ ...body, keyIds: [1] }).ok).toBe(false);
    expect(parseTaskBody({ ...body, keyIds: Array(TASK_KEY_LIMIT + 1).fill('k') }).ok).toBe(false);
  });

  it('accepts a past deadline, so an overdue task can be stored', () => {
    const parsed = parseTaskBody({ ...body, deadline: '2020-01-01' });
    expect(parsed.ok).toBe(true);
  });
});

describe('resolveTaskLanguage', () => {
  it('uses the project language code, ignoring case', () => {
    expect(resolveTaskLanguage('NL', ['en', 'nl'], 'en')).toBe('nl');
    expect(resolveTaskLanguage('de', ['en', 'nl'], 'en')).toBeNull();
  });

  it('with no language list, only the reference language is accepted', () => {
    expect(resolveTaskLanguage('EN', [], 'en')).toBe('en');
    expect(resolveTaskLanguage('nl', [], 'en')).toBeNull();
  });
});

describe('assigneeMayTake', () => {
  it('follows the role and the assigned languages', () => {
    expect(assigneeMayTake('translator', ['nl'], 'translate', 'nl')).toBe(true);
    expect(assigneeMayTake('translator', ['nl'], 'translate', 'fr')).toBe(false);
    expect(assigneeMayTake('translator', ['nl'], 'review', 'nl')).toBe(false);
    expect(assigneeMayTake('reviewer', ['nl'], 'review', 'nl')).toBe(true);
    expect(assigneeMayTake('reviewer', ['nl'], 'translate', 'nl')).toBe(false);
    expect(assigneeMayTake('developer', [], 'translate', 'fr')).toBe(true);
    expect(assigneeMayTake('developer', [], 'review', 'fr')).toBe(false);
    expect(assigneeMayTake('viewer', [], 'translate', 'nl')).toBe(false);
    expect(assigneeMayTake('manager', [], 'review', 'de')).toBe(true);
    expect(assigneeMayTake('member', [], 'translate', 'de')).toBe(true);
    expect(assigneeMayTake('owner', [], 'review', 'de')).toBe(true);
    expect(assigneeMayTake(null, [], 'translate', 'nl')).toBe(false);
  });
});

describe('isTaskKeyDone', () => {
  const filled = {
    value: 'Hallo',
    contentStatus: 'active',
    reviewStatus: 'unreviewed',
    origin: 'human',
    stale: false,
  };

  it('counts a non-empty translation as translated, including a draft', () => {
    expect(isTaskKeyDone('translate', undefined, false)).toBe(false);
    expect(isTaskKeyDone('translate', { value: '  ' }, false)).toBe(false);
    expect(isTaskKeyDone('translate', filled, false)).toBe(true);
    expect(isTaskKeyDone('translate', { ...filled, contentStatus: 'draft' }, false)).toBe(true);
  });

  it('counts a review as done only when the editor would call the row reviewed', () => {
    expect(isTaskKeyDone('review', filled, false)).toBe(false);
    expect(isTaskKeyDone('review', { ...filled, reviewStatus: 'approved' }, false)).toBe(true);
    expect(isTaskKeyDone('review', { ...filled, origin: 'reference' }, false)).toBe(true);
    expect(
      isTaskKeyDone('review', { ...filled, reviewStatus: 'approved', stale: true }, false),
    ).toBe(false);
    expect(
      isTaskKeyDone(
        'review',
        { ...filled, contentStatus: 'draft', reviewStatus: 'approved' },
        false,
      ),
    ).toBe(false);
    expect(isTaskKeyDone('review', { value: 'Source', contentStatus: 'active' }, true)).toBe(true);
    expect(isTaskKeyDone('review', { value: 'Source', contentStatus: 'draft' }, true)).toBe(false);
  });
});

describe('taskProgress', () => {
  it('reports done, total and a whole percentage that is 100 only when complete', () => {
    expect(taskProgress(0, 0)).toEqual({ done: 0, total: 0, percent: 0 });
    expect(taskProgress(1, 3)).toEqual({ done: 1, total: 3, percent: 33 });
    expect(taskProgress(3, 3)).toEqual({ done: 3, total: 3, percent: 100 });
    expect(taskProgress(5, 3).done).toBe(3);
  });
});

describe('who may see and close a task', () => {
  it('a manager sees and closes every task; an assignee only their own', () => {
    expect(taskVisible(true, 'a', 'b')).toBe(true);
    expect(taskVisible(false, 'a', 'a')).toBe(true);
    expect(taskVisible(false, 'a', 'b')).toBe(false);
    expect(taskVisible(false, 'a', null)).toBe(false);
    expect(mayCloseTask(true, 'a', null)).toBe(true);
    expect(mayCloseTask(false, 'a', 'a')).toBe(true);
    expect(mayCloseTask(false, 'a', 'b')).toBe(false);
  });
});
