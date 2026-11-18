import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  Param,
  Headers,
  HttpCode,
  HttpStatus,
  Delete,
  Patch,
  UseGuards,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiHeader,
  ApiExtraModels,
  getSchemaPath,
  ApiBearerAuth,
  ApiProperty,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  Permission,
  IdempotencyService,
  computeIdempotencyFingerprint,
  CursorPage,
  CursorPageResponseDto,
  SetTimeout,
} from '@/core/index.js';
import { ProductStatus } from '@prisma/client';
import { CreateProductDto } from '../dtos/create-product.dto.js';
import { AdminGetProductsDto } from '../dtos/admin-get-products.dto.js';
import { UpdateProductDto } from '../dtos/update-product.dto.js';
import { AddSkuDto } from '../dtos/add-sku.dto.js';
import { UpdateSkuPriceDto } from '../dtos/update-sku-price.dto.js';
import { UpdateSkuImageDto } from '../dtos/update-sku-image.dto.js';
import { ProductResponseDto } from '../dtos/product-response.dto.js';
import { ProductMapper } from '../mappers/product.mapper.js';
import {
  CreateProductCommand,
  GetProductsQuery,
  GetProductCountsQuery,
  GetProductByIdQuery,
  UpdateProductCommand,
  PublishProductCommand,
  UnpublishProductCommand,
  AddSkuCommand,
  RemoveSkuCommand,
  UpdateSkuPriceCommand,
  UpdateSkuImageCommand,
  UploadProductImageCommand,
  UploadProductImagesCommand,
} from '../../application/index.js';
import { Product, Sku } from '../../domain/index.js';
import type { ProductStatusCounts } from '../../domain/index.js';

export class AdminProductCountsResponseDto {
  @ApiProperty() ALL: number;
  @ApiProperty() [ProductStatus.PUBLISHED]: number;
  @ApiProperty() [ProductStatus.DRAFT]: number;
  @ApiProperty() [ProductStatus.ARCHIVED]: number;
}

interface UploadedFilePayload {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
  size?: number;
}

/**
 * Everything an admin does with products. The guards sit on the class, so no
 * endpoint added here can be reached without an ADMIN token. These are also
 * the only endpoints that may show products that are not PUBLISHED.
 */
@ApiTags('Admin - Catalog')
@ApiBearerAuth()
@Controller('admin/catalog/products')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiExtraModels(
  CursorPageResponseDto,
  ProductResponseDto,
  AdminProductCountsResponseDto,
)
export class AdminProductController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_READ)
  @ApiOperation({
    summary: 'Get list of products in any status (draft included)',
  })
  @ApiResponse({
    status: 200,
    description: 'Products retrieved successfully',
    schema: {
      allOf: [
        { $ref: getSchemaPath(CursorPageResponseDto) },
        {
          properties: {
            data: {
              type: 'array',
              items: { $ref: getSchemaPath(ProductResponseDto) },
            },
          },
        },
      ],
    },
  })
  async getProducts(@Query() queryDto: AdminGetProductsDto) {
    const query = new GetProductsQuery(
      queryDto.limit,
      queryDto.cursor,
      queryDto.categoryId,
      queryDto.search,
      queryDto.status,
      queryDto.minPrice,
      queryDto.maxPrice,
    );

    const result = await this.queryBus.execute<
      GetProductsQuery,
      CursorPage<Product>
    >(query);

    return CursorPageResponseDto.map(result, ProductMapper.toResponse);
  }

  // Declared BEFORE `:id` to prevent route collision
  @Get('counts')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_READ)
  @ApiOperation({ summary: 'Count products by status for tab navigation' })
  @ApiResponse({ status: 200, type: AdminProductCountsResponseDto })
  async counts(): Promise<AdminProductCountsResponseDto> {
    return this.queryBus.execute<GetProductCountsQuery, ProductStatusCounts>(
      new GetProductCountsQuery(),
    );
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_READ)
  @ApiOperation({ summary: 'Get product by ID in any status' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Product retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async getProductById(@Param('id') id: string) {
    const query = new GetProductByIdQuery(id);
    const product = await this.queryBus.execute<GetProductByIdQuery, Product>(
      query,
    );
    return ProductMapper.toResponse(product);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(Permission.PRODUCTS_CREATE)
  @ApiOperation({ summary: 'Create a new product' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Optional client-generated key. Retrying the same key within 24h replays the original response instead of creating a duplicate product.',
  })
  @ApiResponse({ status: 201, description: 'Product created successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request / Validation Error' })
  @ApiResponse({
    status: 409,
    description: 'A request with this Idempotency-Key is already in progress',
  })
  async createProduct(
    @Body() dto: CreateProductDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotencyService.execute(
      idempotencyKey,
      computeIdempotencyFingerprint(dto),
      async () => {
        const command = new CreateProductCommand(
          dto.categoryId,
          dto.name,
          dto.description,
          dto.thumbnail,
          dto.skus,
          undefined,
          dto.images,
        );

        const product = await this.commandBus.execute<
          CreateProductCommand,
          Product
        >(command);
        return ProductMapper.toResponse(product);
      },
    );
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Update product details' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Product updated successfully' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async updateProduct(@Param('id') id: string, @Body() dto: UpdateProductDto) {
    const command = new UpdateProductCommand(
      id,
      dto.name,
      dto.description,
      dto.thumbnail,
      dto.images,
      dto.categoryId,
    );
    const product = await this.commandBus.execute<
      UpdateProductCommand,
      Product
    >(command);
    return ProductMapper.toResponse(product);
  }

  @Patch(':id/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Publish a product' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Product published successfully' })
  @ApiResponse({
    status: 400,
    description: 'Cannot publish product without SKUs or Price',
  })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async publishProduct(@Param('id') id: string) {
    const command = new PublishProductCommand(id);
    const product = await this.commandBus.execute<
      PublishProductCommand,
      Product
    >(command);
    return ProductMapper.toResponse(product);
  }

  @Patch(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Unpublish a product' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Product unpublished successfully' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async unpublishProduct(@Param('id') id: string) {
    const command = new UnpublishProductCommand(id);
    const product = await this.commandBus.execute<
      UnpublishProductCommand,
      Product
    >(command);
    return ProductMapper.toResponse(product);
  }

  // ================= MEDIA UPLOAD (CLOUDINARY) =================

  @Post('upload-image')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({
    summary:
      'Tải 1 file ảnh trực tiếp lên Cloudinary (Thumbnail hoặc SKU Image)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'File JPG/PNG/WebP <= 5MB',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async uploadImage(@UploadedFile() file?: UploadedFilePayload) {
    return this.commandBus.execute(
      new UploadProductImageCommand(file?.buffer, file?.originalname),
    );
  }

  @Post('upload-images')
  @SetTimeout(45_000)
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({
    summary: 'Tải nhiều file ảnh lên Cloudinary (Thư viện Gallery sản phẩm)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description: 'Tối đa 10 ảnh JPG/PNG/WebP <= 5MB',
        },
      },
    },
  })
  @UseInterceptors(
    FilesInterceptor('files', 10, { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async uploadImages(@UploadedFiles() files?: UploadedFilePayload[]) {
    const buffers = (files || []).map((f) => f.buffer);
    return this.commandBus.execute(new UploadProductImagesCommand(buffers));
  }

  // ================= SKUS =================

  @Post(':id/skus')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Add a SKU to a product' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiResponse({ status: 201, description: 'SKU added successfully' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async addSku(@Param('id') id: string, @Body() dto: AddSkuDto) {
    const command = new AddSkuCommand(
      id,
      dto.skuCode,
      dto.price,
      dto.attributes,
      dto.barcode,
      dto.compareAtPrice,
      dto.imageUrl,
    );
    const sku = await this.commandBus.execute<AddSkuCommand, Sku>(command);
    return {
      id: sku.id,
      skuCode: sku.skuCode,
      price: sku.price.amount,
      compareAtPrice: sku.compareAtPrice?.amount ?? null,
      attributes: sku.attributes.toPlainObject(),
      barcode: sku.barcode,
      imageUrl: sku.imageUrl ?? null,
    };
  }

  @Delete(':id/skus/:skuId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(Permission.PRODUCTS_DELETE)
  @ApiOperation({ summary: 'Remove a SKU from a product' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiParam({ name: 'skuId', description: 'SKU ID' })
  @ApiResponse({ status: 204, description: 'SKU removed successfully' })
  @ApiResponse({ status: 404, description: 'Product or SKU not found' })
  async removeSku(@Param('id') id: string, @Param('skuId') skuId: string) {
    const command = new RemoveSkuCommand(id, skuId);
    await this.commandBus.execute(command);
  }

  @Patch(':id/skus/:skuId/price')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Update price of a SKU' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiParam({ name: 'skuId', description: 'SKU ID' })
  @ApiResponse({ status: 200, description: 'SKU price updated successfully' })
  @ApiResponse({ status: 404, description: 'Product or SKU not found' })
  async updateSkuPrice(
    @Param('id') id: string,
    @Param('skuId') skuId: string,
    @Body() dto: UpdateSkuPriceDto,
  ) {
    const command = new UpdateSkuPriceCommand(
      id,
      skuId,
      dto.price,
      dto.compareAtPrice,
    );
    const product = await this.commandBus.execute<
      UpdateSkuPriceCommand,
      Product
    >(command);
    return ProductMapper.toResponse(product);
  }

  @Patch(':id/skus/:skuId/image')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTS_UPDATE)
  @ApiOperation({ summary: 'Update image of a SKU' })
  @ApiParam({ name: 'id', description: 'Product ID' })
  @ApiParam({ name: 'skuId', description: 'SKU ID' })
  @ApiResponse({ status: 200, description: 'SKU image updated successfully' })
  @ApiResponse({ status: 404, description: 'Product or SKU not found' })
  async updateSkuImage(
    @Param('id') id: string,
    @Param('skuId') skuId: string,
    @Body() dto: UpdateSkuImageDto,
  ) {
    const command = new UpdateSkuImageCommand(id, skuId, dto.imageUrl);
    const product = await this.commandBus.execute<
      UpdateSkuImageCommand,
      Product
    >(command);
    return ProductMapper.toResponse(product);
  }
}
