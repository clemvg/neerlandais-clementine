/** Crée les tables. Sans effet si elles existent déjà. */
import { migrate } from "@/adapters/db";
import { openDb } from "./common";
const db = await openDb();
console.log((await migrate(db, db.exec)) ? "Tables créées." : "Les tables existent déjà, rien à faire.");
await db.close();
