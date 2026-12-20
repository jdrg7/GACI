import type { Permission, Role } from '@prisma/client'
import { prisma } from '../../config/database'
import { ROLE_DEFAULT_PERMISSIONS } from '../../config/constants'

export async function getEffectivePermissions(userId: string, role: Role, accessRoleId?: string): Promise<Permission[]> {
  const [rolePermissions, extra] = await Promise.all([
    accessRoleId
      ? prisma.accessRolePermission.findMany({ where: { access_role_id: accessRoleId }, select: { permission: true } })
      : Promise.resolve([]),
    prisma.userPermission.findMany({ where: { user_id: userId }, select: { permission: true } }),
  ])
  const defaults = accessRoleId ? rolePermissions.map(({ permission }) => permission) : ROLE_DEFAULT_PERMISSIONS[role]
  const set = new Set<Permission>(defaults)
  for (const { permission } of extra) set.add(permission)
  return Array.from(set)
}
