import js from "@eslint/js";
import globals from "globals";
import json from "@eslint/json";
import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    ignores: [
      "**/*.test.js",
      "**/test-data/**",
      "package-lock.json",
    ],
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    plugins: { js },
    extends: ["js/recommended"],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      // Phase 4: Enforce logging patterns identified in audit
      // Use 'warn' to avoid breaking CI - convert to 'error' after migration
      "no-console": ["warn", { allow: ["error"] }], // Should use logger instead
      // Allow underscore-prefixed variables to be unused (intentional placeholders)
      "no-unused-vars": ["error", { 
        "argsIgnorePattern": "^_",
        "varsIgnorePattern": "^_",
        "destructuredArrayIgnorePattern": "^_"
      }],
    },
  },
  {
    files: ["**/*.json"],
    plugins: { json },
    language: "json/json",
    extends: ["json/recommended"],
  },
]);
