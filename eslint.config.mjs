import next from "eslint-config-next/core-web-vitals"
import { defineConfig, globalIgnores } from "eslint/config"

export default defineConfig([
  ...next,
  {
    files: ["**/*.{ts,tsx}"],
    rules: { "@typescript-eslint/no-explicit-any": "warn" },
  },
  {
    files: ["**/*.{js,jsx,mjs,ts,tsx}"],
    rules: {
      // React Compiler не включён. Сохраняем его диагностику и замечания к
      // оформлению текста. Нарушение порядка хуков по-прежнему блокирует проверку.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react/no-unescaped-entities": "warn",
    },
  },
  {
    rules: {
      "no-async-promise-executor": "error",
      "no-cond-assign": "error",
      "no-constant-binary-expression": "error",
      "no-dupe-else-if": "error",
      "no-fallthrough": "error",
      "no-self-assign": "error",
      "no-unreachable": "error",
      "no-unsafe-finally": "error",
      "no-unsafe-optional-chaining": "error",
      "use-isnan": "error",
      "valid-typeof": "error",
    },
  },
  globalIgnores([
    ".next-green/**",
    ".pnpm-store/**",
    "_tmp_*/**",
    // Локальные резервные копии, файлы пользователей и временные скрипты
    // не входят в Git. data/cases.ts и серверные скрипты проверяем.
    "BACKUP/**",
    "backups/**",
    "data/{kyc,uploads,visualizer-jobs}/**",
    "tsx-Admin/**",
    "tools/bandlink-upc-lookup/**",
    "scripts/yoga-transfer/**",
    "scripts/{_tmp-*,bandlink-tool-server,bandlink-fill-track-links,bandlink-cleanup}.ts",
    "lib/{bandlink-playwright,parallax-admin-api,parallax-admin-playwright}.ts",
    "tmp-*.ts",
    "outputs/**",
    "seo-research/**",
    "public/partner-api/swagger-ui/**",
  ]),
])
