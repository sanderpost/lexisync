'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AccentPicker } from '@/components/accent-picker';
import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  readThemePreference,
  setThemePreference,
  type ThemePreference,
} from '@/lib/theme';

const THEME_OPTIONS: { value: ThemePreference; icon: typeof Monitor }[] = [
  { value: 'system', icon: Monitor },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
];

export function ProfileView({
  name,
  email,
  orgName,
  role,
}: {
  name: string | null;
  email: string;
  orgName: string;
  role: string;
}) {
  const router = useRouter();
  const { t } = useTranslation('auth');
  const [theme, setTheme] = useState<ThemePreference>('system');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setTheme(readThemePreference());
    const sync = () => setTheme(readThemePreference());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === THEME_STORAGE_KEY) sync();
    };
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  function handleThemeChange(next: ThemePreference) {
    setTheme(next);
    setThemePreference(next);
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const roleLabel = t(`profile.roles.${role}`, { defaultValue: role });

  return (
    <div className="p-4 sm:p-6 max-w-2xl space-y-6" data-testid="profile-page">
      <div>
        <h1 className="text-xl font-semibold text-lx-ink">{t('profile.title')}</h1>
        <p className="mt-1 text-sm text-lx-ink-muted">{t('profile.subtitle')}</p>
      </div>

      <section className="rounded-xl border border-lx-line bg-white p-5 space-y-4 dark:bg-lx-surface">
        <h2 className="text-sm font-semibold text-lx-ink">{t('profile.accountHeading')}</h2>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-lx-ink-muted">{t('profile.name')}</dt>
            <dd className="mt-0.5 font-medium text-lx-ink" data-testid="profile-name">
              {name || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-lx-ink-muted">{t('profile.email')}</dt>
            <dd className="mt-0.5 font-medium text-lx-ink" data-testid="profile-email">
              {email}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-lx-ink-muted">{t('profile.workspace')}</dt>
            <dd className="mt-0.5 font-medium text-lx-ink" data-testid="profile-workspace">
              {orgName}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-lx-ink-muted">{t('profile.role')}</dt>
            <dd className="mt-0.5 font-medium text-lx-ink" data-testid="profile-role">
              {roleLabel}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-xl border border-lx-line bg-white p-5 space-y-3 dark:bg-lx-surface">
        <div>
          <h2 className="text-sm font-semibold text-lx-ink">{t('profile.appearanceHeading')}</h2>
          <p className="mt-0.5 text-xs text-lx-ink-muted">{t('profile.themeHint')}</p>
        </div>
        <div
          role="radiogroup"
          aria-label={t('profile.themeLabel')}
          className="inline-flex rounded-lg border border-lx-line bg-slate-50 p-1 gap-1 dark:bg-lx-surface-subtle"
        >
          {THEME_OPTIONS.map(({ value, icon: Icon }) => {
            const selected = theme === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                data-testid={`theme-option-${value}`}
                onClick={() => handleThemeChange(value)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? 'bg-lx-accent text-lx-accent-ink shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-lx-ink dark:text-slate-300 dark:hover:bg-lx-surface-hover'
                }`}
              >
                <Icon size={14} className="shrink-0" />
                <span>{t(`profile.theme.${value}`)}</span>
              </button>
            );
          })}
        </div>
        <div className="pt-1">
          <AccentPicker testIdPrefix="accent-option" />
        </div>
      </section>

      <section className="rounded-xl border border-lx-line bg-white p-5 flex items-center justify-between gap-4 dark:bg-lx-surface">
        <div>
          <h2 className="text-sm font-semibold text-lx-ink">{t('profile.sessionHeading')}</h2>
          <p className="mt-0.5 text-xs text-lx-ink-muted">{t('profile.signOutHint')}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          data-testid="profile-sign-out"
          className="inline-flex items-center gap-2 rounded-lg border border-lx-line px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover disabled:opacity-50"
        >
          <LogOut size={15} className="shrink-0" />
          <span>{t('profile.signOut')}</span>
        </button>
      </section>
    </div>
  );
}
