# Thử tải 5.000 người dùng cùng lúc (k6)

Bộ kịch bản trả lời hai câu hỏi khác nhau, nên có hai mô hình:

| Câu hỏi | Kịch bản | Mô hình |
|---|---|---|
| Có chịu được 5.000 người online không, người dùng cảm nhận ra sao? | `ccu-5000.js` | **đóng**: số người cố định, mỗi người làm một việc, nghĩ, làm tiếp |
| Gãy ở đâu, trần là bao nhiêu? | `ladder.js` | **mở**: khách đến với tốc độ cố định, hệ thống chậm thì hàng đợi dài ra |
| Đặt đơn chịu được bao nhiêu, có bán lố không? | `checkout-and-flash.js` | mở, đặt đơn kèm khách duyệt web chạy nền |

## Mô hình 5.000 người

| Nhóm | Số người | Làm gì | Nghỉ giữa hai lần |
|---|---:|---|---|
| Khách (`guests`) | 4.000 | xem trang chủ, tìm kiếm, danh mục, sắp xếp giá, trang sản phẩm; mỗi trang tải 1 đến 2 request cùng lúc | 5 đến 9 giây |
| Xem tài khoản (`accounts`) | 600 | hồ sơ, danh sách đơn, đếm theo trạng thái, địa chỉ, chi tiết một đơn | 15 đến 25 giây |
| Giỏ hàng (`carts`) | 300 | xem giỏ, thêm hàng, thỉnh thoảng làm trống | 15 đến 25 giây |
| Thanh toán (`checkouts`) | 100 | thêm hàng, đặt đơn (20% trả online rồi mở thanh toán, 5% bấm đặt lại cùng khóa, 3% hủy), xem đơn | 55 đến 65 giây (giới hạn API là 10 đơn mỗi phút mỗi người) |

Tải xấp xỉ: khách 4.000 ÷ 7 giây ≈ 570 lượt xem trang mỗi giây (khoảng 1.100 request), cộng các nhóm đăng nhập khoảng 140 request: **tổng khoảng 1.250 request mỗi giây** ở 100% mô hình. Số request mỗi lượt xem là ước lượng; số thật nằm trong báo cáo ("requests per second (real)"). Muốn đổi, dùng `-e GUEST_THINK=5,9`, `-e SCALE=0.7` (nhân số người), `-e GUESTS=...` và các biến tương tự (xem đầu `lib.js`).

Dữ liệu duyệt web theo phân bố Zipf (vài sản phẩm, từ khóa, danh mục được xem rất nhiều), không chọn đều: tỉ lệ trúng cache vì thế giống thật hơn. `-e ZIPF=0` để chọn đều, `-e ZIPF=1.2` để dồn mạnh hơn.

## Chuẩn bị (luôn trên BẢN SAO của database, không bao giờ trên `ecom_db`)

Dựng bản sao, vhost RabbitMQ, 4 backend (cổng 4000 đến 4003) và Nginx như trong `../README.md`. Với PgBouncer đi kèm bản sao, xem `test/load/reports/run-4-ceiling-4-backends.md`. Sau đó:

```bash
USERS=3000 node load-test/prepare.mjs        # 3.000 người dùng thử kèm token (hiệu lực 3 giờ; chạy lại nếu quá hạn)
node load-test/ccu/prepare-catalog.mjs       # đọc sản phẩm, danh mục, từ khóa từ API đang chạy -> catalog.json
```

Cần ít nhất 1.520 người dùng (1.000 cho nhóm xem tài khoản, 500 cho nhóm giỏ, phần còn lại cho thanh toán và flash sale); khuyến nghị 3.000.

Kho hàng của bản sao phải đủ cho các đơn của bài test (mỗi SKU còn rất nhiều), trừ sản phẩm flash sale, được đặt riêng bằng `verify.mjs flash-reset`.

## Chạy

Mở một cửa sổ riêng để đo từng tầng (Ctrl+C khi xong). Mỗi dòng mất khoảng 10 đến 15 giây:

```powershell
powershell -File load-test/ccu/sample-resources.ps1 -Out load-test/ccu/results/resources.csv
```

Rồi, từ thư mục `ecom-api`:

```bash
# 1. 5.000 người online: 3 phút tăng, 2 phút khởi động (không tính), 15 phút đo
k6 run load-test/ccu/ccu-5000.js

# 2. Bậc thang 30%, 60%, 100%, 120%, 150% của mô hình, mỗi bậc 5 phút: tìm trần
k6 run load-test/ccu/ladder.js

# 3. Ghi: đặt đơn ổn định, bậc thang đơn mỗi giây, flash sale 500 người
k6 run -e PROFILE=steady load-test/ccu/checkout-and-flash.js
k6 run -e PROFILE=ladder -e ORDER_STEPS=2,5,10,20,40 load-test/ccu/checkout-and-flash.js
node load-test/ccu/verify.mjs flash-reset 50
k6 run -e PROFILE=flash -e FLASH_USERS=500 -e RUN_ID=f1 load-test/ccu/checkout-and-flash.js
node load-test/ccu/verify.mjs flash-check 50 f1

# 4. Chạy lâu ở 70%: rò bộ nhớ, cạn kết nối, cache hết hạn hàng loạt
k6 run -e SCALE=0.7 -e STEADY_MIN=60 load-test/ccu/ccu-5000.js

# Sau mỗi bài có ghi (số phút = thời gian bài test chạy)
node load-test/ccu/verify.mjs after-run 30
```

Kiểm tra nhanh kịch bản chạy được (khoảng 1 phút):
`k6 run -e GUESTS=100 -e ACCOUNTS=20 -e CARTS=10 -e CHECKOUTS=5 -e CHECKOUT_THINK=8,12 -e RAMP_MIN=0.2 -e WARMUP_MIN=0.1 -e STEADY_MIN=0.7 load-test/ccu/ccu-5000.js`

Báo cáo của k6 tự lưu vào `results/<tên>-<RUN_ID>.md` và `.json` (git bỏ qua).

## Ngưỡng đạt (sửa trong `LIMITS`, `lib.js`)

| Chỉ số | Ngưỡng |
|---|---|
| Request đọc (trang danh sách, sản phẩm, giỏ, đơn) | p95 dưới 500 ms, p99 dưới 1,5 giây |
| Request ghi (giỏ, đơn, thanh toán) | p95 dưới 1 giây, p99 dưới 2,5 giây |
| Request "xấu" (`bad_request`) | dưới 1% |
| Bị giới hạn tần suất (429) | đúng 0: nếu có 429 thì bài test sai, không phải hệ thống |

**Request "xấu"** là request lỗi 5xx hoặc không có trả lời, lỗi 4xx ngoài dự kiến (409 hết hàng là bình thường), **hoặc chậm hơn 2 giây** (`-e SLOW_MS=...`). Cách đếm này cố ý: báo cáo lần 3 từng đạt ngưỡng lỗi vì chỉ đếm 5xx, trong khi p95 là 11,5 giây.

Với `ccu-5000.js`, ngưỡng chỉ tính trong giai đoạn đo (`phase:steady`); với `ladder.js`, báo cáo ghi từng bậc là `held` hay `BROKEN`. **Trần = bậc cao nhất còn `held` và không có request bị bỏ** (`dropped iterations`).

Tự dừng khi quá 20% request xấu (sau 2 phút đo hoặc 90 giây của bậc thang), để không đẩy máy vô ích.

## Đọc kết quả

1. `results/*.md`: bảng từng bậc, từng endpoint, từng loại đọc/ghi.
2. `results/resources.csv`: CPU từng tầng. Backend Node chạm khoảng 100% (một nhân) trước các tầng khác là nút thắt (như ở lần 4). Cột đáng nhìn: `node_*`, `pgbouncer_clients_waiting` (khác 0 là cổ chai kết nối), `pg_transactions_per_s` (gần với truy vấn mỗi giây), `redis_hit_rate_pct`, `rabbitmq_waiting` (hàng đợi thật; `rabbitmq_delayed` là các thông điệp hoãn 15 phút của mỗi đơn, tăng theo số đơn là bình thường), `outbox_waiting`.
3. `verify.mjs`: không bán lố, không có hai đơn cùng khóa, kho không âm, outbox xả hết và độ trễ của nó.

## Điều kiện để số liệu đáng tin

- **Chạy k6 trên máy khác** với backend và Docker. Trên cùng một máy, k6 chiếm 40 đến 290% của một nhân và tranh tài nguyên với chính hệ thống đang đo. 5.000 người ảo cần nhiều bộ nhớ (vài GB); nếu thiếu, thêm `--compatibility-mode=base`.
- **Linux, cấu hình giống production, không qua Docker Desktop.** Ở lần 4, đi qua Nginx trong Docker Desktop trên Windows làm mỗi request tốn thêm khoảng 2,4 ms CPU phía Node.
- **Database có khối lượng dữ liệu giống thật** (bản sao hiện có khoảng 3.000 sản phẩm); chỉ mục và cache chỉ lộ vấn đề ở dữ liệu lớn.
- Lặp ít nhất 3 lần và lấy trung vị; mỗi lần chỉ đổi một thứ so với bản gốc.
- API duyệt web bị giới hạn trang 20 (50 mỗi trang, tối đa 1.000 sản phẩm theo số trang), nên kịch bản chỉ xem các trang đầu.

## Chưa có

- **Đăng nhập** (`POST /auth/login`): API giới hạn 5 lần mỗi 15 phút mỗi IP và băm mật khẩu rất tốn CPU; cần một bài riêng với tài khoản có mật khẩu và nới giới hạn trong môi trường thử.
- Độ trễ vòng lặp sự kiện và bộ nhớ của từng backend (cần thêm đo trong ứng dụng).
- Thử lỗi: tắt một backend, khởi động lại Redis, tắt RabbitMQ lúc đang chạy.
