import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AiApproveRequestDto,
  AiChatRequestDto,
  AiHistoryQueryDto,
  AiStopRequestDto,
  AiStreamReconnectQueryDto,
} from './ai-chat.dto.js';

const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000';

describe('AiChat DTOs', () => {
  describe('AiChatRequestDto', () => {
    it('accepts valid prompt with local MinIO URL (require_tld: false) and UUID sessionId', async () => {
      const dto = plainToInstance(AiChatRequestDto, {
        prompt: 'Tìm giúp mình áo thun đen size M',
        sessionId: VALID_UUID,
        imageUrl: 'http://localhost:9000/ecom/shirt.png',
        images: ['https://minio:9000/bucket/a.jpg'],
        channelType: 'web',
        sessionType: 'direct',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects empty prompt, non-UUID sessionId, unsupported URL protocol, and >5 images', async () => {
      const dto = plainToInstance(AiChatRequestDto, {
        prompt: '',
        sessionId: 'not-a-uuid',
        imageUrl: 'ftp://example.com/file.png',
        images: [
          'https://cdn.example.com/1.png',
          'https://cdn.example.com/2.png',
          'https://cdn.example.com/3.png',
          'https://cdn.example.com/4.png',
          'https://cdn.example.com/5.png',
          'https://cdn.example.com/6.png',
        ],
      });

      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toContain('prompt');
      expect(props).toContain('sessionId');
      expect(props).toContain('imageUrl');
      expect(props).toContain('images');
    });
  });

  describe('AiApproveRequestDto', () => {
    it('accepts approve/reject/clarify actions with optional customAnswer', async () => {
      const approveDto = plainToInstance(AiApproveRequestDto, {
        sessionId: VALID_UUID,
        messageId: 'msg-1',
        action: 'approve',
      });
      expect(await validate(approveDto)).toHaveLength(0);

      const clarifyDto = plainToInstance(AiApproveRequestDto, {
        sessionId: VALID_UUID,
        messageId: 'msg-2',
        action: 'clarify',
        customAnswer: 'Tôi muốn hủy đơn vì đặt nhầm size',
      });
      expect(await validate(clarifyDto)).toHaveLength(0);
    });

    it('rejects invalid action values and empty messageId', async () => {
      const dto = plainToInstance(AiApproveRequestDto, {
        sessionId: VALID_UUID,
        messageId: '',
        action: 'force-skip',
      });
      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toContain('messageId');
      expect(props).toContain('action');
    });
  });

  describe('AiStreamReconnectQueryDto', () => {
    it('validates UUID sessionId and non-empty messageId', async () => {
      const valid = plainToInstance(AiStreamReconnectQueryDto, {
        sessionId: VALID_UUID,
        messageId: 'msg-9',
      });
      expect(await validate(valid)).toHaveLength(0);

      const invalid = plainToInstance(AiStreamReconnectQueryDto, {
        sessionId: 'bad',
        messageId: '',
      });
      expect(await validate(invalid)).toHaveLength(2);
    });
  });

  describe('AiHistoryQueryDto', () => {
    it('transforms string limit to integer within 1..100', async () => {
      const dto = plainToInstance(AiHistoryQueryDto, {
        sessionId: VALID_UUID,
        limit: '25',
      });

      expect(dto.limit).toBe(25);
      expect(await validate(dto)).toHaveLength(0);
    });

    it('rejects out-of-range or non-integer limit', async () => {
      const tooLow = plainToInstance(AiHistoryQueryDto, {
        sessionId: VALID_UUID,
        limit: '0',
      });
      const tooHigh = plainToInstance(AiHistoryQueryDto, {
        sessionId: VALID_UUID,
        limit: '101',
      });
      const floatVal = plainToInstance(AiHistoryQueryDto, {
        sessionId: VALID_UUID,
        limit: '12.5',
      });

      expect(await validate(tooLow)).toHaveLength(1);
      expect(await validate(tooHigh)).toHaveLength(1);
      expect(await validate(floatVal)).toHaveLength(1);
    });
  });

  describe('AiStopRequestDto', () => {
    it('validates UUID sessionId and non-empty messageId', async () => {
      const valid = plainToInstance(AiStopRequestDto, {
        sessionId: VALID_UUID,
        messageId: 'msg-running-1',
      });
      expect(await validate(valid)).toHaveLength(0);

      const invalid = plainToInstance(AiStopRequestDto, {
        sessionId: 'bad-uuid',
        messageId: '',
      });
      expect(await validate(invalid)).toHaveLength(2);
    });
  });
});
