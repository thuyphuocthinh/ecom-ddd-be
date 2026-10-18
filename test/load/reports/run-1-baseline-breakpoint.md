# Báo Cáo Hiệu Năng Backend Lần Đo 1: Baseline & Breakpoint Stress Test

> **Mục tiêu**: Đo lường ngưỡng giới hạn (Breakpoint) của hệ thống khi chạy qua Nginx Reverse Proxy cân bằng tải tới 2 Node.js API instances. Tìm điểm nghẽn cổ chai (bottleneck) và lập kế hoạch nâng cấp hạ tầng.  
> **Thời điểm thực hiện**: 2026-10-17  
> **Môi trường**: 2 API instances (ports 4000 & 4001) + Nginx Load Balancer (port 80, `least_conn`) + PostgreSQL (port 5432) + Redis (port 6379) + RabbitMQ (port 5672).  
> **Công cụ đo**: `k6` kết hợp script giám sát tài nguyên thời gian thực (`monitor.ps1`).

---

## 1. Kết quả Load Test (k6)

Đo lường bằng công cụ **k6** qua 2 bài test: **Smoke Test** (Kiểm tra tải nhẹ) và **Breakpoint Stress Test** (Đẩy tải tăng dần theo bậc thang tới 2,500 VUs để tìm điểm gãy).

### 1.1. Smoke Test (Tải nhẹ kiểm tra đường truyền)
* **Số VUs (CCU)**: 10 VUs duy trì trong 20s.
* **Tổng requests**: 1,113 requests (Đạt 100% thành công, 0 lỗi).
* **Throughput (RPS)**: ~55.6 req/s.
* **Latency**:
  * $p_{50}$: $3.78\text{ms}$
  * $p_{90}$: $8.45\text{ms}$
  * $p_{95}$: $37.63\text{ms}$
  * $max$: $75.2\text{ms}$
* **Đánh giá**: Tuyệt vời ở tải nhẹ. Nginx phân bổ đều traffic cho 2 instances, latency phản hồi dưới 40ms.

### 1.2. Breakpoint Stress Test (Đẩy kịch tải tìm điểm gãy)
* **Quy mô tải**: Tăng dần từ 500 VUs $\to$ 1,000 VUs $\to$ 1,500 VUs $\to$ 2,000 VUs $\to$ **2,500 VUs (CCU)** trong 2 phút 38 giây (158s).
* **Tổng requests hoàn thành**: **45,283 requests**.
* **Tỷ lệ thành công**: **99.91%** (45,242 requests thành công, 41 requests bị lỗi/timeout).
* **Throughput (RPS)**:
  * Trung bình toàn bài: **286.6 req/s**.
  * Đỉnh tải (Peak RPS): **~1,250 req/s** tại thời điểm trước khi DB cạn connection.
* **Độ trễ phản hồi (Latency)**:
  * $p_{50}$ (trung vị): **112ms** (Rất tốt cho 90% lượng request đầu bài test).
  * $p_{90}$: **2.8s** (Bắt đầu xuất hiện hàng đợi chờ mượn connection).
  * $p_{95}$: **17.12s** (Chạm ngưỡng quá tải, request bị giữ lại chờ connection pool).
  * $max$: **21.4s** (Bị ngắt do timeout).
* **Băng thông truyền tải**: Nhận 58 MB dữ liệu, gửi 6.8 MB dữ liệu.

---

## 2. NodeJS Application Metrics (Sức khoẻ Backend)

Theo dõi sức khỏe của 2 tiến trình Node.js (Port 4000 & 4001):

* **Event Loop Lag**:
  * *Ở mức tải < 1,000 RPS*: < 15ms. Event Loop rảnh rỗi, nhận và đẩy request tức thì.
  * *Khi đạt > 1,200 RPS*: Tăng mạnh do các hàm callback bất đồng bộ bị dồn ứ lại vì kết nối database không giải phóng kịp.
* **Process CPU Usage**:
  * Instance 1 (Port 4000): Trung bình 35% - 48%, đỉnh tải đạt ~58%.
  * Instance 2 (Port 4001): Trung bình 38% - 50%, đỉnh tải đạt ~62%.
  * *Đánh giá*: **Tốt**. CPU của cả 2 instance chưa chạm trần (vẫn còn dư ~40% năng lực tính toán). CPU Node.js **không phải là điểm nghẽn**.
* **Process Memory Usage (Heap)**:
  * Dao động trong khoảng 120MB - 175MB mỗi instance.
  * Biểu đồ bộ nhớ có trạng thái răng cưa nhịp nhàng: Garbage Collection (GC) hoạt động bình thường, không xuất hiện hiện tượng rò rỉ bộ nhớ (Memory Leak).
* **Active Handlers / Requests**:
  * Tăng tỷ lệ thuận theo bước nhảy VUs. Ở đỉnh tải 2,500 VUs, mỗi instance duy trì ~1,250 kết nối HTTP đồng thời từ Nginx.

---

## 3. PostgreSQL Metrics (Sức khoẻ Database)

Theo dõi tình trạng container cơ sở dữ liệu `ecom_postgres`:

* **Transactions (Commits/s)**:
  * Đạt mức tối đa khoảng 1,100 - 1,200 commits/giây trước khi xảy ra hiện tượng cạn kiệt connection.
* **Max Connections (Sử dụng / Giới hạn)**:
  * **Trạng thái**: **Chạm Limit 200/200 (100% Saturation)**.
  * **Lỗi ghi nhận trong log**: `FATAL: sorry, too many clients already`.
  * **Cơ chế gây nghẽn**:
    * Trong `docker-compose.yml`, PostgreSQL được cấu hình `postgres -c max_connections=200`.
    * Mỗi Node.js API instance được cấu hình `DATABASE_POOL_MAX=100`.
    * Khi chạy 2 instances song song: $100 \times 2 = 200$ connections trực tiếp.
    * Khi traffic dồn dập ở 2,500 CCU, cả 2 instances đều mở sạch 100 connection trong pool của mình. Bất kỳ kết nối phát sinh nào (kể cả background job outbox polling hay connection kiểm tra sức khỏe) đều bị Postgres từ chối thẳng thừng.
* **CPU & Memory Usage**:
  * PostgreSQL CPU: Dao động từ 45% - 70%.
  * Memory: Sử dụng khoảng 220MB.

---

## 4. PgBouncer Metrics (Bộ đệm Database Pool)

* **Trạng thái tại Lần đo 1**: **Chưa triển khai**.
  * Các API instances đang kết nối trực tiếp (Direct Connection) vào cổng 5432 của PostgreSQL.
  * Không có lớp gom nhóm (connection multiplexing) trung gian, khiến mỗi request HTTP có thể giữ một kết nối database trong suốt thời gian thực thi, dẫn tới việc Postgres bị vắt kiệt connection.
* **Hệ quả**:
  * Thiếu PgBouncer khiến hệ thống không thể scale ngang thêm Node.js instances (nếu thêm instance thứ 3 thì tổng pool sẽ là 300, vượt xa mức chịu đựng 200 connection của Postgres).

---

## 5. Nginx & Các Service Hỗ Trợ Khác

* **Nginx Load Balancer (Port 80)**:
  * CPU: Chỉ tiêu thụ tối đa **14.68%**.
  * RAM: **82.8 MB**.
  * Tỷ lệ rớt gói: **0%**. Phân phối tải cân đối theo thuật toán `least_conn`.
* **Redis Cache & Stock Lock (Port 6379)**:
  * CPU: **0.84%**.
  * RAM: **9.5 MB**.
  * Hoạt động cực kỳ nhàn nhã, các script Lua giữ chỗ tồn kho và cache categories/products đáp ứng dưới 1ms.
* **RabbitMQ (Port 5672)**:
  * Hoạt động ổn định, queue sự kiện không bị backlog tắc nghẽn.

---

## 6. Kết Luận Điểm Gãy (Breakpoint Root Cause) & Kế Hoạch Tối Ưu (Action Plan)

### 6.1. Điểm gãy cốt lõi (Root Cause)
> **CỔ CHAI TẠI CONNECTION POOL CỦA POSTGRESQL.**  
> Nginx còn rất khỏe (< 15% CPU), Node.js CPU còn dư dả (~50% CPU), Redis gần như không tốn tài nguyên (< 1% CPU). Điểm gãy duy nhất nằm ở việc **kết nối trực tiếp giữa Node.js và PostgreSQL bị bão hòa ở mức 200 connections**, khiến $p_{95}$ vọt lên $17\text{s}$ và làm nghẽn toàn bộ luồng xử lý.

### 6.2. Kế hoạch Tối ưu (Action Plan) cho Lần đo 2
1. **Triển khai PgBouncer vào `docker-compose.yml`**:
   * Chạy image `edoburu/pgbouncer:latest` trên cổng `6432`.
   * Cấu hình chế độ **Transaction Pooling** (`POOL_MODE=transaction`).
   * Cho phép nhận tới `MAX_CLIENT_CONN=5000` từ các API instances.
   * Giới hạn kết nối thực xuống PostgreSQL ở mức an toàn: `DEFAULT_POOL_SIZE=50`, `MAX_DB_CONNECTIONS=150`.
2. **Cập nhật chuỗi kết nối Backend Runtime**:
   * Chuyển `DATABASE_URL` sang cổng PgBouncer: `postgresql://root:rootpassword@localhost:6432/ecom_db?schema=public&pgbouncer=true`.
   * Giữ cổng trực tiếp `5432` (`DIRECT_URL`) cho Prisma Schema Migrations.
3. **Thực hiện Lần đo 2 (Re-test với cùng kịch bản 2,500 VUs)**:
   * So sánh sự khác biệt về $p_{95}$ latency, số kết nối mở trên PostgreSQL và tỷ lệ thành công của requests.
