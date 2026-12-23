# Nhật ký thay đổi

## [CF-04J · Kiến trúc nhân vật hợp nhất](docs/CF-04J.md)

Tách ID mẫu, ID cá thể và phiên điều khiển. Áp dụng cấu hình theo cá thể, kiểm tra quyền Human và giữ giao thức cũ.

## [ICC-02A · 23/12/2026](docs/ICC-02A.md)

- Nhận quy tắc động tác từ ICC theo ID CAR, đọc vận tốc tuyệt đối và hệ số cũ, dùng mặc định của gói cho từng trường chưa đặt.

## [CF-04I · 23/12/2026](docs/CF-04I.md)

- Xác minh quyền đổi qua WebSocket, lưu bằng RPC và đồng bộ nhân vật trên cùng ghế điều khiển. Tách thông số CAR và ICC.

## CF-04 · 23/12/2026

- Giới hạn hoạt ảnh theo mô phỏng của máy chủ và chặn yêu cầu gán trực tiếp từ máy khách. Giữ nguyên dữ liệu truyền giữa phiên bản client và server hiện có.
