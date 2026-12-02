export const SUPPORT_USER_CONTACT_PORT = Symbol('SUPPORT_USER_CONTACT_PORT');

export interface SupportUserContact {
  id: string;
  displayName: string;
  email: string | null;
}

export interface ISupportUserContactPort {
  getContact(userId: string): Promise<SupportUserContact | null>;
}
