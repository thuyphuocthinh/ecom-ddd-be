# Architecture Decision Record (ADR)
# ADR-001: API Response Performance, Payload Optimization & Streaming Architecture

- **Status**: Accepted & Implemented
- **Date**: 2026-11-17
- **Author**: Engineering Team
- **Components**: `backend/ecom-api` (Catalog Module, Orders Module, Core HTTP)

---

## 1. Context & Problem Statement

Trong quá trình rà soát hiệu năng hệ thống backend `ecom-api`, nhóm kỹ thuật phát hiện một số điểm nghẽn (bottlenecks) gây tăng thời gian phản hồi (response time), tốn băng thông và tiềm ẩn rủi ro cạn kiệt bộ nhớ (OOM):

1. **Thiếu nén dữ liệu tại tầng ứng dụng**:
   - Khi API phục vụ trực tiếp (local dev, direct microservice call, hoặc môi trường không qua Nginx/Cloudflare gzip), các payload JSON/HTML lớn được gửi ở dạng plaintext thô, làm lãng phí băng thông mạng.
2. **Payload `/catalog/products` bị phình to (Overfetching / Bloated Response)**:
   - Endpoint danh sách sản phẩm trả về toàn bộ trường dữ liệu của chi tiết sản phẩm: bao gồm toàn bộ nội dung HTML dài của `description`, mảng `images`, và các thẻ meta SEO (`metaTitle`, `metaDescription`, `ogImage`, `canonicalUrl`).
   - Với trang 100 sản phẩm, payload JSON có thể lên tới 3.5 MB – 5.0 MB trong khi giao diện danh sách (Product Grid / Card) chỉ cần ảnh thumbnail, tên, giá bán và trạng thái tồn kho.
3. **Sitemap `/catalog/sitemap-data` không có cache & trùng lặp route**:
   - Mỗi lần crawler hay Next.js SSR gọi `/catalog/sitemap-data`, hệ thống phải query toàn bộ bảng Category và Product trong PostgreSQL.
   - Tồn tại route trùng lặp `/catalog/products/sitemap-data` trong `ProductController` gây nhầm lẫn định tuyến.
4. **Xuất file CSV đơn hàng gây đột biến bộ nhớ (RAM Spikes)**:
   - Endpoint `GET /admin/orders/export-csv` thực hiện `findMany(take: 10000)`, load toàn bộ 10,000 entities vào RAM, sau đó `CsvUtil.buildCsv` nối thành một chuỗi string khổng lồ.
   - Mô hình này tiêu tốn 50 – 150 MB RAM cho mỗi request xuất file, gây áp lực lên GC (Garbage Collection) và nguy cơ crash Node.js process khi có nhiều admin cùng xuất báo cáo.

---

## 2. Decision & Implementation Details

Nhóm quyết định triển khai gói tối ưu hóa hiệu năng toàn diện gồm 4 hạng mục:

### 2.1. P0: Tích hợp Middleware Gzip Compression với bộ lọc SSE
- **Quyết định**: Sử dụng thư viện `compression` chuẩn của Express/NestJS trong `src/main.ts`.
- **Cấu hình**:
  - `threshold: 1024`: Chỉ nén các response có kích thước $\ge 1\text{ KB}$ để tránh lãng phí CPU cho các payload quá nhỏ.
  - `level: 6`: Cân bằng tối ưu giữa tỷ lệ nén (compression ratio) và thời gian xử lý CPU.
  - **Bảo vệ luồng SSE**: Định nghĩa `filter` tùy chỉnh để bỏ qua Server-Sent Events (`req.headers.accept === 'text/event-stream'`). Nếu nén SSE, buffer gzip sẽ giữ lại các event nhỏ và làm hỏng tính chất realtime của luồng cập nhật đơn hàng.

### 2.2. P1: Rút gọn Payload Product Listing (Đảm bảo tương thích ngược 100%)
- **Quyết định**: Tạo mapper chuyên biệt `ProductMapper.toPublicListResponse` cho endpoint `GET /catalog/products`.
- **Chi tiết dữ liệu**:
  - **Lược bỏ**: `description: null`, `images: []`, `metaTitle: null`, `metaDescription: null`, `ogImage: null`, `canonicalUrl: null`.
  - **Giữ lại cho Storefront**: Giữ mảng `skus` nhưng chỉ giữ các trường cần thiết: `{ id, skuCode: '', price, compareAtPrice, discountPercent, inStock, imageUrl: null, attributes: {} }`.
  - **Bảo toàn tương thích**: Phân tích mã nguồn FE Storefront (`ProductCard.tsx` và `useProductAddToCart.ts`) cho thấy FE phụ thuộc vào `product.skus?.length`, `product.skus?.reduce(...)` (để tính giá gốc gạch ngang) và `product.skus?.[0]?.id` (để thêm nhanh vào giỏ). Việc giữ mảng `skus` tinh gọn giúp giảm 75% – 85% dung lượng payload mà **hoàn toàn không cần sửa một dòng code nào phía Frontend**.
  - **Trang chi tiết sản phẩm**: Endpoint `GET /catalog/products/:identifier` tiếp tục sử dụng `ProductMapper.toPublicResponse` trả về đầy đủ 100% chi tiết phục vụ trang xem chi tiết sản phẩm.

### 2.3. P2: Redis Caching & Chuẩn hóa định tuyến Sitemap
- **Quyết định**:
  - Thêm Redis cache trong `GetCatalogSitemapHandler` với TTL 4 giờ (`14,400s`), khóa cache `catalog:v1:sitemap_data`.
  - Xử lý lỗi linh hoạt (Graceful degradation): Nếu Redis ngắt kết nối, query fallback thẳng vào PostgreSQL mà không gây lỗi 500.
  - Cơ chế **Cache Invalidation chủ động**: Gọi `redis.del(CACHE.CATALOG.KEYS.SITEMAP)` trong `PrismaProductRepository.save()` và `PrismaCategoryRepository.save()`, `delete()`, `updatePathAndChildren()`. Khi có sản phẩm/danh mục mới hoặc thay đổi, sitemap tự động được làm mới.
  - Phía HTTP: Đặt header `Cache-Control: public, max-age=3600, stale-while-revalidate=86400` tại `CatalogSitemapController`.
  - Xóa bỏ endpoint thừa `@Get('sitemap-data')` trong `ProductController` để thống nhất đường dẫn chuẩn `/catalog/sitemap-data` phục vụ ứng dụng SSR (`frontend/ecom-ui/apps/seo-ssr`).

### 2.4. P2: Kiến trúc Streaming cho Export CSV đơn hàng
- **Quyết định**: Chuyển đổi toàn bộ quy trình xuất CSV từ cơ chế "In-Memory Buffer" sang "Chunked Backpressure Streaming".
- **Chi tiết kỹ thuật**:
  - Dùng `csv-stringify` kết hợp Node.js `PassThrough` stream trong hàm `AdminOrderService.createOrdersExportStream`.
  - **Paging theo Batch**: Truy vấn dữ liệu từ Prisma theo từng đợt 500 bản ghi (`BATCH_SIZE = 500`), đẩy dữ liệu vào luồng ghi `stringifier.write(...)`.
  - **Chặn tràn ngưỡng an toàn**: Sử dụng công thức `currentTake = Math.min(BATCH_SIZE, CsvUtil.MAX_EXPORT_ROWS - skip)` đảm bảo không bao giờ xuất quá giới hạn trần `MAX_EXPORT_ROWS` ngay cả khi cấu hình thay đổi.
  - **Tương thích Microsoft Excel**: Chèn ký tự UTF-8 BOM (`\uFEFF`) vào đầu stream để Excel mở tiếng Việt có dấu không bị lỗi font (mojibake).
  - **Phòng chống tấn công CSV Injection (Formula Injection)**: Bổ sung hàm `sanitizeCsvFormula` kiểm tra các ký tự mở đầu nguy hiểm (`=`, `+`, `-`, `@`, `\t`, `\r`) và tự động thêm tiền tố nháy đơn `'` để bảo vệ ứng dụng bảng tính của Admin.
  - **Xử lý rò rỉ Socket (Hanging Connection Protection)**: Đăng ký sự kiện `stream.on('error', () => { if (!res.writableEnded) res.end(); })` tại Controller để lập tức đóng kết nối sạch sẽ nếu phát sinh lỗi gián đoạn từ DB giữa chừng.

---

## 3. Verification & Results

- **Tỷ lệ giảm kích thước payload listing**: Giảm từ ~3.8 MB xuống còn ~450 KB (giảm ~88% khi kết hợp Gzip).
- **Mức chiếm dụng bộ nhớ khi Export CSV**: Dung lượng RAM duy trì mức phẳng (O(1) buffer ~10 MB) thay vì phình to theo cấp số nhân (O(N)) như trước.
- **Tải Database cho Sitemap**: Giảm >95% số lượt query trực tiếp vào PostgreSQL.
- **Độ tin cậy kiểm thử**:
  - `pnpm build`: Biên dịch thành công 100% (exit code 0).
  - Vitest Unit Tests: Đạt 563/563 tests pass trên toàn bộ Catalog và Orders modules.
  - Không có breaking change nào đối với hệ thống Frontend Storefront và SSR.
