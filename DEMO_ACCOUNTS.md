# Danh Sách Tài Khoản Mẫu Theo Từng Vai Trò (Dynamic RBAC)

> **Mật khẩu dùng chung cho tất cả tài khoản**: `123456Aa`  
> **Hash Type**: Argon2id (chuẩn bảo mật Ecom Backend)  
> **Cập nhật ngày**: 17/11/2026

---

## 1. Bảng Tổng Hợp Tài Khoản Quản Trị & Khách Hàng

| STT | Vai trò (Code) | Tên hiển thị | Email đăng nhập | Mật khẩu | Quyền hạn trên Admin Portal |
| :---: | :--- | :--- | :--- | :---: | :--- |
| **1** | `SUPER_ADMIN` | Quản trị viên Cấp cao | `superadmin@ecom.local` | `123456Aa` | **Toàn quyền** (Xem & thao tác 100% tất cả các tab) |
| **2** | `ADMIN` (Chính) | Quản trị viên Hệ thống | `admin@ecom.local` | `123456Aa` | **Toàn quyền** (Gán song song cả `SUPER_ADMIN` + `ADMIN`) |
| **3** | `ADMIN` (Legacy) | Quản trị viên (Legacy) | `admin.legacy@ecom.local` | `123456Aa` | **Toàn quyền** (Tương thích ngược) |
| **4** | `OPS_MANAGER` | Quản lý Vận hành | `ops@ecom.local` | `123456Aa` | Đơn hàng, Sản phẩm & SKU, Kho hàng, Voucher, Khách hàng, Tổng quan |
| **5** | `CATALOG_MANAGER` | Quản lý Catalog | `catalog@ecom.local` | `123456Aa` | Sản phẩm & SKU, Danh mục, Kho hàng, Tổng quan |
| **6** | `WAREHOUSE_STAFF` | Thủ kho | `warehouse@ecom.local` | `123456Aa` | Kho hàng (Inventory), Xem Đơn hàng, Xem Sản phẩm |
| **7** | `ORDER_PROCESSOR` | Nhân viên Xử lý đơn | `orders@ecom.local` | `123456Aa` | Đơn hàng (Cập nhật trạng thái), Kho hàng |
| **8** | `MARKETING_STAFF` | Nhân viên Marketing | `marketing@ecom.local` | `123456Aa` | Voucher & Giảm giá, Xem Sản phẩm, Tổng quan |
| **9** | `CUSTOMER_SUPPORT`| Chăm sóc Khách hàng | `support@ecom.local` | `123456Aa` | Quản lý Khách hàng, Xem Đơn hàng, Xem Voucher |
| **10**| `CUSTOMER` | Khách hàng Tiêu chuẩn | `customer@ecom.local` | `123456Aa` | Mua hàng Storefront *(Bị chặn truy cập Admin Portal)* |

---

## 2. Chi Tiết Tập Quyền Từng Vai Trò (Role Permissions)

### 🔹 SUPER_ADMIN & ADMIN (25/25 quyền)
- **Đơn hàng**: `orders:read`, `orders:update_status`, `orders:cancel`, `orders:export`
- **Catalog**: `products:read`, `products:create`, `products:update`, `products:delete`, `categories:read`, `categories:write`, `catalog:import`
- **Tồn kho**: `inventory:read`, `inventory:adjust`
- **Voucher**: `vouchers:read`, `vouchers:create`, `vouchers:update`, `vouchers:delete`
- **Người dùng**: `users:read`, `users:assign_role`, `users:suspend`
- **Hệ thống**: `roles:read`, `roles:write`, `backups:read`, `backups:create`, `dashboard:read`

---

### 🔹 OPS_MANAGER (Quản lý Vận hành - 14 quyền)
- `orders:read`, `orders:update_status`, `orders:cancel`, `orders:export`
- `products:read`, `products:create`, `products:update`
- `categories:read`
- `inventory:read`, `inventory:adjust`
- `vouchers:read`, `vouchers:create`, `vouchers:update`
- `dashboard:read`, `users:read`

---

### 🔹 CATALOG_MANAGER (Quản lý Catalog - 8 quyền)
- `products:read`, `products:create`, `products:update`, `products:delete`
- `categories:read`, `categories:write`
- `catalog:import`
- `inventory:read`

---

### 🔹 WAREHOUSE_STAFF (Thủ kho - 4 quyền)
- `inventory:read`, `inventory:adjust`
- `products:read`
- `orders:read`

---

### 🔹 ORDER_PROCESSOR (Nhân viên Xử lý đơn - 3 quyền)
- `orders:read`, `orders:update_status`
- `inventory:read`

---

### 🔹 MARKETING_STAFF (Nhân viên Marketing - 6 quyền)
- `vouchers:read`, `vouchers:create`, `vouchers:update`, `vouchers:delete`
- `products:read`
- `dashboard:read`

---

### 🔹 CUSTOMER_SUPPORT (Chăm sóc Khách hàng - 3 quyền)
- `orders:read`
- `users:read`
- `vouchers:read`

---

### 🔹 CUSTOMER (Khách hàng tiêu chuẩn)
- Không có quyền truy cập vào các API quản trị nội bộ.

---

## 3. Cách Tái Tạo / Nạp Lại Dữ Liệu

Khi cần reset hoặc seed lại tài khoản và quyền:

```bash
cd backend/ecom-api
node scripts/seed-dynamic-rbac.mjs
```
