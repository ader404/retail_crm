import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { LicenseService, LicenseValidationResult } from './license.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('license')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('license')
export class LicenseController {
  constructor(private readonly licenseService: LicenseService) {}

  @Get()
  @Permissions('settings.view')
  async getLicenseInfo(): Promise<LicenseValidationResult> {
    return this.licenseService.getLicenseInfo();
  }

  @Post('activate')
  @Permissions('settings.edit')
  async activateLicense(@Body() dto: { licenseKey: string }): Promise<LicenseValidationResult> {
    const fp = await this.getDeviceFingerprint();
    return this.licenseService.activateLicense(dto.licenseKey, fp);
  }

  @Post('validate')
  @Permissions('settings.view')
  async validateLicense(): Promise<LicenseValidationResult> {
    const fp = await this.getDeviceFingerprint();
    return this.licenseService.validateLicense(fp);
  }

  private async getDeviceFingerprint(): Promise<string> {
    // In production, use node-machine-id
    return process.env.DEVICE_FINGERPRINT || 'unknown-device';
  }
}