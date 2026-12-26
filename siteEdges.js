import {Group,MathUtils,Vector3} from 'three'
import {solarRadius} from './sunGuides.js'

const {clamp,lerp,smootherstep}=MathUtils
const quarter=Math.PI/2
const wrap=x=>(x%4+4)%4
const angle=x=>Math.atan2(Math.sin(x),Math.cos(x))
const base=-.91
const edgeDuration=1080
export const siteCorners=[[-30.14,22.14],[30.14,22.14],[30.14,-22.14],[-30.14,-22.14]]

const between=(a,b,t)=>({
  x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t),
  depth:a.depth&&b.depth?1/lerp(1/a.depth,1/b.depth,t):undefined
})
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)

// Measure in side lengths, rather than degrees or projected pixels. This
// lets either end of the timer round a corner without cutting across it.
export function createEdgeMotion(){
  let side,travel,transition
  return function advance(yaw,now,reduced,hold){
    const next=wrap(Math.round(yaw/quarter))
    if(side==null)side=travel=next
    if(hold)return {side,travel}
    if(next!==side&&Math.abs(angle(yaw-side*quarter))>quarter/2+.122){
      const delta=angle((next-travel)*quarter)/quarter
      transition={from:travel,to:Math.round(travel+delta),start:now}
      side=next
    }
    if(transition){
      const t=reduced?1:clamp((now-transition.start)/edgeDuration,0,1)
      // Give the end of the same glide more screen time while keeping
      // velocity and acceleration at zero at both endpoints.
      const phase=t+.23*t*(1-t)
      const progress=smootherstep(phase,0,1)
      travel=lerp(transition.from,transition.to,progress)
      if(t===1)transition=null
    }
    return {side,travel,moving:!!transition}
  }
}

// Clip each piece independently. The remaining track must be contiguous,
// including while zooming or when a panel obscures one end.
function intersect(a,b,r,pad){
  let lo=0,hi=1
  for(const [key,min,max] of [['x',r.left-pad,r.right+pad],['y',r.top-pad,r.bottom+pad]]){
    const d=b[key]-a[key]
    if(Math.abs(d)<1e-6){
      if(a[key]<min||a[key]>max)return
    }else{
      const u=(min-a[key])/d,v=(max-a[key])/d
      lo=Math.max(lo,Math.min(u,v))
      hi=Math.min(hi,Math.max(u,v))
    }
    if(hi<=lo)return
  }
  return [lo,hi]
}

function visiblePath(path,area,obstacles,minRun){
  let best=null,run=null
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i]
    const part=intersect(a,b,area,-21)
    if(!part)continue
    let ranges=[part]
    for(const r of obstacles){
      if(r.left>=r.right||r.top>=r.bottom)continue
      const clip=intersect(a,b,r,area.right>680?41:35)
      if(!clip)continue
      const [l,h]=clip
      const next=[]
      for(const [u,v] of ranges){
        if(u<l)next.push([u,Math.min(l,v)])
        if(v>h)next.push([Math.max(h,u),v])
      }
      ranges=next
    }
    for(const [u,v] of ranges){
      const first=between(a,b,u),last=between(a,b,v)
      if(!run||distance(first,run.path.at(-1))>.01)run={path:[first],size:0}
      run.path.push(last)
      run.size+=distance(first,last)
      if(!best||run.size>best.size)best=run
    }
  }
  return best?.size>minRun?best.path:null
}

export function timerPath(travel,camera,width,height,area,obstacles,elevation=base,{minRun=106,gap=clamp(width*.025,25,35),full=false}={}){
  const start=Math.floor(travel),t=travel-start
  function edge(index){
    const [x,z]=siteCorners[wrap(index)],[u,v]=siteCorners[wrap(index+1)]
    // Clip the physical edge at the near plane before the perspective divide.
    const a=new Vector3(x,elevation,z).applyMatrix4(camera.matrixWorldInverse)
    const b=new Vector3(u,elevation,v).applyMatrix4(camera.matrixWorldInverse)
    const near=-camera.near
    if(a.z>near&&b.z>near)return null
    if(a.z>near)a.lerp(b,(near-a.z)/(b.z-a.z))
    if(b.z>near)b.lerp(a,(near-b.z)/(a.z-b.z))
    const depths=[-a.z,-b.z]
    for(const p of [a,b]){
      p.applyMatrix4(camera.projectionMatrix)
      p.x=(1+p.x)*width/2
      p.y=(1-p.y)*height/2
    }
    const length=distance(a,b)
    if(length<.01)return null
    const dx=(a.y-b.y)*gap/length,dy=(b.x-a.x)*gap/length
    return [a,b].map((p,i)=>({x:p.x+dx,y:p.y+dy,depth:depths[i]}))
  }
  const first=edge(start),next=t>0&&edge(start+1)
  const path=[]
  if(first)path.push(between(...first,t),first[1])
  if(next)path.push(next[0],between(...next,t))
  return full?path.length>1?path:null:visiblePath(path,area,obstacles,minRun)
}

export function reservePath(path,occupied,area){
  for(let i=1;i<(path?.length||0);i++){
    const start=path[i-1],end=path[i]
    const span=area?intersect(start,end,area,0):[0,1]
    if(!span)continue
    const a=between(start,end,span[0]),b=between(start,end,span[1]),n=Math.ceil(distance(a,b)/22)
    for(let j=0;j<=n;j++){
      const {x,y}=between(a,b,j/n)
      occupied.push({left:x-14,right:x+14,top:y-14,bottom:y+14})
    }
  }
}

// Align local +Y with the sky and +Z with the interior of the plot.
// The same transform remains fixed for the entire time a side is active.
export const stripWidth=44.28
function align(group,index,depth){
  const side=wrap(index),length=side%2?44.28:60.28
  // Keep the gap to the buildings. Fit the outer corners inside the solar
  // band without stretching the photographs on either side of a turn.
  const inner=(side%2?30.14:22.14)+7.6, limit=solarRadius-8, half=stripWidth/2
  // (inner + depth*s)^2 + (half*s)^2 = limit^2
  const a=half*half+depth*depth, b=inner*depth
  const scale=Math.min(length/stripWidth,(Math.sqrt(b*b+a*(limit*limit-inner*inner))-b)/a)
  const radius=inner+depth*scale/2
  group.position.set(radius*Math.sin(side*quarter),-.84,radius*Math.cos(side*quarter))
  group.rotation.y=(side-2)*quarter
  group.scale.setScalar(scale)
  group.updateMatrixWorld()
}

// During a change of side the print passes around the corner like the
// timer. Crop the two visible parts in UV space. They share all materials
// with the resting strip, so an image is never reloaded or re-encoded.
export function createPhotoRail(scene,gallery){
  const strip=gallery.group
  const turn=new Group()
  turn.name='galleryTurn'
  turn.visible=false
  const halves=[strip.clone(),strip.clone()]
  for(const half of halves){
    half.visible=true
    half.name='stripSegment'
    for(const mesh of half.children)mesh.geometry=mesh.geometry.clone()
    turn.add(half)
  }
  scene.add(turn)
  function segment(half,edge,shift){
    align(half,edge,gallery.depth)
    for(let i=0;i<strip.children.length;i++){
      const src=strip.children[i],dst=half.children[i]
      const w=src.scale.x,center=src.position.x+shift*stripWidth
      const left=Math.max(-stripWidth/2,center-w/2),right=Math.min(stripWidth/2,center+w/2)
      dst.visible=src.visible&&right>left
      if(!dst.visible)continue
      dst.position.copy(src.position)
      dst.position.x=(left+right)/2
      dst.scale.copy(src.scale)
      dst.scale.x=right-left
      if(src.geometry.type!=='PlaneGeometry')continue
      const uv=dst.geometry.attributes.uv,input=src.geometry.attributes.uv
      for(let j=0;j<uv.count;j++){
        const q=((j%2?right:left)-center)/w+.5
        uv.setXY(j,lerp(input.getX(j&~1),input.getX(j|1),q),input.getY(j))
      }
      uv.needsUpdate=true
    }
  }
  return function position(travel,visible){
    const start=Math.floor(travel)+1,t=travel-Math.floor(travel)
    turn.visible=visible&&t>0
    strip.visible=visible&&!turn.visible
    if(turn.visible){
      segment(halves[0],start,-t)
      segment(halves[1],start+1,1-t)
    }else if(visible)align(strip,start,gallery.depth)
  }
}
