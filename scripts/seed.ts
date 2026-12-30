/** Installe les 7 leçons de cuisine « à valider ». Usage : npm run db:seed [-- 2027-01-11] (défaut : lundi prochain) */
import { brussels, nextMonday } from "@/lib/time";
import { seedCooking } from "@/services/seed";
import { openDb } from "./common";
const start = process.argv[2] ?? nextMonday(brussels(new Date()).date);
if (!/^\d{4}-\d\d-\d\d$/.test(start)) { console.error("Date attendue : AAAA-MM-JJ"); process.exit(1); }
const db = await openDb();
const n = await seedCooking({ db, now: () => new Date() }, start, "draft");
console.log(`${n} leçon(s) ajoutée(s) à partir du ${start}, à valider avec /semaine dans Telegram.`);
await db.close();
