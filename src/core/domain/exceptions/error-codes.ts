import { HttpStatus } from '@nestjs/common';

export interface ErrorCode {
  code: string;
  message: string;
  status: HttpStatus;
}

export const CoreErrorCodes = {
  SYSTEM_ERROR: {
    code: 'SYS-001',
    message: 'Internal server error',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  },
  VALIDATION_ERROR: {
    code: 'VAL-001',
    message: 'Validation failed',
    status: HttpStatus.BAD_REQUEST,
  },
  RESOURCE_BUSY: {
    code: 'SYS-002',
    message: 'Another request is changing this right now, please try again',
    status: HttpStatus.CONFLICT,
  },
};

export const StorageErrorCodes = {
  NOT_CONFIGURED: {
    code: 'STO-001',
    message: 'Image upload is not available right now',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  UNAVAILABLE: {
    code: 'STO-002',
    message: 'The image could not be saved, please try again later',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  UNREADABLE_IMAGE: {
    code: 'STO-003',
    message: 'The file could not be read as an image',
    status: HttpStatus.BAD_REQUEST,
  },
};

export const OrderErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'ORD-000',
    message: 'Order domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  OUT_OF_STOCK: {
    code: 'ORD-001',
    message: 'Not enough stock available',
    status: HttpStatus.CONFLICT,
  },
  NOT_FOUND: {
    code: 'ORD-002',
    message: 'Order not found',
    status: HttpStatus.NOT_FOUND,
  },
  EMPTY_CART: {
    code: 'ORD-003',
    message: 'Your cart is empty',
    status: HttpStatus.CONFLICT,
  },
  ITEM_UNAVAILABLE: {
    code: 'ORD-004',
    message: 'Some items in your cart are no longer on sale',
    status: HttpStatus.CONFLICT,
  },
  INVALID_IDEMPOTENCY_KEY: {
    code: 'ORD-005',
    message:
      'The Idempotency-Key header is required: 8 to 100 characters from A-Z a-z 0-9 _ -',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_STATE_TRANSITION: {
    code: 'ORD-006',
    message: 'The order cannot move to that status from where it is now',
    status: HttpStatus.CONFLICT,
  },
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PARAMS: {
    code: 'ORD-007',
    message:
      'The Idempotency-Key has already been used with different request parameters',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
};

export const PaymentErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'PAY-000',
    message: 'Payment domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_IDEMPOTENCY_KEY: {
    code: 'PAY-001',
    message:
      'The Idempotency-Key header is required: 8 to 100 characters from A-Z a-z 0-9 _ -',
    status: HttpStatus.BAD_REQUEST,
  },
  NOT_ONLINE: {
    code: 'PAY-002',
    message: 'Only an order paid online can be paid here',
    status: HttpStatus.CONFLICT,
  },
  NOT_PAYABLE: {
    code: 'PAY-003',
    message:
      'The order cannot be paid right now: it is not waiting for payment, or a payment is already in progress',
    status: HttpStatus.CONFLICT,
  },
  TOO_MANY_ATTEMPTS: {
    code: 'PAY-004',
    message: 'This order has used up its payment attempts',
    status: HttpStatus.CONFLICT,
  },
  TIME_RAN_OUT: {
    code: 'PAY-005',
    message:
      'The time to pay this order has run out, or its stock is no longer held; place a new order',
    status: HttpStatus.CONFLICT,
  },
  GATEWAY_UNAVAILABLE: {
    code: 'PAY-006',
    message:
      'The payment service is temporarily unavailable, please try again later',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
};

export const CatalogErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'CAT-000',
    message: 'Catalog domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  MAX_DEPTH_EXCEEDED: {
    code: 'CAT-001',
    message: 'Max category depth exceeded',
    status: HttpStatus.BAD_REQUEST,
  },
  SKU_DUPLICATED: {
    code: 'CAT-002',
    message: 'SKU attributes already exist in this product',
    status: HttpStatus.CONFLICT,
  },
  INVALID_PUBLISH: {
    code: 'CAT-003',
    message: 'Cannot publish product without SKUs',
    status: HttpStatus.BAD_REQUEST,
  },
  CATEGORY_HAS_CHILDREN: {
    code: 'CAT-004',
    message: 'Cannot add product to a category that has children',
    status: HttpStatus.CONFLICT,
  },
  CATEGORY_NOT_FOUND: {
    code: 'CAT-005',
    message: 'Category not found',
    status: HttpStatus.NOT_FOUND,
  },
  NEGATIVE_PRICE: {
    code: 'CAT-006',
    message: 'Price cannot be negative',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_SKU_PRICE: {
    code: 'CAT-007',
    message: 'Cannot publish product with 0 or negative price SKU',
    status: HttpStatus.BAD_REQUEST,
  },
  CATEGORY_MOVE_TO_ITSELF: {
    code: 'CAT-008',
    message: 'Cannot move category to itself',
    status: HttpStatus.CONFLICT,
  },
  CATEGORY_MOVE_TO_DESCENDANT: {
    code: 'CAT-009',
    message: 'Cannot move category into its own descendant',
    status: HttpStatus.CONFLICT,
  },
  PRODUCT_NOT_FOUND: {
    code: 'CAT-010',
    message: 'Product not found',
    status: HttpStatus.NOT_FOUND,
  },
  CATEGORY_HAS_PRODUCTS: {
    code: 'CAT-011',
    message: 'Cannot delete category containing products',
    status: HttpStatus.CONFLICT,
  },
  SKU_NOT_FOUND: {
    code: 'CAT-012',
    message: 'SKU not found',
    status: HttpStatus.NOT_FOUND,
  },
  CATEGORY_HAS_CHILD_CATEGORIES: {
    code: 'CAT-013',
    message: 'Cannot delete category containing child categories',
    status: HttpStatus.CONFLICT,
  },
  CONCURRENCY_CONFLICT: {
    code: 'CAT-014',
    message: 'Product was modified by another request, please retry',
    status: HttpStatus.CONFLICT,
  },
  INVALID_SKU_ATTRIBUTES: {
    code: 'CAT-015',
    message: 'SKU attributes must be non-empty string key/value pairs',
    status: HttpStatus.BAD_REQUEST,
  },
  SKU_HAS_RESERVATIONS: {
    code: 'CAT-016',
    message:
      'SKU has stock reservations and cannot be removed; unpublish the product instead',
    status: HttpStatus.CONFLICT,
  },
  INVALID_SEARCH_REQUEST: {
    code: 'CAT-017',
    message: 'This combination of search options cannot be answered',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_COMPARE_AT_PRICE: {
    code: 'CAT-018',
    message: 'The original price must be greater than the selling price',
    status: HttpStatus.BAD_REQUEST,
  },
};

export const InventoryErrorCodes = {
  OUT_OF_STOCK: {
    code: 'INV-001',
    message: 'Not enough stock available',
    status: HttpStatus.CONFLICT,
  },
  INVALID_RESERVATION_REQUEST: {
    code: 'INV-002',
    message: 'Invalid reservation request',
    status: HttpStatus.BAD_REQUEST,
  },
  RESERVATION_NOT_FOUND: {
    code: 'INV-003',
    message: 'No stock is held for this order',
    status: HttpStatus.NOT_FOUND,
  },
  RESERVATION_IN_PROGRESS: {
    code: 'INV-004',
    message: 'This order is being processed right now, please try again',
    status: HttpStatus.CONFLICT,
  },
  RESERVATION_CONFLICT: {
    code: 'INV-005',
    message: 'This order already holds stock with different content',
    status: HttpStatus.CONFLICT,
  },
  RESERVATION_RELEASED: {
    code: 'INV-006',
    message:
      'The stock held for this order was already returned; create a new order',
    status: HttpStatus.CONFLICT,
  },
  RESERVATION_NOT_CONFIRMED: {
    code: 'INV-008',
    message:
      'The stock of this order was not taken out of the warehouse, so there is nothing to put back',
    status: HttpStatus.CONFLICT,
  },
  EXTEND_NOT_ALLOWED: {
    code: 'INV-009',
    message:
      'The stock held for this order cannot be held for longer: it was returned, paid, or has already expired',
    status: HttpStatus.CONFLICT,
  },
  STOCK_UNAVAILABLE: {
    code: 'INV-007',
    message: 'Stock service is temporarily unavailable, please try again later',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  SKU_NOT_FOUND: {
    code: 'INV-010',
    message: 'SKU not found',
    status: HttpStatus.NOT_FOUND,
  },
  INVALID_STOCK_ADJUSTMENT: {
    code: 'INV-011',
    message: 'Total stock cannot be less than currently reserved quantity',
    status: HttpStatus.BAD_REQUEST,
  },
};

export const LocationErrorCodes = {
  PROVINCE_NOT_FOUND: {
    code: 'LOC-001',
    message: 'Province not found',
    status: HttpStatus.NOT_FOUND,
  },
  WARD_NOT_FOUND: {
    code: 'LOC-002',
    message: 'Ward not found',
    status: HttpStatus.NOT_FOUND,
  },
};

export const CartErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'CART-000',
    message: 'Cart domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  CART_FULL: {
    code: 'CART-001',
    message: 'The cart can hold at most 50 different items',
    status: HttpStatus.CONFLICT,
  },
  QUANTITY_LIMIT: {
    code: 'CART-002',
    message: 'You can have at most 99 of one item in the cart',
    status: HttpStatus.CONFLICT,
  },
  ITEM_NOT_AVAILABLE: {
    code: 'CART-003',
    message: 'This item is not available',
    status: HttpStatus.NOT_FOUND,
  },
  ITEM_NOT_IN_CART: {
    code: 'CART-004',
    message: 'This item is not in the cart',
    status: HttpStatus.NOT_FOUND,
  },
  CART_UNAVAILABLE: {
    code: 'CART-005',
    message: 'The cart is temporarily unavailable, please try again later',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
};

export const VoucherErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'VOU-000',
    message: 'Voucher domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  NOT_FOUND: {
    code: 'VOU-001',
    message: 'This voucher code does not exist',
    status: HttpStatus.NOT_FOUND,
  },
  NOT_ACTIVE: {
    code: 'VOU-002',
    message: 'This voucher cannot be used right now',
    status: HttpStatus.CONFLICT,
  },
  NOT_APPLICABLE: {
    code: 'VOU-003',
    message: 'This voucher cannot be applied to this cart',
    status: HttpStatus.CONFLICT,
  },
  USED_UP: {
    code: 'VOU-004',
    message: 'This voucher has been used up',
    status: HttpStatus.CONFLICT,
  },
  USER_LIMIT_REACHED: {
    code: 'VOU-005',
    message: 'You have already used this voucher as many times as allowed',
    status: HttpStatus.CONFLICT,
  },
  ORDER_HOLDS_ANOTHER_VOUCHER: {
    code: 'VOU-006',
    message: 'This order request already used a different voucher',
    status: HttpStatus.CONFLICT,
  },
  UNAVAILABLE: {
    code: 'VOU-007',
    message: 'Vouchers are temporarily unavailable, please try again later',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  CODE_ALREADY_EXISTS: {
    code: 'VOU-008',
    message: 'Voucher with this code already exists',
    status: HttpStatus.CONFLICT,
  },
  HAS_ORDERS: {
    code: 'VOU-009',
    message: 'Cannot delete voucher that has already been used in orders',
    status: HttpStatus.CONFLICT,
  },
  INVALID_RULES: {
    code: 'VOU-010',
    message: 'The voucher settings are not valid',
    status: HttpStatus.BAD_REQUEST,
  },
};

export const AddressErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'ADDR-000',
    message: 'Address domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  ADDRESS_NOT_FOUND: {
    code: 'ADDR-001',
    message: 'Address not found',
    status: HttpStatus.NOT_FOUND,
  },
  ADDRESS_LIMIT_REACHED: {
    code: 'ADDR-002',
    message: 'You can keep at most 10 addresses',
    status: HttpStatus.CONFLICT,
  },
  INVALID_ADDRESS: {
    code: 'ADDR-003',
    message: 'The address is not valid',
    status: HttpStatus.BAD_REQUEST,
  },
};

export const UserErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'USR-000',
    message: 'User domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  USER_NOT_FOUND: {
    code: 'USR-001',
    message: 'User not found',
    status: HttpStatus.NOT_FOUND,
  },
  EMAIL_ALREADY_EXISTS: {
    code: 'USR-002',
    message: 'Email already exists',
    status: HttpStatus.CONFLICT,
  },
  INVALID_AVATAR: {
    code: 'USR-003',
    message: 'The avatar must be a JPEG, PNG or WebP image of at most 2 MB',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_DISPLAY_NAME: {
    code: 'USR-006',
    message: 'The display name must contain 1 to 100 visible characters',
    status: HttpStatus.BAD_REQUEST,
  },
};

export const AuthErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'AUTH-000',
    message: 'Auth domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_CREDENTIALS: {
    code: 'AUTH-001',
    message: 'Invalid email or password',
    status: HttpStatus.UNAUTHORIZED,
  },
  TOKEN_EXPIRED: {
    code: 'AUTH-002',
    message: 'Token has expired',
    status: HttpStatus.UNAUTHORIZED,
  },
  TOKEN_REVOKED: {
    code: 'AUTH-003',
    message: 'Token has been revoked',
    status: HttpStatus.UNAUTHORIZED,
  },
  UNAUTHORIZED_ACCESS: {
    code: 'AUTH-004',
    message: 'Unauthorized access',
    status: HttpStatus.UNAUTHORIZED,
  },
  FORBIDDEN_RESOURCE: {
    code: 'AUTH-005',
    message: 'Forbidden resource',
    status: HttpStatus.FORBIDDEN,
  },
  RATE_LIMIT_EXCEEDED: {
    code: 'AUTH-006',
    message: 'Too many requests',
    status: HttpStatus.TOO_MANY_REQUESTS,
  },
  SESSION_NOT_FOUND: {
    code: 'AUTH-007',
    message: 'Session not found',
    status: HttpStatus.NOT_FOUND,
  },
  // One answer for a wrong, expired, used-up or never-issued code, so the reply says nothing about which
  INVALID_VERIFICATION_CODE: {
    code: 'AUTH-008',
    message: 'Invalid or expired verification code',
    status: HttpStatus.BAD_REQUEST,
  },
  // Asking for a new code when nothing is waiting (never registered, already has an account, or it timed out)
  NO_PENDING_REGISTRATION: {
    code: 'AUTH-009',
    message: 'No registration is waiting for this email; register again',
    status: HttpStatus.NOT_FOUND,
  },
  // Only when choosing a password (register); login never applies it. `errors.reason` says which rule
  WEAK_PASSWORD: {
    code: 'AUTH-010',
    message: 'Password is too easy to guess',
    status: HttpStatus.BAD_REQUEST,
  },
  // Sign in with Google: the ID token is not acceptable (bad signature, wrong issuer or audience,
  // expired, too old, already used, wrong nonce). One answer for all of them.
  INVALID_GOOGLE_TOKEN: {
    code: 'AUTH-014',
    message: 'Invalid Google sign-in token',
    status: HttpStatus.UNAUTHORIZED,
  },
  GOOGLE_EMAIL_NOT_VERIFIED: {
    code: 'AUTH-015',
    message: 'The email of this Google account is not verified',
    status: HttpStatus.FORBIDDEN,
  },
  // The account already has a different Google account linked, or this Google account belongs to
  // someone else
  GOOGLE_ACCOUNT_CONFLICT: {
    code: 'AUTH-016',
    message: 'This account is linked to a different Google account',
    status: HttpStatus.CONFLICT,
  },
  LAST_LOGIN_METHOD: {
    code: 'AUTH-017',
    message:
      'Google is the only way to log in to this account; it cannot be removed',
    status: HttpStatus.BAD_REQUEST,
  },
  GOOGLE_NOT_CONFIGURED: {
    code: 'AUTH-018',
    message: 'Sign in with Google is not enabled',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  GOOGLE_NOT_LINKED: {
    code: 'AUTH-019',
    message: 'No Google account is linked to this account',
    status: HttpStatus.NOT_FOUND,
  },
  // Sign in with Facebook:
  INVALID_FACEBOOK_TOKEN: {
    code: 'AUTH-014',
    message: 'Invalid Facebook sign-in token',
    status: HttpStatus.UNAUTHORIZED,
  },
  FACEBOOK_ACCOUNT_CONFLICT: {
    code: 'AUTH-016',
    message: 'This account is linked to a different Facebook account',
    status: HttpStatus.CONFLICT,
  },
  FACEBOOK_NOT_CONFIGURED: {
    code: 'AUTH-018',
    message: 'Sign in with Facebook is not enabled',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  FACEBOOK_NOT_LINKED: {
    code: 'AUTH-019',
    message: 'No Facebook account is linked to this account',
    status: HttpStatus.NOT_FOUND,
  },
  // The person proved who they are, but the account is suspended
  ACCOUNT_SUSPENDED: {
    code: 'AUTH-020',
    message: 'This account has been suspended. Please contact support.',
    status: HttpStatus.FORBIDDEN,
  },
  // Administrators cannot be suspended (change the role in the database first)
  ADMIN_CANNOT_BE_SUSPENDED: {
    code: 'AUTH-021',
    message: 'An administrator cannot be suspended',
    status: HttpStatus.FORBIDDEN,
  },
  // Administrators cannot demote themselves
  CANNOT_DEMOTE_SELF: {
    code: 'AUTH-022',
    message: 'Cannot demote yourself from ADMIN',
    status: HttpStatus.FORBIDDEN,
  },
  // The API only promotes; an administrator's role is lowered in the database
  ADMIN_CANNOT_BE_DEMOTED: {
    code: 'AUTH-023',
    message: "An administrator's role cannot be lowered through the API",
    status: HttpStatus.FORBIDDEN,
  },
  // change-password: the current password the user typed is wrong
  INCORRECT_CURRENT_PASSWORD: {
    code: 'AUTH-012',
    message: 'The current password is incorrect',
    status: HttpStatus.BAD_REQUEST,
  },
  // change-password: someone else changed the password between the check and the write
  PASSWORD_CHANGED_CONCURRENTLY: {
    code: 'AUTH-013',
    message: 'The password was changed by another request; try again',
    status: HttpStatus.CONFLICT,
  },
  // verify-email: the code is right but the password differs from the one the waiting registration was
  // made with, e.g. someone else registered this address meanwhile. Only the mailbox owner gets this far.
  REGISTRATION_PASSWORD_MISMATCH: {
    code: 'AUTH-011',
    message:
      'Password does not match the registration this code belongs to; register again',
    status: HttpStatus.BAD_REQUEST,
  },
  ROLE_NOT_FOUND: {
    code: 'AUTH-025',
    message: 'The requested role was not found',
    status: HttpStatus.NOT_FOUND,
  },
  ROLE_ALREADY_EXISTS: {
    code: 'AUTH-026',
    message: 'A role with this code already exists',
    status: HttpStatus.CONFLICT,
  },
  SYSTEM_ROLE_CANNOT_BE_MODIFIED: {
    code: 'AUTH-027',
    message: 'System roles cannot be renamed or deleted',
    status: HttpStatus.FORBIDDEN,
  },
  ROLE_HAS_ASSIGNED_USERS: {
    code: 'AUTH-028',
    message:
      'Cannot delete role because it is currently assigned to one or more users',
    status: HttpStatus.BAD_REQUEST,
  },
  CAPTCHA_REQUIRED: {
    code: 'AUTH-029',
    message: 'Verification challenge token is required',
    status: HttpStatus.BAD_REQUEST,
  },
  CAPTCHA_FAILED: {
    code: 'AUTH-030',
    message: 'Human verification failed, please try again',
    status: HttpStatus.FORBIDDEN,
  },
  CAPTCHA_UNAVAILABLE: {
    code: 'AUTH-031',
    message: 'Verification service is temporarily unavailable',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
};

export const CsvImportErrorCodes = {
  MISSING_REQUIRED_HEADERS: {
    code: 'CSV-001',
    message: 'The CSV file is missing required headers',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
  IMPORT_NOT_FOUND: {
    code: 'CSV-002',
    message: 'The requested CSV import was not found',
    status: HttpStatus.NOT_FOUND,
  },
  INVALID_RESOURCE_TYPE: {
    code: 'CSV-003',
    message: 'Invalid import resource type. Must be SPU, SKU, or VOUCHER',
    status: HttpStatus.BAD_REQUEST,
  },
  EMPTY_FILE: {
    code: 'CSV-004',
    message: 'The uploaded CSV file is empty',
    status: HttpStatus.BAD_REQUEST,
  },
  CONCURRENCY_CONFLICT: {
    code: 'CSV-005',
    message: 'A newer worker or status update has already modified this import',
    status: HttpStatus.CONFLICT,
  },
};

export const BackupErrorCodes = {
  NOT_FOUND: {
    code: 'BCK-001',
    message: 'Không tìm thấy bản ghi sao lưu',
    status: HttpStatus.NOT_FOUND,
  },
  ALREADY_RUNNING: {
    code: 'BCK-002',
    message: 'Một tiến trình sao lưu khác đang được thực thi',
    status: HttpStatus.CONFLICT,
  },
  NOT_COMPLETED: {
    code: 'BCK-003',
    message: 'Bản sao lưu chưa hoàn tất hoặc đã bị lỗi, không thể tải xuống',
    status: HttpStatus.BAD_REQUEST,
  },
  DUMP_FAILED: {
    code: 'BCK-004',
    message: 'Trích xuất cơ sở dữ liệu qua Docker thất bại',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  },
  STORAGE_FAILED: {
    code: 'BCK-005',
    message: 'Thao tác với kho lưu trữ sao lưu thất bại',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  },
  INVALID_STATE: {
    code: 'BCK-006',
    message: 'Chuyển đổi trạng thái sao lưu không hợp lệ',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
};

export const ShippingErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'SHP-000',
    message: 'Shipping domain exception',
    status: HttpStatus.BAD_REQUEST,
  },
  INVALID_RECIPIENT_ADDRESS: {
    code: 'SHP-001',
    message: 'Địa chỉ người nhận không hợp lệ hoặc thiếu thông tin phường/xã',
    status: HttpStatus.BAD_REQUEST,
  },
  CARRIER_REJECTED: {
    code: 'SHP-002',
    message: 'Hãng vận chuyển từ chối yêu cầu tạo vận đơn',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
  GATEWAY_UNAVAILABLE: {
    code: 'SHP-003',
    message:
      'Cổng dịch vụ giao vận tạm thời không phản hồi, vui lòng thử lại sau',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  RATE_LIMITED: {
    code: 'SHP-004',
    message:
      'Hệ thống giao vận bị quá tải tần suất, vui lòng thử lại sau giây lát',
    status: HttpStatus.TOO_MANY_REQUESTS,
  },
  SHIPMENT_ALREADY_EXISTS: {
    code: 'SHP-005',
    message: 'Đơn hàng này đã có vận đơn được khởi tạo trên hệ thống',
    status: HttpStatus.CONFLICT,
  },
  LOCATION_UNRESOLVED: {
    code: 'SHP-006',
    message: 'Không tìm thấy bưu cục chuyển phát cho địa bàn đã chọn',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
  PRINT_SERVICE_FAILED: {
    code: 'SHP-007',
    message: 'Không thể tạo mã in tem vận đơn từ nhà vận chuyển',
    status: HttpStatus.BAD_GATEWAY,
  },
  INVALID_PARCEL_SPECS: {
    code: 'SHP-008',
    message:
      'Kích thước hoặc trọng lượng kiện hàng vượt quá giới hạn của nhà vận chuyển',
    status: HttpStatus.BAD_REQUEST,
  },
  WEBHOOK_NOT_CONFIGURED: {
    code: 'SHP-009',
    message: 'Dịch vụ webhook giao vận chưa được cấu hình hoặc chưa kích hoạt',
    status: HttpStatus.NOT_FOUND,
  },
  INVALID_WEBHOOK_SIGNATURE: {
    code: 'SHP-010',
    message: 'Chữ ký hoặc mã xác thực webhook giao vận không hợp lệ',
    status: HttpStatus.UNAUTHORIZED,
  },
};

export const AiAssistantErrorCodes = {
  NOT_CONFIGURED: {
    code: 'AI-001',
    message: 'Dịch vụ trợ lý AI chưa được cấu hình đầy đủ',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  UPSTREAM_UNAVAILABLE: {
    code: 'AI-002',
    message: 'Dịch vụ AI tạm thời không phản hồi, vui lòng thử lại sau',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  UPSTREAM_ERROR: {
    code: 'AI-003',
    message: 'Dịch vụ AI trả về lỗi khi xử lý yêu cầu',
    status: HttpStatus.BAD_GATEWAY,
  },
  INVALID_INTERNAL_API_KEY: {
    code: 'AI-004',
    message: 'Khóa xác thực nội bộ MCP không hợp lệ',
    status: HttpStatus.FORBIDDEN,
  },
  INVALID_DELEGATION_TOKEN: {
    code: 'AI-005',
    message:
      'Delegation token ủy quyền gọi tool AI không hợp lệ hoặc đã hết hạn',
    status: HttpStatus.FORBIDDEN,
  },
  INSUFFICIENT_DELEGATION_SCOPE: {
    code: 'AI-006',
    message: 'Delegation token không đủ phạm vi quyền cho domain MCP này',
    status: HttpStatus.FORBIDDEN,
  },
  UNSUPPORTED_MCP_DOMAIN: {
    code: 'AI-007',
    message: 'Domain MCP không được hỗ trợ',
    status: HttpStatus.BAD_REQUEST,
  },
  SESSION_FORBIDDEN: {
    code: 'AI-008',
    message: 'Phiên hội thoại AI này không thuộc quyền sở hữu của bạn',
    status: HttpStatus.FORBIDDEN,
  },
  KNOWLEDGE_INVALID_FILE: {
    code: 'AI-009',
    message:
      'Tệp tài liệu không hợp lệ (chỉ hỗ trợ .pdf, .md, .txt tối đa 10MB)',
    status: HttpStatus.BAD_REQUEST,
  },
  KNOWLEDGE_EMPTY_TEXT: {
    code: 'AI-010',
    message:
      'Không trích xuất được nội dung văn bản từ tệp (PDF scan ảnh chưa có text layer)',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
  KNOWLEDGE_NOT_FOUND: {
    code: 'AI-011',
    message: 'Không tìm thấy tài liệu tri thức',
    status: HttpStatus.NOT_FOUND,
  },
  SESSION_NOT_FOUND: {
    code: 'AI-012',
    message: 'Không tìm thấy phiên hội thoại AI',
    status: HttpStatus.NOT_FOUND,
  },
};

export const SupportErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'SUP-000',
    message: 'Dữ liệu phiếu hỗ trợ không hợp lệ',
    status: HttpStatus.BAD_REQUEST,
  },
  TICKET_NOT_FOUND: {
    code: 'SUP-001',
    message: 'Không tìm thấy phiếu hỗ trợ',
    status: HttpStatus.NOT_FOUND,
  },
  TICKET_FORBIDDEN: {
    code: 'SUP-002',
    message: 'Bạn không có quyền truy cập phiếu hỗ trợ này',
    status: HttpStatus.FORBIDDEN,
  },
  TICKET_CLOSED: {
    code: 'SUP-003',
    message: 'Phiếu hỗ trợ đã đóng, không thể thao tác thêm',
    status: HttpStatus.CONFLICT,
  },
  INVALID_STATUS_TRANSITION: {
    code: 'SUP-004',
    message: 'Không thể chuyển sang trạng thái này từ trạng thái hiện tại',
    status: HttpStatus.CONFLICT,
  },
  TICKET_ALREADY_CLAIMED: {
    code: 'SUP-005',
    message: 'Phiếu hỗ trợ đã được nhân viên khác nhận xử lý',
    status: HttpStatus.CONFLICT,
  },
  TICKET_VERSION_CONFLICT: {
    code: 'SUP-006',
    message: 'Phiếu hỗ trợ vừa được cập nhật bởi người khác, vui lòng tải lại',
    status: HttpStatus.CONFLICT,
  },
} as const satisfies Record<string, ErrorCode>;

export const NotificationErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'NTF-000',
    message: 'Dữ liệu thông báo không hợp lệ',
    status: HttpStatus.BAD_REQUEST,
  },
  NOTIFICATION_NOT_FOUND: {
    code: 'NTF-001',
    message: 'Không tìm thấy thông báo',
    status: HttpStatus.NOT_FOUND,
  },
  VOUCHER_NOT_BROADCASTABLE: {
    code: 'NTF-002',
    message: 'Không thể gửi thông báo cho voucher đang tắt hoặc đã hết hạn',
    status: HttpStatus.CONFLICT,
  },
  VOUCHER_NOTIFY_COOLDOWN: {
    code: 'NTF-003',
    message:
      'Thông báo cho voucher này vừa được gửi, vui lòng chờ vài phút trước khi gửi lại',
    status: HttpStatus.CONFLICT,
  },
} as const satisfies Record<string, ErrorCode>;

export const ReviewErrorCodes = {
  DOMAIN_EXCEPTION: {
    code: 'REV-000',
    message: 'Dữ liệu đánh giá không hợp lệ',
    status: HttpStatus.BAD_REQUEST,
  },
  ORDER_ITEM_NOT_FOUND: {
    code: 'REV-001',
    message: 'Không tìm thấy sản phẩm trong đơn hàng của bạn',
    status: HttpStatus.NOT_FOUND,
  },
  ORDER_NOT_DELIVERED: {
    code: 'REV-002',
    message: 'Chỉ đơn hàng đã giao thành công mới có thể đánh giá',
    status: HttpStatus.CONFLICT,
  },
  ALREADY_REVIEWED: {
    code: 'REV-003',
    message: 'Bạn đã đánh giá sản phẩm này trong đơn hàng rồi',
    status: HttpStatus.CONFLICT,
  },
  PRODUCT_UNAVAILABLE: {
    code: 'REV-004',
    message: 'Sản phẩm này hiện không còn khả dụng để nhận đánh giá',
    status: HttpStatus.CONFLICT,
  },
  INVALID_RATING: {
    code: 'REV-005',
    message: 'Số sao đánh giá phải là số nguyên từ 1 đến 5',
    status: HttpStatus.BAD_REQUEST,
  },
} as const satisfies Record<string, ErrorCode>;
