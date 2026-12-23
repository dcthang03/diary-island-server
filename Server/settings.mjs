import {banks} from '../Shared/world.mjs'
import {captainMotion} from '../Shared/motion.js'

const common = ['global','type:npc','type:resident','npc:NPC_001']
const activities = ['idle','walk','run']
const valid = (n, min, max) => Number.isFinite(n) && n >= min && n <= max &&
  Math.abs(n*20 - Math.round(n*20)) < 1e-8

// Dữ liệu đến từ RPC chỉ đọc, tuyệt đối không dùng giá trị trong gói điều khiển.
export function validateSettings(data, island, member) {
  if (!data || data.island !== island || !Number.isSafeInteger(data.version) || data.version < 0 ||
      typeof data.hasMembers !== 'boolean' || !Array.isArray(data.rules) || data.rules.length > 20) throw Error('settings')
  const rules = new Map()
  for (const row of data.rules) {
    const {target, activity, movement, playback} = row
    const key = target+'|'+activity
    if ((!common.includes(target) && !(member && target === 'member:'+member)) ||
        !['',...activities].includes(activity) || rules.has(key) ||
        (movement !== undefined && (activity === 'idle' || !valid(movement,.1,5))) ||
        (playback !== undefined && !valid(playback,.25,3)) ||
        (movement === undefined && playback === undefined)) throw Error('rule')
    rules.set(key,row)
  }
  return {rules, version:data.version, hasMembers:data.hasMembers}
}

export function configure(actor, snapshot, id) {
  const npc = actor.appearanceId === 'NPC_001'
  const targets = npc ? ['global','type:npc','npc:NPC_001'] : ['global','type:resident','member:'+id]
  const base = npc ? captainMotion : banks.get(actor.appearanceId).atlas.motion
  const motion = {...base}, fps = {}
  for (const activity of activities) {
    let movement = 1, playback
    for (const task of ['',activity]) for (const target of targets) {
      const row = snapshot.rules.get(target+'|'+task)
      movement = row?.movement ?? movement
      playback = row?.playback ?? playback
    }
    if (activity !== 'idle') motion[activity+'Speed'] = base[activity+'Speed'] * movement
    // Không có ghi đè thì giữ nhịp theo sải chân của atlas cũ.
    if (playback !== undefined) fps[activity] = actor.atlas.fps * playback
  }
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
    if (!this.current) return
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
