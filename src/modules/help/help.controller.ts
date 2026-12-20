import type { Request, Response } from 'express'
import { sendSuccess } from '../../shared/utils/response'
import type { HelpChatDTO } from './help.schema'
import { answerHelpQuestion } from './help.service'
import { AuthError } from '../../shared/errors'

export async function chat(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new AuthError()
  const input = req.body as HelpChatDTO
  const result = await answerHelpQuestion(input, req.user)
  sendSuccess(res, result)
}
