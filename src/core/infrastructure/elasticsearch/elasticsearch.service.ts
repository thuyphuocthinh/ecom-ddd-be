import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from '@elastic/elasticsearch';

@Injectable()
export class ElasticsearchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ElasticsearchService.name);
  private readonly clientInstance: Client;

  constructor(private readonly configService: ConfigService) {
    const node =
      this.configService.get<string>('ELASTICSEARCH_NODE') ||
      'http://localhost:9200';
    const requestTimeout =
      Number(this.configService.get('ELASTICSEARCH_REQUEST_TIMEOUT_MS')) ||
      3000;

    this.clientInstance = new Client({
      node,
      requestTimeout,
      maxRetries: 2,
      headers: {
        accept: 'application/vnd.elasticsearch+json; compatible-with=8',
        'content-type': 'application/vnd.elasticsearch+json; compatible-with=8',
      },
    });
  }

  async onModuleInit(): Promise<void> {
    const isConnected = await this.ping();
    if (isConnected) {
      this.logger.log('Connected to Elasticsearch cluster successfully');
    } else {
      this.logger.warn(
        'Elasticsearch cluster is unreachable at startup; search operations will fall back to PostgreSQL',
      );
    }
  }

  get client(): Client {
    return this.clientInstance;
  }

  async ping(): Promise<boolean> {
    try {
      const result = await this.clientInstance.ping();
      return Boolean(result);
    } catch (error) {
      this.logger.warn(
        `Elasticsearch ping failed: ${(error as Error).message}`,
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.clientInstance) {
      await this.clientInstance.close();
      this.logger.log('Elasticsearch connection closed');
    }
  }
}
