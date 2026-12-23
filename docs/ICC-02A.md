# ICC-02A · Thông số vận hành theo động tác

Máy chủ đọc từ RPC `icc_runtime` hiện có. Vẫn chỉ nhận dữ liệu cấu hình của Supabase. Không nhận tốc độ hoặc mã nhân vật tùy ý từ client.

- `movementSpeed` là vận tốc tuyệt đối, đơn vị m/s. `movement` giữ nghĩa hệ số tương đối của ICC-01. Tại một phạm vi mỗi quy tắc chỉ dùng một trong hai.
- `playback` là hệ số tốc độ phát độc lập. Khi không có ghi đè, dùng thông số mặc định trên gói CAR. Nếu chưa có gói, dùng thông số mô phỏng cũ.
- Đọc khóa `character:<id>` theo đúng ID CAR. Giữ khóa `npc:NPC_001` của thuyền trưởng và cấu hình theo thành viên. Bản chỉnh sửa không ghi vào Supabase.
- Bộ đọc hỗ trợ khóa động tác do CAR xuất bản. Mô phỏng hiện tại vẫn điều khiển Idle, Walk và Run. Không di chuyển thực thể trong trạng thái Idle.

Kiểm tra riêng bằng `node --test test/settings.test.mjs`. Nhánh main tự triển khai lên dịch vụ Render hiện có.
