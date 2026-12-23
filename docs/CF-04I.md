# CF-04I · Đồng bộ nhân vật của Owner

Máy chủ xác thực thành viên đang hoạt động và đọc lựa chọn qua RPC `car_owner_choice` bằng JWT của chính kết nối. Tài khoản, ID thành viên, ghế điều khiển, mã nhân vật CAR và thực thể mô phỏng là các giá trị riêng biệt. Người chơi thường không có quyền đổi nhân vật CAR.

- Khung đầy đủ báo `carSwitch` cho Owner. Lệnh `carSwitch` đi qua kết nối hiện tại, dùng epoch, map, id, seat, seq, characterId và assetVersion. Máy chủ kiểm tra ghế, phiên, thứ tự, vai trò, giới hạn tần suất và trạng thái trò chuyện. Supabase kiểm tra lại quyền, trạng thái phát hành và phiên bản.
- Sau khi lưu thành công, máy chủ dừng hành trình, đưa pha về 0, đổi tên và mã CAR trên chính thực thể đang điều khiển rồi phát khung cho toàn phòng. `carResult` trả về seat, seq và ok. Khi mạng bị gián đoạn sau lúc ghi, lần xác thực kế tiếp đọc lựa chọn đã lưu.
- Các trường bổ sung ở chỉ số 19, 20, 21 của hàng nhân vật là ID CAR, phiên bản và tỉ lệ. Không truyền JWT hoặc mã tài khoản qua khung phòng. Không mở thêm WebSocket.
- Dùng tốc độ di chuyển, thời lượng từng clip, hệ số phát và tỉ lệ mặc định của CAR cho nhân vật mới. Quy tắc ICC chung và theo loại được áp dụng trước quy tắc `character:<id>` nếu ICC cung cấp. Arthur dùng quy tắc gốc `npc:NPC_001`. Máy chủ không ghi cấu hình ICC.

Kiểm tra riêng bằng `node --test --test-name-pattern=CF-04I test/server.test.mjs` với hai WebSocket nội bộ và Supabase mô phỏng. Phát hành qua nhánh main của dịch vụ Render đang có tại Singapore.
