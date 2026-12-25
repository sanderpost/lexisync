'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type ProjectCard = {
  id: string;
  name: string;
  description: string | null;
};

export function DashboardProjects({
  projects,
  canAddProject = true,
}: {
  projects: ProjectCard[];
  canAddProject?: boolean;
}) {
  const { t } = useTranslation('dashboard');
  const router = useRouter();

  async function handleAddProject() {
    router.push('/projects/new');
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <h1 className="mb-2 text-2xl font-bold text-lx-ink sm:text-3xl">
        {t('projects.title', { defaultValue: 'Projects' })}
      </h1>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
        {projects.map((p) => (
          <div
            key={p.id}
            className="rounded-xl border border-[var(--lx-line)] bg-[var(--lx-surface)] p-5 shadow-sm sm:p-6"
          >
            <h2 className="text-lg font-bold break-words text-lx-ink">{p.name}</h2>
            <p className="mt-1 text-sm text-lx-ink-muted">
              {p.description || t('projects.noDescription', { defaultValue: 'No description' })}
            </p>
            <p className="mt-4 truncate font-mono text-xs text-lx-ink-muted">
              {t('projects.id', { defaultValue: 'ID: {{id}}', id: p.id })}
            </p>
            <Link
              href={`/projects/${p.id}`}
              className="mt-4 inline-block text-sm font-medium text-lx-accent-text hover:underline"
            >
              {t('projects.open', { defaultValue: 'Translate & publish →' })}
            </Link>
          </div>
        ))}
        {canAddProject ? (
          <button
            type="button"
            onClick={handleAddProject}
            className="flex min-h-[8rem] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 p-6 text-slate-600 hover:border-sky-300 hover:text-sky-600 dark:border-lx-line-strong dark:text-slate-300 dark:hover:border-sky-500 dark:hover:text-sky-400 sm:p-8"
          >
            <Plus className="mb-2" />
            <span className="text-sm font-medium">
              {t('projects.add', { defaultValue: 'Add project' })}
            </span>
          </button>
        ) : (
          <div className="flex min-h-[8rem] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-100 p-6 text-slate-600 dark:border-lx-line dark:text-slate-400 sm:p-8">
            <span className="text-center text-sm font-medium">
              {t('projects.freeLimit', { defaultValue: 'Free tier: 1 project max' })}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
