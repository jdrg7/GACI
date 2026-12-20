import { z } from 'zod'

const chatTurnSchema = z.object({
  role: z.enum(['user', 'model']),
  text: z.string().trim().min(1).max(1500),
})

export const helpChatSchema = z.object({
  messages: z.array(chatTurnSchema).min(1).max(12),
}).refine((value) => value.messages.at(-1)?.role === 'user', {
  path: ['messages'],
  message: 'El último mensaje debe ser una pregunta del usuario',
})

export type HelpChatDTO = z.infer<typeof helpChatSchema>
