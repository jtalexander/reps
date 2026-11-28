import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // RepWon product boundaries (docs/BREAKDOWN-AUDIT.md section 3): Breakdown reaches
  // Install's data only through src/shared, and the shared layer imports no product.
  {
    files: ["src/breakdown/**", "src/app/t/*/film/**", "src/app/t/*/scout/**", "src/app/t/*/schedule/**", "src/app/study/scout/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/domain/*", "@/server/*", "@/teach/*", "@/library/*", "@/ingest/*", "@/db", "@/db/*", "@/media/*", "@/install/*", "@/prospect/*"],
              message: "Breakdown imports from @/shared and @/breakdown only.",
            },
          ],
        },
      ],
    },
  },
  // Prospect, the same way: it reaches teams, the roster, accounts and quiz grades only through src/shared.
  {
    files: ["src/prospect/**", "src/app/t/*/prospect/**", "src/app/study/prospect/**", "src/app/trainer/**", "src/app/p/**", "src/app/consent/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/domain/*", "@/server/*", "@/teach/*", "@/library/*", "@/ingest/*", "@/db", "@/db/*", "@/media/*", "@/install/*", "@/breakdown/*"],
              message: "Prospect imports from @/shared and @/prospect only.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/shared/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["@/breakdown/*", "@/prospect/*", "@/app/*"], message: "The shared layer imports no product." }] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
