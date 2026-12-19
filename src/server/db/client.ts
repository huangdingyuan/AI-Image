import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/server/env";
import * as schema from "./schema";

export const pool = postgres(env.DATABASE_URL, { prepare: false });
export const db = drizzle(pool, { schema });
