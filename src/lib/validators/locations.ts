import { z } from 'zod';

export const LOCATION_TYPES = ['building', 'floor', 'room', 'bay', 'bed', 'area', 'workshop', 'store', 'other'] as const;

export const createLocationSchema = z.object({
  organizationId: z.string().uuid(),
  hospitalId: z.string().uuid(),
  departmentId: z.string().uuid(),
  parentLocationId: z.string().uuid().optional().nullable(),
  locationType: z.enum(LOCATION_TYPES),
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().max(50).optional().nullable(),
  status: z.enum(['active', 'inactive', 'archived']).default('active'),
});

export const createLocationsBatchSchema = z.object({
  organizationId: z.string().uuid(),
  hospitalId: z.string().uuid(),
  departmentId: z.string().uuid(),
  parentLocationId: z.string().uuid().optional().nullable(),
  locationType: z.enum(LOCATION_TYPES).default('bed'),
  prefix: z.string().trim().min(1).max(60),
  codePrefix: z.string().trim().max(30).optional().nullable(),
  startNumber: z.number().int().min(1).max(999).default(1),
  count: z.number().int().min(1).max(50),
  padding: z.number().int().min(1).max(4).default(2),
});

export const updateLocationSchema = createLocationSchema.partial().omit({ organizationId: true, hospitalId: true, departmentId: true });

