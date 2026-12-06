// Lint rules for the whole repo. Kept short: TypeScript strict rules.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', 'coverage/**', 'apps/*/android/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': 'off',
    },
  },
  {
    // The phone app runs in the Android webview.
    files: ['apps/phase0/src/**', 'apps/mobile/src/**'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // The background check runs in Capacitor's background runner, which has its own globals.
    files: ['apps/phase0/public/runners/**'],
    languageOptions: {
      globals: {
        addEventListener: 'readonly',
        CapacitorKV: 'readonly',
        CapacitorDevice: 'readonly',
      },
    },
  },
  {
    files: ['**/*.test.ts', '*.config.*', 'eslint.config.mjs', 'apps/*/*.config.ts'],
    rules: { '@typescript-eslint/explicit-module-boundary-types': 'off' },
  },
);
