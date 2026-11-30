/**
 * Bootstrap / manage staff roles from the command line (the API only lets a
 * SUPER_ADMIN change roles, so the first one must be created here).
 *
 *   npm run admin:grant -- someone@example.com SUPER_ADMIN
 *   npm run admin:grant -- someone@example.com USER        # remove staff roles
 */
import { loadEnv } from '../src/config/env';
import { ROLES, type Role } from '../src/shared';
import { initFirebase } from '../src/infrastructure/firebase/firebaseAdmin';
import { FirestoreUserRepository } from '../src/infrastructure/firestore/FirestoreUserRepository';
import { FirestoreRefreshTokenRepository } from '../src/infrastructure/firestore/FirestoreTokenRepositories';

async function main() {
  const [email, role] = process.argv.slice(2);
  if (!email || !role || !(ROLES as readonly string[]).includes(role)) {
    console.error(`Usage: npm run admin:grant -- <email> <${ROLES.join('|')}>`);
    process.exit(1);
  }
  const env = loadEnv();
  const { firestore } = initFirebase(env);
  const users = new FirestoreUserRepository(firestore);
  const user = await users.findByEmail(email.trim().toLowerCase());
  if (!user) {
    console.error(`No account found for ${email}. Register in the member app first.`);
    process.exit(1);
  }
  const roles: Role[] = role === 'USER' ? ['USER'] : ['USER', role as Role];
  await users.update(user.id, { roles });
  // force re-login so the new privileges apply cleanly
  await new FirestoreRefreshTokenRepository(firestore).revokeAllForUser(user.id, new Date());
  console.log(`✔ ${email} now has roles: ${roles.join(', ')}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
