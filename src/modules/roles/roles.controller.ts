import type { Request, Response } from 'express'
import { AuthError } from '../../shared/errors'
import { sendSuccess } from '../../shared/utils/response'
import * as rolesService from './roles.service'
import type { CreateRoleDTO, UpdateRoleDTO } from './roles.schema'

function requireUserId(req: Request) {
  if (!req.user) throw new AuthError()
  return req.user.id
}

export async function list(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await rolesService.listRoles())
}

export async function getById(req: Request, res: Response): Promise<void> {
  const { id } = req.params as { id: string }
  sendSuccess(res, await rolesService.getRole(id))
}

export async function create(req: Request, res: Response): Promise<void> {
  requireUserId(req)
  sendSuccess(res, await rolesService.createRole(req.body as CreateRoleDTO), 201)
}

export async function update(req: Request, res: Response): Promise<void> {
  requireUserId(req)
  const { id } = req.params as { id: string }
  sendSuccess(res, await rolesService.updateRole(id, req.body as UpdateRoleDTO))
}

export async function remove(req: Request, res: Response): Promise<void> {
  requireUserId(req)
  const { id } = req.params as { id: string }
  await rolesService.deleteRole(id)
  sendSuccess(res, { message: 'Rol eliminado' })
}
