import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { authenticate } from '../../middlewares/authenticate'
import { validate } from '../../middlewares/validate'
import * as helpController from './help.controller'
import { helpChatSchema } from './help.schema'

const router = Router()

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ?? 'unauthenticated',
  message: {
    success: false,
    error: { code: 'TOO_MANY_REQUESTS', message: 'Has enviado muchas preguntas. Espera un momento e inténtalo de nuevo.', details: [] },
  },
})

router.use(authenticate)
router.post('/chat', chatLimiter, validate(helpChatSchema), helpController.chat)

export default router
