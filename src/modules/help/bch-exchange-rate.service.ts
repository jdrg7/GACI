import { env } from '../../config/env'

// El dominio developer.azure-api.net sirve la documentación; las consultas usan el gateway.
const BCH_TCR_URL = 'https://bchapi-am.azure-api.net/api/v1/indicadores/97/cifras?formato=Json'
const BCH_PUBLIC_URL = 'https://www.bch.hn/politica-institucional/politica-cambiaria/tipo-de-cambio-de-referencia'
const BCH_API_PORTAL_URL = 'https://bchapi-am.developer.azure-api.net/'
const CACHE_MS = 15 * 60 * 1000

type RateValue = { Fecha?: string; fecha?: string; Valor?: number | string; valor?: number | string }
let cached: { fetchedAt: number; value: { from: 'USD'; to: 'HNL'; rate: number; date: string; source: string; saved_to_gaci: false } } | undefined

export async function getOfficialHondurasExchangeRate(options: { forceRefresh?: boolean } = {}) {
  if (!env.BCH_API_SUBSCRIPTION_KEY) {
    return {
      unavailable: true,
      message: `La consulta automática todavía no está configurada: falta la clave BCH_API_SUBSCRIPTION_KEY en el .env de la API. Para obtenerla, registra una cuenta y suscríbete a la API en ${BCH_API_PORTAL_URL}. Mientras tanto, puedes revisar el TCR manualmente. No se guardó ninguna tasa.`,
      source: BCH_PUBLIC_URL,
    }
  }
  if (!options.forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_MS) return cached.value

  try {
    const requestUrl = new URL(BCH_TCR_URL)
    // El ejemplo de integración del BCH usa también el query param `clave`.
    // Conservamos el header estándar del gateway y enviamos la misma clave por ambos medios.
    requestUrl.searchParams.set('clave', env.BCH_API_SUBSCRIPTION_KEY)
    const response = await fetch(requestUrl, {
      headers: { 'Ocp-Apim-Subscription-Key': env.BCH_API_SUBSCRIPTION_KEY },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      const status = response.status
      console.warn(`BCH Web API respondió HTTP ${status}`)
      const message = status === 401 || status === 403
        ? `El BCH rechazó la suscripción (HTTP ${status}). Verifica que BCH_API_SUBSCRIPTION_KEY tenga la Primary key de la suscripción "Tasa de cambio" (no su nombre) y reinicia la API.`
        : status === 404
          ? 'El BCH no encontró la ruta o el indicador 97. Verifica la versión de la API configurada.'
          : `El BCH respondió con HTTP ${status}. Inténtalo nuevamente más tarde.`
      return { unavailable: true, message: `${message} No se guardó ninguna tasa.`, source: BCH_PUBLIC_URL }
    }
    const payload: unknown = await response.json()
    const rows = Array.isArray(payload) ? payload as RateValue[] :
      payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
        ? (payload as { data: RateValue[] }).data : []
    const valid = rows.map((row) => ({
      date: row.Fecha ?? row.fecha ?? '',
      rate: Number(row.Valor ?? row.valor),
    })).filter((row) => row.date && Number.isFinite(row.rate) && row.rate > 0)
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    if (!valid) {
      console.warn('BCH Web API respondió sin filas válidas para el indicador 97')
      return {
        unavailable: true,
        message: 'El BCH respondió, pero no devolvió filas con fecha y valor para el indicador 97. No se guardó ninguna tasa.',
        source: BCH_PUBLIC_URL,
      }
    }

    const value = { from: 'USD' as const, to: 'HNL' as const, rate: valid.rate, date: valid.date, source: BCH_PUBLIC_URL, saved_to_gaci: false as const }
    cached = { fetchedAt: Date.now(), value }
    return value
  } catch {
    console.warn('No se pudo completar la consulta a BCH Web API (red, tiempo de espera o JSON inválido)')
    return {
      unavailable: true,
      message: `No se pudo completar la consulta a la API del BCH (conexión, tiempo de espera o respuesta inválida). Revisa la clave y la suscripción en ${BCH_API_PORTAL_URL}. No se guardó ninguna tasa.`,
      source: BCH_PUBLIC_URL,
    }
  }
}
