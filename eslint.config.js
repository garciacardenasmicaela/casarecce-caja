// @ts-check
// Reglas de código (ESLint). Correr con: npm run lint
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = tseslint.config(
  { ignores: ['dist/', '.angular/', '.test-build/', 'playwright-report/', 'test-results/', '_a_borrar/'] },
  {
    files: ['**/*.ts'],
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended, ...tseslint.configs.stylistic, ...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'app', style: 'camelCase' }],
      '@angular-eslint/component-selector': ['error', { type: ['element', 'attribute'], prefix: 'app', style: 'kebab-case' }],
      // Los componentes se llaman como la pantalla (Caja, Stock…), sin el sufijo "Component"
      '@angular-eslint/component-class-suffix': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {
      // Las tarjetas de producto usan un botón con +/− adentro (se revisa a mano)
      '@angular-eslint/template/interactive-supports-focus': 'warn',
      // Los botones con app-boton-grande o app-venta-actual reciben el texto desde su componente: la regla no lo ve
      '@angular-eslint/template/elements-content': 'off',
    },
  },
  {
    files: ['test/**/*.ts', 'e2e/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
