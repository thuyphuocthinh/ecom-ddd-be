import type { ShippingCarrier } from '../../domain/enums/shipping-carrier.enum.js';

export interface ShipmentItemInput {
  skuId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface ShipmentAddressInput {
  recipientName: string;
  phone: string;
  street: string;
  wardName: string;
  provinceName: string;
  wardCode: string;
}

export interface CreateShipmentInput {
  orderId: string;
  orderNumber?: string;
  carrier?: ShippingCarrier;
  codAmount: number;
  address: ShipmentAddressInput;
  items: ShipmentItemInput[];
  parcel: {
    weightInGrams: number;
    length?: number;
    width?: number;
    height?: number;
    note?: string;
    requiredNote: 'CHOXEMHANGKHONGTHU' | 'CHOTHUBANG' | 'KHONGCHOXEMHANG';
  };
}
