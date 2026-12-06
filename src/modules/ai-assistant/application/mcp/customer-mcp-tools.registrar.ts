import { Inject, Injectable, Optional } from '@nestjs/common';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  SUPPORT_TICKET_PORT,
  type ISupportTicketPort,
} from '../../../support/application/index.js';
import {
  SupportTicketCategory,
  SupportTicketStatus,
} from '../../../support/domain/index.js';
import type { CheckoutDraftView } from '../../domain/types/ai-assistant.types.js';
import {
  CUSTOMER_COMMERCE_PORT,
  type ICustomerCommercePort,
} from '../ports/customer-commerce.port.js';
import { GuestMcpToolsRegistrar } from './guest-mcp-tools.registrar.js';
import {
  formatAttributes,
  MCP_READ_ONLY_ANNOTATIONS,
  runMcpTool,
} from './mcp-tool-helpers.util.js';

const CART_BLOCKING_FLAGS = new Set([
  'unpublished',
  'outOfStock',
  'notEnoughStock',
]);

@Injectable()
export class CustomerMcpToolsRegistrar {
  constructor(
    @Inject(CUSTOMER_COMMERCE_PORT)
    private readonly commercePort: ICustomerCommercePort,
    private readonly guestTools: GuestMcpToolsRegistrar,
    @Optional()
    @Inject(SUPPORT_TICKET_PORT)
    private readonly supportPort?: ISupportTicketPort,
  ) {}

  register(server: McpServer, userId: string): void {
    this.guestTools.register(server);
    this.registerCartTools(server, userId);
    this.registerVoucherAndAddressTools(server, userId);
    this.registerOrderAndCheckoutDraftTools(server, userId);
    this.registerAccountTools(server, userId);
    this.registerSupportTools(server, userId);
  }

  private registerCartTools(server: McpServer, userId: string): void {
    server.registerTool(
      'get_cart',
      {
        description:
          'View the signed-in customer shopping cart with live prices and stock.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.commercePort.getCart(userId)),
    );

    server.registerTool(
      'add_to_cart',
      {
        description: 'Add a SKU quantity to the customer cart.',
        inputSchema: {
          skuId: z.string().trim().min(1),
          quantity: z.number().int().min(1).max(100),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({ skuId, quantity }) =>
        runMcpTool(() => this.commercePort.addToCart(userId, skuId, quantity)),
    );

    server.registerTool(
      'set_cart_item_qty',
      {
        description:
          'Set exact quantity of a SKU already in the customer cart.',
        inputSchema: {
          skuId: z.string().trim().min(1),
          quantity: z.number().int().min(1).max(100),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
        },
      },
      async ({ skuId, quantity }) =>
        runMcpTool(() =>
          this.commercePort.setCartItemQuantity(userId, skuId, quantity),
        ),
    );

    server.registerTool(
      'remove_cart_item',
      {
        description: 'Remove a SKU from the customer cart.',
        inputSchema: {
          skuId: z.string().trim().min(1),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
        },
      },
      async ({ skuId }) =>
        runMcpTool(async () => {
          await this.commercePort.removeCartItem(userId, skuId);
          return { removed: true, skuId };
        }),
    );

    server.registerTool(
      'clear_cart',
      {
        description:
          'Remove all items from the signed-in customer shopping cart. Destructive action requiring explicit user confirmation.',
        inputSchema: {},
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
      },
      async () => runMcpTool(() => this.commercePort.clearCart(userId)),
    );
  }

  private registerVoucherAndAddressTools(
    server: McpServer,
    userId: string,
  ): void {
    server.registerTool(
      'list_my_vouchers',
      {
        description:
          'List active vouchers and whether each is usable on the current cart.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.commercePort.listVouchers(userId)),
    );

    server.registerTool(
      'preview_voucher',
      {
        description:
          'Preview how much a voucher code discounts on the current cart.',
        inputSchema: {
          code: z.string().trim().min(1).max(64),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ code }) =>
        runMcpTool(() => this.commercePort.previewVoucher(userId, code)),
    );

    server.registerTool(
      'find_best_voucher_for_cart',
      {
        description:
          'Automatically evaluate all active vouchers against the current cart and return the one with the largest discount.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () =>
        runMcpTool(() => this.commercePort.findBestVoucherForCart(userId)),
    );

    server.registerTool(
      'list_my_addresses',
      {
        description: 'List the customer saved shipping addresses.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.commercePort.listAddresses(userId)),
    );

    server.registerTool(
      'add_my_address',
      {
        description:
          'Save a new shipping address for the signed-in customer using a valid wardCode (resolve via list_provinces / list_wards first).',
        inputSchema: {
          recipientName: z.string().trim().min(1).max(120),
          phone: z.string().trim().min(8).max(20),
          wardCode: z.string().trim().min(1).max(16),
          street: z.string().trim().min(2).max(255),
          label: z.string().trim().max(40).nullable().optional(),
          isDefault: z.boolean().optional(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async (args) =>
        runMcpTool(() => this.commercePort.addMyAddress(userId, args)),
    );

    server.registerTool(
      'set_default_address',
      {
        description: 'Set an existing saved address as the default address.',
        inputSchema: {
          addressId: z.string().trim().min(1),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
        },
      },
      async ({ addressId }) =>
        runMcpTool(() =>
          this.commercePort.setDefaultAddress(userId, addressId),
        ),
    );

    server.registerTool(
      'estimate_shipping_fee',
      {
        description:
          'Estimate GHN shipping fee using a saved addressId or wardCode.',
        inputSchema: {
          addressId: z.string().trim().optional(),
          wardCode: z.string().trim().optional(),
          weightInGrams: z.number().int().min(100).max(50000).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ addressId, wardCode, weightInGrams }) =>
        runMcpTool(() =>
          this.commercePort.estimateShippingFee({
            userId,
            addressId,
            wardCode,
            weightInGrams,
          }),
        ),
    );
  }

  private registerOrderAndCheckoutDraftTools(
    server: McpServer,
    userId: string,
  ): void {
    server.registerTool(
      'list_my_orders',
      {
        description: 'List recent orders belonging to the signed-in customer.',
        inputSchema: {
          limit: z.number().int().min(1).max(20).optional(),
          cursor: z.string().trim().optional(),
          status: z
            .enum([
              'PENDING',
              'PAYMENT_PROCESSING',
              'CONFIRMED',
              'SHIPPING',
              'DELIVERED',
              'CANCELLED',
              'EXPIRED',
            ])
            .optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ limit, cursor, status }) =>
        runMcpTool(() =>
          this.commercePort.listOrders({
            userId,
            limit: limit ?? 10,
            cursor,
            status,
          }),
        ),
    );

    server.registerTool(
      'get_my_order_counts',
      {
        description:
          'Get counts of the signed-in customer orders grouped by status.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.commercePort.getOrderCounts(userId)),
    );

    server.registerTool(
      'get_order_detail',
      {
        description:
          'Get details of a specific order belonging to the customer.',
        inputSchema: {
          orderId: z.string().trim().min(1),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ orderId }) =>
        runMcpTool(() => this.commercePort.getOrderDetail(userId, orderId)),
    );

    server.registerTool(
      'get_order_payments',
      {
        description:
          'Get payment records and active payUrl status for a specific order belonging to the customer.',
        inputSchema: {
          orderId: z.string().trim().min(1),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ orderId }) =>
        runMcpTool(() => this.commercePort.listOrderPayments(userId, orderId)),
    );

    server.registerTool(
      'get_order_review_status',
      {
        description:
          'Check which items in a customer order have already been reviewed or can still be reviewed.',
        inputSchema: {
          orderId: z.string().trim().min(1),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ orderId }) =>
        runMcpTool(() =>
          this.commercePort.getOrderReviewStatus(userId, orderId),
        ),
    );

    server.registerTool(
      'prepare_checkout_draft',
      {
        description:
          'Prepare a UI Checkout Card from current cart, optional voucherCode and addressId. Never places an order directly.',
        inputSchema: {
          addressId: z.string().trim().optional(),
          voucherCode: z.string().trim().max(64).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ addressId, voucherCode }) =>
        runMcpTool(() =>
          this.buildCheckoutDraft(userId, addressId, voucherCode),
        ),
    );

    server.registerTool(
      'cancel_my_order',
      {
        description:
          'Cancel a PENDING or CONFIRMED order belonging to the signed-in customer. Destructive action requiring explicit user confirmation.',
        inputSchema: {
          orderId: z.string().trim().min(1),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
        },
      },
      async ({ orderId }) =>
        runMcpTool(() => this.commercePort.cancelMyOrder(userId, orderId)),
    );

    server.registerTool(
      'reorder_from_order',
      {
        description:
          'Re-add available items from a previous customer order into the current shopping cart.',
        inputSchema: {
          orderId: z.string().trim().min(1),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({ orderId }) =>
        runMcpTool(() => this.commercePort.reorderFromOrder(userId, orderId)),
    );
  }

  private registerAccountTools(server: McpServer, userId: string): void {
    server.registerTool(
      'get_my_profile',
      {
        description:
          'Get basic account profile details of the signed-in customer.',
        inputSchema: {},
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async () => runMcpTool(() => this.commercePort.getMyProfile(userId)),
    );

    server.registerTool(
      'list_my_notifications',
      {
        description:
          'List customer notifications and unread count (order, support, voucher updates).',
        inputSchema: {
          unreadOnly: z.boolean().optional(),
          limit: z.number().int().min(1).max(20).optional(),
          cursor: z.string().trim().optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ unreadOnly, limit, cursor }) =>
        runMcpTool(() =>
          this.commercePort.listMyNotifications({
            userId,
            unreadOnly,
            limit: limit ?? 10,
            cursor,
          }),
        ),
    );
  }

  private async buildCheckoutDraft(
    userId: string,
    addressId?: string,
    voucherCode?: string,
  ): Promise<CheckoutDraftView> {
    const cart = await this.commercePort.getCart(userId);
    const warnings: string[] = [];

    const orderableItems = cart.items.filter((item) => {
      const blocked = item.flags.some((flag) => CART_BLOCKING_FLAGS.has(flag));
      if (blocked) {
        warnings.push(
          `SKU ${item.skuId} (${item.productName ?? 'Unknown'}) cannot be ordered: ${item.flags.join(', ')}`,
        );
      } else if (item.flags.includes('priceChanged')) {
        warnings.push(
          `Price of ${item.productName ?? item.skuId} updated to ${item.price}`,
        );
      }
      return !blocked && item.price !== null && item.productId !== null;
    });

    let discountAmount = 0;
    let appliedVoucher: string | undefined;
    if (voucherCode && orderableItems.length > 0) {
      try {
        const preview = await this.commercePort.previewVoucher(
          userId,
          voucherCode,
        );
        discountAmount = preview.discountAmount;
        appliedVoucher = preview.code;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Voucher cannot be applied';
        warnings.push(`Voucher ${voucherCode}: ${message}`);
      }
    }

    let estimatedShippingFee = 0;
    if (addressId && orderableItems.length > 0) {
      try {
        const feeResult = await this.commercePort.estimateShippingFee({
          userId,
          addressId,
        });
        estimatedShippingFee = feeResult.shippingFee;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to estimate shipping';
        warnings.push(`Shipping estimate unavailable: ${message}`);
      }
    }

    const subtotal = orderableItems.reduce(
      (sum, item) => sum + item.price! * item.quantity,
      0,
    );
    const estimatedTotal = Math.max(
      0,
      subtotal - discountAmount + estimatedShippingFee,
    );

    return {
      type: 'checkout_draft',
      items: orderableItems.map((item) => ({
        skuId: item.skuId,
        productId: item.productId!,
        productName: item.productName!,
        skuAttributes: formatAttributes(item.attributes),
        quantity: item.quantity,
        unitPrice: item.price!,
        lineTotal: item.price! * item.quantity,
      })),
      subtotal,
      voucherCode: appliedVoucher,
      discountAmount,
      estimatedShippingFee,
      estimatedTotal,
      addressId,
      warnings,
      checkoutAction: {
        method: 'POST',
        endpoint: '/api/v1/orders',
        requiresIdempotencyKey: true,
      },
    };
  }

  private registerSupportTools(server: McpServer, userId: string): void {
    if (!this.supportPort) return;
    const supportPort = this.supportPort;

    server.registerTool(
      'create_support_ticket',
      {
        description:
          'Create a human customer-support escalation ticket when the customer asks to talk to a human agent, reports an order/refund/payment issue, or needs help outside automated AI capabilities.',
        inputSchema: {
          subject: z.string().trim().min(4).max(200),
          description: z.string().trim().min(8).max(4000),
          category: z.nativeEnum(SupportTicketCategory).optional(),
          orderId: z.string().trim().max(64).optional(),
          aiSessionId: z.string().uuid().optional(),
          handoverSummary: z.string().trim().max(2500).optional(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({
        subject,
        description,
        category,
        orderId,
        aiSessionId,
        handoverSummary,
      }) =>
        runMcpTool(() =>
          supportPort.createFromAi(userId, {
            subject,
            description,
            category,
            orderId,
            aiSessionId,
            handoverSummary,
          }),
        ),
    );

    server.registerTool(
      'list_my_support_tickets',
      {
        description:
          'List customer-support tickets created by the signed-in customer.',
        inputSchema: {
          status: z.nativeEnum(SupportTicketStatus).optional(),
          page: z.number().int().min(1).max(50).optional(),
          limit: z.number().int().min(1).max(20).optional(),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ status, page, limit }) =>
        runMcpTool(async () => {
          const result = await supportPort.listCustomerTickets({
            userId,
            status,
            page: page ?? 1,
            limit: limit ?? 10,
          });
          return {
            items: result.data.map((t) => ({
              ticketId: t.id,
              ticketCode: t.ticketCode,
              subject: t.subject,
              category: t.category,
              priority: t.priority,
              status: t.status,
              orderId: t.orderId,
              messageCount: t.messageCount,
              updatedAt: t.updatedAt.toISOString(),
            })),
            meta: result.meta,
          };
        }),
    );

    server.registerTool(
      'get_my_support_ticket',
      {
        description:
          'Get details and public conversation history of a specific support ticket belonging to the signed-in customer.',
        inputSchema: {
          ticketId: z.string().trim().min(1),
        },
        annotations: MCP_READ_ONLY_ANNOTATIONS,
      },
      async ({ ticketId }) =>
        runMcpTool(async () => {
          const ticket = await supportPort.getCustomerTicketDetail(
            userId,
            ticketId,
          );
          return {
            ticketId: ticket.id,
            ticketCode: ticket.ticketCode,
            subject: ticket.subject,
            category: ticket.category,
            priority: ticket.priority,
            status: ticket.status,
            orderId: ticket.orderId,
            updatedAt: ticket.updatedAt.toISOString(),
            messages: ticket.messages.map((m) => ({
              id: m.id,
              senderType: m.senderType,
              senderName: m.senderName,
              body: m.body,
              attachments: [...m.attachments],
              createdAt: m.createdAt.toISOString(),
            })),
          };
        }),
    );

    server.registerTool(
      'reply_support_ticket',
      {
        description:
          'Send a follow-up message from the signed-in customer on an existing non-closed support ticket.',
        inputSchema: {
          ticketId: z.string().trim().min(1),
          body: z.string().trim().min(1).max(4000),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({ ticketId, body }) =>
        runMcpTool(async () => {
          const ticket = await supportPort.replyAsCustomer(
            userId,
            ticketId,
            body,
          );
          return {
            ticketId: ticket.id,
            ticketCode: ticket.ticketCode,
            status: ticket.status,
            messageCount: ticket.messageCount,
            updatedAt: ticket.updatedAt.toISOString(),
          };
        }),
    );
  }
}
