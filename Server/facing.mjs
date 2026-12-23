import {bearing} from '../Shared/character.js'

// Lệnh độc lập với lộ trình. Traffic sẽ lấy lại hướng khi chân bước tiếp.
const fields=new Set(['op','epoch','map','seat','id','seq','goal'])
export function face(p,b,now){
 const {goal}=b
 if(Object.keys(b).some(k=>!fields.has(k))||!Array.isArray(goal)||goal.length!==2||
    !goal.every(n=>Number.isFinite(n)&&Math.abs(n)<384))return 'point'
 if(now-(p.facedAt??-Infinity)<100)return 'rate'
 p.facedAt=now
 turnToward(p.m.actor,goal)
 return null
}

export function turnToward(a,goal){
 const dx=goal[0]-a.position[0],dy=goal[1]-a.position[1]
 // Khung WS làm tròn tọa độ chân tới 5 chữ số thập phân.
 if(Math.hypot(dx,dy)>1e-5)a.direction=bearing([dx,dy],16)
}
