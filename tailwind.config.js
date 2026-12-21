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
          sidebar: 'var(--lx-sidebar)',
        },
      },
    },
  },
  plugins: [],
};
