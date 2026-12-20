import bcrypt from 'bcrypt'
import type { Permission, Prisma, Role } from '@prisma/client'
import { prisma } from '../../config/database'
import { AuthError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors'
import { getPagination, buildPaginationMeta } from '../../shared/utils/paginate'
import type { PaginatedResult } from '../../shared/types/pagination'
import { getEffectivePermissions } from '../auth/permissions.util'
import type { CreateUserDTO, ListUsersQuery, UpdateUserDTO } from './users.schema'

const PASSWORD_HASH_ROUNDS = 12

const userInclude = { access_role: { include: { permissions: { select: { permission: true } } } } }
type UserRecord = Prisma.UserGetPayload<{ include: typeof userInclude }>

export interface UserListItem {
  id: string
  email: string
  full_name: string
  role: Role
  access_role: { id: string; code: string; name: string; is_system: boolean }
  is_active: boolean
  created_at: Date
}

export interface UserDetail extends UserListItem {
  permissions: Permission[]
  role_permissions: Permission[]
}

function toListItem(user: UserRecord): UserListItem {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    access_role: {
      id: user.access_role.id,
      code: user.access_role.code,
      name: user.access_role.name,
      is_system: user.access_role.is_system,
    },
    is_active: user.is_active,
    created_at: user.created_at,
  }
}

async function toDetail(user: UserRecord): Promise<UserDetail> {
  const permissions = await getEffectivePermissions(user.id, user.role, user.access_role_id)
  return {
    ...toListItem(user),
    permissions,
    role_permissions: user.access_role.permissions.map(({ permission }) => permission),
  }
}

async function findActiveUserOrThrow(id: string): Promise<UserRecord> {
  const user = await prisma.user.findUnique({ where: { id }, include: userInclude })
  if (!user || user.deleted_at) {
    throw new NotFoundError('Usuario')
  }
  return user
}

export async function listUsers(query: ListUsersQuery): Promise<PaginatedResult<UserListItem>> {
  const { skip, take, page, limit } = getPagination(query)
  const where = {
    deleted_at: null,
    ...(query.role ? { role: query.role } : {}),
    ...(query.access_role_id ? { access_role_id: query.access_role_id } : {}),
    ...(query.is_active !== undefined ? { is_active: query.is_active } : {}),
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({ where, skip, take, orderBy: { created_at: 'desc' }, include: userInclude }),
    prisma.user.count({ where }),
  ])

  return { data: users.map(toListItem), meta: buildPaginationMeta(total, page, limit) }
}

export async function getUserById(id: string): Promise<UserDetail> {
  const user = await findActiveUserOrThrow(id)
  return toDetail(user)
}

export async function createUser(input: CreateUserDTO): Promise<UserDetail> {
  const accessRole = input.access_role_id
    ? await prisma.accessRole.findFirst({ where: { id: input.access_role_id, is_active: true } })
    : input.role
      ? await prisma.accessRole.findFirst({ where: { code: input.role, is_active: true } })
      : null
  if (!accessRole) throw new ValidationError('El rol seleccionado no existe o está inactivo')
  const password_hash = await bcrypt.hash(input.password, PASSWORD_HASH_ROUNDS)
  const user = await prisma.user.create({
    data: {
      email: input.email,
      password_hash,
      full_name: input.full_name,
      role: accessRole.base_role,
      access_role_id: accessRole.id,
    },
    include: userInclude,
  })
  return toDetail(user)
}

export async function updateUser(
  id: string,
  currentUserId: string,
  input: UpdateUserDTO,
): Promise<UserDetail> {
  if (id === currentUserId && (input.access_role_id !== undefined || input.role !== undefined || input.is_active === false)) {
    throw new ConflictError('No puedes modificar tu propio rol o desactivar tu propia cuenta')
  }

  const currentUser = await findActiveUserOrThrow(id)
  const data: Prisma.UserUpdateInput = {}
  if (input.email !== undefined && input.email !== currentUser.email) {
    const emailInUse = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })
    if (emailInUse) throw new ConflictError('Ese correo electrónico ya está registrado')
    data.email = input.email
  }
  if (input.full_name !== undefined) data.full_name = input.full_name
  if (input.is_active !== undefined) data.is_active = input.is_active
  if (input.access_role_id !== undefined || input.role !== undefined) {
    const accessRole = input.access_role_id
      ? await prisma.accessRole.findFirst({ where: { id: input.access_role_id, is_active: true } })
      : input.role === currentUser.role
        ? currentUser.access_role
        : input.role
          ? await prisma.accessRole.findFirst({ where: { code: input.role, is_active: true } })
          : null
    if (!accessRole) throw new ValidationError('El rol seleccionado no existe o está inactivo')
    data.role = accessRole.base_role
    data.access_role = { connect: { id: accessRole.id } }
  }

  const user = await prisma.user.update({ where: { id }, data, include: userInclude })
  return toDetail(user)
}

export async function softDeleteUser(id: string, currentUserId: string): Promise<void> {
  if (id === currentUserId) {
    throw new ConflictError('No puedes eliminar tu propia cuenta')
  }

  await findActiveUserOrThrow(id)
  await prisma.user.update({
    where: { id },
    data: { deleted_at: new Date(), is_active: false },
  })
}

export async function changeOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await findActiveUserOrThrow(userId)

  const matches = await bcrypt.compare(currentPassword, user.password_hash)
  if (!matches) {
    throw new AuthError('La contraseña actual es incorrecta')
  }

  const password_hash = await bcrypt.hash(newPassword, PASSWORD_HASH_ROUNDS)
  await prisma.user.update({ where: { id: userId }, data: { password_hash } })

  // Cerrar todas las sesiones activas: la contraseña cambió, los refresh tokens existentes se invalidan.
  await prisma.refreshToken.updateMany({
    where: { user_id: userId, revoked_at: null },
    data: { revoked_at: new Date() },
  })
}

export async function resetPassword(id: string, newPassword: string): Promise<void> {
  await findActiveUserOrThrow(id)
  const password_hash = await bcrypt.hash(newPassword, PASSWORD_HASH_ROUNDS)
  await prisma.user.update({ where: { id }, data: { password_hash } })
  await prisma.refreshToken.updateMany({
    where: { user_id: id, revoked_at: null },
    data: { revoked_at: new Date() },
  })
}

export async function grantPermission(
  id: string,
  permission: Permission,
  grantedBy: string,
): Promise<UserDetail> {
  const user = await findActiveUserOrThrow(id)

  await prisma.userPermission.upsert({
    where: { user_id_permission: { user_id: id, permission } },
    update: {},
    create: { user_id: id, permission, granted_by: grantedBy },
  })

  return toDetail(user)
}

export async function revokePermission(id: string, permission: Permission): Promise<UserDetail> {
  const user = await findActiveUserOrThrow(id)

  const existing = await prisma.userPermission.findUnique({
    where: { user_id_permission: { user_id: id, permission } },
  })
  if (!existing) {
    throw new ValidationError('El usuario no tiene ese permiso extra asignado')
  }

  await prisma.userPermission.delete({ where: { id: existing.id } })
  return toDetail(user)
}
