/**
 * Seed-Daten für die Entwicklung: legt (falls noch keine Nutzer existieren) ein
 * Entwickler-Admin-Konto an und fügt ihm die Beispielrichtlinie hinzu.
 *
 *   DATA_DIR=./data npm run seed
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { exampleGuideline } from '@ga-planer/shared';
import { loadConfig } from './config.js';
import { createPasswordHasher } from './auth/password.js';
import { openDatabase, runMigrations } from './db/index.js';
import { users } from './db/schema.js';
import { MIGRATIONS_DIR } from './lib/paths.js';
import { guidelineNames, insertGuideline, uniqueName } from './services/templates.js';

const DEV_EMAIL = 'admin@example.com';
const DEV_PASSWORD = 'admin-passwort';

async function main() {
  const { config } = loadConfig({ DATA_DIR: './data', ...process.env });
  const { db, close } = openDatabase(config.databaseFile);
  runMigrations(db, MIGRATIONS_DIR);

  let user = db.select().from(users).where(eq(users.email, DEV_EMAIL)).get();
  if (!user) {
    if (db.select({ id: users.id }).from(users).limit(1).get()) {
      console.log('Es existieren bereits Nutzer – kein Entwickler-Konto angelegt.');
      const first = db.select().from(users).where(eq(users.role, 'superadmin')).get();
      if (!first) return close();
      user = first;
    } else {
      const hasher = createPasswordHasher(config.argon2);
      const id = randomUUID();
      db.insert(users)
        .values({
          id,
          email: DEV_EMAIL,
          name: 'Entwickler',
          role: 'superadmin',
          passwordHash: await hasher.hash(DEV_PASSWORD),
        })
        .run();
      user = db.select().from(users).where(eq(users.id, id)).get()!;
      console.log(`Entwickler-Konto angelegt: ${DEV_EMAIL} / ${DEV_PASSWORD}`);
    }
  }

  const owner = { userId: user.id, companyId: null } as const;
  const data = exampleGuideline();
  const name = uniqueName(data.name, guidelineNames(db, owner));
  db.transaction((tx) => insertGuideline(tx, owner, { ...data, name }, user.id));
  console.log(`Beispielrichtlinie „${name}“ für ${user.email} angelegt.`);
  close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
