import {pedestrian as cfg} from './rules.js?v=319cf9f418560d6a'
import {onDeck} from '../captain.js?v=152ecce989dafaff'

// Surveyed paths inside the coping and the timber beams, four units per metre.
const surfaces=[[-198,-117,203,69],[-34,66,7,248],[-171,66,-144,155]]

// Physical clearance is independent of the lanes. Grass is passable only
// for a safe projection ray or a recovery from a previous map revision.
const width=1536,radius=cfg.clearance
export const BLOCK=0,GRASS=1,ROAD=2,SHOULDER=3,CORNER=4,DECK=5
const broad=([x,y])=>Math.floor(y*2+768)*width+Math.floor(x*2+768)
const pitch=cfg.cell,W=4096,midpoint=W/2,tileSide=32
const col=x=>Math.floor(x/pitch+midpoint)
export const key=([x,y])=>col(y)*W+col(x)
export const center=i=>[(i%W-midpoint+.5)*pitch,((i>>12)-midpoint+.5)*pitch]
const tile=i=>(i>>17)*128+((i&4095)>>5)
const offset=i=>((i>>12)&31)*32+(i&31)
const valid=p=>p.every(v=>Number.isFinite(v)&&Math.abs(v)<384)
const ends=surfaces.map(([x,y,u,v])=>[...onDeck([x,y]),...onDeck([u,v])])
const inBox=(p,b)=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]
// PORT-01. The original 0.5 m land raster also contains the obsolete cargo.
// Replace that layer only inside the existing inset rectangles, before checking
// live parcels. Never turn a water cell outside those three decks into land.
const bases=[
 [-91.2,62.8],[88.4,63.4],[200.2,-69.9],[200,65.8],
 [-29.7,98.4],[-169.9,152.7],[-29.5,249],
 ...[-189,-154,-131,-110,-87,-65,-43,4,107,130,153,176].map(x=>[x,72.45]),
 ...[-50,-29,-8,13,34,55].map(y=>[201,y]),
 ...[85,127,169,211,249].map(y=>[5,y]),[-147,90],[-147,126]
].map(onDeck)
const fittings=bases.map(([x,y],i)=>[x,y,radius+(i<7?.29:.47)])
function clearDeck(p,padding){
 for(const [x,y,r] of fittings){
  const dx=p[0]-x,dy=p[1]-y
  if(dx*dx+dy*dy<(r+padding)**2)return false
 }
 return true
}
// Squared projection variables are shared by all cells of a mesh strip.
function side(a,b){
 const x=b[0]-a[0],y=b[1]-a[1]
 return {u:a[0],v:a[1],x,y,k:1/(x*x+y*y||1)}
}
function stripDistance(p,s){
 const x=p[0],y=p[1]
 let best=Infinity,inside=false
 for(let j=0;j<s.sides.length;j++){
  const b=s.sides[j],u=x-b.u,v=y-b.v
  if((v<0)!==(v<b.y)&&u<v*b.x/b.y)inside=!inside
  const t=Math.min(1,Math.max(0,(u*b.x+v*b.y)*b.k))
  const dx=u-t*b.x,dy=v-t*b.y
  best=Math.min(best,dx*dx+dy*dy)
 }
 const distance=Math.sqrt(best)
 return s.poly?(inside?-distance:distance):distance-s.half
}
function bounds(points,extra=0){
 const [x,y,u,v]=box(points)
 return [x-extra,y-extra,u+extra,v+extra]
}
const pad=pitch*Math.SQRT1_2
const directions=[1,W,-1,-W,1+W,1-W,-1+W,-1-W]
function property(e){
 const p=e.parcel,r=e.residence,y=r.yard
 const world=q=>localToWorld(p,q)
 const walk=y.walk.map(world)
 const home=houseCenter(e)
 const walls=viewOf(e).footprint.map(poly=>movePoly(poly,home))
 const fences=y.fences.map(pair=>pair.map(world))
 return {box:bounds(p.polygon,1),check(q,pad){
  if(polyDist(q,p.polygon)>radius+pad)return true
  if(!completed(e)||lineDistance(q,...walk)>kindSpec.private[0]/2-pad)return false
  return !walls.some(poly=>polyDist(q,poly)<radius+pad)&&!fences.some(edge=>lineDistance(q,...edge)<radius+pad)
 }}
}

// A sparse tile covers 8 m. Each cell points to an index into compact,
// shared arrays. Empty island tiles never acquire per-search state.
export class LaneGrid{
 constructor(terrain,legacy=false){
  this.legacy=legacy
  this.terrain=terrain
  this.tiles=new Array(128*128)
  this.routes=[{kind:'deck'}]
  this.joints=new Map()
  this.keys=[0];this.types=[0];this.owners=[0];this.along=[0]
  this.plots=entries.map(property)
  for(const b of ends)this.include(b)
  for(const e of entries){
   if(e.residence.constructionStatus==='building')continue
   for(const seg of e.road.segments){
    if(seg.kind==='private'&&!completed(e))continue
    this.add(e,seg)
   }
  }
  this.connect()
  for(const plot of this.plots)this.include(plot.box,t=>t.plots.push(plot),false)
  for(const t of this.tiles)if(t)this.fill(t)
  this.link()
 }
 include([x,y,u,v],visit,allocate=true){
  for(let j=col(Math.max(-384,y))>>5;j<=col(Math.min(383.99,v))>>5;j++)
   for(let i=col(Math.max(-384,x))>>5;i<=col(Math.min(383.99,u))>>5;i++){
    const id=j*128+i
    if(allocate&&!this.tiles[id])this.tiles[id]={id,x:i*8-512,y:j*8-512,indices:new Uint32Array(tileSide*tileSide),parts:[],plots:[],corners:[],nodes:[]}
    if(this.tiles[id])visit?.(this.tiles[id])
   }
 }
 add(e,seg){
  const id=this.routes.length,path=seg.path,points=scatter(path,.65)
  const route={id,kind:seg.kind,path,entry:e,parts:[],width:seg.width}
  const edges=seg.kind==='private'?null:ribbonEdges(points,seg.width,wildSeed+Number(e.parcel.parcelId.slice(1)),seg.kind!=='access')
  this.routes.push(route)
  let length=0
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],size=dist(a,b)
   if(size<1e-7)continue
   const poly=edges?[...edges[i-1],...edges[i].slice().reverse()]:null
   const box=poly?bounds(poly,cfg.corner):bounds([a,b],seg.width/2)
   const part={id,a,b,poly,box,length,size,half:seg.width/2}
   part.sides=poly?poly.map((p,j)=>side(p,poly[(j+1)%4])):[side(a,b)]
   part.axis=side(a,b)
   route.parts.push(part)
   this.include(box,t=>t.parts.push(part))
   length+=size
  }
  route.length=length
 }
 meet(a,b,q){
  const id=Math.min(a,b)*65536+Math.max(a,b)
  if(!this.joints.has(id))this.joints.set(id,[])
  this.joints.get(id).push(q)
 }
 bend(q,a,b,i,j){
  if(this.routes[i].kind==='private'||this.routes[j].kind==='private')return
  const u=unit(minus(a,q)),v=unit(minus(b,q)),cos=dot(u,v)
  if(cos<-.9999||cos>.75)return
  const left=this.routes[i].width/2,right=this.routes[j].width/2
  const corner={q,i,j,u,v,cos,left,right}
  this.include(bounds([q],cfg.joinRadius),t=>t.corners.push(corner),false)
 }
 connect(){
  // Only a true endpoint on a centreline supplies a junction. Merely
  // overlapping shoulders, or nearby opposite legs of a hairpin, do not.
  const roads=this.routes.slice(1)
  for(const r of roads){
   const p=r.path
   for(let i=1;i+1<p.length;i++)this.bend(p[i],p[i-1],p[i+1],r.id,r.id)
   for(const [q,next] of [[p[0],p[1]],[p.at(-1),p.at(-2)]]){
    if(dist(q,harbor)<.1)this.meet(0,r.id,q)
    const parts=this.tiles[tile(key(q))]?.parts||[]
    for(const part of parts){
     if(part.id===r.id||lineDistance(q,part.a,part.b)>.06)continue
     this.meet(r.id,part.id,q)
     for(const z of [part.a,part.b])if(dist(z,q)>.01)this.bend(q,next,z,r.id,part.id)
    }
   }
  }
 }
 safe(p,padding=0){
  if(!valid(p))return false
  const deck=!this.legacy&&ends.some(b=>inBox(p,b))
  if(deck?!clearDeck(p,padding):!this.terrain[broad(p)])return false
  const plots=this.tiles[tile(key(p))]?.plots||this.plots
  for(const plot of plots)if(inBox(p,plot.box)&&!plot.check(p,padding))return false
  return true
 }
 fill(t){
  const decks=ends.filter(([a,b,u,v])=>u>=t.x&&a<t.x+8&&v>=t.y&&b<t.y+8)
  for(let n=0;n<1024;n++){
   const p=[t.x+((n&31)+.5)*pitch,t.y+((n>>5)+.5)*pitch]
   if(!this.safe(p,pad))continue
   const deck=decks.some(b=>inBox(p,b))
   let owner=0,min=Infinity,along=0
   for(const s of t.parts){
    if(!inBox(p,s.box))continue
    const delta=stripDistance(p,s)
    if(delta>=min||(!s.poly&&delta>0))continue
    const axis=s.axis
    min=delta;owner=s.id
    along=s.length+s.size*clamp(((p[0]-axis.u)*axis.x+(p[1]-axis.v)*axis.y)*axis.k)
   }
   let type=min<=0?ROAD:min<=cfg.shoulder-pad?SHOULDER:0
   if(deck){type=DECK;owner=0}
   else if(!type&&min<=cfg.corner-pad){
    for(const c of t.corners){
     if(owner!==c.i&&owner!==c.j)continue
     const z=minus(p,c.q),u=dot(z,c.u),v=dot(z,c.v)
     if(u<c.cos*v||v<c.cos*u||dist(p,c.q)>cfg.joinRadius)continue
     const h=Math.abs(z[0]*c.u[1]-z[1]*c.u[0])-c.left
     const k=Math.abs(z[0]*c.v[1]-z[1]*c.v[0])-c.right
     if(h>0&&k>0&&Math.max(h,k)<=cfg.corner){type=CORNER;break}
    }
   }
   if(!type)continue
   const index=this.keys.length
   this.keys.push(key(p));this.types.push(type);this.owners.push(owner);this.along.push(along)
   t.indices[n]=index;t.nodes.push(index)
  }
 }
 index(k){return this.tiles[tile(k)]?.indices[offset(k)]||0}
 joined(i,j){
  const a=this.owners[i],b=this.owners[j]
  if(a===b)return !a||Math.abs(this.along[i]-this.along[j])<cfg.joinRadius*2
  const joints=this.joints.get(Math.min(a,b)*65536+Math.max(a,b))
  return joints?.some(p=>dist(center(this.keys[i]),p)<cfg.joinRadius)
 }
 link(){
  const n=this.keys.length
  this.links=new Uint8Array(n)
  this.component=new Uint32Array(n)
  this.keys=Uint32Array.from(this.keys)
  this.types=Uint8Array.from(this.types)
  this.owners=Uint32Array.from(this.owners)
  for(let i=1;i<n;i++)for(const d of [0,1]){
   const j=this.index(this.keys[i]+directions[d])
   if(j&&this.joined(i,j)){this.links[i]|=1<<d;this.links[j]|=1<<(d+2)}
  }
  const stack=new Uint32Array(n)
  let groups=0
  for(let i=1;i<n;i++){
   if(this.component[i])continue
   this.component[i]=++groups
   let size=1;stack[0]=i
   while(size){
    const current=stack[--size]
    for(let d=0;d<4;d++)if(this.links[current]&(1<<d)){
     const j=this.index(this.keys[current]+directions[d])
     if(!this.component[j]){this.component[j]=groups;stack[size++]=j}
    }
   }
  }
  this.groups=groups
  this.score=new Float64Array(n)
  this.prev=new Uint32Array(n)
  this.seen=new Uint32Array(n)
  this.serial=0
  this.along=null
 }
 // A conservative cell is inset by half its diagonal. Resolve the last
 // few centimetres against the original mesh, so an exact tap on the
 // outer 0.75 m of a safe shoulder is not pulled toward the centre.
 edge(p,id=0){
  if(!this.safe(p))return 0
  for(const s of this.tiles[tile(key(p))]?.parts||[]){
   if((!id||id===s.id)&&s.poly&&inBox(p,s.box)&&stripDistance(p,s)<=cfg.shoulder+1e-8)return s.id
  }
  return 0
 }
 fringe(a,b){
  const length=dist(a,b)
  if(length>.6)return false
  const id=this.owners[this.index(key(a))||this.index(key(b))]||this.edge(a)
  if(!id||!this.clear(a,b,true))return false
  const n=Math.max(1,Math.ceil(length/.025))
  for(let i=0;i<=n;i++)if(!this.edge(mix(a,b,i/n),id))return false
  return true
 }
 precise(p,click){
  if(!this.owners[this.index(key(p))])return p
  if(this.fringe(p,click))return click
  let low=0,high=Math.min(.55/dist(p,click),1)
  for(let k=0;k<10;k++){
   const f=(low+high)/2
   if(this.fringe(p,mix(p,click,f)))low=f
   else high=f
  }
  return low*dist(p,click)>.002?mix(p,click,low):p
 }
 // Supercover traversal, including both cells tangent at a vertex.
 clear(a,b,grass=false){
  if(!valid(a)||!valid(b))return false
  let k=key(a),end=key(b),i=this.index(k)
  if(grass&&(!this.safe(a)||!this.safe(b)))return false
  if(!grass&&(!i||!this.index(end)))return this.fringe(a,b)
  const dx=b[0]-a[0],dy=b[1]-a[1],sx=Math.sign(dx),sy=Math.sign(dy)
  const ix=sx>0?0:2,iy=sy>0?1:3
  const cx=Math.abs(pitch/dx),cy=Math.abs(pitch/dy)
  const edge=(v,s)=>(col(v)-midpoint+(s>0?1:0))*pitch
  let tx=sx?(edge(a[0],sx)-a[0])/dx:Infinity
  let ty=sy?(edge(a[1],sy)-a[1])/dy:Infinity
  while(k!==end){
   const x=(k&4095)!==(end&4095),y=(k>>12)!==(end>>12)
   const u=x&&(!y||tx<=ty+1e-10),v=y&&(!x||ty<=tx+1e-10)
   if(grass){
    if((u&&!this.safe(center(k+sx)))||(v&&!this.safe(center(k+sy*W))))return false
   }else{
    if((u&&!(this.links[i]&(1<<ix)))||(v&&!(this.links[i]&(1<<iy))))return false
    if(u&&v&&(!(this.links[this.index(k+sx)]&(1<<iy))||!(this.links[this.index(k+sy*W)]&(1<<ix))))return false
   }
   if(u){k+=sx;tx+=cx}
   if(v){k+=sy*W;ty+=cy}
   if(grass&&!this.safe(center(k)))return false
   i=this.index(k)
  }
  return true
 }
 nearest(p,group=0,limit=Infinity){
  if(!this.safe(p))return null
  const byDistance=[]
  for(const t of this.tiles)if(t?.nodes.length){
   const d=Math.hypot(Math.max(t.x-p[0],0,p[0]-t.x-8),Math.max(t.y-p[1],0,p[1]-t.y-8))
   if(d<=limit)byDistance.push({d,t})
  }
  byDistance.sort((a,b)=>a.d-b.d)
  let best=null
  for(const {t,d} of byDistance){
   if(d>limit)break
   const choices=[]
   for(const i of t.nodes){
    if(group&&this.component[i]!==group||this.types[i]===CORNER)continue
    const q=center(this.keys[i])
    const target=q.map((v,j)=>clamp(p[j],v-pitch*.499,v+pitch*.499))
    const distance=dist(p,target)
    if(distance<=limit)choices.push({target,distance,i})
   }
   choices.sort((a,b)=>a.distance-b.distance)
   for(const c of choices){
    if(c.distance>limit)break
    if(!this.clear(p,c.target,true))continue
    best=c.target;limit=c.distance;break
   }
  }
  return best
 }
 search(start,end){
  const {prev,seen,score,keys,types,links}=this,run=++this.serial
  const heap=new RoadHeap(),goal=keys[end]
  heap.push(start,0,0);seen[start]=run;score[start]=0
  while(heap.items.length){
   const {i,g}=heap.pop()
   if(score[i]!==g)continue
   if(i===end){
    const chain=[]
    for(let j=end;j!==start;j=prev[j])chain.push(center(keys[j]))
    return chain.reverse()
   }
   for(let d=0;d<8;d++){
    if(d<4){
     if(!(links[i]&(1<<d)))continue
    }else{
     const x=d<=5?0:2,y=d%2===0?1:3
     if(!(links[i]&(1<<x))||!(links[i]&(1<<y))||
        !(links[this.index(keys[i]+directions[x])]&(1<<y))||
        !(links[this.index(keys[i]+directions[y])]&(1<<x)))continue
    }
    const k=keys[i]+directions[d],j=this.index(k)
    const cost=g+(d<4?1:Math.SQRT2)*cfg.costs[types[j]]
    if(seen[j]===run&&score[j]<=cost)continue
    score[j]=cost;seen[j]=run;prev[j]=i
    const dx=Math.abs((k&4095)-(goal&4095)),dy=Math.abs((k>>12)-(goal>>12))
    heap.push(j,cost+Math.max(dx,dy)+(Math.SQRT2-1)*Math.min(dx,dy),cost)
   }
  }
  return null
 }
 smooth(raw){
  const line=[raw[0]]
  for(let i=0;i<raw.length-1;){
   let far=i+1
   // Stop at the first blind bend. A shortcut cannot bridge separate lanes.
   while(far+1<raw.length&&this.clear(raw[i],raw[far+1]))far++
   line.push(raw[far]);i=far
  }
  const path=[]
  for(let i=1;i<line.length-1;i++){
   const a=line[i-1],p=line[i],b=line[i+1]
   let corner
   for(let r=Math.min(cfg.rounding,dist(a,p)*.44,dist(b,p)*.44);r>.1;r*=.5){
    const left=mix(p,a,r/dist(a,p)),right=mix(p,b,r/dist(b,p))
    const arc=Array.from({length:7},(_,j)=>mix(mix(left,p,j/6),mix(p,right,j/6),j/6))
    if(arc.every((q,j)=>this.clear(j?arc[j-1]:path.at(-1)||line[0],q))&&this.clear(right,b)){
     corner=arc;break
    }
   }
   path.push(...(corner||[p]))
  }
  path.push(line.at(-1))
  if(path.every((q,j)=>this.clear(j?path[j-1]:raw[0],q)))return path
  return line.slice(1)
 }
 plan(from,click,snap=true){
  if(!valid(from)||!valid(click))return null
  let origin=from,first=this.index(key(from))
  if(!first){
   origin=this.nearest(from)
   if(!origin)return null
   first=this.index(key(origin))
  }
  let goal=click,last=this.index(key(click)),final=click
  if(!last||this.component[last]!==this.component[first]){
   if(!snap&&!this.edge(click))return null
   goal=this.nearest(click,this.component[first])
   if(!goal)return null
   final=this.precise(goal,click)
   if(!snap&&final!==click)return null
   last=this.index(key(goal))
  }
  const straight=this.clear(origin,goal)
  const nodes=straight?[]:this.search(first,last)
  if(!nodes)return null
  const raw=straight?[origin,goal]:[origin,center(this.keys[first]),...nodes,goal]
  const path=straight?[goal]:this.smooth(raw)
  if(!path.every((q,j)=>this.clear(j?path[j-1]:origin,q)))return null
  if(final!==goal){path.push(final);raw.push(final)}
  if(origin!==from){path.unshift(origin);raw.unshift(from)}
  return {click,goal:final,path,raw,recover:origin!==from,length:length2D([from,...path])}
 }
}
