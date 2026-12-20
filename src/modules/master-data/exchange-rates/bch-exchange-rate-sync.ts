import { ExchangeRateSource } from '@prisma/client'
import { prisma } from '../../../config/database'
import { env } from '../../../config/env'
import { getOfficialHondurasExchangeRate } from '../../help/bch-exchange-rate.service'

const HONDURAS_TIME_ZONE = 'America/Tegucigalpa'
const SYNC_HOUR = 9
let syncInProgress = false

function hondurasClockParts(date: Date): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: HONDURAS_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date).map(({ type, value }) => [type, value]),
  )
}

export async function syncBchExchangeRate(): Promise<void> {
  if (!env.BCH_API_SUBSCRIPTION_KEY) {
    console.info('⏭️ Sincronización BCH omitida: BCH_API_SUBSCRIPTION_KEY no está configurada')
    return
  }
  if (syncInProgress) return
  syncInProgress = true

  try {
    const result = await getOfficialHondurasExchangeRate({ forceRefresh: true })
    if (!('rate' in result)) {
      console.warn(`⚠️ Sincronización BCH no completada: ${result.message}`)
      return
    }

    const dateText = result.date.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
      console.warn('⚠️ Sincronización BCH omitida: la fecha devuelta no es válida')
      return
    }
    const effectiveDate = new Date(`${dateText}T00:00:00.000Z`)
    const [usd, hnl] = await Promise.all([
      prisma.currency.findUnique({ where: { code: 'USD' }, select: { id: true } }),
      prisma.currency.findUnique({ where: { code: 'HNL' }, select: { id: true } }),
    ])
    if (!usd || !hnl) {
      console.warn('⚠️ Sincronización BCH omitida: no existen las monedas USD y HNL en GACI')
      return
    }

    const uniqueKey = {
      from_currency_id_to_currency_id_date: {
        from_currency_id: usd.id,
        to_currency_id: hnl.id,
        date: effectiveDate,
      },
    }
    const existing = await prisma.exchangeRate.findUnique({ where: uniqueKey })
    if (
      existing &&
      Number(existing.rate) === result.rate &&
      existing.source === ExchangeRateSource.BCH
    ) {
      console.info(`✓ Tasa BCH ${dateText} ya estaba actualizada (${result.rate})`)
      return
    }

    await prisma.exchangeRate.upsert({
      where: uniqueKey,
      create: {
        from_currency_id: usd.id,
        to_currency_id: hnl.id,
        rate: result.rate,
        date: effectiveDate,
        source: ExchangeRateSource.BCH,
        created_by: null,
      },
      update: {
        rate: result.rate,
        source: ExchangeRateSource.BCH,
        updated_by: null,
      },
    })
    console.info(`✓ Tasa BCH sincronizada: USD/HNL ${result.rate} (${dateText})`)
  } catch (error) {
    console.error('❌ Error al sincronizar tasa BCH:', error instanceof Error ? error.message : 'error desconocido')
  } finally {
    syncInProgress = false
  }
}

/** Sincroniza al iniciar la API y luego cada día a las 9:00 a. m. de Honduras. */
export function startBchExchangeRateScheduler(): () => void {
  if (!env.BCH_API_SUBSCRIPTION_KEY) {
    console.info('⏭️ Programador BCH desactivado: configura BCH_API_SUBSCRIPTION_KEY para activarlo')
    return () => undefined
  }

  void syncBchExchangeRate()
  let lastScheduledDate = ''
  const timer = setInterval(() => {
    const parts = hondurasClockParts(new Date())
    const date = `${parts.year}-${parts.month}-${parts.day}`
    const hour = Number(parts.hour)
    const minute = Number(parts.minute)
    if (hour === SYNC_HOUR && minute < 5 && lastScheduledDate !== date) {
      lastScheduledDate = date
      void syncBchExchangeRate()
    }
  }, 60_000)
  timer.unref()

  return () => clearInterval(timer)
}
