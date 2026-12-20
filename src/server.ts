import { createApp } from './config/app'
import { env } from './config/env'
import { prisma } from './config/database'
import { startBchExchangeRateScheduler } from './modules/master-data/exchange-rates/bch-exchange-rate-sync'

const app = createApp()
let stopBchRateScheduler: () => void = () => {}

const server = app.listen(env.PORT, () => {
  console.log(`🚀 GACI backend escuchando en el puerto ${env.PORT} (${env.NODE_ENV})`)
  stopBchRateScheduler = startBchExchangeRateScheduler()
})

async function shutdown(signal: string): Promise<void> {
  console.log(`\n${signal} recibido. Cerrando servidor...`)
  stopBchRateScheduler()
  server.close(async () => {
    await prisma.$disconnect()
    process.exit(0)
  })
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
