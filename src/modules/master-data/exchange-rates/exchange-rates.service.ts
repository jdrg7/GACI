import { ExchangeRateSource, type ExchangeRate } from '@prisma/client'
import { prisma } from '../../../config/database'
import { NotFoundError, ValidationError } from '../../../shared/errors'
import { getPagination, buildPaginationMeta } from '../../../shared/utils/paginate'
import type { PaginatedResult } from '../../../shared/types/pagination'
import type {
  CreateExchangeRateDTO,
  LatestExchangeRateQuery,
  ListExchangeRatesQuery,
} from './exchange-rates.schema'

async function resolveCurrencyId(code: string): Promise<string> {
  const currency = await prisma.currency.findUnique({ where: { code } })
  if (!currency) {
    throw new ValidationError('Moneda inválida', [{ field: 'code', message: `No existe la moneda ${code}` }])
  }
  return currency.id
}

export async function listExchangeRates(
  query: ListExchangeRatesQuery,
): Promise<PaginatedResult<ExchangeRate & { created_by_name: string; updated_by_name: string | null }>> {
  const { skip, take, page, limit } = getPagination(query)

  const [fromId, toId] = await Promise.all([
    query.from ? resolveCurrencyId(query.from) : undefined,
    query.to ? resolveCurrencyId(query.to) : undefined,
  ])

  const where = {
    ...(fromId ? { from_currency_id: fromId } : {}),
    ...(toId ? { to_currency_id: toId } : {}),
    ...(query.dateFrom || query.dateTo
      ? {
          date: {
            ...(query.dateFrom ? { gte: query.dateFrom } : {}),
            ...(query.dateTo ? { lte: query.dateTo } : {}),
          },
        }
      : {}),
  }

  const [rates, total] = await Promise.all([
    prisma.exchangeRate.findMany({ where, skip, take, orderBy: { date: 'desc' } }),
    prisma.exchangeRate.count({ where }),
  ])

  const actorIds = [...new Set(rates.flatMap((rate) => [rate.created_by, rate.updated_by]).filter((id): id is string => Boolean(id)))]
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, full_name: true } })
    : []
  const actorNames = new Map(actors.map((actor) => [actor.id, actor.full_name]))
  const data = rates.map((rate) => ({
    ...rate,
    created_by_name: rate.created_by
      ? actorNames.get(rate.created_by) ?? 'Usuario no disponible'
      : rate.source === ExchangeRateSource.BCH ? 'Sistema (BCH)' : 'Sistema',
    updated_by_name: rate.updated_by
      ? actorNames.get(rate.updated_by) ?? 'Usuario no disponible'
      : rate.source === ExchangeRateSource.BCH && rate.updated_at.getTime() > rate.created_at.getTime()
        ? 'Sistema (BCH)'
        : null,
  }))

  return { data, meta: buildPaginationMeta(total, page, limit) }
}

export async function getLatestExchangeRate(
  query: LatestExchangeRateQuery,
): Promise<ExchangeRate> {
  const [fromId, toId] = await Promise.all([
    resolveCurrencyId(query.from),
    resolveCurrencyId(query.to),
  ])

  const rate = await prisma.exchangeRate.findFirst({
    where: { from_currency_id: fromId, to_currency_id: toId },
    orderBy: { date: 'desc' },
  })

  if (!rate) {
    throw new NotFoundError(`Tipo de cambio ${query.from}→${query.to}`)
  }

  return rate
}

export async function createExchangeRate(
  input: CreateExchangeRateDTO,
  createdBy: string,
): Promise<ExchangeRate> {
  if (input.from === input.to) {
    throw new ValidationError('La moneda de origen y destino no pueden ser la misma')
  }

  const [fromId, toId] = await Promise.all([
    resolveCurrencyId(input.from),
    resolveCurrencyId(input.to),
  ])

  return prisma.exchangeRate.create({
    data: {
      from_currency_id: fromId,
      to_currency_id: toId,
      rate: input.rate,
      date: input.date,
      created_by: createdBy,
      source: input.source,
    },
  })
}
