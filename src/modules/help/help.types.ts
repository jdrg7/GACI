import type { Permission, Role } from '@prisma/client'

export interface HelpActor {
  id: string
  role: Role
  permissions: Permission[]
}

export interface GeminiFunctionDeclaration {
  name: string
  description: string
  parameters: {
    type: 'OBJECT'
    properties: Record<string, { type: 'STRING' | 'INTEGER' | 'BOOLEAN'; description: string; enum?: string[] }>
    required?: string[]
  }
}
