import {banks} from '../Shared/world.mjs'
import {captainMotion} from '../Shared/motion.js'

const common = ['global','type:npc','type:resident','npc:NPC_001']
const activities = ['idle','walk','run']
const valid = (n, min, max) => Number.isFinite(n) && n >= min && n <= max &&
  Math.abs(n*20 - Math.round(n*20)) < 1e-8

// Dữ liệu đến từ RPC chỉ đọc, tuyệt đối không dùng giá trị trong gói điều khiển.
export function validateSettings(data, island, member) {
  if (!data || data.island !== island || !Number.isSafeInteger(data.version) || data.version < 0 ||
      typeof data.hasMembers !== 'boolean' || !Array.isArray(data.rules) || data.rules.length > 20 + 4*new Set(data.rules.filter(r=>r?.target?.startsWith('character:')).map(r=>r.target)).size) throw Error('settings')
  const rules = new Map()
  for (const row of data.rules) {
    const {target, activity, movement, playback} = row
    const key = target+'|'+activity
    if ((!common.includes(target) && !(member && target === 'member:'+member) && !/^character:[A-Za-z0-9_-]{1,96}$/.test(target)) ||
        !['',...activities].includes(activity) || rules.has(key) ||
        (movement !== undefined && (activity === 'idle' || !valid(movement,.1,5))) ||
        (playback !== undefined && !valid(playback,.25,3)) ||
        (row.characterScale!==undefined&&(!Number.isFinite(row.characterScale)||row.characterScale<=0||row.characterScale>10)) ||
        (movement === undefined && playback === undefined && row.characterScale===undefined)) throw Error('rule')
    rules.set(key,row)
  }
  return {rules, version:data.version, hasMembers:data.hasMembers}
}

export function configure(actor, snapshot, id) {
  const npc = actor.appearanceId === 'NPC_001'
  const car=actor.car
  const legacy=car?.metadata?.appearanceId==='NPC_001'
  const custom=car&&!legacy
  const targets = custom
    ? ['global',car.characterType==='NPC'?'type:npc':'type:resident','character:'+car.characterId]
    : npc ? ['global','type:npc','npc:NPC_001'] : ['global','type:resident','member:'+id]
  const base = npc ? captainMotion : banks.get(actor.appearanceId).atlas.motion
  const motion = {...base}, fps = {}
  let scale=car?.metadata?.characterScale
  if(!Number.isFinite(scale)||scale<=0||scale>10)scale=base.visualScale
  for (const activity of activities) {
    const clip=custom&&car.animations.find(a=>a.animationKey===activity)
    let movement = 1, playback
    for (const task of ['',activity]) for (const target of targets) {
      const row = snapshot.rules.get(target+'|'+task)
      scale = row?.characterScale ?? scale
      movement = row?.movement ?? movement
      playback = row?.playback ?? playback
    }
    const speed=clip?.defaultMovementSpeed
    if (activity !== 'idle') motion[activity+'Speed'] = (Number.isFinite(speed)&&speed>0&&speed<=30?speed:base[activity+'Speed']) * movement
    // Không có ghi đè thì giữ nhịp theo sải chân của atlas cũ.
    if(clip&&Number.isFinite(clip.duration)&&clip.duration>0){
      const state=activity[0].toUpperCase()+activity.slice(1)
      fps[activity]=actor.atlas.clips[state]/clip.duration*(playback??clip.defaultAnimationPlaybackSpeed??1)
    }else if (playback !== undefined) fps[activity] = actor.atlas.fps * playback
  }
  if(car)motion.characterId=car.characterId
  if(scale)actor.setVisualScale?.(scale)
  actor.motion = motion
  actor.animationFps = fps
  actor.configVersion = snapshot.version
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
    if (this.current.hasMembers && m.actor !== this.world.captain && !cached) {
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
        if (m.actor === this.world.captain || !m.owner?.token) continue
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
        if (next.hasMembers && m.actor !== this.world.captain && m.owner?.token && !personal.has(m.id)) {
          this.queued = true
          return
        }
      }
      this.personal = personal
      this.current = next
      configure(this.world.captain,next)
      for (const m of this.members.values()) if (m.actor !== this.world.captain) configure(m.actor,personal.get(m.id) ?? next,m.id)
      this.changed()
    } catch {
      // Migration chưa cài, mất mạng hoặc dữ liệu không hợp lệ. Giữ nguyên bản tốt gần nhất.
    } finally {
      this.busy = false
      if (this.queued) { this.queued = false; void this.refresh() }
    }
  }
}
