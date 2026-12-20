import { randomUUID } from 'node:crypto'
import type { Permission, Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors'
import type { CreateRoleDTO, UpdateRoleDTO } from './roles.schema'

const roleInclude = { permissions: { orderBy: { permission: 'asc' } }, _count: { select: { users: true } } } satisfies Prisma.AccessRoleInclude
type RoleRecord = Prisma.AccessRoleGetPayload<{ include: typeof roleInclude }>

function toRoleResponse(role: RoleRecord) {
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    description: role.description,
    base_role: role.base_role,
    is_system: role.is_system,
    is_active: role.is_active,
    permissions: role.permissions.map((item) => item.permission),
    user_count: role._count.users,
    created_at: role.created_at,
    updated_at: role.updated_at,
  }
}

function roleCodeFromName(name: string) {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  return base || `ROLE_${randomUUID().slice(0, 8).toUpperCase()}`
}

async function getRoleOrThrow(id: string): Promise<RoleRecord> {
  const role = await prisma.accessRole.findUnique({ where: { id }, include: roleInclude })
  if (!role) throw new NotFoundError('Rol')
  return role
}

export async function listRoles(includeInactive = true) {
  const roles = await prisma.accessRole.findMany({
    where: includeInactive ? {} : { is_active: true },
    include: roleInclude,
    orderBy: [{ is_system: 'desc' }, { name: 'asc' }],
  })
  return roles.map(toRoleResponse)
}

export async function getRole(id: string) {
  return toRoleResponse(await getRoleOrThrow(id))
}

export async function createRole(input: CreateRoleDTO) {
  const baseCode = roleCodeFromName(input.name)
  const code = await prisma.accessRole.findUnique({ where: { code: baseCode } })
    ? `${baseCode}_${randomUUID().slice(0, 6).toUpperCase()}`
    : baseCode

  const role = await prisma.accessRole.create({
    data: {
      code,
      name: input.name,
      description: input.description || null,
      base_role: input.base_role,
      permissions: { create: input.permissions.map((permission) => ({ permission })) },
    },
    include: roleInclude,
  })
  return toRoleResponse(role)
}

export async function updateRole(id: string, input: UpdateRoleDTO) {
  const current = await getRoleOrThrow(id)
  if (current.is_system && input.base_role && input.base_role !== current.base_role) {
    throw new ValidationError('El perfil operativo de un rol del sistema no se puede cambiar')
  }
  if (current.is_system && input.is_active === false) {
    throw new ValidationError('Los roles predeterminados del sistema no se pueden desactivar')
  }
  if (current.code === 'ADMIN' && input.permissions && !input.permissions.includes('ROLE_MANAGE' as Permission)) {
    throw new ValidationError('El rol Administrador debe conservar el permiso para administrar roles')
  }

  const data: Prisma.AccessRoleUpdateInput = {}
  if (input.name !== undefined) data.name = input.name
  if (input.description !== undefined) data.description = input.description || null
  if (input.base_role !== undefined && !current.is_system) data.base_role = input.base_role
  if (input.is_active !== undefined) data.is_active = input.is_active
  data.updated_at = new Date()

  const updated = await prisma.$transaction(async (tx) => {
    if (input.permissions !== undefined) {
      await tx.accessRolePermission.deleteMany({ where: { access_role_id: id } })
      if (input.permissions.length) {
        await tx.accessRolePermission.createMany({
          data: input.permissions.map((permission: Permission) => ({ access_role_id: id, permission })),
        })
      }
    }
    const role = await tx.accessRole.update({ where: { id }, data, include: roleInclude })
    await tx.refreshToken.updateMany({
      where: { revoked_at: null, user: { access_role_id: id } },
      data: { revoked_at: new Date() },
    })
    return role
  })
  return toRoleResponse(updated)
}

export async function deleteRole(id: string) {
  const role = await getRoleOrThrow(id)
  if (role.is_system) throw new ConflictError('Los roles predeterminados del sistema no se pueden eliminar')
  if (role._count.users > 0) throw new ConflictError('No se puede eliminar un rol asignado a usuarios; reasígnalos primero')
  await prisma.accessRole.delete({ where: { id } })
}
