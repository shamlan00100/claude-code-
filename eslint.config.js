import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'supabase'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // Arabic-ready: physical left/right utilities are banned in favour of logical ones.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/(^|\\s)-?(ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right)-/]',
          message: 'Use logical utilities (ms-, me-, ps-, pe-, start-, end-, text-start, text-end).',
        },
        {
          selector:
            'Literal[value=/(^|[\\s:])(bg|text|border|ring|fill|stroke|decoration|outline|from|to|via|shadow)-(white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|ivory|sand|ink|champagne|oak|sage|clay|mist|paper|navy)(\\b|-)/]',
          message: 'Use semantic colour tokens (canvas, surface, muted, line, fg, fg-muted, primary, on-primary, accent, accent-2, success, warning, danger, bar, booth-*, brand-*). See docs/design-system.md.',
        },
        {
          selector: 'Literal[value=/#[0-9a-fA-F]{3,8}\\b/]',
          message: 'No raw hex in components; use theme tokens.',
        },
      ],
    },
  },
  // Tests hold data (vendors' own brand colours), not styling.
  { files: ['tests/**/*.ts', '**/*.test.{ts,tsx}'], rules: { 'no-restricted-syntax': 'off' } },
)
