# Cẩm Nang Chỉ Số Hiệu Năng & Kế Hoạch Target Hệ Thống E-Commerce

Tài liệu này tổng hợp toàn bộ lý thuyết đo lường hiệu năng Backend, phân tích các điểm cần cải thiện dựa trên các đợt load test thực tế, và xác định mục tiêu (Targets SLA/SLO) cụ thể cho hệ thống thương mại điện tử `ecom-api`.

---

## PHẦN 1: LÝ THUYẾT ĐO LƯỜNG CỐT LÕI (VU, CCU, RPS, QPS)

Bốn chỉ số **VU**, **CCU**, **RPS**, và **QPS** thường xuyên bị nhầm lẫn. Để hiểu đúng, cần nhìn nhận chúng theo từng tầng từ **Người dùng $\to$ Công cụ Test $\to$ Tầng Mạng/API $\to$ Cơ sở dữ liệu**.

```mermaid
flowchart TD
    subgraph ClientLayer ["1. Tầng Người Dùng & Công Cụ Test"]
        CCU["CCU (Concurrent Users)<br/>Người dùng thật đang mở app"]
        VU["VU (Virtual Users)<br/>Robot giả lập CCU trong k6 / JMeter"]
    end

    subgraph APILayer ["2. Tầng Mạng & Ứng Dụng (Nginx / Node.js)"]
        RPS["RPS (Requests Per Second)<br/>Số lượng HTTP requests xử lý / giây"]
    end

    subgraph DBLayer ["3. Tầng Cơ Sở Dữ Liệu (Postgres / Redis / PgBouncer)"]
        QPS["QPS (Queries Per Second)<br/>Số câu lệnh SQL/NoSQL thực thi / giây"]
    end

    CCU -->|Thao tác có Think Time| RPS
    VU -->|Bắn tải liên tục theo kịch bản| RPS
    RPS -->|1 Request phân rã thành nhiều query| QPS
```

### 1.1. Bảng phân biệt chi tiết

| Chỉ số | Tên đầy đủ | Tầng đo lường | Định nghĩa & Ý nghĩa | Ví dụ trong dự án `ecom-api` |
| :--- | :--- | :--- | :--- | :--- |
| **CCU** | **Concurrent Users** | **Business / Sản phẩm** | Số lượng người dùng **thực tế** đang cùng lúc hiện diện/tương tác trên ứng dụng tại một thời điểm nhất định. | Giờ vàng Flash Sale 12:00 có **3,000 người** đang mở app lướt xem hàng $\implies \text{CCU} = 3,000$. |
| **VU** | **Virtual Users** | **Công cụ kiểm thử (k6, Locust)** | Số luồng/tiến trình phần mềm **đóng vai giả lập** CCU để tạo áp lực tải lên hệ thống. | k6 khởi tạo **2,500 VUs** chạy song song để mô phỏng tải của 2,500 người dùng. |
| **RPS** | **Requests Per Second** | **API Gateway / Nginx / Node.js** | Tốc độ thông lượng mạng: Số lượng yêu cầu HTTP/HTTPS mà hệ thống Backend tiếp nhận và xử lý thành công trong **1 giây**. | 3,000 CCU bấm tìm kiếm, Nginx và Node.js xử lý được **1,500 request/giây** $\implies \text{RPS} = 1,500$. |
| **QPS** | **Queries Per Second** | **Cơ sở dữ liệu (PostgreSQL / Redis)** | Tốc độ xử lý dữ liệu: Số lượng câu lệnh truy vấn (SELECT, INSERT, UPDATE, DELETE) mà Database thực thi trong **1 giây**. | Trong 1 giây có 100 request tạo đơn hàng, DB phải chạy 400 câu SQL $\implies \text{QPS của Postgres} = 400$. |

---

### 1.2. Mối quan hệ và công thức quy đổi thực tế

#### 🔹 Quan hệ giữa CCU và VU (Bài toán "Think Time")
* **Người thật (CCU)** không phải robot: Họ đọc thông tin sản phẩm, chọn size áo, nhập mã giảm giá. Khoảng dừng này gọi là **Think Time** (thường từ $2\text{s} - 5\text{s}$).
* **Robot (VU)** trong tool test: Nếu không cấu hình `sleep()`, 1 VU sẽ bắn request liên tục ngay khi request trước vừa xong.
* **Công thức Little's Law ứng dụng:**
  $$\text{RPS} = \frac{\text{CCU}}{\text{Response Time} + \text{Think Time}}$$
  * *Ví dụ*: Có $3,000\text{ CCU}$ thật, mỗi người trung bình mất $3\text{s}$ để đọc màn hình (Think time) và API phản hồi trong $0.2\text{s}$:
    $$\text{RPS ước tính} = \frac{3000}{0.2 + 3} \approx 937.5\text{ req/s}$$
  * Do đó, bài test chịu được **$2,500\text{ VUs}$ chạy liên tục** tương đương với việc phục vụ **$8,000 - 12,000\text{ CCU}$ người dùng thật** ngoài đời!

#### 🔹 Quan hệ giữa RPS và QPS ($1\text{ Request } \ne 1\text{ Query}$)
1. **Trường hợp $QPS > RPS$ (Write-heavy / Phức tạp)**:
   * Khi user gọi `POST /api/v1/orders` (1 Request):
     1. `SELECT` kiểm tra user & địa chỉ.
     2. `SELECT` kiểm tra voucher hợp lệ.
     3. `INSERT INTO "Order"` tạo đơn.
     4. `INSERT INTO "OrderItem"` tạo chi tiết đơn.
     5. `INSERT INTO "Outbox"` ghi sự kiện hàng đợi.
     * $\implies$ **1 Request (1 RPS) sinh ra tới 5 câu SQL (5 QPS)**.
2. **Trường hợp $QPS < RPS$ (Read-heavy có Cache)**:
   * Khi user gọi `GET /api/v1/catalog/categories`:
     * Dữ liệu đã lưu trên Redis Cache. Node.js đọc từ RAM Redis trả về trong 1ms.
     * $\implies$ **1,000 RPS ở tầng API nhưng chạm 0 QPS xuống PostgreSQL**.

---

## PHẦN 2: CHI TIẾT CÁC HẠNG MỤC CẦN CẢI THIỆN THÊM

Dựa trên kết quả đo đạc thực tế của **Run 1 (Baseline)** và **Run 2 (PgBouncer)**:
* *Thành tựu đã đạt được*: PgBouncer đã triệt tiêu hoàn toàn lỗi cạn connection của Postgres, giảm tải CPU Postgres từ 70% xuống 18%, kết nối thực chỉ còn 22/200.
* *Điểm nghẽn mới phát hiện*: Nằm ở **Client Pool nội bộ của Node.js (`DATABASE_POOL_MAX=100`)** và **tài nguyên tính toán của 2 Node.js instances đơn lẻ** khi chịu 2,500 CCU đồng thời.

Dưới đây là các hạng mục cải thiện cụ thể theo từng tầng kiến trúc:

```mermaid
flowchart TD
    Nginx["1. Nginx Gateway<br/>• worker_connections: 4096<br/>• Upstream keepalive: 64"]
    Node["2. Tầng Node.js Instances<br/>• Scale ngang: 2 -> 4 instances<br/>• DATABASE_POOL_MAX: 100 -> 300<br/>• Connection Timeout: 10s"]
    Redis["3. Tầng Bộ Đệm Redis<br/>• Cache Catalog Search (TTL 60s)<br/>• Cache Category Tree (TTL 10m)"]
    PGB["4. Tầng PgBouncer<br/>• Giữ nguyên Transaction Pooling<br/>• default_pool_size: 50 -> 80"]
    PG[("5. Tầng PostgreSQL<br/>• GIN Trigram Index cho Search<br/>• Composite Index cho Status+Date")]

    Nginx --> Node
    Node --> Redis
    Node --> PGB
    PGB --> PG
```

### 2.1. Tầng Node.js Application (Khắc phục nghẽn cục bộ)
1. **Nâng trần Client Pool (`DATABASE_POOL_MAX`)**:
   * *Hiện tại*: `DATABASE_POOL_MAX=100` trong `pool-options.ts`. Với 2 instances, tối đa chỉ có 200 connection slots. Khi 2,500 requests ập vào, 2,300 requests bị ứ nghẽn trong RAM.
   * *Cải thiện*: Vì PgBouncer đã hỗ trợ tới `MAX_CLIENT_CONN=5000`, ta có thể tự tin nâng `DATABASE_POOL_MAX=300` hoặc `400` mỗi instance.
2. **Điều chỉnh Timeout mượn Connection (`DATABASE_POOL_CONNECTION_TIMEOUT_MS`)**:
   * *Hiện tại*: 5,000ms (5 giây). Khi hàng đợi nghẽn quá 5s, Node.js tự drop gây lỗi EOF.
   * *Cải thiện*: Nâng lên 8,000ms - 10,000ms để chịu đựng các đợt spike traffic đột biến.
3. **Scale ngang số lượng API Instances (Horizontal Scaling)**:
   * *Hiện tại*: 2 instances (ports 4000, 4001). Mỗi instance phải gánh tới 1,250 concurrent requests.
   * *Cải thiện*: Scale lên **4 instances** (ports 4000, 4001, 4002, 4003) phân bổ qua Nginx `least_conn`. Mỗi instance lúc này chỉ cần gánh ~600 concurrent requests, CPU và Event loop lag sẽ giảm đi một nửa.

### 2.2. Tầng Caching (Giảm thiểu triệt để QPS chạm Database)
1. **Cache kết quả Catalog Search trên Redis**:
   * *Hiện tại*: Mỗi request `GET /api/v1/catalog/products?search=...` đều chạy câu query `ILIKE` quét qua bảng `Product` trong Postgres. Dưới 2,500 CCU, đây là thủ phạm chính ngốn thời gian xử lý ($3\text{s} - 5\text{s}$).
   * *Cải thiện*: Áp dụng Cache-Aside pattern trên Redis với key `cache:search:<hash_query>` và TTL ngắn (30s - 60s). Giúp 90% lượt tìm kiếm từ khóa lặp lại (`iphone`, `ao`, `laptop`) phản hồi trong **< 5ms**.
2. **Cache tĩnh cây danh mục (Category Tree)**:
   * Dữ liệu danh mục rất ít khi thay đổi. Cache trên Redis với TTL 10 phút, tự động xóa cache khi Admin cập nhật danh mục.

### 2.3. Tầng Cơ sở dữ liệu (PostgreSQL Indexing)
1. **Bổ sung GIN Trigram Index cho tìm kiếm sản phẩm**:
   * Bật extension `pg_trgm` và tạo chỉ mục `GIN` trên cột `name` và `description` của bảng `Product`:
     ```sql
     CREATE EXTENSION IF NOT EXISTS pg_trgm;
     CREATE INDEX idx_products_name_trgm ON "Product" USING gin (name gin_trgm_ops);
     ```
   * Giúp câu query `ILIKE '%keyword%'` chạy nhanh gấp 10 - 20 lần so với Full Table Scan thông thường.

### 2.4. Tầng Reverse Proxy (Nginx)
1. **Tăng `worker_connections` và buffers**:
   * Nâng `worker_connections 4096;` trong `nginx.conf`.
   * Cấu hình `proxy_next_upstream error timeout http_502 http_503;` để nếu một instance bị trễ, Nginx tự động chuyển hướng request sang instance còn lại mà người dùng không bị thấy lỗi 5xx.

---

## PHẦN 3: BẢNG MỤC TIÊU HIỆU NĂNG CHUẨN (TARGET SLA/SLO)

Hệ thống E-Commerce cần đặt ra các chỉ tiêu rõ ràng theo từng giai đoạn phát triển và từng nhóm nghiệp vụ:

### 3.1. Target Hệ Thống Tổng Thể Theo Giai Đoạn

| Tiêu chí (Metrics) | Hiện tại (Lần đo 2) | Target Giai đoạn 1 (Tối ưu Pool & Cache) | Target Giai đoạn 2 (Scale 4 Instances - Production Ready) | Ngưỡng Báo động Đỏ (Failure Threshold) |
| :--- | :--- | :--- | :--- | :--- |
| **Sức tải đồng thời (CCU)** | 2,500 CCU | **3,000 CCU** | **5,000 CCU** | $\text{CCU} < 1,000$ |
| **Thông lượng (Throughput)** | ~263 req/s (peak 1,250) | **> 1,500 req/s** | **> 2,500 req/s** | $\text{RPS} < 500$ khi có tải |
| **Tỷ lệ thành công (Success Rate)** | 92.20% | **$\ge$ 99.90%** | **$\ge$ 99.99%** | $< 99.0\%$ |
| **Độ trễ $p_{50}$ (Trung vị)** | 4.59s (ở đỉnh tải) | **< 100ms** | **< 50ms** | $> 500\text{ms}$ |
| **Độ trễ $p_{95}$** | 18.12s (ở đỉnh tải) | **< 1.0s** | **< 300ms** | $> 2.0\text{s}$ |
| **Độ trễ $p_{99}$** | 21.4s | **< 2.0s** | **< 800ms** | $> 5.0\text{s}$ |
| **Postgres Active Conns** | 22 / 200 conns | **< 50 conns** | **< 80 conns** | $> 150\text{ conns}$ |
| **Postgres CPU** | 18.86% | **< 40%** | **< 50%** | $> 80\%$ |
| **Node.js Process CPU** | ~55% | **< 65%** | **< 70%** | $> 85\%$ |

---

### 3.2. Target SLA/SLO Theo Từng Nhóm API Nghiệp Vụ

Mỗi loại API có tính chất khác nhau, không thể áp dụng chung một chuẩn độ trễ:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        MA TRẬN TARGET THEO NHÓM API                    │
├──────────────────────────┬─────────────┬─────────────┬─────────────────┤
│ Nhóm Nghiệp Vụ           │ Latency p95 │ Success     │ Chiến lược CSDL │
├──────────────────────────┼─────────────┼─────────────┼─────────────────┤
│ 1. Catalog Read          │ < 150ms     │ 99.99%      │ Redis Cache 90% │
│ 2. Cart & Inventory Hold │ < 200ms     │ 99.99%      │ Redis Lua Script│
│ 3. Checkout & Place Order│ < 500ms     │ 99.95%      │ PgBouncer Trans │
│ 4. Order Status SSE      │ < 50ms      │ 99.99%      │ Unbuffered Nginx│
│ 5. Payment Webhooks      │ < 250ms     │ 100.00%     │ Idempotent Event│
└──────────────────────────┴─────────────┴─────────────┴─────────────────┘
```

#### Chi tiết từng nhóm:
1. **Nhóm Catalog & Danh mục (`GET /catalog/...`)**:
   * *Bản chất*: Chiếm 70–80% tổng traffic của sàn e-commerce.
   * *Target*: $p_{95} < \mathbf{150ms}$, Tỷ lệ thành công $99.99\%$.
   * *Giải pháp*: Cache tầng Nginx / Redis, không cho phép quá 10% query lọt xuống Postgres.
2. **Nhóm Giỏ hàng & Giữ hàng (`/cart/...`, `/inventory/hold`)**:
   * *Bản chất*: Yêu cầu tính nhất quán cao, tránh oversell (bán vượt tồn kho).
   * *Target*: $p_{95} < \mathbf{200ms}$, Tỷ lệ thành công $99.99\%$.
   * *Giải pháp*: Đã dùng Redis Lua Script nguyên tử ([ADR-0008](file:///e:/Career/Software_Engineer/Projects/Ecom/backend/ecom-api/specs/decisions/0008-hold-stock-atomically-in-redis-with-a-lua-script-instead-of-locking-a-postgres-row.md)).
3. **Nhóm Chốt đơn & Thanh toán (`POST /orders`, `/payments`)**:
   * *Bản chất*: Giao dịch tài chính, nhiều bước ghi dữ liệu bền vững.
   * *Target*: $p_{95} < \mathbf{500ms}$, Tỷ lệ thành công $\ge 99.95\%$.
   * *Giải pháp*: Transaction Pooling qua PgBouncer, outbox pattern ghi bất đồng bộ.
4. **Nhóm Luồng trạng thái đơn hàng (`GET /orders/:id/events` - SSE)**:
   * *Bản chất*: Server-Sent Events giữ kết nối dài hạn.
   * *Target*: $p_{95} < \mathbf{50ms}$ khi đẩy event, 0 dropped streams.
   * *Giải pháp*: `proxy_buffering off` trên Nginx và Redis Pub/Sub.

---

## PHẦN 4: CHECKLIST NGHIỆM THU HIỆU NĂNG CHO ĐỢT TEST TIẾP THEO

Khi chuẩn bị cho đợt đo Lần 3, cần hoàn thành checklist sau:
- [ ] Cập nhật file cấu hình `.env`: Nâng `DATABASE_POOL_MAX=300`, `DATABASE_POOL_CONNECTION_TIMEOUT_MS=10000`.
- [ ] Cấu hình Nginx upstream hỗ trợ 4 ports: `4000`, `4001`, `4002`, `4003`.
- [ ] Chạy migration hoặc SQL thêm GIN index cho bảng `Product` (`idx_products_name_trgm`).
- [ ] Khởi động đầy đủ 4 Node instances và kiểm tra định tuyến qua Nginx.
- [ ] Chạy Smoke test (10 VUs) xác nhận $p_{95} < 50\text{ms}$.
- [ ] Chạy Breakpoint Stress test (2,500 VUs $\to$ 3,000 VUs): Nghiệm thu tỷ lệ lỗi **$< 0.1\%$** và $p_{95} < \mathbf{1.5s}$.
