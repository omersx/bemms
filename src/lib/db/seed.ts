import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema';
import { hashPassword } from '@/lib/auth/password';
import {
  SYSTEM_PERMISSION_MODULES,
  SYSTEM_PERMISSION_ACTIONS,
  isDefaultRolePermissionAllowed,
} from '@/lib/auth/role-permissions';
import { eq } from 'drizzle-orm';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const db = drizzle(pool, { schema });

async function seed() {
  console.log('Starting seed...');

  try {
    // 1. Create Default Organization
    const [org] = await db.insert(schema.organizations).values({
      name: 'Default Organization',
      code: 'DEFAULT',
      defaultTimezone: 'UTC',
    }).onConflictDoNothing().returning();

    let orgId = org?.id;
    if (!orgId) {
      const existingOrg = await db.query.organizations.findFirst({
        where: (organizations, { eq }) => eq(organizations.code, 'DEFAULT'),
      });
      orgId = existingOrg!.id;
    }

    // 2. Create System Roles
    const systemRoles = [
      { code: 'SYS_ADMIN', name: 'System Administrator', isSystemRole: true },
      { code: 'ORG_ADMIN', name: 'Organization Administrator', isSystemRole: true },
      { code: 'HOSP_ADMIN', name: 'Hospital Administrator', isSystemRole: true },
      { code: 'BIOMED_MGR', name: 'Biomedical Manager', isSystemRole: true },
      { code: 'BIOMED_ENG', name: 'Biomedical Engineer', isSystemRole: true },
      { code: 'BIOMED_TECH', name: 'Biomedical Technician', isSystemRole: true },
      { code: 'DEPT_MGR', name: 'Department Manager', isSystemRole: true },
      { code: 'STAFF', name: 'Staff', isSystemRole: true },
      { code: 'AUDITOR', name: 'Auditor', isSystemRole: true },
    ];

    for (const role of systemRoles) {
      await db.insert(schema.roles).values({
        organizationId: orgId,
        ...role,
      }).onConflictDoNothing();
    }

    const sysAdminRole = await db.query.roles.findFirst({
      where: (roles, { eq }) => eq(roles.code, 'SYS_ADMIN'),
    });

    if (!sysAdminRole) {
      throw new Error('SYS_ADMIN role not found after insert');
    }

    // 3. Create all permissions
    for (const mod of SYSTEM_PERMISSION_MODULES) {
      for (const act of SYSTEM_PERMISSION_ACTIONS) {
        await db.insert(schema.permissions).values({
          module: mod as any,
          action: act as any,
        }).onConflictDoNothing();
      }
    }

    // 4. Assign default permissions to all built-in system roles
    const allPermissions = await db.query.permissions.findMany();
    const seededRoles = await db.query.roles.findMany();

    for (const role of seededRoles) {
      for (const permission of allPermissions) {
        const shouldGrant =
          role.code === 'SYS_ADMIN' ||
          isDefaultRolePermissionAllowed(role.code, permission.module, permission.action);

        if (shouldGrant) {
          await db.insert(schema.rolePermissions).values({
            roleId: role.id,
            permissionId: permission.id,
          }).onConflictDoNothing();
        }
      }
    }

    // 5. Create Admin User (only set password on first creation, never overwrite)
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@bemms.local';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
    const passwordHash = await hashPassword(adminPassword);

    const [adminUser] = await db.insert(schema.users).values({
      email: adminEmail,
      passwordHash,
      fullName: process.env.ADMIN_FULL_NAME || 'System Administrator',
      employeeIdentifier: 'admin',
      organizationId: orgId,
      accountStatus: 'active',
    }).onConflictDoNothing().returning();

    let adminId = adminUser?.id;
    if (!adminId) {
      // User already exists — do NOT overwrite password (may have been changed)
      const existingUser = await db.query.users.findFirst({
        where: (users, { eq }) => eq(users.email, adminEmail),
      });
      adminId = existingUser!.id;
      console.log('Admin user already exists — skipping password update to preserve production credentials.');
    }

    // 6. Assign SYS_ADMIN role to admin user
    await db.insert(schema.userRoleAssignments).values({
      userId: adminId,
      roleId: sysAdminRole.id,
      organizationId: orgId,
    }).onConflictDoNothing();

    // 7. Create User Access Scope for Admin User
    await db.insert(schema.userAccessScopes).values({
      userId: adminId,
      organizationId: orgId,
      scopeType: 'organization',
    }).onConflictDoNothing();

    console.log('Seed completed successfully!');
  } catch (error) {
    console.error('Seed failed:', error);
    await pool.end();
    process.exit(1);
  }

  await pool.end();
  process.exit(0);
}

seed();
