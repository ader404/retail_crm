import { Controller, Get, Post, Patch, Delete, Param, Query, Body, Res, UploadedFile, UseInterceptors, BadRequestException, NotFoundException, UseGuards } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { memoryStorage } from 'multer'
import type { Response } from 'express'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ProductsService } from './products.service'
import { CreateProductDto } from './dto/create-product.dto'
import { CreateCategoryDto, CreateBrandDto } from './dto/create-category.dto'
import { BulkProductPurchaseDto } from './dto/bulk-product-purchase.dto'
import { ProductsQueryDto } from './dto/products-query.dto'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator'
import { isSupportedImageMetadata, validateImageFile } from '../../common/image-validation'

const imageUpload = {
  storage: memoryStorage(),
  fileFilter: (_req: any, file: Express.Multer.File, cb: (error: Error | null, acceptFile: boolean) => void) => {
    if (!isSupportedImageMetadata(file.mimetype, file.originalname)) {
      return cb(new BadRequestException('Only matching JPEG, PNG, GIF, or WEBP images are allowed'), false)
    }
    cb(null, true)
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
}

@ApiTags('products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @Permissions('products.view')
  findAll(@Query() query: ProductsQueryDto) {
    return this.productsService.findAll(query);
  }

  @Get('categories')
  @Permissions('products.view')
  findAllCategories() { return this.productsService.findAllCategories() }

  @Get('brands')
  @Permissions('products.view')
  findAllBrands() { return this.productsService.findAllBrands() }

  @Get('barcode/:barcode')
  @Permissions('products.view')
  findByBarcode(@Param('barcode') barcode: string) { return this.productsService.findByBarcode(barcode) }

  @Get(':id')
  @Permissions('products.view')
  findOne(@Param('id') id: string) { return this.productsService.findOne(id) }

  @Post()
  @Permissions('products.create')
  create(@Body() dto: CreateProductDto) { return this.productsService.create(dto) }

  @Post('bulk-purchase')
  @Permissions('products.create')
  bulkPurchaseProducts(@Body() dto: BulkProductPurchaseDto) {
    return this.productsService.bulkPurchaseProducts(dto);
  }

  @Post(':id/image')
  @Permissions('products.edit')
  @UseInterceptors(FileInterceptor('file', imageUpload))
  async uploadProductImage(@Param('id') id: string, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');
    const imageType = validateImageFile(file.buffer, file.mimetype, file.originalname)
    await this.productsService.setImage(id, file.buffer, imageType.mimeType, file.originalname, file.size);
    return { imageUrl: `/products/${id}/image` };
  }

  @Get(':id/image')
  @Permissions('products.view')
  async getProductImage(@Param('id') id: string, @Res() res: Response) {
    const image = await this.productsService.getImage(id);
    if (!image) throw new NotFoundException('No image for this product');
    res.setHeader('Content-Type', image.mimeType);
    res.setHeader('Content-Length', String(image.size));
    res.send(image.data);
  }

  @Delete(':id/image')
  @Permissions('products.edit')
  removeProductImage(@Param('id') id: string) {
    return this.productsService.removeImage(id);
  }

  @Post('categories')
  @Permissions('products.create')
  createCategory(@Body() dto: CreateCategoryDto) { return this.productsService.createCategory(dto) }

  @Post('brands')
  @Permissions('products.create')
  createBrand(@Body() dto: CreateBrandDto) { return this.productsService.createBrand(dto) }

  @Patch(':id')
  @Permissions('products.edit')
  update(@Param('id') id: string, @Body() dto: Partial<CreateProductDto>) { return this.productsService.update(id, dto) }

  @Delete('categories/:id')
  @Permissions('products.edit')
  deleteCategory(@Param('id') id: string) { return this.productsService.deleteCategory(id) }

  @Delete('brands/:id')
  @Permissions('products.edit')
  deleteBrand(@Param('id') id: string) { return this.productsService.deleteBrand(id) }

  @Delete(':id')
  @Permissions('products.edit')
  remove(@Param('id') id: string) { return this.productsService.remove(id) }
}