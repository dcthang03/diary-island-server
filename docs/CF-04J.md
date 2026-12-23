# CF-04J · Kiến trúc nhân vật hợp nhất

Quy ước chính thức cho Diary Island, World Island và các đảo mới trên máy tính. Mỗi đảo dùng cùng hợp đồng nhận dạng, phân quyền và tải tài nguyên. Bản triển khai hiện tại dùng dữ liệu của Diary Island.

| Mã | Nơi quản lý | Điều được giữ nguyên |
| --- | --- | --- |
| `characterId` | CAR | Mẫu hình ảnh, bộ xương, avatar, động tác và lịch sử phiên bản |
| `instanceId` | Máy chủ và bảng riêng của đảo | Một cá thể sử dụng một mẫu tại một thời điểm. Nhiều cá thể có thể dùng cùng mẫu |
| `userId` | Supabase Auth và tư cách thành viên | Tài khoản, vai trò, nhà, tài sản, Star, Shell và nhật ký |
| `id`, `seat` | Phiên Multiplayer | Mã thực thể trong phòng và quyền của phiên đang điều khiển. Máy chủ cấp lại ghế khi đổi chủ thể |

Tên của cư dân lấy từ hồ sơ hiện có. Tên hiển thị của Owner khi đổi mẫu tiếp tục theo CF-04I. Tọa độ, hướng, pha hoạt ảnh và hành trình thuộc cá thể đang được mô phỏng. Không dùng mã mẫu làm khóa tài sản hoặc khóa người chơi. Máy chủ không gửi mã tài khoản và mã thành viên trong khung mô phỏng.

## Quyền và tài nguyên

Chỉ Island Owner đang hoạt động được quản trị CAR và ICC. Việc đọc một mẫu tuân theo phạm vi công bố, tư cách thành viên và RLS. Một mẫu đã tải không cấp quyền điều khiển. Trường `characterType` được giữ để đọc dữ liệu và nhận gói cũ. Danh mục và việc cấp quyền vận hành dùng ID cùng dữ liệu đã xác thực.

Mỗi cá thể có một phương thức điều khiển. Với **Human**, chỉ một phiên đã xác thực được phát lệnh. **AI** và **Script** dành cho bộ điều khiển tương lai. Cả hai đang giữ cá thể đứng yên như **None**. Khi đổi phương thức, máy chủ dừng hành trình, thu hồi ghế cũ và kiểm tra lại quyền. Chuyển về Human khôi phục khả năng nhận lệnh từ phiên đủ quyền.

`car_catalog` và `car_revisions` là nguồn duy nhất để nhận diện tài nguyên. Động tác mới tương thích được liệt kê tự động. Hành vi trong game vẫn cần luật điều khiển tương ứng. Chỉ Owner ở chế độ Human có quyền đổi mẫu qua CF-04I. Hai mẫu cũ dùng định dạng atlas Diary đã được đăng ký với `ownerSelectable=false` để giữ nguyên danh sách chuyển đổi được hỗ trợ. Cư dân mới được máy chủ cấp một trong các mẫu khởi tạo đang bật theo mã thành viên. Các hồ sơ đã cấp được giữ nguyên.

## Cấu hình

Mỗi trường kế thừa từ mặc định của CAR, thiết lập toàn đảo, nhóm cũ nếu có, mẫu và cá thể. Quy tắc theo động tác được áp dụng sau các thiết lập chung. Tốc độ di chuyển tính theo m/s, tốc độ phát là hệ số độc lập và tỷ lệ hiển thị áp dụng cho cả cá thể. Các hệ số di chuyển đã lưu được giữ nguyên cách quy đổi. Động tác Idle không phát sinh di chuyển.

Mã `character:npc_001` ánh xạ tới dòng `npc:NPC_001` và mã `instance:<uuid>` ánh xạ tới dòng theo thành viên tương ứng. Việc đọc, lưu hoặc gỡ một giá trị không nhân đôi quy tắc hay sửa lịch sử. Thay đổi mẫu không mang quy tắc riêng của người này sang người khác.

## Multiplayer Server

Auth và `my_residence` kiểm tra tài khoản cùng tư cách thành viên. `car_my_instance` cấp mô tả cá thể cho chính phiên đó. `icc_runtime` chỉ cung cấp quy tắc riêng khi có phiên phù hợp. Máy chủ kiểm tra ghế, epoch, bản đồ, số thứ tự và quyền Human trước khi di chuyển, tương tác, đổi mẫu hay nhận ghế. Không nhận trường điều khiển, phiên bản quyền hoặc tốc độ do client tự khai báo. `car_owner_choice` kiểm tra lại ở Tokyo trong giao dịch ghi.

Khung mạng giữ mảng `people` và vị trí trường cũ. Trường bổ sung `instances[id]` chứa `instanceId`, `characterId` và `controller`. Tên, vị trí, trạng thái, hướng và tốc độ tiếp tục ở `people`. Ô thuyền trưởng tại cảng được tái sử dụng khi Owner kết nối. Khi trống, ô này có phương thức None trong vòng đời mô phỏng. Mã atlas cũ vẫn dùng để chọn số khung mô phỏng và điểm xuất hiện.

Thông báo thay đổi đi qua kênh hiện có. Chỉ dùng thông báo để yêu cầu đọc lại từ Supabase. Khi phiên bản quyền cũ hơn phiên bản ICC đã nhận, máy chủ tạm từ chối lệnh cho đến khi xác minh lại.
