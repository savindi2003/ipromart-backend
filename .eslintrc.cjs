module.exports = {
  root: true,

  env: {
    node: true,
    es2022: true,
  },

  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'script',
  },

  extends: ['airbnb', 'prettier', 'plugin:node/recommended'],
  plugins: ['prettier'],

  rules: {
    'no-restricted-syntax': [
      'error',
      'ForInStatement', // still blocked (usually a mistake)
      'LabeledStatement',
      'WithStatement',
    ],
    'prettier/prettier': ['error', { endOfLine: 'auto' }],
    'spaced-comment': 'off',
    'no-console': 'warn',
    'consistent-return': 'off',
    'func-names': 'off',
    'object-shorthand': 'off',
    'no-process-exit': 'off',
    'no-param-reassign': 'off',
    'no-return-await': 'off',
    'no-underscore-dangle': 'off',
    'class-methods-use-this': 'off',
    'prefer-destructuring': ['error', { object: true, array: false }],
    'default-param-last': 'off',

    // Your rule (works), but I recommend the safer regex below:
    // "no-unused-vars": ["error", { argsIgnorePattern: "req|res|next|val" }],

    // Safer: only ignores EXACT param names req/res/next/val (not "request", "resolver", etc.)
    'no-unused-vars': ['error', { argsIgnorePattern: '^(req|res|next|val)$' }],
  },
};
