// Keep the original Vietnamese payload for older clients.
const messages={
 "too_far": "Hai bạn đã ở quá xa.",
 "left_scene": "Người kia đã rời cảnh hoặc đổi quyền điều khiển.",
 "greeting_delay": "Hãy đợi một lát trước khi chào lại.",
 "busy": "Người chơi đang bận.",
 "no_space": "Chưa có chỗ đứng phù hợp.",
 "declined": "chưa tiện trò chuyện.",
 "already_invited": "Bạn đã nhận lời chào.",
 "nearby": "Đã ở gần. Hãy chọn Xin chào.",
 "wait": "Hãy chờ một chút.",
 "chat_ended": "Chưa gửi. Cuộc trò chuyện đã kết thúc.",
 "meeting_ended": "Cuộc gặp đã kết thúc.",
 "greeting_cancelled": "Lời chào đã được hủy.",
 "meeting_cancelled": "Đã hủy gặp.",
 "stale_action": "Thao tác không còn phù hợp.",
 "moved": "Người chơi đã di chuyển.",
 "npc_busy": "NPC đang bận.",
 "quota": "Hạn mức hội thoại cũ đã hết.",
 "duplicate": "Tin nhắn này đã được xử lý hoặc đang chờ trả lời.",
 "unavailable": "NPC chưa được cấu hình hoặc phiên không còn hợp lệ.",
 "provider": "Chưa nhận đủ phản hồi từ OpenAI.",
 "cooldown": "NPC đang nghỉ giữa hai lượt. Vui lòng chờ rồi gửi lại.",
 "npc_rate": "Đã đạt giới hạn request/phút của NPC.",
 "connection_rate": "Đã đạt giới hạn request/phút của kết nối ICC.",
 "resident_daily": "Bạn đã đạt giới hạn request/ngày với NPC này.",
 "npc_daily": "NPC đã đạt giới hạn request/ngày.",
 "connection_daily": "Kết nối ICC đã đạt giới hạn request/ngày.",
 "pricing": "Model chưa có đơn giá hợp lệ hoặc đang tắt trong ICC.",
 "per_call": "Dự phòng vượt trần chi phí mỗi lượt của kết nối ICC.",
 "npc_budget": "Ngân sách ICC của NPC không đủ cho lượt mới.",
 "connection_budget": "Ngân sách kết nối ICC không đủ cho lượt mới.",
 "openai_quota": "OpenAI báo hết quota của dự án hoặc tài khoản.",
 "billing": "OpenAI từ chối vì tín dụng hoặc thiết lập thanh toán.",
 "api_key": "OpenAI từ chối API Key.",
 "model": "Không tìm thấy hoặc không được phép dùng Model ID trên OpenAI.",
 "provider_rate": "OpenAI đang giới hạn tốc độ yêu cầu.",
 "permission": "OpenAI từ chối quyền truy cập của dự án.",
 "bad_request": "OpenAI từ chối tham số yêu cầu.",
 "prompt_budget": "Prompt và ngữ cảnh vượt ngân sách token của model. ICC đã dừng trước khi gọi AI.",
 "incomplete": "Phản hồi OpenAI chưa hoàn tất.",
 "output_limit": "Phản hồi chạm giới hạn token đầu ra.",
 "timeout": "Hết thời gian chờ OpenAI.",
 "usage": "OpenAI chưa trả đủ dữ liệu token để tính phí.",
 "cancelled": "Đã hủy phản hồi.",
 "accounting": "Không thể ghi nhận usage của phản hồi.",
 "chat_denied": "Không có quyền hội thoại.",
 "interaction_locked": "Hãy kết thúc tương tác hiện tại.",
 "npc_route": "Không có đường đến gần NPC.",
 "session_end": "Phiên đã kết thúc.",
 "range": "Ngoài phạm vi trò chuyện.",
 "duplicate_text": "Tin nhắn trùng hoặc không hợp lệ.",
 "seat_changed": "Phiên điều khiển đã thay đổi.",
 "unreachable": "Không thể tới gần NPC.",
 "npc_position": "Chưa đến được vị trí hội thoại.",
 "goodbye": "Hẹn gặp lại nhé!",
 "bye": "Mình đi trước đây.",
 "later": "Gặp lại sau nhé!",
 "invalid_mid": "Mã tin không hợp lệ hoặc đã gửi.",
 "text_length": "Chưa gửi. Hãy nhập tối đa 240 ký tự và rút gọn nếu có nhiều emoji.",
 "text_rate": "Chưa gửi. Tối đa 5 tin trong 5 giây.",
 "peer_disconnected": "Người kia đã ngắt kết nối.",
 "character_changed": "Nhân vật đã thay đổi.",
 "authority_changed": "Quyền điều khiển vừa thay đổi.",
 "rechecking": "Đang xác minh lại quyền điều khiển.",
 "map_changed": "Bản đồ vừa thay đổi.",
 "wall_failed": "Không tải được tường.",
 "end_interaction": "Hãy kết thúc tương tác trước khi di chuyển.",
 "chat_ended_notice": "Hội thoại đã kết thúc."
}
const codes=new Map(Object.entries(messages).map(([key,text])=>[text,key]))
// Legacy adapters can still return localized diagnostic text. Keep those details in ICC.
const privateReasons=new Set(["provider","connection","connection_rate","npc_rate","npc_daily","connection_daily","quota","pricing","per_call","npc_budget","connection_budget","provider_budget","global_budget","openai_quota","billing","api_key","model","provider_rate","permission","bad_request","parameters","prompt_budget","incomplete","output_limit","timeout","usage","accounting","endpoint","discovery"])
for(const code of ['public_locked','public_unconfigured','npc_daily_token_limit','npc_monthly_token_limit',
 'npc_daily_budget_exceeded','npc_monthly_budget_exceeded'])privateReasons.add(code)
export function tagMessage(payload){
 if(payload.type!=='social'&&payload.type!=='npcTalk')return payload
 const code=codes.get(payload.message??(payload.final?payload.text:null))
 if(payload.type==='npcTalk'&&(privateReasons.has(code)||privateReasons.has(payload.code))){
  const safe={...payload,code:'npc_pause',message:'Chúng ta nói chuyện tiếp sau nhé.'}
  if(payload.final)safe.text=safe.message
  return safe
 }
 return code?{...payload,code}:payload
}
