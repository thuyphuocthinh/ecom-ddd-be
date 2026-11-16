export interface CustomerContactDto {
  userId: string;
  email: string | null;
  displayName: string;
}

/**
 * Port trừu tượng (Anti-Corruption Layer) giúp Bounded Context Orders
 * lấy thông tin liên lạc của khách mà không phụ thuộc trực tiếp vào User Aggregate của Users Context.
 */
export interface ICustomerContactPort {
  getContact(userId: string): Promise<CustomerContactDto | null>;
}

export const CUSTOMER_CONTACT_PORT = 'ICustomerContactPort';
