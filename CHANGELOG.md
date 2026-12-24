## CLOCK-02 · 24/12/2026

Dùng mốc serverTime của CLOCK-01 cho ngày thực tại Asia/Ho_Chi_Minh. Snapshot chỉ công bố múi giờ và ngày dương, giữ dữ liệu sự kiện riêng ở Tokyo. /health báo clock=2.

## ICC-NPC-05 · 24/12/2026

Multiplayer đọc quyền riêng bằng JWT, xác minh lại trước khi giữ chỗ, nhận cập nhật qua npc_changed và kiểm tra định kỳ khi Talk đang mở. Giữ ràng buộc ghế Human, khoảng cách, phiên và vé dùng một lần. /health có npcAccess=1 và npcTalk=4.

# Nhật ký thay đổi

## ICC-NPC-03 · 24/12/2026

Bỏ tên hiển thị khỏi vé mở Talk. Gửi địa điểm theo máy chủ khi mở và tiếp tục hội thoại. Ký ức riêng và tên gọi không được phát qua phòng. Giữ HUD-02, xác thực chủ thể và quyền điều khiển hiện có.

## ICC-NPC-04L · 23/12/2026

Thêm kiểm tra vị trí trên LaneGrid, lưu Current/Home/Spawn bằng vé một lần, chờ hết Talk trước khi di chuyển. Phục hồi hội thoại khi kết nối lại đúng ghế và truyền ngữ cảnh thật cho lời mở đầu.

## [ICC-NPC-04A–I · 23/12/2026](docs/ICC-NPC.md)

Cố định cá thể theo tài khoản và chặn đổi mẫu, điều khiển NPC hoặc cư dân khác qua WebSocket. Quản lý đường tiếp cận, khoảng cách, phiên Talk, hủy và tin nhắn riêng. Dừng gọi AI nền. Lệnh ICC giữ cổng xác thực riêng.

## [ICC-NPC · 23/12/2026](docs/ICC-NPC.md)

Đồng bộ NPC theo đảo với CAR và ICC, tách ghế tài khoản khỏi NPC khi có sổ đăng ký. Bổ sung lệnh Owner, kịch bản và đề xuất AI có giới hạn qua World và ActionRoom hiện tại.

## [CF-04J · Kiến trúc nhân vật hợp nhất](docs/CF-04J.md)

Tách ID mẫu, ID cá thể và phiên điều khiển. Áp dụng cấu hình theo cá thể, kiểm tra quyền Human và giữ giao thức cũ.

## [ICC-02A · 23/12/2026](docs/ICC-02A.md)

- Nhận quy tắc động tác từ ICC theo ID CAR, đọc vận tốc tuyệt đối và hệ số cũ, dùng mặc định của gói cho từng trường chưa đặt.

## [CF-04I · 23/12/2026](docs/CF-04I.md)

- Xác minh quyền đổi qua WebSocket, lưu bằng RPC và đồng bộ nhân vật trên cùng ghế điều khiển. Tách thông số CAR và ICC.

## CF-04 · 23/12/2026

- Giới hạn hoạt ảnh theo mô phỏng của máy chủ và chặn yêu cầu gán trực tiếp từ máy khách. Giữ nguyên dữ liệu truyền giữa phiên bản client và server hiện có.
