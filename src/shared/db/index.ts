/** The database connection and the shared tables, for any RepWon product. Server only. */
import "server-only";

export { db, type Db } from "@/db";
export * from "./tables";
export * from "./access-schema";
export * from "./usage-schema";
export * from "./invites-schema";
