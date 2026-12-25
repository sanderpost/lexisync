/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{js,ts,jsx,tsx,mdx}', './components/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef9ff',
          100: '#d9f1ff',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#0369a1',
          900: '#0c4a6e',
        },
        // UI-12: `slate-*` utilities resolve to neutral zinc so legacy slate classes
        // carry no blue-slate cast on the neutral graphite/white base.
        slate: {
          50: '#fafafa',
          100: '#f4f4f5',
          200: '#e4e4e7',
          300: '#d4d4d8',
          400: '#a1a1aa',
          500: '#71717a',
          600: '#52525b',
          700: '#3f3f46',
          800: '#27272a',
          900: '#18181b',
          950: '#09090b',
        },
        lx: {
          ink: 'var(--lx-ink)',
          'ink-muted': 'var(--lx-ink-muted)',
          canvas: 'var(--lx-canvas)',
          surface: 'var(--lx-surface)',
          'surface-subtle': 'var(--lx-surface-subtle)',
          'surface-hover': 'var(--lx-surface-hover)',
          line: 'var(--lx-line)',
          'line-strong': 'var(--lx-line-strong)',
          accent: 'var(--lx-accent)',
          'accent-hover': 'var(--lx-accent-hover)',
          'accent-ink': 'var(--lx-accent-ink)',
          'accent-soft': 'var(--lx-accent-soft)',
          'accent-border': 'var(--lx-accent-border)',
          'accent-ring': 'var(--lx-accent-ring)',
          'accent-text': 'var(--lx-accent-text)',
          sidebar: 'var(--lx-sidebar)',
        },
      },
      ringColor: {
        lx: {
          accent: 'var(--lx-accent-ring)',
        },
      },
    },
  },
  plugins: [],
};
