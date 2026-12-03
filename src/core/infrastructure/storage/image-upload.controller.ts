import {
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import {
  CurrentUser,
  type ICurrentUser,
} from '../../http/decorators/current-user.decorator.js';
import { RateLimit } from '../../http/decorators/rate-limit.decorator.js';
import { JwtAuthGuard } from '../../http/guards/jwt-auth.guard.js';
import { MaxBodySizeGuard } from '../../http/guards/max-body-size.guard.js';
import {
  ValidateImagePipe,
  type ValidatedImageFile,
} from '../../http/pipes/validate-image.pipe.js';
import { snowflake } from '../../utils/snowflake.util.js';
import { buildTTL } from '../../utils/ttl.util.js';
import { IMAGE_STORAGE, type IImageStorage } from './image-storage.port.js';

export const SHARED_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const SHARED_IMAGE_REQUEST_MAX_BYTES =
  SHARED_IMAGE_MAX_BYTES + 64 * 1024;

export const ALLOWED_IMAGE_UPLOAD_FOLDERS = [
  'ai-chat',
  'support-tickets',
] as const;

export type ImageUploadFolder = (typeof ALLOWED_IMAGE_UPLOAD_FOLDERS)[number];

export const SHARED_IMAGE_FIT = {
  width: 1280,
  height: 1280,
  crop: 'limit' as const,
};

export interface UploadedImageResponse {
  url: string;
  mimeType: ValidatedImageFile['mime'];
  sizeBytes: number;
}

const IMAGE_UPLOAD_LIMIT = {
  limit: 10,
  window: buildTTL('MINUTE', 1),
  key: 'user',
} as const;

const SHARED_IMAGE_INTERCEPTOR = FileInterceptor('file', {
  limits: {
    fileSize: SHARED_IMAGE_MAX_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
    headerPairs: 20,
  },
});

const SHARED_IMAGE_PIPE = new ValidateImagePipe({
  maxBytes: SHARED_IMAGE_MAX_BYTES,
});

export class UploadImageQueryDto {
  @IsOptional()
  @IsIn(ALLOWED_IMAGE_UPLOAD_FOLDERS)
  folder?: ImageUploadFolder;
}

@ApiTags('Uploads')
@Controller('uploads')
export class ImageUploadController {
  constructor(
    @Inject(IMAGE_STORAGE)
    private readonly imageStorage: IImageStorage,
  ) {}

  @Post('images')
  @UseGuards(JwtAuthGuard, MaxBodySizeGuard(SHARED_IMAGE_REQUEST_MAX_BYTES))
  @ApiBearerAuth()
  @RateLimit(IMAGE_UPLOAD_LIMIT)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(SHARED_IMAGE_INTERCEPTOR)
  @ApiConsumes('multipart/form-data')
  @ApiQuery({
    name: 'folder',
    required: false,
    enum: ALLOWED_IMAGE_UPLOAD_FOLDERS,
    description: 'Target Cloudinary folder (default: ai-chat)',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Upload an image attachment to cloud storage (shared API)',
  })
  async uploadImage(
    @CurrentUser() user: ICurrentUser,
    @Query() query: UploadImageQueryDto,
    @UploadedFile(SHARED_IMAGE_PIPE) image: ValidatedImageFile,
  ): Promise<UploadedImageResponse> {
    const folder: ImageUploadFolder = query.folder ?? 'ai-chat';
    const url = await this.imageStorage.upload({
      path: `${folder}/${user.id}/${snowflake.nextId()}`,
      image: image.buffer,
      type: image.type,
      fit: SHARED_IMAGE_FIT,
    });

    return {
      url,
      mimeType: image.mime,
      sizeBytes: image.sizeBytes,
    };
  }
}
