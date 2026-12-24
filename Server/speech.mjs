import {randomUUID,randomInt} from 'node:crypto'

const segmenter=new Intl.Segmenter('vi',{granularity:'grapheme'})
const farewells=['Hẹn gặp lại nhé!','Mình đi trước đây.','Gặp lại sau nhé!']
function clean(value){
 if(typeof value!=='string'||!value.isWellFormed())return ''
 const text=value.normalize('NFC').replace(/\r\n?/g,'\n').replace(/\t/g,' ')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu,'')
  .replace(/\n{3,}/g,'\n\n').trim()
 if(!/[^\p{C}\p{M}\s]/u.test(text)||Buffer.byteLength(text)>760)return ''
 let n=0
 for(const part of segmenter.segment(text))if(++n>240)return ''
 return text
}

// Không lưu văn bản trong phòng. Chỉ giữ nhịp gửi và số thứ tự trong phiên.
export class Speech{
 rates=new Map()
 sweep(now){
  for(const [id,times] of this.rates)if(times.at(-1)<=now-5000)this.rates.delete(id)
 }
 constructor(room){this.room=room}
 handle(s,m,cmd,now){
  const room=this.room
  const fail=message=>room.tell(m,'problem',{message,seq:cmd.seq,meeting:s.id})
  if(cmd.op==='endChat'){
   this.deliver(s,m,farewells[randomInt(farewells.length)],true)
   room.close(s)
   return
  }
  const key=m===s.a?'lastA':'lastB'
  if(!Number.isSafeInteger(cmd.mid)||cmd.mid<=0||cmd.mid<=(s[key]||0))return fail('Mã tin không hợp lệ hoặc đã gửi.')
  s[key]=cmd.mid
  const text=clean(cmd.text)
  if(!text)return fail('Chưa gửi. Hãy nhập tối đa 240 ký tự và rút gọn nếu có nhiều emoji.')
  const recent=(this.rates.get(m.uid)||[]).filter(t=>now-t<5000)
  if(recent.length>=5)return fail('Chưa gửi. Tối đa 5 tin trong 5 giây.')
  this.rates.set(m.uid,[...recent,now])
  this.deliver(s,m,text,false,cmd.mid)
  this.room.spirit?.effect(m,'resident',s.id,(now-(s.chatStart??now))/1000)
 }
 deliver(s,m,text,final,mid){
  const {actor}=m
  const payload={speaker:actor.id,ticket:m.ticket,name:actor.displayName,text,final,messageId:randomUUID()}
  for(const listener of this.room.members.values()){
   if(!this.room.available(listener))continue
   const participant=listener===s.a||listener===s.b
   if(!participant&&dist(listener.actor.position,actor.position)>20)continue
   this.room.tell(listener,'speech',{...payload,...(participant?{meeting:s.id}:{}),...(listener===m?{mid}:{})})
  }
 }
}
