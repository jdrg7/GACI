import { z } from 'zod'
import { Permission, Role } from '@prisma/client'

const permissionsSchema = z.array(z.nativeEnum(Permission)).refine((values) => new Set(values).size === values.length, {
  message: 'No repitas permisos',
})

export const roleIdParamSchema = z.object({ id: z.string().uuid('ID de rol inválido') })

export const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(100),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  base_role: z.nativeEnum(Role),
  permissions: permissionsSchema,
})

export const updateRoleSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  base_role: z.nativeEnum(Role).optional(),
  is_active: z.boolean().optional(),
  permissions: permissionsSchema.optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'No se enviaron cambios para guardar' })

export type CreateRoleDTO = z.infer<typeof createRoleSchema>
export type UpdateRoleDTO = z.infer<typeof updateRoleSchema>
