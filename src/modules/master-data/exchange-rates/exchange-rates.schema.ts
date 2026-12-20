import { z } from 'zod'
import { ExchangeRateSource } from '@prisma/client'
import { baseListQuerySchema } from '../../../shared/schemas/list-query.schema'

const currencyCode = z
  .string()
  .trim()
  .length(3, 'Código de moneda inválido')
  .transform((value) => value.toUpperCase())

export const listExchangeRatesQuerySchema = baseListQuerySchema.extend({
  from: currencyCode.optional(),
  to: currencyCode.optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
})

export const latestExchangeRateQuerySchema = z.object({
  from: currencyCode,
  to: currencyCode,
})

export const createExchangeRateSchema = z.object({
  from: currencyCode,
  to: currencyCode,
  rate: z.number().positive('La tasa debe ser mayor a 0'),
  date: z.coerce.date(),
  source: z.enum([ExchangeRateSource.MANUAL, ExchangeRateSource.EXTERNAL]).default(ExchangeRateSource.MANUAL),
})

export type ListExchangeRatesQuery = z.infer<typeof listExchangeRatesQuerySchema>
export type LatestExchangeRateQuery = z.infer<typeof latestExchangeRateQuerySchema>
export type CreateExchangeRateDTO = z.infer<typeof createExchangeRateSchema>
