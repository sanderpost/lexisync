import Link from 'next/link';

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-slate-200 px-6 py-4 max-w-3xl mx-auto flex justify-between">
        <Link href="/" className="font-bold">
          LexiSync
        </Link>
        <Link href="/dashboard" className="text-sky-600 text-sm">
          Dashboard
        </Link>
      </header>
      <article className="max-w-3xl mx-auto px-6 py-12 prose prose-slate">
        <h1>Documentation</h1>
        <p>LexiSync helps you centralize translation keys and sync locale files from your repo.</p>

        <h2>Quick start</h2>
        <ol>
          <li>
            <a href="/onboarding/1">Create an organization</a> (5-step onboarding).
          </li>
          <li>Create a project and copy your API keys from the dashboard.</li>
          <li>Install the CLI from the <code>cli/</code> folder: <code>npm link</code>.</li>
          <li>Run <code>lexisync init -n &quot;My Org&quot;</code> then <code>lexisync sync -f ./locales/en.json</code>.</li>
        </ol>

        <h2>REST API</h2>
        <h3>Sync batch (recommended)</h3>
        <pre>{`POST /api/sync
Headers: x-api-key: sk_...
Body: { "projectId": "...", "languageCode": "en", "data": { "common": { "hello": "Hello" } } }`}</pre>

        <h3>Fetch translations</h3>
        <pre>{`GET /api/translations?projectId=...&namespace=common&language=en`}</pre>

        <h2>Environment variables (self-host / Vercel)</h2>
        <ul>
          <li><code>DATABASE_URL</code> — PostgreSQL connection string</li>
          <li><code>SESSION_SECRET</code> — 32+ char secret for dashboard sessions</li>
          <li><code>STRIPE_SECRET_KEY</code>, <code>STRIPE_WEBHOOK_SECRET</code></li>
          <li><code>STRIPE_PRICE_PRO</code>, <code>STRIPE_PRICE_ENTERPRISE</code> — Stripe Price IDs</li>
          <li><code>NEXT_PUBLIC_APP_URL</code> — e.g. https://your-app.vercel.app</li>
        </ul>

        <h2>Stripe billing portal</h2>
        <p>
          Paid plans use Stripe Checkout during onboarding (step 3). Manage payment method and invoices from{' '}
          <strong>Dashboard → Billing</strong>, which opens the Stripe Customer Portal.
        </p>
      </article>
    </div>
  );
}