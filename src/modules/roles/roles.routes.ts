import { Router } from 'express'
import { Permission } from '@prisma/client'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { validate } from '../../middlewares/validate'
import * as rolesController from './roles.controller'
import { createRoleSchema, roleIdParamSchema, updateRoleSchema } from './roles.schema'

const router = Router()
router.use(authenticate)

router.get('/', authorize([Permission.ROLE_MANAGE, Permission.USER_MANAGE]), rolesController.list)
router.use(authorize(Permission.ROLE_MANAGE))
router.get('/:id', validate(roleIdParamSchema, 'params'), rolesController.getById)
router.post('/', validate(createRoleSchema), rolesController.create)
router.patch('/:id', validate(roleIdParamSchema, 'params'), validate(updateRoleSchema), rolesController.update)
router.delete('/:id', validate(roleIdParamSchema, 'params'), rolesController.remove)

export default router
