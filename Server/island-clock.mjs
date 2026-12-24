// Thời gian thế giới không điều khiển bộ mô phỏng, phiên đăng nhập hoặc hạn mức.
import {LightSchedule} from './light-schedule.mjs'
const dayMs=86400000
const timezone='Asia/Ho_Chi_Minh'
const civilDate=new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'})
const presets=['dawn','sun','dusk','moon']
const integer=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max

export function validateClock(row,island){
 const {islandId,realAnchorAt,gameAnchorMs,realHoursPerGameDay,paused,lightingMode,
   lightingOverride,starts,transitionDuration,revision,updatedAt}=row??{}
 if(!island||islandId!==island||!integer(realAnchorAt,1)||!integer(gameAnchorMs)||
   ![1,2,3,4,5,6,8,12,24].includes(realHoursPerGameDay)||typeof paused!=='boolean'||
   !(lightingMode==='AUTO'&&lightingOverride===null||lightingMode==='MANUAL'&&presets.includes(lightingOverride))||
   !Array.isArray(starts)||starts.length!==4||!starts.every((n,i)=>integer(n,0,1439)&&(!i||n>starts[i-1]))||
   !integer(transitionDuration,0,30)||!integer(revision,1)||!integer(updatedAt,1))throw Error('island-clock')
 return {islandId,realAnchorAt,gameAnchorMs,realHoursPerGameDay,paused,lightingMode:"AUTO",lightingOverride:null,
   starts:[...starts],transitionDuration,revision,updatedAt}
}

export function islandTime(c,serverTime){
 const multiplier=24/c.realHoursPerGameDay
 const gameTotalMs=Math.max(0,c.gameAnchorMs+(c.paused?0:Math.floor((serverTime-c.realAnchorAt)*24/c.realHoursPerGameDay)))
 const minuteOfDay=Math.floor(gameTotalMs%dayMs/60000)
 const index=c.starts.findLastIndex(start=>start<=minuteOfDay)
 return {gameTotalMs,multiplier,day:1+Math.floor(gameTotalMs/dayMs),hour:Math.floor(minuteOfDay/60),
  minute:minuteOfDay%60,second:Math.floor(gameTotalMs/1000)%60,light:presets.at(index)}
}

export class IslandClock {
 current=null
 busy=false
 pending=false
 stopped=false
 constructor(island,read,changed,now=Date.now){
  Object.assign(this,{island,read,changed,now})
  this.schedule=new LightSchedule(island)
  this.window=this.schedule.at(now())
 }
 snapshot(serverTime=this.now()){
  if(!this.current)return undefined
  return {...this.current,serverTime,light:this.schedule.at(serverTime),timezone,localDate:civilDate.format(serverTime),gameTotalMs:islandTime(this.current,serverTime).gameTotalMs}
 }
 forPeer(peer,ms,full){
  if(!this.current)return
  const light=this.schedule.at(ms)
  if(!full&&peer.clockRevision===this.current.revision&&peer.lightWindow===light?.windowId)return
  peer.clockRevision=this.current.revision
  peer.lightWindow=light?.windowId
  return this.snapshot(ms)
 }
 // Realtime chỉ báo cần đọc lại, không tin cấu hình do client phát lên kênh công khai.
 hint(){
  if(this.stopped||this.timer)return
  this.timer=setTimeout(()=>{this.timer=null;void this.refresh()},Math.max(180,(this.lastRead??0)+2500-this.now()))
 }
 poll(now){
  if(this.stopped)return
  const window=this.schedule.at(now)
  if(window?.windowId!==this.window?.windowId){this.window=window;this.changed()}
  if(now-(this.lastRead??0)>=45000&&!this.busy)void this.refresh()
 }
 async refresh(){
  if(this.stopped)return
  if(this.busy){this.pending=true;return}
  this.busy=true
  this.lastRead=this.now()
  try{
   const next=validateClock(await this.read(),this.island)
   if(this.stopped||next.revision<=(this.current?.revision??0))return
   this.current=next
   this.changed()
  }catch{
   // Chưa có RPC hoặc mất kết nối. Không tạo mốc cục bộ thay thế.
  }finally{
   this.busy=false
   if(this.pending){this.pending=false;this.hint()}
  }
 }
 stop(){this.stopped=true;clearTimeout(this.timer)}
}
