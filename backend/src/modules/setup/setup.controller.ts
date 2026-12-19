import { Controller, Get, Post, Body, Headers, ForbiddenException } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { SetupService } from './setup.service'
import { BootstrapAdminDto } from './dto/bootstrap-admin.dto'
import { TestConnectionDto } from './dto/test-connection.dto'

// Intentionally unauthenticated: this endpoint exists only to create the very
// first administrator account during the desktop setup wizard, when no JWT
// could possibly exist yet. It self-locks — bootstrapAdmin() refuses once any
// user already exists, so it cannot be used to create a second admin or
// escalate an existing install.
@ApiTags('setup')
@Controller('setup')
export class SetupController {
  constructor(private readonly setupService: SetupService) {}

  // Liveness probe for the host's health check. Deliberately does not touch the
  // database, so frequent checks don't keep a serverless DB awake (and billed).
  @Get('health')
  health() {
    return { ok: true }
  }

  @Get('status')
  status() {
    return this.setupService.status()
  }

  @Post('bootstrap-admin')
  async bootstrapAdmin(@Body() dto: BootstrapAdminDto, @Headers('x-setup-token') token?: string) {
    const required = process.env.BOOTSTRAP_TOKEN
    const tokenRequired = process.env.HOSTED_DEPLOYMENT === 'true' ||
      (process.env.NODE_ENV === 'production' && process.env.HOSTED_DEPLOYMENT !== 'false')
    if (tokenRequired && !required) {
      throw new ForbiddenException('Administrator setup is disabled until BOOTSTRAP_TOKEN is configured')
    }
    if (required && token !== required) {
      throw new ForbiddenException('Invalid setup token')
    }
    const { isComplete } = await this.setupService.status()
    if (isComplete) throw new ForbiddenException('Setup already completed — an administrator account already exists')
    return this.setupService.bootstrapAdmin(dto)
  }

  // Unauthenticated and opens a connection to a host chosen by the caller, so it
  // is only allowed while first-run setup is still open, and never on the hosted server.
  @Post('test-connection')
  async testConnection(@Body() dto: TestConnectionDto) {
    const { isComplete } = await this.setupService.status()
    if (isComplete || process.env.HOSTED_DEPLOYMENT === 'true') {
      throw new ForbiddenException('Connection test is not available')
    }
    return this.setupService.testConnection(dto)
  }
}
