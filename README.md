# Diary Island Server

## [CF-04J · Kiến trúc nhân vật hợp nhất](docs/CF-04J.md)

Tách ID mẫu, ID cá thể và phiên điều khiển. Áp dụng cấu hình theo cá thể, kiểm tra quyền Human và giữ giao thức cũ.

## CF-04 · Đồng bộ hoạt ảnh

[Quy tắc máy chủ](Server/car.mjs) loại các trường điều khiển hoạt ảnh do máy khách tự gửi. Máy chủ kiểm tra quyền thành viên, ghế điều khiển và lệnh trò chơi theo cơ chế hiện hữu. Tên hoạt ảnh và pha trong gói tin lấy từ trạng thái mô phỏng đã xác thực của nhân vật. Động tác mới trong CAR chỉ là tài nguyên. Muốn sử dụng trong trò chơi cần có luật gameplay và quyền tương ứng. Định dạng gói tin được giữ nguyên.

Máy chủ nhiều người chơi của Diary Island, giai đoạn **NPC-4E3A**. Một tiến trình Node.js quản lý một phòng trong RAM. Máy chủ xác minh người chơi qua Supabase, tính đường đi và va chạm, rồi đồng bộ trạng thái qua WebSocket. Giao diện và tài nguyên đồ họa được triển khai riêng.

- [Kiểm tra mã nguồn và kết quả thử nghiệm](docs/NPC-4E3A.md)
- [Cấu hình dịch vụ Render](render.yaml)
- [Kho GitHub của dự án](https://github.com/dcthang03/diary-island-server)

## Chạy trên máy cá nhân

Dùng Node.js 26.15.0 như trong `.node-version`. Chạy các lệnh sau từ thư mục gốc của bản clone. Bộ kiểm tra dùng dữ liệu giả lập và không cần kết nối Supabase.

```powershell
npm.cmd ci
npm.cmd test
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
```

Điền cấu hình còn trống trong `.env`, giữ tệp này ngoài Git. Khi chạy trên máy đã có cấu hình, dùng `npm.cmd start`. Xem [trạng thái máy chủ](http://127.0.0.1:8080/health). Nhấn Ctrl+C để dừng.

| Biến | Cách điền |
| --- | --- |
| `PORT` | Mặc định 8080 trên máy cá nhân. Render tự cấp cổng. |
| `SUPABASE_URL` | URL HTTPS của dự án Diary Island hiện tại ở Tokyo. |
| `SUPABASE_PUBLISHABLE_KEY` | Khóa công khai có tiền tố `sb_publishable_` của cùng dự án. Không dùng khóa quản trị. |
| `ALLOWED_ORIGINS` | Danh sách nguồn của **trang web** được phép gọi máy chủ, phân cách bằng dấu phẩy. Mỗi giá trị gồm giao thức, tên miền và cổng nếu cần. Ví dụ trên máy là `http://127.0.0.1:4173`. Render chỉ nhận nguồn HTTPS. Không dùng ký tự đại diện hoặc đường dẫn. |
| `MP_ALLOWED_USER_IDS` | Tùy chọn. Điền các UID của Supabase Auth, phân cách bằng dấu phẩy, để giới hạn đợt thử. Khi bỏ trống, mọi thành viên đáp ứng kiểm tra quyền của NPC-4E2-v2 đều có thể tham gia. |

## Kết nối giao diện

| Địa chỉ | Ý nghĩa |
| --- | --- |
| `GET /health`, `GET /healthz` | Trả 200 và `{"ready":true,"version":"NPC-4E3A"}` khi đã có bản đồ. Trả 503 trong lúc tải hoặc khi không đọc được bản đồ. |
| `GET /island` | Trả `version`, năm giá trị `signature` và dữ liệu công khai `houses`. Trình duyệt dùng yêu cầu GET đơn giản, không đính kèm token. |
| `/mp` | Điểm kết nối WebSocket. Dùng `ws://127.0.0.1:8080/mp` khi thử trên máy và `wss://<tên-dịch-vụ>.onrender.com/mp` khi chạy trên Render. |

Đường dẫn `/` trả 404 theo thiết kế. Máy chủ không phục vụ HTML, ảnh, JavaScript của giao diện hoặc `/config.js`.

Bản web NPC-4E2-v2 cũ trỏ về máy chủ cùng nguồn. Để tích hợp một bản web riêng, cần cấu hình URL API và URL WebSocket tại giao diện, cấp cấu hình Supabase công khai cho SDK phía trình duyệt, đổi đường dẫn trong `js/app.js` và `js/characters/crowd/link.js`, đồng thời cho phép các địa chỉ HTTPS/WSS tương ứng trong `connect-src` của trang. Đặt nguồn thực của trang vào `ALLOWED_ORIGINS`. Bản web gốc chưa được chỉnh sửa.

1. Tải `/island`, dựng lưới và kiểm tra chữ ký hình học. Đăng nhập bằng Supabase Auth ở trình duyệt.
2. Mở `/mp`. Trong 15 giây đầu, gửi `{"op":"auth","token":"<access_token>"}`. Không đặt token trong URL. Mật khẩu và refresh token thuộc về SDK trên trình duyệt.
3. Máy chủ xác minh người dùng, thành viên và nhân vật. Khi nhận `{"type":"map","map":"<version>"}`, kiểm tra phiên bản. Tải lại bản đồ nếu khác, sau đó gửi `{"op":"ready","map":"<version>"}`.
4. Đợi `frame` đầy đủ. Các lệnh `point`, `door`, `confirm`, `cancel`, `wall` và `take` mang theo `epoch`, `map`, `seat`, `id` lấy từ `own` và `seq` tăng từ 1. Lệnh xác nhận và hủy còn cần `cmd` và `rev` hiện tại. Gửi `sync` khi thiếu khung, `auth` khi đổi token và `logout` khi rời phòng.
5. Khi ngắt kết nối, máy chủ dừng nhân vật và giữ chỗ 10 giây. Kết nối lại cần xác minh và đồng bộ từ đầu. Vị trí tạm mất khi tiến trình dừng.

## Chuẩn bị Render

[Blueprint](https://render.com/docs/blueprint-spec) ở gốc kho khai báo một Web Service Node.js tên `diary-island-server`, nhánh `main`, vùng Singapore, gói Free, không tự động triển khai mã mới. Dùng một tiến trình và một phiên bản dịch vụ để tránh chia người chơi thành nhiều phòng độc lập.

1. Trước khi đưa mã lên GitHub, kiểm tra phạm vi công khai của kho, danh sách tệp và việc loại trừ `.env`. Sau khi nhánh `main` trên GitHub đã có mã được duyệt, chọn **New → Blueprint** trên Render và kết nối đúng kho `dcthang03/diary-island-server`.
2. Dùng `render.yaml` ở thư mục gốc. Kiểm tra lệnh cài `npm ci`, lệnh chạy `npm start`, đường dẫn kiểm tra `/health`, vùng và gói dịch vụ. Nhập ba biến đánh dấu `sync: false` trực tiếp trên Render. Nếu chỉ thử với hai người, đặt thêm `MP_ALLOWED_USER_IDS` cho hai UID trước khi mở phòng.
3. [Render cấp các biến môi trường của dịch vụ](https://render.com/docs/environment-variables). Máy chủ dùng `RENDER=true`, `RENDER_EXTERNAL_URL` và lắng nghe `0.0.0.0` trên `PORT`. Không tạo cơ sở dữ liệu mới. Dùng tên miền mặc định do Render cấp.
4. Sau khi được phép triển khai, kiểm tra HTTPS `/health`, `/island` và [WSS](https://render.com/docs/websocket) `/mp` từ đúng nguồn trang. Thử hai tài khoản riêng trên hai mạng, thao tác di chuyển, mất kết nối và đăng nhập lại. Kiểm tra quyền Supabase và đối chiếu bản đồ trước khi mở rộng nhóm thử.
5. [Gói Free](https://render.com/docs/free) có thể tạm nghỉ sau 15 phút không nhận lưu lượng. Lần kết nối sau có thể phải chờ khởi động. Khi cần ngừng thử, tạm dừng dịch vụ trên Render. Nếu có bản triển khai ổn định trước đó, có thể quay về bản đó.

Cấu hình Render không tự đưa mã lên GitHub, không tạo dịch vụ và không chuyển hướng trang Diary Island đang hoạt động.
