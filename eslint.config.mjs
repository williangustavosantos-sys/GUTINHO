import { defineConfig } from "eslint/config";
import next from "eslint-config-next";
import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default defineConfig([
  { ignores: ["_legacy_reference/**", ".next/**", "dist/**", ".guto-data/**", "vendor/**"] },
  {
    extends: [...next],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
]);
