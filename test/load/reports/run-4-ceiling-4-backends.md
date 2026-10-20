# Lần 4: Trần chịu tải của cụm 4 backend + Nginx + PgBouncer + Redis

Ngày đo: 19/10/2026. Một máy duy nhất (Windows, 16 nhân, 15,7 GB RAM) chạy cả k6, Docker và 4 backend, nên số liệu là trần **của máy này**, không phải của hạ tầng thật.

## Kết luận

**Trần bền vững khoảng 500 đến 600 request mỗi giây** (đọc danh mục, tìm kiếm, trang sản phẩm; thêm khoảng 3% người mua hàng). Mỗi backend gánh khoảng 130 đến 150 request mỗi giây.

Nghẽn ở **CPU của Node.js**: mỗi backend là một tiến trình chạy trên một nhân, và chạm gần 100% của nhân đó ở bước 700 request mỗi giây. Các tầng còn lại đều rảnh.

| Bước (mục tiêu đọc/giây) | Thực tế (request/giây) | p95 | Lỗi 5xx / không trả lời | Kết quả |
|---:|---:|---:|---:|---|
| 300 | 289 | 51 ms | 0,00% | đạt |
| 500 | 507 | 78 ms (một lần chậm 5 giây) | 0,01% | đạt, sát trần |
| 700 | 660 | 7,1 giây | 0,55% | **gãy**: hàng đợi dài ra |
| 850 | 605 | 14,9 giây | 17,2% | k6 tự dừng (vượt 5% lỗi) |

Lần đo đầu (200, 500, 1.000) cho cùng kết luận: 500 đạt, 1.000 gãy (18,6% lỗi).

## CPU từng tầng (phần trăm của MỘT nhân)

| Tầng | Bước 300 | Bước 500 | Bước 700 (gãy) |
|---|---:|---:|---:|
| Mỗi backend Node (4 cái) | 55 đến 68% | 70 đến 88% | **90 đến 105%** |
| Nginx | 14% | 20% | 22 đến 28% |
| PgBouncer | 9% | 13% | 15 đến 17% |
| PostgreSQL | 30% | 45% | 55 đến 120% |
| Redis | 7% | 10% | 9 đến 11% |
| RabbitMQ | 4% | 5% | 1 đến 2% |
| k6 | 40% | 45% | 55 đến 290% (lúc gãy) |

Kết nối vật lý vào Postgres giữ ổn định ở 55 đến 57. Không còn lỗi cạn kết nối như lần 1. Máy còn dư nhiều nhân (4 backend dùng khoảng 4 trong 16 nhân), nên đây không phải giới hạn của máy.

## Vì sao mỗi backend chỉ gánh được khoảng 150 request mỗi giây

Đo "mili-giây CPU Node cho mỗi request" bằng 150 request/giây vào từng endpoint riêng, qua Nginx:

| Endpoint | CPU Node mỗi request |
|---|---:|
| Trang sản phẩm (cố định / ngẫu nhiên) | 5,8 / 6,7 ms |
| Danh mục | 6,0 ms |
| Tìm kiếm (cố định / ngẫu nhiên) | 6,3 / 6,5 ms |
| Facets | 6,4 ms |
| Sắp xếp theo giá | 8,3 ms |
| Danh mục con (theo categoryId) | 10,4 ms |
| Sản phẩm mới nhất (`?limit=20`) | 13,3 ms |

1.000 ms chia 6,5 ms ≈ 150 request mỗi giây cho mỗi nhân, nhân 4 backend ≈ 600: khớp với chỗ hệ thống gãy.

Điều đáng chú ý: **ngay cả một request đọc từ cache cũng tốn khoảng 6 ms**, và việc cache hay không (tìm kiếm cố định so với ngẫu nhiên) gần như không đổi con số. Chi phí nằm ở phần xử lý chung của mỗi request, không phải ở truy vấn.

So với nền tảng (cùng máy, 150 request/giây, đo CPU của tiến trình Node):

| Phép đo | CPU mỗi request |
|---|---:|
| Máy chủ Node trơn (chỉ trả `{"data":[]}`) | 0,63 ms |
| Backend, đường không tồn tại (đi hết chuỗi Nest, trả 404) | 1,69 ms |
| Backend, gọi **thẳng** cổng 4000: danh mục / sản phẩm | 3,55 / 3,78 ms |
| Backend, gọi **qua Nginx** (Docker): danh mục / sản phẩm | 6,0 / 5,8 ms |

Hai điều rút ra: (1) đi qua Nginx trong Docker Desktop làm mỗi request tốn thêm khoảng 2,4 ms CPU phía Node (gói tin đi qua lớp NAT của Docker trên Windows, và phần ghi socket nằm trong CPU của Node), nên con số 600 request/giây phần nào là đặc điểm của môi trường này; (2) bản thân ứng dụng tốn khoảng 3,5 ms, gấp 5 lần Node trơn, nên vẫn còn chỗ tối ưu. Chưa đo trần khi gọi thẳng 4 backend không qua Nginx.

Đã thử và loại trừ: tắt hẳn log từng request (2 dòng mỗi request) chỉ giảm khoảng 1 ms (6,0 xuống 4,9 ms), nên log không phải thủ phạm chính.

CPU profile của một backend (30 giây, tải đọc hỗn hợp) cho thấy chi phí rải đều, không có một hàm nào vượt trội:
- ghi socket (`writev`, `writeUtf8String`, `writeBuffer`): khoảng 12% thời gian bận;
- Prisma: khoảng 14% (còn truy vấn dù đã có cache);
- `JSON.stringify` của Express: khoảng 2,6%;
- gói `bind` của `nestjs-cls` trong chuỗi interceptor (kích hoạt cảnh báo `deprecate` của Node mỗi request): khoảng 3%;
- `createPublicKey` mỗi lần xác thực JWT (`jsonwebtoken`): khoảng 1%.

Profile có lẫn thời gian khởi động (nạp module), nên các tỉ lệ trên chỉ là mức ước lượng.

## Cách chạy lại

Xem `load-test/README.md` để dựng bản sao database. Với PgBouncer thứ hai trỏ vào bản sao:

```bash
docker run -d --name ecom_pgbouncer_load --network ecom-api_default -p 6434:6434 \
  -e DB_USER=root -e DB_PASSWORD=rootpassword -e DB_HOST=postgres -e DB_PORT=5432 -e DB_NAME=ecom_load \
  -e POOL_MODE=transaction -e MAX_CLIENT_CONN=5000 -e DEFAULT_POOL_SIZE=50 -e MIN_POOL_SIZE=10 \
  -e RESERVE_POOL_SIZE=10 -e MAX_DB_CONNECTIONS=150 -e IGNORE_STARTUP_PARAMETERS=extra_float_digits \
  -e AUTH_TYPE=scram-sha-256 -e ADMIN_USERS=root,postgres -e LISTEN_PORT=6434 edoburu/pgbouncer:latest
USERS=2500 node load-test/prepare.mjs
# Bốn backend (cổng 4000 đến 4003) với DATABASE_URL=...:6434/ecom_load, REDIS_DB=2, RABBITMQ_URL=...5672/load
k6 run test/load/breakpoint-stress-test.js
```

Kịch bản đã sửa so với lần 3: mỗi request đăng nhập là một người dùng khác nhau (không dùng chung một token admin), dùng đúng địa chỉ của người dùng thử, coi 409 (hết hàng) là bình thường, đếm riêng 429, tự dừng khi quá 5% request lỗi, và in số liệu từng bước.

## Còn thiếu

- Chưa chạy lại `load-test/scenario.js` ở profile `load` và `stress` trên cụm này; bài tìm trần ở trên thay thế phần "tải tăng dần".
- Chưa thử tăng số backend (Nginx đang cố định 4 upstream): nếu Node là nghẽn thì 8 backend sẽ lên cao hơn, đến khi Postgres (đang 50 đến 120% một nhân ở 700 request mỗi giây) hoặc máy chạm trần.
- Chưa đo trên Linux. Con số "5.000 CCU" ở lần 3 chỉ đo một endpoint tìm kiếm có cache và không so sánh được với con số này.
