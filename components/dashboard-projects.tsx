'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useAppT } from '@/components/i18n-provider';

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
  const t = useAppT();
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold text-slate-900 mb-2">{t('projects.title')}</h1>
      <p className="text-slate-500 mb-8">
        {t('projects.usage', {
          keys: usage.keys,
          maxKeys: usage.maxKeys,
          storage: usage.storage,
          maxStorage: usage.maxStorage,
          projects: usage.projectCount,
          maxProjects: usage.maxProjects,
        })}
      </p>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-6">
        {projects.map((p) => (
          <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <h2 className="font-bold text-lg">{p.name}</h2>
            <p className="text-sm text-slate-500 mt-1">{p.description || t('projects.noDescription')}</p>
            <p className="text-xs font-mono text-slate-400 mt-4 truncate">ID: {p.id}</p>
            <Link
              href={`/dashboard/projects/${p.id}`}
              className="inline-block mt-4 text-sm font-medium text-sky-600 hover:text-sky-700"
            >
              {t('projects.open')}
            </Link>
          </div>
        ))}
        {canAddProject ? (
          <Link
            href="/onboarding/4"
            className="border-2 border-dashed border-slate-200 rounded-xl p-8 flex flex-col items-center justify-center text-slate-400 hover:border-sky-300 hover:text-sky-600"
          >
            <Plus className="mb-2" />
            <span className="text-sm font-medium">{t('projects.add')}</span>
          </Link>
        ) : (
          <div className="border-2 border-dashed border-slate-100 rounded-xl p-8 flex flex-col items-center justify-center text-slate-400">
            <span className="text-sm font-medium text-center">{t('projects.freeLimit')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
