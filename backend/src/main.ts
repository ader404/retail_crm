import { NestFactory } from '@nestjs/core'
import { ValidationPipe, Logger } from '@nestjs/common'
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger'
import { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module'
import { getUploadsDir } from './common/uploads-path'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter'
import { LicenseService } from './modules/license/license.service'
import helmet from 'helmet'


async function bootstrap() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable is required')
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule)
  const logger = new Logger('Bootstrap')

  // Behind Render's proxy every request would otherwise appear to come from the
  // proxy's IP, so the rate limiter would treat all users as one client.
  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1)
  }

  // Validate the license before serving any traffic. A missing, expired,
  // revoked or tampered license blocks startup. When no license file exists the
  // desktop shell reopens the setup wizard in activation mode so the user can
  // license the installation.
  const licenseService = app.get(LicenseService)
  const licenseCheck = await licenseService.validateLicense()
  if (!licenseCheck.valid) {
    logger.error(`License validation failed: ${licenseCheck.error}`)
    logger.error('License details:', JSON.stringify(licenseCheck, null, 2))
    throw new Error(`License validation failed: ${licenseCheck.error}. Please ensure a valid license is configured.`)
  }
  logger.log('License validation passed')
  if (licenseCheck.license) {
    const expires = licenseCheck.license.expiresAt
      ? new Date(licenseCheck.license.expiresAt).toISOString()
      : 'never'
    logger.log(`License: ${licenseCheck.license.product} (${licenseCheck.license.policy}) - Expires: ${expires}`)
  }

  app.useGlobalFilters(new AllExceptionsFilter())


  // Security headers. This backend only ever serves the local desktop app over
  // plain HTTP on 127.0.0.1, so HSTS (which instructs browsers to require HTTPS
  // for this host) is meaningless here and CSP is left on since the local
  // frontend still benefits from it.
  app.use(
    helmet({
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
      hsts: false,
    }),
  )

  // FRONTEND_ORIGIN accepts one origin or a comma-separated list, e.g.
  // "https://old.onrender.com,https://new.vercel.app" (no paths, no trailing slash).
  const frontendOrigins = (process.env.FRONTEND_ORIGIN || 'http://127.0.0.1:3000')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  const allowedOrigins = new Set(
    frontendOrigins.flatMap((o) => [o, o.replace('127.0.0.1', 'localhost')]),
  )

  app.enableCors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true)
        return
      }
      callback(new Error(`CORS rejected origin: ${origin}`), false)
    },
    credentials: true,
  })

  app.useStaticAssets(getUploadsDir(), { prefix: '/uploads' })

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
    }),
  )

  app.setGlobalPrefix('api')

  app.enableShutdownHooks()

  if (process.env.ENABLE_SWAGGER !== 'false') {
    const config = new DocumentBuilder()
      .setTitle('Retail CRM API')
      .setDescription('Single-shop CRM + POS + Inventory API')
      .setVersion('1.0')
      .addBearerAuth()
      .build()

    const document = SwaggerModule.createDocument(app, config)
    SwaggerModule.setup('api/docs', app, document)
  }

  const port = process.env.PORT || 3001
  // Bind explicitly to localhost only. This is a desktop app's local backend —
  // it must never be reachable from the LAN, only from the Electron-hosted
  // frontend running on the same machine.
  const host = process.env.HOST || '127.0.0.1'
  await app.listen(port, host)
  logger.log(`Application running on ${host}:${port}`)
}

bootstrap()
