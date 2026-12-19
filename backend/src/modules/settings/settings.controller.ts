import { Controller, Get, Patch, Post, Body, UploadedFile, UseInterceptors, BadRequestException, UseGuards } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { randomUUID } from 'crypto';
import { writeFile } from 'fs/promises';
import { join } from 'path';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { SettingsService } from './settings.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { getUploadsDir } from '../../common/uploads-path';
import { isSupportedImageMetadata, validateImageFile } from '../../common/image-validation';

@ApiTags('settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @Permissions('settings.view')
  get() { return this.settingsService.get(); }

  @Patch()
  @Permissions('settings.edit')
  update(@Body() dto: UpdateSettingsDto) { return this.settingsService.update(dto); }

  // Company logo stays on local disk (not part of the product-image MySQL requirement)
  @Post('upload-logo')
  @Permissions('settings.edit')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(),
    fileFilter: (_req, file, cb) => {
      if (!isSupportedImageMetadata(file.mimetype, file.originalname)) {
        return cb(new BadRequestException('Only matching JPEG, PNG, GIF, or WEBP images are allowed'), false);
      }
      cb(null, true);
    },
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  }))
  async uploadLogo(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');
    const imageType = validateImageFile(file.buffer, file.mimetype, file.originalname)
    const filename = `${randomUUID()}${imageType.extension}`
    await writeFile(join(getUploadsDir(), filename), file.buffer, { flag: 'wx' })
    return { url: `/uploads/${filename}` };
  }
}