'use client';

import { CopyField } from '@/components/copy-field';
import { useAppT } from '@/components/i18n-provider';

export function SettingsView(props: {
  userName: string;
  email: string;
  providers: string;
  secretKey: string;
  publicKey: string;
  orgId: string;
  orgName: string;
  slug: string;
  plan: string;
}) {
  const t = useAppT();
  return (
    <div className="p-8 max-w-3xl">
      <h1 className="text-3xl font-bold text-slate-900 mb-2">{t('settings.title')}</h1>
      <p className="text-slate-500 mb-10">{t('settings.subtitle')}</p>

      <section className="bg-white border border-slate-200 rounded-xl p-6 mb-6 shadow-sm">
        <h2 className="font-semibold text-slate-900 mb-4">{t('settings.userTitle')}</h2>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-slate-500">{t('settings.name')}</dt>
            <dd className="font-medium">{props.userName || '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.email')}</dt>
            <dd className="font-medium">{props.email}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.providers')}</dt>
            <dd className="font-medium capitalize">{props.providers || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 mb-6 shadow-sm">
        <h2 className="font-semibold text-slate-900 mb-1">{t('settings.keysTitle')}</h2>
        <p className="text-sm text-slate-500 mb-4">{t('settings.keysHint')}</p>
        <div className="space-y-4">
          <CopyField label={t('settings.secretKey')} value={props.secretKey} mono />
          <CopyField label={t('settings.publicKey')} value={props.publicKey} mono />
          <CopyField label={t('settings.orgId')} value={props.orgId} mono />
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <h2 className="font-semibold text-slate-900 mb-4">{t('settings.orgTitle')}</h2>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-slate-500">{t('settings.name')}</dt>
            <dd className="font-medium">{props.orgName}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.slug')}</dt>
            <dd className="font-mono text-slate-700">{props.slug}</dd>
          </div>
          <div>
            <dt className="text-slate-500">{t('settings.plan')}</dt>
            <dd className="font-medium capitalize">{props.plan}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
