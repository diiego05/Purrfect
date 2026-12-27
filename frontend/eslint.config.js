import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier';

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      prettier,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      'no-restricted-globals': [
        'error',
        {
          globals: [
            {
              name: 'confirm',
              message: 'Use await toast.confirm(...) instead.',
            },
            {
              name: 'alert',
              message:
                'Use toast.error, toast.warning, toast.info or toast.success.',
            },
          ],
          checkGlobalObject: true,
        },
      ],
      'react-hooks/set-state-in-effect': 'off',
    },
  },
]);
