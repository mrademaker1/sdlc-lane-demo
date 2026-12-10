// Minimal ESLint flat config: recommended rules only.
import js from '@eslint/js';
import globals from 'globals';

export default [
  // Don't lint installed packages or test output.
  { ignores: ['node_modules/', 'playwright-report/', 'test-results/'] },

  // ESLint's recommended rule set for everything.
  js.configs.recommended,

  // The deployed site runs in the browser (ES modules).
  {
    files: ['site/**/*.js'],
    languageOptions: { sourceType: 'module', globals: globals.browser },
  },

  // The live pipeline view also runs in the browser (ES modules).
  {
    files: ['live-view/**/*.js'],
    languageOptions: { sourceType: 'module', globals: globals.browser },
  },

  // Scripts, tests and config run in Node (ES modules, "type": "module").
  {
    files: ['scripts/**/*.{js,mjs}', 'tests/**/*.js', '*.js'],
    languageOptions: { sourceType: 'module', globals: globals.node },
  },
];
