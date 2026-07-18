import React from 'react';
import { createRoot } from 'react-dom/client';
import { LexiSyncProvider, useLexiSync } from 'lexisync-react';
import './styles.css';

const projectId = import.meta.env.VITE_LEXISYNC_PROJECT_ID || '';
const apiKey = import.meta.env.VITE_LEXISYNC_API_KEY || '';
const apiUrl = import.meta.env.VITE_LEXISYNC_API_URL || 'https://lexisync-six.vercel.app';
const version = import.meta.env.VITE_LEXISYNC_VERSION || 'latest';

function AppBody() {
  const { t, status, error, changeLanguage, config, reload } = useLexiSync();

  if (status === 'loading') return <p className="muted">Loading catalog…</p>;
  if (status === 'error') return <p className="error">{error?.message || 'Failed'}</p>;

  return (
    <div className="card">
      <h1>{t('title')}</h1>
      <p className="lead">{t('greeting')}</p>
      <button type="button">{t('cta')}</button>
      <p className="meta">
        version=<code>{config.version}</code> · status=<code>{status}</code>
      </p>
      <div className="row">
        <button type="button" className="ghost" onClick={() => void changeLanguage('en')}>
          EN
        </button>
        <button type="button" className="ghost" onClick={() => void changeLanguage('nl')}>
          NL
        </button>
        <button type="button" className="ghost" onClick={() => void reload()}>
          Reload
        </button>
      </div>
      <p className="hint">
        Missing keys with <code>saveMissing</code> go to working copy (<code>latest</code>), then publish a
        version for CDN.
      </p>
    </div>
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

  return (
    <LexiSyncProvider
      projectId={projectId}
      apiKey={apiKey || undefined}
      apiUrl={apiUrl}
      version={version}
      lng="en"
      ns="common"
      defaultNS="common"
      saveMissing={Boolean(apiKey) && version === 'latest'}
    >
      <AppBody />
    </LexiSyncProvider>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);