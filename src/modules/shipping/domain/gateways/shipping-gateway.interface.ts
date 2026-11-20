export interface ShippingItemParam {
  skuId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface ShippingFeeEstimateParams {
  toDistrictId: number;
  toWardCode: string;
  weightInGrams: number;
  insuranceValue?: number;
}

export interface CreateShippingOrderParams {
  clientOrderCode?: string;
  toDistrictId: number;
  toWardCode: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmount: number;
  weightInGrams: number;
  length?: number;
  width?: number;
  height?: number;
  note?: string;
  requiredNote?: 'CHOXEMHANGKHONGTHU' | 'CHOTHUBANG' | 'KHONGCHOXEMHANG';
  items: ShippingItemParam[];
}

export interface ShippingOrderResult {
  carrier: string;
  trackingCode: string;
  totalFee: number;
  expectedDeliveryDate?: Date;
}

export const SHIPPING_GATEWAY = Symbol('IShippingGateway');

export interface IShippingGateway {
  readonly carrier: string;
  calculateFee(params: ShippingFeeEstimateParams): Promise<number>;
  createShippingOrder(
    params: CreateShippingOrderParams,
  ): Promise<ShippingOrderResult>;
  getPrintToken(trackingCodes: string[]): Promise<string>;
  verifyWebhook(incomingToken?: string): void;
}
