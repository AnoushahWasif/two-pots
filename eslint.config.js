import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';

export default tseslint.config(
  { ignores: ['node_modules', 'dist', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  react.configs.flat.recommended,
  react.configs.flat['jsx-runtime'],
  jsxA11y.flatConfigs.recommended,
  {
    languageOptions: { globals: globals.browser },
    settings: { react: { version: 'detect' } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Notes and bank messages are text from outside. Never raw HTML.
      // The compiler already makes every indexed read `| undefined`; `!` marks the ones a check just covered.
      '@typescript-eslint/no-non-null-assertion': 'off',
      'react/no-danger': 'error',
      'no-restricted-properties': ['error', { property: 'innerHTML' }, { property: 'outerHTML' }],
    },
  },
  // Runs in Google Apps Script, which calls these functions by name.
  {
    files: ['sheet/**'],
    languageOptions: { globals: Object.fromEntries(['SpreadsheetApp', 'PropertiesService', 'LockService', 'ContentService', 'Utilities', 'console'].map((name) => [name, 'readonly'])) },
    rules: { '@typescript-eslint/no-unused-vars': 'off' },
  },
  { files: ['public/sw.js'], languageOptions: { globals: globals.serviceworker } },
);
