# NPC-4E3A · Báo cáo tách máy chủ Diary Island

**Ngày 22/12/2026 · Đã kiểm tra trên Windows. Chưa triển khai trên Render.**

## Xác định nguồn

Bản bàn giao `NPC-4E2-v2` chạy ở cổng 4173 là bản duy nhất trong hai thư mục NPC-4E2 dùng WebSocket và Supabase. Tệp `Start-4E2.ps1`, báo cáo thử nghiệm `Report/REPORT.md` và hồ sơ nguồn `NPC-4E3/Report/REPORT-A.md` cùng chỉ đến `Server/main.mjs` của bản này. Bản cổng 4213 dùng nhân vật giả lập, truyền NDJSON qua HTTP và nhận lệnh qua `/intent`.

Hai thư mục thử NPC-4E2 không có lịch sử Git. Dùng SHA-256 để xác định nội dung chính xác. Dấu tổng hợp của 12.381 tệp trong v2 và bản Public khớp với hồ sơ đóng gói NPC-4E3. Hồ sơ này xác định nguồn kỹ thuật đã dùng. Không tìm thấy biên bản duyệt riêng của Island Owner trong các tài liệu đã kiểm tra.

| Tệp nguồn hoặc mốc | SHA-256 hoặc mã commit |
| --- | --- |
| `Server/main.mjs` | `5570b5dda9b76f432f60cf84d7e7df1bd71c0e0c392d028f6cbfd5a6e258cb7f` |
| `Server/read.mjs` | `ba891d7e09e1f09629e401ceb7a23562f3a7de31e49b534eebac70e8ecd0c77c` |
| `Shared/world.mjs` | `2ffbbf196df2f82024bc7433b2f0290d5c7cfbc7f74446795ce170e48c54921c` |
| V2 và Public theo cách tính của 4E3 | `c1895759ecf5b6b1401f570ac71ba920f6ee36a132d27b5ab6e18025334a7ebd` |
| Bản Public NPC-4D, nhánh `main` sạch | `2ca1ed5d977e2e2a46ca1766dc96efd0e619f2ea` |

Trước khi tách, đã sao lưu toàn bộ 7.324 tệp, tổng cộng 851.433.233 byte, ra thư mục riêng trên ổ D ngoài kho Git. Sau khi tách, đã kiểm tra lại từng tệp của cả hai bản theo `SHA256SUMS.txt`. Dấu SHA-256 của chính danh sách này là `c48352fb516db9f8387cf1d2da0b2a9571fad18adcf4f8ee074f1337a274a027`.

Bản đóng gói NPC-4E3 cũ có kho Git cục bộ trên nhánh `main`, chưa có commit hoặc remote, bao gồm cả giao diện và giới hạn hai UID. Kho đích được clone riêng từ `dcthang03/diary-island-server`. Tại thời điểm clone, GitHub hiển thị kho công khai, nhánh mặc định `main`, chưa có commit. Hướng dẫn phát hành riêng tư của gói cũ không tương ứng với phạm vi công khai của kho này.

## Phần giữ lại và phần thay đổi

| Thành phần | Kết quả |
| --- | --- |
| `Server/main.mjs` | Giữ trạng thái phòng, xác thực, kiểm tra lệnh, thứ tự, bản đồ, tiếp quản, giữ chỗ và nhịp mô phỏng của v2. Loại bỏ máy chủ tệp tĩnh và các lệnh thử qua IPC. Tách nguồn của trang khỏi địa chỉ máy chủ. Bổ sung giới hạn năm kết nối chưa xác minh và xử lý dừng tiến trình. |
| `Server/read.mjs` | Giữ kiểm tra Supabase Auth, đảo, vai trò, thành viên, cư dân, nhân vật và danh sách truy vấn chỉ đọc. Dùng biến môi trường thay cho tệp chứa cấu hình dự án. Hỗ trợ danh sách UID tùy chọn. |
| `Shared/world.mjs` | Đọc thông số từ `Shared/characters.json`. Dữ liệu lấy từ `captain.json`, `RES_M001/atlas.json` và `RES_F001/atlas.json` dưới `Dev/WEB/assets/characters`. Không cần trang ảnh hoặc trình duyệt. |
| Lõi mô phỏng | Giữ nguyên từng byte 10 tệp gồm địa hình, cảnh, hình học, nhân vật, chuyển động, điều hướng và va chạm. Kịch bản thử được tách sang `test/fixtures`. |
| Phụ thuộc | Chuyển hai tệp npm lên thư mục gốc. Giữ `ws` 8.23.4 và `@supabase/supabase-js` 2.120.1. Cả 10 mục phụ thuộc trong tệp khóa khớp bản gốc. |
| Giao diện | Giao diện v2 dùng `/config.js`, `/island` và WebSocket cùng nguồn. Máy chủ riêng giữ `/island` và `/mp`. Các thay đổi cần thực hiện ở giao diện được ghi trong [hướng dẫn kết nối](../README.md#kết-nối-giao-diện). |

Máy chủ tính 30 bước mô phỏng mỗi giây, phát khoảng 10 khung mỗi giây khi di chuyển và cập nhật khi nhận lệnh. Giới hạn tổng cộng 32 kết nối, 8 KiB mỗi thông điệp và 512 KiB hàng đợi gửi. Mỗi người có một phiên điều khiển. Quyền được kiểm tra lại sau khoảng 55 giây, khi thay token và khi có tín hiệu thay đổi thành viên. Supabase không lưu vị trí di chuyển.

## Kết quả kiểm tra

| Kiểm tra | Kết quả |
| --- | --- |
| Cài đặt sạch | Đạt trên Windows với Node.js 26.15.0 và npm 11.21.3. Cài từ bộ nhớ đệm bằng `npm ci --offline`. Bản sao thử không có tệp `.env` hoặc thư mục phụ thuộc cũ. |
| Khởi động và dừng | `npm start` nhận cấu hình qua môi trường. Với dữ liệu giả lập, `/health` chuyển 503 → 200 sau khi dựng bản đồ. Đã gọi hàm xử lý SIGTERM trong tiến trình thử. |
| `npm test` | 22/22 bài đạt. Có thử cấu hình Render giả lập, nguồn bị từ chối, quyền truy cập, hai kết nối WebSocket, lệnh trùng, điều khiển, kết nối lại và Captain. |
| Lưới và chuyển động | 5/5 dấu lưới khớp trên 103.600 ô. Cả 14 tình huống khớp vị trí cuối, số cặp và khoảng cách gần nhất. Đã xét 2.109.000 cặp, khoảng cách tâm nhỏ nhất xấp xỉ 0,70203 m. |
| Supabase hiện tại | Đọc bản đồ công khai thành công, 14 nhà, phiên bản `861007539b8c87364b123112`. WebSocket cục bộ mở được. Không có khung người chơi trước khi đăng nhập trong lần quan sát ngắn. |
| Cấu hình Render | Đã phân tích cú pháp YAML trên máy. Có một dịch vụ web, Singapore, Free, nhánh `main`, tự động triển khai mã đã tắt. Chưa kiểm tra trên hạ tầng Render. |

## Giới hạn và bàn giao

Chưa thử hai tài khoản thật, chính sách RLS của từng tài khoản, điện thoại, Linux, TLS/WSS công khai hay mức tải thực trên Render Free. Không thay đổi trang chính, dữ liệu Supabase, SQL, RLS, DNS, R2 hoặc tường lửa. Không phát hành mã lên GitHub hoặc tạo dịch vụ Render trong lần chuẩn bị này.

Xem [hướng dẫn triển khai và kiểm tra sau triển khai](../README.md#chuẩn-bị-render). Khi cần đối chiếu hoặc phục hồi, dùng bản sao lưu ngoài kho Git, kiểm tra SHA-256 rồi khôi phục vào một thư mục trống riêng để giữ nguyên nguồn ban đầu.
