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
  usage,
  canAddProject,
}: {
  projects: ProjectCard[];
  usage: {
    keys: number;
    maxKeys: number;
    storage: string;
    maxStorage: string;
    projectCount: number;
    maxProjects: number;
  };
  canAddProject: boolean;
}) {
  const { t } = useTranslation('dashboard');
  const router = useRouter();

  async function handleAddProject() {
    const name = window.prompt(t('projects.namePrompt', { defaultValue: 'Project name' }));
    if (!name?.trim()) return;
    try {
      const res = await fetch('/api/org', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      router.push(`/projects/${data.id}`);
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <h1 className="mb-2 text-2xl font-bold text-slate-900 sm:text-3xl">
        {t('projects.title', { defaultValue: 'Projects' })}
      </h1>
      <p className="mb-6 text-sm text-slate-500 sm:mb-8 sm:text-base">
        {t('projects.usage', {
          defaultValue:
            '{{keys}} / {{maxKeys}} keys · {{storage}} / {{maxStorage}} storage · {{projects}} / {{maxProjects}} projects',
          keys: usage.keys,
          maxKeys: usage.maxKeys,
          storage: usage.storage,
          maxStorage: usage.maxStorage,
          projects: usage.projectCount,
          maxProjects: usage.maxProjects,
        })}
      </p>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
        {projects.map((p) => (
          <div
            key={p.id}
            className="rounded-xl border border-[var(--lx-line)] bg-[var(--lx-surface)] p-5 shadow-sm sm:p-6"
          >
            <h2 className="text-lg font-bold break-words">{p.name}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {p.description || t('projects.noDescription', { defaultValue: 'No description' })}
            </p>
            <p className="mt-4 truncate font-mono text-xs text-slate-400">
              {t('projects.id', { defaultValue: 'ID: {{id}}', id: p.id })}
            </p>
            <Link
              href={`/projects/${p.id}`}
              className="mt-4 inline-block text-sm font-medium text-sky-600 hover:text-sky-700"
            >
              {t('projects.open', { defaultValue: 'Translate & publish →' })}
            </Link>
          </div>
        ))}
        {canAddProject ? (
          <button
            type="button"
            onClick={handleAddProject}
            className="flex min-h-[8rem] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 p-6 text-slate-400 hover:border-sky-300 hover:text-sky-600 sm:p-8"
          >
            <Plus className="mb-2" />
            <span className="text-sm font-medium">
              {t('projects.add', { defaultValue: 'Add project' })}
            </span>
          </button>
        ) : (
          <div className="flex min-h-[8rem] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-100 p-6 text-slate-400 sm:p-8">
            <span className="text-center text-sm font-medium">
              {t('projects.freeLimit', { defaultValue: 'Free tier: 1 project max' })}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
