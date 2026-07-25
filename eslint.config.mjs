// ESLint flat config — Next 15 compatible
//
// Active once `npm install --save-dev eslint eslint-config-next prettier
// @typescript-eslint/parser` has run. The lint script in package.json will
// switch from `next lint` to `eslint .` once the deps are installed.
//
// For now this file is staged but unreferenced — `next lint` keeps working
// with its built-in defaults until you migrate.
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
      'examples/basic-app/src/**', // example app uses plain JS
    ],
  },
  ...next,
  {
    rules: {
      // App-specific tightening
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
