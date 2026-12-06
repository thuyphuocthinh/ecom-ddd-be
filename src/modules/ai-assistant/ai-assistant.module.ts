import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LocationsModule } from '../locations/locations.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import { SupportModule } from '../support/support.module.js';
import { VouchersModule } from '../vouchers/vouchers.module.js';
import { CustomerMcpToolsRegistrar } from './application/mcp/customer-mcp-tools.registrar.js';
import { GuestMcpToolsRegistrar } from './application/mcp/guest-mcp-tools.registrar.js';
import { McpServerFactoryService } from './application/mcp/mcp-server-factory.service.js';
import { OpsMcpToolsRegistrar } from './application/mcp/ops-mcp-tools.registrar.js';
import { CATALOG_TOOL_PORT } from './application/ports/catalog-tool.port.js';
import { CUSTOMER_COMMERCE_PORT } from './application/ports/customer-commerce.port.js';
import { KNOWLEDGE_TOOL_PORT } from './application/ports/knowledge-tool.port.js';
import { MCP_USER_PERMISSION_PORT } from './application/ports/mcp-user-permission.port.js';
import { OPS_TOOL_PORT } from './application/ports/ops-tool.port.js';
import { AdminKnowledgeService } from './application/services/admin-knowledge.service.js';
import { AgentProxyService } from './application/services/agent-proxy.service.js';
import { AiChatSessionService } from './application/services/ai-chat-session.service.js';
import { AiChatService } from './application/services/ai-chat.service.js';
import { AiImageUploadService } from './application/services/ai-image-upload.service.js';
import { AiSessionOwnershipService } from './application/services/ai-session-ownership.service.js';
import { DelegationTokenService } from './application/services/delegation-token.service.js';
import { KnowledgeFileParserService } from './application/services/knowledge-file-parser.service.js';
import { AI_CHAT_SESSION_REPOSITORY } from './domain/types/ai-chat-session.types.js';
import { CatalogMcpAdapter } from './infrastructure/adapters/catalog-mcp.adapter.js';
import { CustomerCommerceMcpAdapter } from './infrastructure/adapters/customer-commerce-mcp.adapter.js';
import { KnowledgeMcpAdapter } from './infrastructure/adapters/knowledge-mcp.adapter.js';
import { McpUserPermissionAdapter } from './infrastructure/adapters/mcp-user-permission.adapter.js';
import { OpsMcpAdapter } from './infrastructure/adapters/ops-mcp.adapter.js';
import { PrismaAiChatSessionRepository } from './infrastructure/database/prisma-ai-chat-session.repository.js';
import { AdminKnowledgeController } from './presentation/controllers/admin-knowledge.controller.js';
import { AiChatController } from './presentation/controllers/ai-chat.controller.js';
import { InternalMcpController } from './presentation/controllers/internal-mcp.controller.js';
import { InternalMcpGuard } from './presentation/guards/internal-mcp.guard.js';

@Module({
  imports: [
    CqrsModule,
    LocationsModule,
    NotificationsModule,
    ShippingModule,
    OrdersModule,
    InventoryModule,
    DashboardModule,
    SupportModule,
    VouchersModule,
  ],
  controllers: [
    AiChatController,
    InternalMcpController,
    AdminKnowledgeController,
  ],
  providers: [
    DelegationTokenService,
    AgentProxyService,
    AiChatSessionService,
    AiChatService,
    AiImageUploadService,
    AiSessionOwnershipService,
    PrismaAiChatSessionRepository,
    {
      provide: AI_CHAT_SESSION_REPOSITORY,
      useExisting: PrismaAiChatSessionRepository,
    },
    KnowledgeFileParserService,
    AdminKnowledgeService,
    GuestMcpToolsRegistrar,
    CustomerMcpToolsRegistrar,
    OpsMcpToolsRegistrar,
    McpServerFactoryService,
    InternalMcpGuard,
    CatalogMcpAdapter,
    CustomerCommerceMcpAdapter,
    KnowledgeMcpAdapter,
    OpsMcpAdapter,
    McpUserPermissionAdapter,
    { provide: CATALOG_TOOL_PORT, useExisting: CatalogMcpAdapter },
    {
      provide: CUSTOMER_COMMERCE_PORT,
      useExisting: CustomerCommerceMcpAdapter,
    },
    { provide: KNOWLEDGE_TOOL_PORT, useExisting: KnowledgeMcpAdapter },
    { provide: OPS_TOOL_PORT, useExisting: OpsMcpAdapter },
    {
      provide: MCP_USER_PERMISSION_PORT,
      useExisting: McpUserPermissionAdapter,
    },
  ],
})
export class AiAssistantModule {}
