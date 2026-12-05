import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { eq, or, sql } from 'drizzle-orm';

/**
 * Look up a user by email, `<username>@bemms.local`, or `employeeIdentifier`
 * using exact parameterized comparisons (never escaping LIKE wildcards onto `=`).
 */
export async function findUserByLoginIdentifier(rawIdentifier: string) {
  const identifier = rawIdentifier.trim();
  if (!identifier) return null;

  const lower = identifier.toLowerCase();

  return db.query.users.findFirst({
    where: or(
      eq(users.email, identifier),
      sql`lower(${users.email}) = ${lower}`,
      sql`lower(${users.email}) = ${`${lower}@bemms.local`}`,
      eq(users.employeeIdentifier, identifier),
      sql`lower(${users.employeeIdentifier}) = ${lower}`
    ),
  });
}
