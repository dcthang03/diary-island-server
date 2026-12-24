# ICC-NPC-04 · Máy chủ Diary Island

## Quyền điều khiển

Supabase Auth, tư cách thành viên và car_my_instance quyết định tài khoản, cá thể Human, phiên bản quyền và mẫu CAR. Chỉ một kết nối được điều khiển cá thể này trong phòng. Kết nối lại dùng cùng instanceId. Lệnh take chỉ chuyển ghế giữa hai cửa sổ của cùng tài khoản. Máy chủ từ chối carSwitch, ID cá thể lạ và mọi lệnh điều khiển NPC qua ghế cư dân. NPC do NPC Registry khởi tạo và không tính vào số người trực tuyến.

Cổng POST /npc-control yêu cầu nguồn ICC, JWT, npc_command_guard và phiên bản NPC hiện tại. MANUAL và quyền lệnh HYBRID chỉ có hiệu lực tại cổng quản trị. SCRIPTED dùng kịch bản. Khi thiếu kịch bản hoặc AI, NPC đứng yên đến khi có lệnh hợp lệ. Không gọi AI theo nhịp mô phỏng.

## Talk và tính riêng tư

WebSocket giữ giao thức NPC-4J, bổ sung npcTalk. Trình duyệt chỉ yêu cầu start, say, cancel hoặc end. Máy chủ xác minh ghế, loại điều khiển, quyền thử nghiệm, trạng thái, bản đồ, vị trí và đường đi. Trình tự là IDLE → APPROACHING → CONVERSATION_REQUEST → CONVERSATION_ACCEPTED → CONVERSATION_ACTIVE → CONVERSATION_ENDING → IDLE. Khi đổi ghế, mất kết nối, hết hạn hoặc rời tương tác, máy chủ giải phóng NPC.

Máy chủ chuyển một vé ngẫu nhiên đến npc-ai kèm phiên cư dân. Sau xác thực, Edge đổi vé tại POST /npc-ticket trong 16 giây. Vé chỉ dùng một lần, gắn với tài khoản và phiên. Phòng xác nhận lại quyền và khoảng cách. Máy chủ gửi câu chào, nội dung trả lời, lỗi và trạng thái riêng cho ghế tham gia. Khung chung chỉ có thông tin mô phỏng, cờ sẵn sàng và bận. Bộ vé đặt trong bộ nhớ tiến trình phòng. Nếu mở rộng nhiều máy chủ, cần định tuyến callback về đúng phòng.

Theo dõi /health với ready, npcRegistry, npcTalk. Xem [hướng dẫn ICC](https://github.com/dcthang03/island-control-center/blob/main/docs/ICC-NPC-04.md) để cấu hình khóa, hạn mức và chính sách lưu trữ.

## ICC-NPC-04A

Khi `/health` có `npcPrompt: 1`, phòng nhận biết lỗi `prompt_budget` cho cả mở đầu lẫn trả lời. Phòng báo riêng cho người đang Talk và không tự thử lại. Chủ đảo có thể kiểm tra mức dự phòng của model tại **Global NPC Behaviour Rules → Preview Final System Prompt**. Bộ ghép, lịch sử và bản sao prompt nằm ở Supabase. Không gửi chỉ dẫn hệ thống qua WebSocket.
