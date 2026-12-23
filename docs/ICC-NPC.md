# ICC-NPC · Máy chủ Diary Island

Máy chủ đọc npc_runtime bằng JWT thành viên, kiểm tra phiên bản đảo và CAR rồi đối chiếu cá thể trong phòng theo NPC ID. Tái sử dụng đối tượng Captain cho NPC cũ. Owner có ghế điều khiển theo tài khoản. Chỉ kết nối người chơi được tính online. Khi chưa có migration, giữ cơ chế cũ.

POST /npc-control từ https://control.rivebase.com yêu cầu JWT Owner, phiên bản hồ sơ và chế độ MANUAL hoặc HYBRID đã tiếp quản. Lệnh đi qua npc_command_guard, World, lưới di chuyển và ActionRoom. WebSocket người chơi không cấp quyền thay đổi NPC.

SCRIPTED chạy theo bước. AI_AUTONOMOUS và HYBRID chỉ gọi npc-ai khi có Owner trong phòng và đã bật đủ cấu hình. Không truyền khóa nhà cung cấp qua máy chủ phòng. Chỉ chọn waypoint và động tác được cho phép. Talk và Interact chưa khả dụng. Quyền mới hủy lệnh cũ. Không có tiến trình AI nền khi vắng người chơi.

Khung NPC-4J giữ nguyên mảng people, bổ sung thuộc tính trong instances và npcProfiles khi có thay đổi. Cấu hình riêng áp dụng sau các quy tắc ICC. Dùng [hướng dẫn ICC](https://github.com/dcthang03/island-control-center/blob/main/docs/ICC-NPC.md) cho migration, giới hạn và vận hành.
