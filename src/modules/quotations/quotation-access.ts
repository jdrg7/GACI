import { Role, type Prisma } from '@prisma/client'
import { ForbiddenError } from '../../shared/errors'

export interface QuotationAccessUser {
  id: string
  role: Role
}

/** Comercial ve las propias; Operaciones ve las propias y las de Comercial; Admin ve todas. */
export function quotationVisibilityWhere(user: QuotationAccessUser): Prisma.QuotationWhereInput {
  if (user.role === Role.ADMIN) return {}
  if (user.role === Role.COMERCIAL) return { responsible_user_id: user.id }
  if (user.role === Role.OPERACIONES) {
    return {
      OR: [
        { responsible_user_id: user.id },
        { responsible_user: { role: Role.COMERCIAL } },
      ],
    }
  }
  return { responsible_user_id: user.id }
}

export function assertQuotationVisible(
  quotation: { responsible_user_id: string; responsible_user?: { role: Role } },
  user: QuotationAccessUser,
): void {
  if (user.role === Role.ADMIN || quotation.responsible_user_id === user.id) return
  if (user.role === Role.OPERACIONES && quotation.responsible_user?.role === Role.COMERCIAL) return
  throw new ForbiddenError('No tienes acceso a esta cotización')
}
