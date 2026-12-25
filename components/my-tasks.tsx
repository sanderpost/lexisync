'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useEditorLocale, useEditorT } from '@/components/editor/use-editor-t';

type TaskStatus = 'open' | 'closed';
type TaskType = 'translate' | 'review';

type TaskRow = {
  id: string;
  projectId: string;
  projectName: string;
  type: TaskType;
  languageCode: string;
  assigneeEmail: string;
  status: TaskStatus;
  deadline: string;
  progress: { done: number; total: number; percent: number };
};

const FILTERS = ['open', 'closed', 'all'] as const;
type Filter = (typeof FILTERS)[number];

/**
 * P2-12: My tasks. A manager sees every task; anyone else sees only their own.
 * Each row links to the editor filtered to that task.
 */
export function MyTasks() {
  const t = useEditorT();
  const locale = useEditorLocale();
  const [filter, setFilter] = useState<Filter>('open');
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [manage, setManage] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (next: Filter) => {
    setFailed(false);
    try {
      const q = next === 'all' ? '' : '?status=' + next;
      const res = await fetch('/api/tasks' + q, { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { tasks: TaskRow[]; manage?: boolean };
      setTasks(body.tasks);
      setManage(!!body.manage);
    } catch {
      setFailed(true);
      setTasks([]);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));

  return (
    <section className="mx-auto max-w-5xl px-4 py-6" data-testid="my-tasks">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-lx-ink">{t('tasks.title')}</h1>
      <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
        {manage ? t('tasks.introManage') : t('tasks.intro')}
      </p>
      <div className="mt-4 flex gap-2" role="group" aria-label={t('tasks.title')}>
        {FILTERS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => {
              setTasks(null);
              setFilter(id);
            }}
            className={`rounded-md border px-3 py-1 text-sm ${
              filter === id
                ? 'border-lx-accent bg-lx-accent text-lx-accent-ink'
                : 'border-slate-300 dark:border-lx-line-strong bg-white dark:bg-lx-surface text-slate-800 dark:text-lx-ink'
            }`}
          >
            {t(id === 'open' ? 'tasks.open' : id === 'closed' ? 'tasks.closed' : 'tasks.all')}
          </button>
        ))}
      </div>
      {failed && (
        <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
          {t('tasks.loadFailed')}
        </p>
      )}
      {tasks === null && !failed && (
        <p role="status" className="mt-4 text-sm text-slate-700 dark:text-slate-200">
          {t('tasks.loading')}
        </p>
      )}
      {tasks && tasks.length === 0 && !failed && (
        <p className="mt-4 text-sm text-slate-700 dark:text-slate-200">{t('tasks.empty')}</p>
      )}
      {tasks && tasks.length > 0 && (
        <table className="mt-4 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-lx-line text-slate-700 dark:text-slate-200">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('tasks.project')}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('tasks.work')}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('tasks.language')}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('tasks.deadline')}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('tasks.progressColumn')}
              </th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const overdue =
                task.status === 'open' && new Date(task.deadline).getTime() < Date.now();
              const typeLabel =
                task.type === 'translate' ? t('tasks.typeTranslate') : t('tasks.typeReview');
              return (
                <tr
                  key={task.id}
                  className="border-b border-slate-100 dark:border-lx-line"
                  data-testid="task-row"
                >
                  <td className="py-3 pr-3 text-slate-900 dark:text-lx-ink">{task.projectName}</td>
                  <td className="py-3 pr-3 text-slate-800 dark:text-lx-ink">{typeLabel}</td>
                  <td className="py-3 pr-3 font-mono text-slate-800 dark:text-lx-ink">
                    {task.languageCode}
                  </td>
                  <td className="py-3 pr-3 text-slate-800 dark:text-lx-ink">
                    {overdue
                      ? t('tasks.overdue', { date: date(task.deadline) })
                      : t('tasks.due', { date: date(task.deadline) })}
                  </td>
                  <td className="py-3 pr-3">
                    <div
                      role="meter"
                      aria-valuenow={task.progress.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t('tasks.progressLabel', {
                        percent: task.progress.percent,
                        done: task.progress.done,
                        total: task.progress.total,
                      })}
                      data-testid="task-progress"
                      className="h-2 w-28 overflow-hidden rounded bg-slate-200 dark:bg-slate-700"
                    >
                      <div
                        className="h-2 bg-sky-700"
                        style={{ width: task.progress.percent + '%' }}
                      />
                    </div>
                    <span className="mt-1 block text-slate-700 dark:text-slate-200">
                      {t('tasks.progress', {
                        percent: task.progress.percent,
                        done: task.progress.done,
                        total: task.progress.total,
                      })}
                    </span>
                    {manage && (
                      <span className="mt-1 block text-slate-700 dark:text-slate-200">
                        {t('tasks.assignee', { email: task.assigneeEmail })}
                      </span>
                    )}
                    <Link
                      href={'/projects/' + task.projectId + '?task=' + task.id}
                      className="mt-1 inline-block text-lx-accent-text underline"
                      data-testid="task-open"
                    >
                      {t('tasks.openInEditor')}
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
