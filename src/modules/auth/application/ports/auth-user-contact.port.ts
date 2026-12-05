export const AUTH_USER_CONTACT_PORT = Symbol('AUTH_USER_CONTACT_PORT');

export interface AuthUserContact {
  id: string;
  email: string | null;
}

/**
 * Internal Auth port for looking up customer contact details when delivering security alerts
 * without importing User domain types across module boundaries.
 */
export interface IAuthUserContactPort {
  getContact(userId: string): Promise<AuthUserContact | null>;
}
