export const shippingDispatchLock = (orderId: string): string =>
  `shipping:dispatch:${orderId}`;
