import { ApiProperty } from '@nestjs/swagger';

export class BackupDownloadUrlResponseDto {
  @ApiProperty({
    description:
      'Đường dẫn tải file sao lưu (Pre-signed URL Cloudflare R2 hoặc URL file nội bộ)',
    example:
      'https://r2.cloudflarestorage.com/backups/backup-ecom_db-20261112.dump?token=...',
  })
  downloadUrl: string;

  @ApiProperty({ description: 'Tên file sao lưu (.dump)' })
  filename: string;

  @ApiProperty({ description: 'Dung lượng file tính bằng bytes' })
  fileSizeBytes: string;

  @ApiProperty({
    description: 'Thời gian hiệu lực của URL tính bằng giây',
    example: 900,
  })
  expiresInSeconds: number;
}
