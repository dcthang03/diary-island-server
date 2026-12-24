import {banks} from '../Shared/world.mjs'
import {captainMotion} from '../Shared/motion.js'

const common = ['global','type:npc','type:resident','npc:NPC_001']
const activities = ['idle','walk','run']
const valid = (n, min, max) => Number.isFinite(n) && n >= min && n <= max &&
  Math.abs(n*20 - Math.round(n*20)) < 1e-8

// Dữ liệu đến từ RPC chỉ đọc, tuyệt đối không dùng giá trị trong gói điều khiển.
export function validateSettings(data, island, member) {
  if (!data || data.island !== island || !Number.isSafeInteger(data.version) || data.version < 0 ||
      typeof data.hasMembers !== 'boolean' || !Array.isArray(data.rules)) throw Error('settings')
  const rules = new Map()
  for (const row of data.rules) {
    const {target,activity,movement,movementSpeed,playback}=row
    const character=typeof target==='string'&&/^character:[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(target)
    const absolute=movementSpeed!==undefined
    const key = (target==='npc:NPC_001'?'character:npc_001':target)+'|'+activity
    if ((!common.includes(target) && !(member && target === 'member:'+member) && !character) ||
        typeof activity!=='string' || (activity!==''&&!/^[a-z][a-z0-9_]{0,95}$/.test(activity)) || rules.has(key) ||
        (absolute&&((!character&&target!=='npc:NPC_001'&&!(member&&target==='member:'+member))||!activity||movement!==undefined||
          !Number.isFinite(movementSpeed)||movementSpeed<0||movementSpeed>30||
          (movementSpeed===0&&['walk','run'].includes(activity)))) ||
        (movement !== undefined && (activity === 'idle' || !valid(movement,.1,5))) ||
        (playback !== undefined && !valid(playback,.25,3)) ||
        (row.characterScale!==undefined&&(!Number.isFinite(row.characterScale)||row.characterScale<=0||row.characterScale>10)) ||
        (!absolute && movement === undefined && playback === undefined && row.characterScale===undefined)) throw Error('rule')
    rules.set(key,row)
  }
  return {rules, legacyScopes:data.legacyScopes??{},version:data.version, hasMembers:data.hasMembers}
}

// Các gói CAR có thể bổ sung động tác ngoài những trạng thái di chuyển của mô phỏng.
export function resolveAction(actor,snapshot,id,activity){
  const car=actor.car
  const cid=car?.characterId??(actor.appearanceId==='NPC_001'?'npc_001':actor.appearanceId)
  const legacy=cid==='npc_001'
  const saved=snapshot.legacyScopes?.[cid]
  const group=['type:npc','type:resident'].includes(saved)?saved:
    !car&&!snapshot.legacyScopes?.[cid]?(legacy?'type:npc':'type:resident'):undefined
  const targets=['global',group,'character:'+cid,id&&'member:'+id].filter(Boolean)
  const base=banks.get(actor.appearanceId)?.atlas.motion??captainMotion
  const clip=car?.animations.find(a=>a.animationKey===activity)
  const standard=base[activity+'Speed']
  const speed=clip?.defaultMovementSpeed
  const moving=activity==='walk'||activity==='run'
  const fallback=Number.isFinite(speed)&&speed>=0&&(!moving||speed>0)?speed:standard??0
  let movementSpeed=fallback, playback=clip?.defaultAnimationPlaybackSpeed
  let scale=car?.metadata?.characterScale
  if(!Number.isFinite(scale)||scale<=0||scale>10)scale=base.visualScale
  for(const task of ['',activity])for(const target of targets){
    const row=snapshot.rules.get(target+'|'+task)
    if(!row)continue
    if(row.movementSpeed!=null)movementSpeed=row.movementSpeed
    else if(row.movement!=null)movementSpeed=(legacy&&standard!=null?standard:fallback)*row.movement
    playback=row.playback??playback
    scale=row.characterScale??scale
  }
  const local=actor.npc?.controls
  const patch=local&&Object.hasOwn(local,activity)?local[activity]:null
  movementSpeed=clip?.metadata?.action?.stationary?0:patch?.movementSpeed??movementSpeed
  playback=patch?.playback??playback
  scale=local?.['@model']?.characterScale??scale
  return {movementSpeed,animationPlaybackSpeed:playback,scale,clip}
}

export function applySpirit(actor,band){
  actor.spiritBand=band
  if(!actor.baseMotion)return
  const m=actor.baseMotion
  actor.motion=band?{...m,walkSpeed:m.walkSpeed*band.speed,runSpeed:m.runSpeed*band.speed}:m
  actor.animationFps={...actor.baseFps}
  if(band)for(const key of activities)actor.animationFps[key]=(actor.baseFps[key]??actor.atlas.fps)*band.playback
}

export function configure(actor,snapshot,id){
  const base=banks.get(actor.appearanceId)?.atlas.motion??captainMotion
  const motion={...base},fps={}
  for(const activity of activities){
    const {movementSpeed,animationPlaybackSpeed,scale,clip}=resolveAction(actor,snapshot,id,activity)
    if(activity!=='idle')motion[activity+'Speed']=movementSpeed
    if(activity==='idle'&&scale)actor.setVisualScale?.(scale)
    if(clip&&Number.isFinite(clip.duration)&&clip.duration>0){
      const state=activity[0].toUpperCase()+activity.slice(1)
      fps[activity]=actor.atlas.clips[state]/clip.duration*(animationPlaybackSpeed??1)
    }else if(animationPlaybackSpeed!==undefined)fps[activity]=actor.atlas.fps*animationPlaybackSpeed
  }
  if(actor.car)motion.characterId=actor.car.characterId
  actor.baseMotion=motion
  actor.baseFps=fps
  applySpirit(actor,actor.spiritBand)
  actor.configVersion=snapshot.version
}

export class LiveSettings {
  current = null
  personal = new Map()
  busy = false
  queued = false
  stopped = false
  constructor(island, world, members, read, changed) {
    Object.assign(this,{island,world,members,read,changed})
  }
  get version() { return this.current?.version ?? null }
  bind(m) {
    if (!this.current) {
      configure(m.actor,{rules:new Map(),version:null},m.id)
      return
    }
    const cached = this.personal.get(m.id)
    configure(m.actor,cached ?? this.current,m.id)
    if (this.current.hasMembers && m.id && !cached) {
      m.actor.configVersion = null
      this.refresh()
    }
  }
  async refresh() {
    if (this.stopped) return
    if (this.busy) { this.queued = true; return }
    this.busy = true
    try {
      const next = validateSettings(await this.read(),this.island)
      if (this.stopped || next.version < this.version) return
      const personal = new Map()
      const pending = []
      if (next.hasMembers) for (const m of this.members.values()) {
        if (!m.owner?.token) continue
        if (next.version === this.version && this.personal.has(m.id)) personal.set(m.id,this.personal.get(m.id))
        else pending.push(m)
      }
      // Chỉ đọc phần riêng bằng phiên đã xác minh, tối đa 6 truy vấn đồng thời mỗi đợt.
      for (let i=0; i<pending.length; i+=6) {
        await Promise.all(pending.slice(i,i+6).map(async m=>{
          const value = validateSettings(await this.read(m.owner.token),this.island,m.id)
          if (value.version !== next.version) throw Error('stale')
          personal.set(m.id,value)
        }))
      }
      if (this.stopped || (next.version === this.version && !pending.length)) return
      for (const m of this.members.values()) {
        if (next.hasMembers && m.owner?.token && !personal.has(m.id)) {
          this.queued = true
          return
        }
      }
      this.personal = personal
      this.current = next
      configure(this.world.captain,next)
      for (const m of this.members.values()) configure(m.actor,personal.get(m.id) ?? next,m.id)
      this.changed()
    } catch {
      // Migration chưa cài, mất mạng hoặc dữ liệu không hợp lệ. Giữ nguyên bản tốt gần nhất.
    } finally {
      this.busy = false
      if (this.queued) { this.queued = false; void this.refresh() }
    }
  }
}
