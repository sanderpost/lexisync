// ESLint flat config — opt-in.
//
// `npm run lint` currently runs `next lint` (built-in defaults). Switch to
// `eslint .` once the eslint + eslint-config-next deps are installed and the
// `lint` script in package.json is updated.
//
// Config choices:
//   - next/core-web-vitals: Next's recommended ruleset
//   - next/typescript: TS-specific Next rules
//   - prettier last so format conflicts resolve in Prettier's favor
import next from 'eslint-config-next';

export default [
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'packages/*/dist/**',
      'packages/*/coverage/**',
      'examples/**/node_modules/**',
      'examples/basic-app/src/**', // example app is plain JS
    ],
  },
  ...next,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      'react/no-unescaped-entities': 'off',
    },
  },
];
