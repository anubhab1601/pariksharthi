import { defineConfig } from "eslint/config";
import next from "eslint-config-next";
import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default defineConfig([
  {
    ignores: ["dist/**/*", ".next/**/*", ".next-dev/**/*", "public/**/*", "firestore.rules.test.ts"],
  },
  ...next,
  firebaseRulesPlugin.configs["flat/recommended"],
]);
