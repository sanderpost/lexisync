import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { createLexiSyncI18n } from 'lexisync-react';
import './styles.css';

const projectId = import.meta.env.VITE_LEXISYNC_PROJECT_ID || '';
const apiKey = import.meta.env.VITE_LEXISYNC_API_KEY || '';
const apiUrl = import.meta.env.VITE_LEXISYNC_API_URL || 'http://localhost:3000';
const version = import.meta.env.VITE_LEXISYNC_VERSION || 'latest';

function AppBody({ onReload }) {
  const { t, i18n } = useTranslation();

  return (
    <div className="card">
      <h1>{t('title')}</h1>
      <p className="lead">{t('greeting')}</p>
      <button type="button">{t('cta')}</button>
      <p className="meta">
        version=<code>{version}</code> · lng=<code>{i18n.language}</code>
      </p>
      <div className="row">
        <button type="button" className="ghost" onClick={() => void i18n.changeLanguage('en')}>
          EN
        </button>
        <button type="button" className="ghost" onClick={() => void i18n.changeLanguage('nl')}>
          NL
        </button>
        <button type="button" className="ghost" onClick={onReload}>
          Reload
        </button>
      </div>
      <p className="hint">
        Missing keys with <code>saveMissing</code> go to working copy (<code>latest</code>), then
        publish a version for CDN.
      </p>
    </div>
  );
}

function LexiSyncApp() {
  const [i18n, setI18n] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setI18n(null);
    setError(null);
    createLexiSyncI18n({
      projectId,
      apiKey: apiKey || undefined,
      apiUrl,
      version,
      lng: 'en',
      ns: 'common',
      defaultNS: 'common',
      saveMissing: Boolean(apiKey) && version === 'latest',
    })
      .then((instance) => {
        if (!cancelled) setI18n(instance);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (error) return <p className="error">{error?.message || 'Failed'}</p>;
  if (!i18n) return <p className="muted">Loading catalog…</p>;

  return (
    <I18nextProvider i18n={i18n}>
      <AppBody onReload={() => setAttempt((n) => n + 1)} />
    </I18nextProvider>
  );
}

function Root() {
  if (!projectId) {
    return (
      <div className="card">
        <h1>Configure env</h1>
        <p>
          Set <code>VITE_LEXISYNC_PROJECT_ID</code> (and optional API key) in <code>.env</code>.
        </p>
      </div>
    );
  }
  return <LexiSyncApp />;
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
