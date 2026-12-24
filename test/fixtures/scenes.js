import {Traffic,HZ} from '../../Shared/crowd/traffic.js'
import {makeCaptain,onDeck,spawn} from '../../Shared/captain.js?v=152ecce989dafaff'
import {CharacterEntity,IdleController} from '../../Shared/character.js?v=013605594ba1a8c5'

export const titles={
 meet:'Hai người gặp nhau',demo:'01 · B đổi đích và hủy',wide:'02 · Chặn ở đường rộng',narrow:'02 · Chặn ở ngõ hẹp',
 head:'03 · Chạy đối đầu',pass:'03 · Vượt người đi bộ',cross:'03 · Bốn hướng giao nhau',line:'03 · Đoàn qua ngõ',bay:'03 · Lùi nhường lối',
 door:'04 · Cùng đến cửa',cancel:'05 · Hủy và quay lại',exit:'05 · Người chắn rời đi',depth:'06 · Trước và sau bến',busy:'08 · Giờ cao điểm',free:'Tự do trên đảo'
}
const names=['An','Bình','Chi','Duy','Hà','Linh','Khoa','Mây','Nam','Nga','Phúc','Quỳnh','Sơn','Thảo','Uy','Vy','Vũ','Yến','Lâm','Diệp','Hải','Như','Khôi','My','Đức','Oanh','Thiện','Mai','Long','Lan','Bảo','Minh','Tuấn','Hương','Huy','Thanh','Tùng','Hạnh','Vinh','Ánh','Tú','Trang','Hiếu','Nhi','Hùng','Tâm','Văn','Thư','Quân','Hồng']
const deck=(x,y)=>onDeck([x,y])
const wide=x=>deck(x,61)
export const first=wide(-7),other=deck(20,37)
const alley=y=>[entries[9].road.segments[0].path[0][0],y]
const field=(x,y)=>deck(x,y)
const dock=i=>field(-103+(i%11)*19,-106+Math.floor(i/11)*11)
const approach=(s,i=9)=>{const [d,e]=entries[i].road.segments[0].path;return plus(d,unit(minus(e,d)),s)}
export class Scene extends Traffic{
 // Replay the NPC-4E2 reference clips at their original speeds. Gameplay
 // clicks and HUD-03 tests use the real default in Traffic.request.
 request(a,p,options={}){
  if(options.byClick||options.pace)return super.request(a,p,options)
  const route=this.grid.plan(a.position,p,!options.site)
  const long=route&&Math.max(dist(a.position,p),dist(a.position,route.goal),route.length)>12+1e-8
  return super.request(a,p,{...options,pace:long?'run':'walk'})
 }
 constructor(engine,nav,epoch,mode,count){
  super(nav,epoch)
  this.engine=engine;this.mode=mode;this.count=count
  this.random=randGen(4401)
  this.tasks=[]
  const captain=makeCaptain(0,engine.homeBank.atlas)
  captain.rank=99;engine.bind(captain)
  this.spawn(captain,[spawn])
  const at=[wide(-37),wide(-67)],commands=[]
  this.focus=wide(-26);this.scale=28
  const go=(i,p,site=null)=>commands.push([i,p,site])
  if(mode==='wide')go(1,first)
  if(mode==='head'){at[0]=wide(15);go(0,at[1]);go(1,at[0])}
  if(mode==='pass'){at[0]=wide(-31);go(0,wide(11));go(1,wide(26))}
  if(mode==='narrow'||mode==='cancel'||mode==='exit'||mode==='line'||mode==='door'){
   this.focus=alley(43);this.scale=26
   if(mode==='line'||mode==='door'){
    for(let i=0;i<Math.min(8,count);i++){
     at[i]=approach(1.5+1.25*i)
     go(i,mode==='line'?alley(47.6+i*.77):nav.door(entries[9]),mode==='door'?entries[9]:null)
    }
   }else{
    at[0]=alley(44);at[1]=alley(36)
    go(1,alley(52))
    if(mode==='exit'){at[2]=at[0];at[0]=alley(49);at[0][0]+=1.1}
   }
  }
  if(mode==='bay'){
   this.focus=alley(43);this.scale=26
   at[0]=alley(36);at[1]=alley(51)
   go(0,alley(52));go(1,nav.door(entries[9]),entries[9])
  }
  if(mode==='cross'){
   // Four arms at the junction of the main road and the p4/p6 branches.
   const a=entries[5].road.segments.at(-1).path,b=entries[3].road.segments.at(-1).path
   const axis=unit(minus(b.at(-1),a.at(-1)))
   this.focus=mid(a.at(-1),b.at(-1));this.scale=23
   at[0]=plus(this.focus,axis,-10);at[1]=plus(this.focus,axis,10)
   at[2]=entries[5].parcel.accessPoint;at[3]=entries[3].parcel.accessPoint
   go(0,at[1]);go(1,at[0]);go(2,at[3]);go(3,at[2])
  }
  if(mode==='depth'){
   at[0]=deck(-42,67);at[1]=deck(-36,57)
   this.focus=deck(1,8);this.scale=9
   go(0,deck(64,67));go(1,deck(72,57))
  }
  if(mode==='busy'){
   this.focus=deck(-10,-75);this.scale=10
   at[0]=dock(0);at[1]=dock(1)
  }
  if(mode==='free'){at[0]=deck(-7,47);at[1]=deck(14,55)}
  const fallback=Array.from({length:90},(_,i)=>field(-106+(i%15)*13,-106+Math.floor(i/15)*9))
  for(let i=0;i<count;i++){
   const id=i<2?'AB'[i]:'R'+String(i+1).padStart(2,'0'),sheet=engine.banks.get(i%2?'RES_F001':'RES_M001').atlas
   const a=new CharacterEntity({id,type:'resident',displayName:(i<2?id+' · ':'')+names[i],height:1.75,
    position:at[i]||dock(i),direction:i===1?6:10},new IdleController(),sheet)
   engine.bind(a);a.rank=i;a.idle(i*.31)
   a.auto=mode==='busy'||(i>1&&!at[i])||mode==='free'&&i===1
   a.due=2+i*3;a.visits=0
   this.spawn(a,[a.position,...fallback])
  }
  for(const [i,p,site] of commands)this.request(this.people[i],p,{accept:true,site})
  const [A,B]=this.people
  if(mode==='meet'||mode==='demo')this.request(B,first)
  if(mode==='demo'){
   this.after(B,2,()=>this.request(B,other))
   this.after(B,4,()=>this.stop(B))
   this.after(B,5.5,()=>this.request(B,first))
   this.after(B,7.5,()=>this.confirm(B))
  }
  if(mode==='cancel'){
   this.after(B,5,()=>this.stop(B))
   this.after(B,6,()=>this.request(B,alley(36)))
  }
  if(mode==='exit'){
   const blocker=this.people[2]
   this.after(blocker,5,()=>this.remove(blocker))
  }
  if(mode==='depth'){
   for(const a of [A,B]){
    a.tour=[deck(-15,-73),at[a.rank]]
   }
  }
  if(mode==='free'){
   for(const i of [2,3,4]){
    const a=this.people[i]
    a.tour=[deck(10+i*3,40+i*3),deck(-60,61),deck(62,57)]
    a.auto=false
   }
  }
  this.away=alley(49.5);this.away[0]+=1.13
 }
 after(a,seconds,fn){this.tasks.push({a,at:this.tick+Math.round(seconds*HZ),fn})}
 take(a){this.tasks=this.tasks.filter(t=>t.a!==a);a.auto=false;a.tour=null}
 bot(a){
  if(a.trip){
   if(a.trip.pending&&this.tick>=a.due)this.confirm(a)
   return
  }
  if(a.tour?.length){
   const goal=a.tour.shift()
   if(this.mode==='free'&&!a.tour.length)a.auto=true
   this.request(a,goal,{accept:true})
   return
  }
  if(!a.auto||this.tick<a.due)return
  if(a.rest){a.rest=false;a.due=this.tick+25+Math.floor(66*this.random());return}
  // Some residents use the curved public road to visit an actual building.
  const visit=this.mode!=='busy'&&a.rank%9===3&&a.visits%3===1
  const site=visit?entries[(a.rank+3*a.visits)%entries.length]:null
  let p
  if(site)p=this.nav.door(site)
  else if(a.visits%3===0){
   const dir=a.position[0]<deck(0,0)[0]?1:-1
   p=plus(a.position,[dir,0],4+this.random()*6)
  }else p=field(-106+this.random()*197,-106+this.random()*51)
  if(!p||!this.nav.walkable(p)||dist(p,a.position)<=3){a.due=this.tick+24;a.visits++;return}
  a.visits++;a.rest=true;a.due=this.tick+20+Math.floor(this.random()*32)
  this.request(a,p,{site})
 }
 step(){
  for(const task of this.tasks)if(task.at===this.tick)task.fn()
  if(this.tasks.length)this.tasks=this.tasks.filter(t=>t.at>this.tick)
  for(const a of this.people)if(a.auto||a.tour)this.bot(a)
  super.step()
 }
}