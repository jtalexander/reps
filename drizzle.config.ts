import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: ["./src/db/schema.ts", "./src/db/teach-schema.ts", "./src/db/messages-schema.ts", "./src/breakdown/db/schema.ts", "./src/prospect/db/schema.ts", "./src/shared/db/access-schema.ts", "./src/shared/db/usage-schema.ts", "./src/shared/db/invites-schema.ts"],
  out: "./drizzle",
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: {
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "",
  },
});
