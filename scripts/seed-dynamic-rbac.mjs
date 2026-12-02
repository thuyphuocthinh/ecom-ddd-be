import pg from 'pg';
import dotenv from 'dotenv';
import crypto from 'crypto';
import * as argon2 from 'argon2';
import Redis from 'ioredis';

dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://root:rootpassword@localhost:5432/ecom_db?schema=public';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const pool = new pg.Pool({ connectionString: DATABASE_URL });

function generateId() {
  return Date.now().toString() + crypto.randomInt(1000, 9999).toString();
}

const PERMISSIONS = [
  { code: 'orders:read', module: 'orders', name: 'Xem danh sách đơn hàng', description: 'Xem chi tiết và danh sách đơn hàng' },
  { code: 'orders:update_status', module: 'orders', name: 'Cập nhật trạng thái đơn', description: 'Đổi trạng thái đơn sang Đang xử lý, Giao hàng, Hoàn tất' },
  { code: 'orders:cancel', module: 'orders', name: 'Hủy đơn hàng', description: 'Hủy đơn hàng của khách khi có yêu cầu' },
  { code: 'orders:export', module: 'orders', name: 'Xuất dữ liệu đơn hàng', description: 'Xuất file báo cáo đơn hàng' },

  { code: 'products:read', module: 'catalog', name: 'Xem danh sách sản phẩm', description: 'Xem thông tin chi tiết các SPU và SKU' },
  { code: 'products:create', module: 'catalog', name: 'Tạo sản phẩm mới', description: 'Thêm sản phẩm mới vào danh mục' },
  { code: 'products:update', module: 'catalog', name: 'Cập nhật sản phẩm', description: 'Sửa giá, mô tả và hình ảnh sản phẩm' },
  { code: 'products:delete', module: 'catalog', name: 'Xóa sản phẩm', description: 'Lưu trữ hoặc xóa sản phẩm khỏi hệ thống' },
  { code: 'categories:read', module: 'catalog', name: 'Xem danh mục sản phẩm', description: 'Xem cây danh mục sản phẩm' },
  { code: 'categories:write', module: 'catalog', name: 'Quản lý danh mục', description: 'Tạo, sửa, xóa danh mục sản phẩm' },
  { code: 'catalog:import', module: 'catalog', name: 'Nhập sản phẩm qua CSV', description: 'Import số lượng lớn sản phẩm từ file CSV' },

  { code: 'inventory:read', module: 'inventory', name: 'Xem tồn kho', description: 'Tra cứu số lượng tồn kho theo SKU' },
  { code: 'inventory:adjust', module: 'inventory', name: 'Điều chỉnh tồn kho', description: 'Cân đối và nhập/xuất số lượng tồn kho' },

  { code: 'vouchers:read', module: 'vouchers', name: 'Xem mã giảm giá', description: 'Xem danh sách voucher khuyến mãi' },
  { code: 'vouchers:create', module: 'vouchers', name: 'Tạo mã giảm giá', description: 'Tạo voucher khuyến mãi mới' },
  { code: 'vouchers:update', module: 'vouchers', name: 'Sửa mã giảm giá', description: 'Cập nhật thời hạn và giá trị voucher' },
  { code: 'vouchers:delete', module: 'vouchers', name: 'Xóa mã giảm giá', description: 'Xóa hoặc vô hiệu hóa voucher' },

  { code: 'users:read', module: 'users', name: 'Xem danh sách người dùng', description: 'Tra cứu hồ sơ tài khoản người dùng' },
  { code: 'users:assign_role', module: 'users', name: 'Phân quyền người dùng', description: 'Gán vai trò cho tài khoản nhân viên' },
  { code: 'users:suspend', module: 'users', name: 'Khóa tài khoản', description: 'Đình chỉ hoặc kích hoạt lại tài khoản' },

  { code: 'backups:read', module: 'backups', name: 'Xem lịch sử sao lưu', description: 'Xem danh sách các bản backup CSDL' },
  { code: 'backups:create', module: 'backups', name: 'Tạo bản sao lưu CSDL', description: 'Kích hoạt sao lưu toàn diện PostgreSQL' },

  { code: 'dashboard:read', module: 'dashboard', name: 'Xem báo cáo doanh thu', description: 'Xem dashboard số liệu tổng quan' },

  { code: 'roles:read', module: 'roles', name: 'Xem danh sách vai trò', description: 'Tra cứu các vai trò và tập quyền' },
  { code: 'roles:write', module: 'roles', name: 'Quản lý vai trò', description: 'Tạo, sửa và xóa vai trò tùy chỉnh' },

  { code: 'knowledge:read', module: 'knowledge', name: 'Xem tri thức AI', description: 'Xem danh sách và các chunk tài liệu RAG' },
  { code: 'knowledge:write', module: 'knowledge', name: 'Quản lý tri thức AI', description: 'Upload PDF/MD, chỉnh sửa, xuất bản và xóa tài liệu RAG' },

  { code: 'support:read', module: 'support', name: 'Xem phiếu hỗ trợ CSKH', description: 'Xem danh sách, chi tiết phiếu hỗ trợ và tóm tắt bàn giao AI' },
  { code: 'support:write', module: 'support', name: 'Xử lý phiếu hỗ trợ CSKH', description: 'Nhận xử lý, phản hồi khách hàng và cập nhật trạng thái phiếu hỗ trợ' },
];

const ALL_PERMISSION_CODES = PERMISSIONS.map((p) => p.code);

const ROLES = [
  { code: 'SUPER_ADMIN', name: 'Quản trị viên Cấp cao', description: 'Toàn quyền quản trị hệ thống', isSystem: true },
  { code: 'ADMIN', name: 'Quản trị viên (Legacy)', description: 'Tương thích ngược với Super Admin', isSystem: true },
  { code: 'OPS_MANAGER', name: 'Quản lý Vận hành', description: 'Quản lý đơn hàng, kho, sản phẩm và khuyến mãi', isSystem: true },
  { code: 'CATALOG_MANAGER', name: 'Quản lý Catalog', description: 'Quản lý danh mục, sản phẩm và import CSV', isSystem: true },
  { code: 'WAREHOUSE_STAFF', name: 'Thủ kho', description: 'Kiểm tra và điều chỉnh tồn kho', isSystem: true },
  { code: 'ORDER_PROCESSOR', name: 'Nhân viên Xử lý đơn', description: 'Xem và cập nhật trạng thái đơn hàng', isSystem: true },
  { code: 'MARKETING_STAFF', name: 'Nhân viên Marketing', description: 'Quản lý voucher khuyến mãi và xem báo cáo', isSystem: true },
  { code: 'CUSTOMER_SUPPORT', name: 'Chăm sóc Khách hàng', description: 'Hỗ trợ khách hàng, xem đơn và tra cứu thông tin', isSystem: true },
  { code: 'CUSTOMER', name: 'Khách hàng', description: 'Người mua hàng tiêu chuẩn', isSystem: true },
];

const ROLE_PERMISSIONS = {
  SUPER_ADMIN: ALL_PERMISSION_CODES,
  ADMIN: ALL_PERMISSION_CODES,
  OPS_MANAGER: [
    'orders:read', 'orders:update_status', 'orders:cancel', 'orders:export',
    'products:read', 'products:create', 'products:update',
    'categories:read',
    'inventory:read', 'inventory:adjust',
    'vouchers:read', 'vouchers:create', 'vouchers:update',
    'dashboard:read',
    'users:read',
    'knowledge:read', 'knowledge:write',
    'support:read', 'support:write',
  ],
  CATALOG_MANAGER: [
    'products:read', 'products:create', 'products:update', 'products:delete',
    'categories:read', 'categories:write',
    'catalog:import',
    'inventory:read',
  ],
  WAREHOUSE_STAFF: [
    'inventory:read', 'inventory:adjust',
    'products:read',
    'orders:read',
  ],
  ORDER_PROCESSOR: [
    'orders:read', 'orders:update_status',
    'inventory:read',
  ],
  MARKETING_STAFF: [
    'vouchers:read', 'vouchers:create', 'vouchers:update', 'vouchers:delete',
    'products:read',
    'dashboard:read',
  ],
  CUSTOMER_SUPPORT: [
    'orders:read',
    'users:read',
    'vouchers:read',
    'support:read',
    'support:write',
  ],
  CUSTOMER: [],
};

const DEMO_ACCOUNTS = [
  {
    email: 'superadmin@ecom.local',
    displayName: 'Quản trị viên Cấp cao',
    role: 'SUPER_ADMIN',
  },
  {
    email: 'admin@ecom.local',
    displayName: 'Quản trị viên Hệ thống',
    role: 'SUPER_ADMIN',
    alsoRole: 'ADMIN',
  },
  {
    email: 'admin.legacy@ecom.local',
    displayName: 'Quản trị viên (Legacy)',
    role: 'ADMIN',
  },
  {
    email: 'ops@ecom.local',
    displayName: 'Quản lý Vận hành',
    role: 'OPS_MANAGER',
  },
  {
    email: 'catalog@ecom.local',
    displayName: 'Quản lý Catalog',
    role: 'CATALOG_MANAGER',
  },
  {
    email: 'warehouse@ecom.local',
    displayName: 'Thủ kho',
    role: 'WAREHOUSE_STAFF',
  },
  {
    email: 'orders@ecom.local',
    displayName: 'Nhân viên Xử lý đơn',
    role: 'ORDER_PROCESSOR',
  },
  {
    email: 'marketing@ecom.local',
    displayName: 'Nhân viên Marketing',
    role: 'MARKETING_STAFF',
  },
  {
    email: 'support@ecom.local',
    displayName: 'Chăm sóc Khách hàng',
    role: 'CUSTOMER_SUPPORT',
  },
  {
    email: 'customer@ecom.local',
    displayName: 'Khách hàng Tiêu chuẩn',
    role: 'CUSTOMER',
  },
];

async function main() {
  const client = await pool.connect();
  try {
    console.log('🚀 Bắt đầu nạp dữ liệu Dynamic RBAC...');
    await client.query('BEGIN');

    // 1. Seed Permissions
    console.log(`📦 Đang nạp ${PERMISSIONS.length} quyền hạt nhân...`);
    const permIdMap = new Map();
    for (const perm of PERMISSIONS) {
      const res = await client.query(
        `INSERT INTO "permissions" ("id", "code", "module", "name", "description")
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT ("code") DO UPDATE
         SET "module" = EXCLUDED."module",
             "name" = EXCLUDED."name",
             "description" = EXCLUDED."description"
         RETURNING "id", "code";`,
        [generateId(), perm.code, perm.module, perm.name, perm.description],
      );
      permIdMap.set(res.rows[0].code, res.rows[0].id);
    }

    // 2. Seed Roles
    console.log(`🛡️  Đang nạp ${ROLES.length} vai trò mặc định...`);
    const roleIdMap = new Map();
    for (const role of ROLES) {
      const res = await client.query(
        `INSERT INTO "roles" ("id", "code", "name", "description", "is_system", "updated_at")
         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
         ON CONFLICT ("code") DO UPDATE
         SET "name" = EXCLUDED."name",
             "description" = EXCLUDED."description",
             "is_system" = EXCLUDED."is_system",
             "updated_at" = CURRENT_TIMESTAMP
         RETURNING "id", "code";`,
        [generateId(), role.code, role.name, role.description, role.isSystem],
      );
      roleIdMap.set(res.rows[0].code, res.rows[0].id);
    }

    // 3. Seed Role Permissions
    console.log('🔗 Đang liên kết quyền hạn cho từng vai trò...');
    for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSIONS)) {
      const roleId = roleIdMap.get(roleCode);
      if (!roleId) continue;

      for (const permCode of permCodes) {
        const permId = permIdMap.get(permCode);
        if (!permId) continue;

        await client.query(
          `INSERT INTO "role_permissions" ("role_id", "permission_id")
           VALUES ($1, $2)
           ON CONFLICT ("role_id", "permission_id") DO NOTHING;`,
          [roleId, permId],
        );
      }
    }

    // 4. Migrate Existing Users to user_roles N-N
    console.log('👥 Đang đồng bộ tài khoản hiện hữu sang bảng trung gian user_roles (N-N)...');
    const syncRes = await client.query(
      `INSERT INTO "user_roles" ("user_id", "role_id")
       SELECT u."id", r."id"
       FROM "User" u
       JOIN "roles" r ON r."code" = u."role"::text
       ON CONFLICT ("user_id", "role_id") DO NOTHING;`,
    );
    console.log(`✅ Đã đồng bộ ${syncRes.rowCount} liên kết người dùng - vai trò.`);

    // 5. Seed Demo Accounts for Each Role with Password "123456Aa"
    console.log('🔑 Đang tạo tài khoản cho từng Role với mật khẩu "123456Aa"...');
    const passwordHash = await argon2.hash('123456Aa', {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    for (const acc of DEMO_ACCOUNTS) {
      const targetRoleId = roleIdMap.get(acc.role);
      if (!targetRoleId) {
        console.warn(`⚠️  Không tìm thấy role ${acc.role}`);
        continue;
      }

      // Check if user credential exists
      const credRes = await client.query(
        `SELECT "userId" FROM "UserCredential" WHERE "provider" = 'EMAIL' AND "identifier" = $1;`,
        [acc.email],
      );

      let userId;
      if (credRes.rows.length > 0) {
        userId = credRes.rows[0].userId;
        // Update user
        await client.query(
          `UPDATE "User"
           SET "displayName" = $1, "role" = $2::"UserRole", "status" = 'ACTIVE', "updatedAt" = CURRENT_TIMESTAMP
           WHERE "id" = $3;`,
          [acc.displayName, acc.role, userId],
        );
        // Update credential password
        await client.query(
          `UPDATE "UserCredential"
           SET "secret" = $1, "updatedAt" = CURRENT_TIMESTAMP
           WHERE "userId" = $2 AND "provider" = 'EMAIL';`,
          [passwordHash, userId],
        );
      } else {
        userId = crypto.randomUUID();
        // Insert User
        await client.query(
          `INSERT INTO "User" ("id", "displayName", "role", "status", "createdAt", "updatedAt")
           VALUES ($1, $2, $3::"UserRole", 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
          [userId, acc.displayName, acc.role],
        );
        // Insert UserCredential
        await client.query(
          `INSERT INTO "UserCredential" ("id", "userId", "provider", "identifier", "secret", "createdAt", "updatedAt")
           VALUES ($1, $2, 'EMAIL', $3, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
          [generateId(), userId, acc.email, passwordHash],
        );
      }

      // Assign Role in user_roles
      await client.query(
        `INSERT INTO "user_roles" ("user_id", "role_id")
         VALUES ($1, $2)
         ON CONFLICT ("user_id", "role_id") DO NOTHING;`,
        [userId, targetRoleId],
      );

      // If account also has a secondary role (e.g. admin@ecom.local having both SUPER_ADMIN and ADMIN)
      if (acc.alsoRole) {
        const alsoRoleId = roleIdMap.get(acc.alsoRole);
        if (alsoRoleId) {
          await client.query(
            `INSERT INTO "user_roles" ("user_id", "role_id")
             VALUES ($1, $2)
             ON CONFLICT ("user_id", "role_id") DO NOTHING;`,
            [userId, alsoRoleId],
          );
        }
      }

      console.log(`  👤 [${acc.role}] Email: ${acc.email} | Mật khẩu: 123456Aa`);
    }

    await client.query('COMMIT');
    console.log('🎉 Hoàn thành nạp dữ liệu Dynamic RBAC và tài khoản thành công!');

    // 6. Evict Redis Cache
    try {
      const redis = new Redis(REDIS_URL);
      const keys = await redis.keys('*role_permissions*');
      if (keys.length > 0) {
        await redis.del(...keys);
        console.log(`🧹 Đã xóa ${keys.length} cache keys role_permissions trên Redis.`);
      }
      await redis.quit();
    } catch (redisErr) {
      console.warn('⚠️  Không thể xóa Redis cache (có thể Redis không khả dụng):', redisErr.message);
    }
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Lỗi khi seed dữ liệu Dynamic RBAC:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(() => process.exit(1));
