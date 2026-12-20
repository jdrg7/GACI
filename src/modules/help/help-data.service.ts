import { Permission, QuotationStatus, Role, TransportType } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../config/database'
import { quotationVisibilityWhere } from '../quotations/quotation-access'
import { getOfficialHondurasExchangeRate } from './bch-exchange-rate.service'
import type { HelpActor, GeminiFunctionDeclaration } from './help.types'

const limitSchema = z.number().int().min(1).max(5).default(3)
const quotationSearchSchema = z.object({
  search: z.string().trim().max(120).optional(),
  opportunity_id: z.number().int().positive().optional(),
  status: z.nativeEnum(QuotationStatus).optional(),
  transport_type: z.nativeEnum(TransportType).optional(),
  include_details: z.boolean().default(false),
  limit: limitSchema,
}).strict()
const masterSearchSchema = z.object({ search: z.string().trim().max(120).optional(), limit: limitSchema }).strict()
const rateSearchSchema = z.object({
  from: z.string().trim().length(3).optional(),
  to: z.string().trim().length(3).optional(),
  limit: limitSchema,
}).strict()

const masterFields: GeminiFunctionDeclaration['parameters']['properties'] = {
  search: { type: 'STRING', description: 'Nombre, referencia o texto opcional para buscar. Si se omite, devuelve los registros recientes.' },
  limit: { type: 'INTEGER', description: 'Máximo de resultados; usa un valor entre 1 y 5.' },
}

export function getHelpFunctionDeclarations(actor: HelpActor): GeminiFunctionDeclaration[] {
  const declarations: GeminiFunctionDeclaration[] = []

  if (actor.permissions.includes(Permission.QUOTATION_VIEW)) {
    declarations.push({
      name: 'search_quotations',
      description: 'Consulta cotizaciones visibles para el usuario autenticado. Busca por referencia GACI o nombre de cliente; puede filtrar por estado o modalidad. Usa include_details para consultar productos, medidas y costos. Nunca busques por OPP si el usuario no tiene permiso QUOTATION_VIEW_OPP.',
      parameters: {
        type: 'OBJECT',
        properties: {
          search: masterFields.search!,
          ...(actor.permissions.includes(Permission.QUOTATION_VIEW_OPP) ? {
            opportunity_id: { type: 'INTEGER', description: 'Número OPP, disponible solo si tu permiso permite consultarlo.' },
          } : {}),
          status: { type: 'STRING', description: 'Estado exacto opcional.', enum: Object.values(QuotationStatus) },
          transport_type: { type: 'STRING', description: 'Modalidad exacta opcional.', enum: Object.values(TransportType) },
          include_details: { type: 'BOOLEAN', description: 'True para incluir líneas de productos y dimensiones registradas en cada cotización.' },
          limit: masterFields.limit!,
        },
      },
    })
  }

  if (actor.permissions.includes(Permission.MASTER_DATA_VIEW)) {
    declarations.push(
      {
        name: 'search_products',
        description: 'Busca productos activos por nombre o descripción. Devuelve únicamente nombre, descripción y dimensiones L/W/H que existan en cotizaciones visibles para el usuario.',
        parameters: { type: 'OBJECT', properties: masterFields },
      },
      {
        name: 'search_clients',
        description: 'Busca clientes activos por nombre. Devuelve únicamente nombre, país y estado activo; nunca correo, teléfono, RTN, dirección ni otra información personal.',
        parameters: { type: 'OBJECT', properties: masterFields },
      },
    )
  }

  // Las tasas registradas son de lectura para cualquier usuario autenticado, igual que la API actual.
  declarations.push({
    name: 'search_exchange_rates',
    description: 'Consulta tipos de cambio guardados en GACI por código de monedas. Si se omite el par, devuelve las tasas registradas más recientes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        from: { type: 'STRING', description: 'Código ISO de moneda origen, por ejemplo USD.' },
        to: { type: 'STRING', description: 'Código ISO de moneda destino, por ejemplo HNL.' },
        limit: masterFields.limit!,
      },
    },
  })

  if (actor.permissions.includes(Permission.EXCHANGE_RATE_EDIT)) {
    declarations.push({
      name: 'get_official_honduras_exchange_rate',
      description: 'Consulta el Tipo de Cambio de Referencia más reciente publicado por el Banco Central de Honduras (USD a HNL). Solo informa una sugerencia con fecha y fuente oficial; nunca la guarda ni crea una tasa en GACI.',
      parameters: { type: 'OBJECT', properties: {} },
    })
  }

  return declarations
}

async function searchQuotations(args: unknown, actor: HelpActor) {
  const input = quotationSearchSchema.parse(args)
  const search = input.search?.trim()
  const searchConditions = search
    ? [
        { reference_number: { contains: search, mode: 'insensitive' as const } },
        { client: { name: { contains: search, mode: 'insensitive' as const } } },
        ...(actor.permissions.includes(Permission.QUOTATION_VIEW_OPP) && /^\d+$/.test(search)
          ? [{ opportunity_id: Number(search) }]
          : []),
      ]
    : undefined
  const where = {
    AND: [
      {
        ...(input.status ? { status: input.status } : {}),
        ...(input.transport_type ? { transport_type: input.transport_type } : {}),
        ...(input.opportunity_id && actor.permissions.includes(Permission.QUOTATION_VIEW_OPP) ? { opportunity_id: input.opportunity_id } : {}),
        ...(searchConditions ? { OR: searchConditions } : {}),
      },
      quotationVisibilityWhere(actor),
    ],
  }
  const quotations = await prisma.quotation.findMany({
    where,
    take: input.limit,
    orderBy: { created_at: 'desc' },
    select: {
      reference_number: true,
      opportunity_id: actor.permissions.includes(Permission.QUOTATION_VIEW_OPP),
      status: true,
      transport_type: true,
      created_at: true,
      exchange_rate: true,
      exchange_rate_date: true,
      fob: true,
      subtotal_consolidator: true,
      subtotal_customs_agent: true,
      total_cost: true,
      client: { select: { name: true } },
      products: {
        take: 20,
        select: {
          quantity: true,
          length_in: true,
          width_in: true,
          height_in: true,
          weight_kg_used: true,
          weight_lb_used: true,
          volume_cft_used: true,
          fob_total: true,
          product: { select: { name: true, description: true } },
        },
      },
    },
  })

  return {
    visible_scope: actor.role === Role.ADMIN
      ? 'todas las cotizaciones'
      : actor.role === Role.COMERCIAL
        ? 'cotizaciones del usuario comercial'
        : 'cotizaciones propias y del equipo comercial',
    results: quotations.map((quotation) => ({
      ...quotation,
      created_at: quotation.created_at.toISOString(),
      exchange_rate_date: quotation.exchange_rate_date.toISOString().slice(0, 10),
      exchange_rate: Number(quotation.exchange_rate),
      fob: Number(quotation.fob),
      subtotal_consolidator: Number(quotation.subtotal_consolidator),
      subtotal_customs_agent: Number(quotation.subtotal_customs_agent),
      total_cost: Number(quotation.total_cost),
      products: input.include_details ? quotation.products.map((line) => ({
        name: line.product.name,
        description: line.product.description,
        quantity: line.quantity,
        length_in: line.length_in ? Number(line.length_in) : null,
        width_in: line.width_in ? Number(line.width_in) : null,
        height_in: line.height_in ? Number(line.height_in) : null,
        weight_kg_used: Number(line.weight_kg_used),
        weight_lb_used: Number(line.weight_lb_used),
        volume_cft_used: Number(line.volume_cft_used),
        fob_total: Number(line.fob_total),
      })) : quotation.products.slice(0, 5).map((line) => ({ name: line.product.name, quantity: line.quantity })),
    })),
    note: quotations.length === 0
      ? 'No se encontraron cotizaciones con esos criterios dentro del alcance visible del usuario.'
      : 'Los costos de cotización se presentan en USD; la tasa congelada y su fecha se incluyen como referencia.',
  }
}

async function searchProducts(args: unknown, actor: HelpActor) {
  const input = masterSearchSchema.parse(args)
  const search = input.search?.trim()
  const products = await prisma.product.findMany({
    where: {
      deleted_at: null,
      is_active: true,
      ...(search ? { OR: [
        { name: { contains: search, mode: 'insensitive' as const } },
        { description: { contains: search, mode: 'insensitive' as const } },
      ] } : {}),
    },
    take: input.limit,
    orderBy: { name: 'asc' },
    select: { id: true, name: true, description: true },
  })

  const measurements = actor.permissions.includes(Permission.QUOTATION_VIEW) && products.length
    ? await prisma.quotationProduct.findMany({
        where: {
          product_id: { in: products.map((product) => product.id) },
          quotation: { is: quotationVisibilityWhere(actor) },
        },
        take: 10,
        orderBy: { updated_at: 'desc' },
        select: {
          product_id: true,
          length_in: true,
          width_in: true,
          height_in: true,
          quotation: { select: { reference_number: true } },
        },
      })
    : []

  return {
    results: products.map((product) => ({
      name: product.name,
      description: product.description,
      order_measurements: measurements.filter((row) => row.product_id === product.id).slice(0, 2).map((row) => ({
        quotation: row.quotation.reference_number,
        length_in: row.length_in ? Number(row.length_in) : null,
        width_in: row.width_in ? Number(row.width_in) : null,
        height_in: row.height_in ? Number(row.height_in) : null,
      })),
    })),
    note: 'Largo, ancho y alto pertenecen a cada línea de pedido/cotización, no al catálogo general del producto. Solo se muestran medidas asociadas con cotizaciones visibles para el usuario.',
  }
}

async function searchClients(args: unknown) {
  const input = masterSearchSchema.parse(args)
  const search = input.search?.trim()
  const clients = await prisma.client.findMany({
    where: {
      deleted_at: null,
      is_active: true,
      ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
    },
    take: input.limit,
    orderBy: { name: 'asc' },
    select: { name: true, country: { select: { name: true, code: true } } },
  })
  return { results: clients }
}

async function searchExchangeRates(args: unknown) {
  const input = rateSearchSchema.parse(args)
  const rates = await prisma.exchangeRate.findMany({
    where: {
      ...(input.from ? { from_currency: { code: input.from.toUpperCase() } } : {}),
      ...(input.to ? { to_currency: { code: input.to.toUpperCase() } } : {}),
    },
    take: input.limit,
    orderBy: { date: 'desc' },
    include: { from_currency: { select: { code: true, name: true } }, to_currency: { select: { code: true, name: true } } },
  })
  return {
    results: rates.map((rate) => ({
      from: rate.from_currency.code,
      to: rate.to_currency.code,
      rate: Number(rate.rate),
      date: rate.date.toISOString().slice(0, 10),
    })),
    note: 'Estas son tasas registradas en GACI. Si la fecha no es la de hoy, no la presentes como tasa actual.',
  }
}

export async function executeHelpFunction(name: string, args: unknown, actor: HelpActor): Promise<unknown> {
  switch (name) {
    case 'search_quotations':
      if (!actor.permissions.includes(Permission.QUOTATION_VIEW)) return { error: 'No tienes permiso para consultar cotizaciones.' }
      return searchQuotations(args, actor)
    case 'search_products':
      if (!actor.permissions.includes(Permission.MASTER_DATA_VIEW)) return { error: 'No tienes permiso para consultar productos.' }
      return searchProducts(args, actor)
    case 'search_clients':
      if (!actor.permissions.includes(Permission.MASTER_DATA_VIEW)) return { error: 'No tienes permiso para consultar clientes.' }
      return searchClients(args)
    case 'search_exchange_rates':
      return searchExchangeRates(args)
    case 'get_official_honduras_exchange_rate':
      if (!actor.permissions.includes(Permission.EXCHANGE_RATE_EDIT)) return { error: 'No tienes permiso para consultar la referencia externa de tasas.' }
      return getOfficialHondurasExchangeRate()
    default:
      return { error: 'La consulta solicitada no está disponible.' }
  }
}
