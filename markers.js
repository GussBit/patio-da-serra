import {Box3,Vector3} from 'three'
import {houses,unitFor} from './catalog.js'
import {buildingVolume,visiblePoint} from './selection.js'
import './markers.css'

const overlaps=(a,b)=>a.left<b.right+7 && a.right>b.left-7 && a.top<b.bottom+7 && a.bottom>b.top-7
const clamp=(x,a,b)=>Math.min(b,Math.max(x,a))

const quarter=Math.PI/2
const sideViewEnter=Math.tan(20*Math.PI/180)
const sideViewExit=Math.tan(27*Math.PI/180)
const gridFaces=[[0,1],[1,0],[0,-1],[-1,0]]
const faceNames=['south','east','north','west']
const housesVolume=new Box3()
for(const id of Object.keys(houses))housesVolume.union(buildingVolume('unit:'+id))
const amenitySpans={'poi:piscina':[8.22,3], 'poi:praca':[6.7,2.2], 'poi:jardim':[2.75,9.1]}

function markerVolume(action,unit,floor,pos){
  if(action==='houses')return housesVolume
  const key=unit?'unit:'+unit.id:floor?'floor:'+floor:action
  const built=buildingVolume(key)
  if(built)return built
  const span=amenitySpans[action]
  if(!span)return null
  const [x,z]=span
  return new Box3(new Vector3(pos.x-x,pos.y-.2,pos.z-z),new Vector3(pos.x+x,pos.y+.2,pos.z+z))
}

// Project the glass to its horizontal world-space rectangle. Text and
// icons use a separate, uniform transform to stay readable in the browser.
function planeTransform(points,width,height){
  const [a,b,c,d]=points
  const sx=b.x-c.x,sy=b.y-c.y,tx=d.x-c.x,ty=d.y-c.y
  const dx=a.x-b.x+c.x-d.x,dy=a.y-b.y+c.y-d.y
  const determinant=sx*ty-tx*sy
  if(Math.abs(determinant)<.001)return null
  const g=(dx*ty-tx*dy)/determinant,h=(sx*dy-dx*sy)/determinant
  return 'matrix3d('+[
    (b.x-a.x+g*b.x)/width,(b.y-a.y+g*b.y)/width,0,g/width,
    (d.x-a.x+h*d.x)/height,(d.y-a.y+h*d.y)/height,0,h/height,
    0,0,1,0,a.x,a.y,0,1,
  ].join(',')+')'
}

function projectedOverlap(a,b){
  // Compare the visible quadrilaterals after the broad bounding-box test.
  for(const shape of [a,b]){
    for(let i=0;i<shape.length;i++){
      const first=shape[i],last=shape[(i+1)%shape.length]
      const nx=first.y-last.y,ny=last.x-first.x
      const pa=a.map(({x,y})=>nx*x+ny*y),pb=b.map(({x,y})=>nx*x+ny*y)
      if(Math.max(...pa)<=Math.min(...pb)||Math.max(...pb)<=Math.min(...pa))return false
    }
  }
  return true
}

const anchorCenter=new Vector3(),cameraPoint=new Vector3()
const projectedCenter=new Vector3(),projectedWidth=new Vector3(),projectedHeight=new Vector3()
const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>({u,v,p:new Vector3()}))
function groundedMarker(entry,camera,width,height,slides,occupied){
  const {volume,pin,w,h,unit,floor}=entry
  volume.getCenter(anchorCenter)
  const dx=camera.position.x-anchorCenter.x,dz=camera.position.z-anchorCenter.z
  const yaw=Math.atan2(dx,dz)
  const side=(Math.round(yaw/quarter)+4)%4
  if(entry.face===undefined||Math.abs(Math.atan2(Math.sin(yaw-entry.face*quarter),Math.cos(yaw-entry.face*quarter)))>quarter/2+.12)entry.face=side
  const [nx,nz]=gridFaces[entry.face]
  const level=floor||unit?.floor
  anchorCenter.x+=level?slides[level]||0:0
  const span=Math.abs(nx)*(volume.max.x-volume.min.x)/2+Math.abs(nz)*(volume.max.z-volume.min.z)/2
  anchorCenter.y=volume.max.y+.18
  const eyeDepth=-cameraPoint.copy(anchorCenter).applyMatrix4(camera.matrixWorldInverse).z
  if(eyeDepth<=camera.near)return null
  const pixel=2*eyeDepth/(height*camera.projectionMatrix.elements[5])
  // A shallow view picks an upright plaque on the same cardinal face.
  // Hysteresis keeps the two fixed planes from flickering while orbiting.
  const slope=(camera.position.y-anchorCenter.y)/Math.max(Math.hypot(dx,dz),.001)
  const vertical=slope<(entry.vertical?sideViewExit:sideViewEnter)
  entry.vertical=vertical
  const gap=span+(vertical?.48:h*pixel*1.6+1.25)
  anchorCenter.x+=nx*gap
  anchorCenter.z+=nz*gap
  if(vertical)anchorCenter.y+=h*pixel+.44
  if(!visiblePoint(camera,anchorCenter))return null

  // Measure the two local axes at the anchored centre. Compensate for
  // foreshortening on the plane, reducing the entire label at grazing angles.
  projectedCenter.copy(anchorCenter).project(camera)
  projectedWidth.copy(anchorCenter).add(cameraPoint.set(nz*pixel,0,-nx*pixel)).project(camera)
  projectedHeight.copy(anchorCenter)
    .add(cameraPoint.set(vertical?0:nx*pixel,vertical?-pixel:0,vertical?0:nz*pixel)).project(camera)
  const wx=(projectedWidth.x-projectedCenter.x)*width,wy=(projectedWidth.y-projectedCenter.y)*height
  const hx=(projectedHeight.x-projectedCenter.x)*width,hy=(projectedHeight.y-projectedCenter.y)*height
  const widthSquared=wx*wx+wy*wy
  const areaScale=Math.abs(wx*hy-wy*hx)
  if(widthSquared<1e-6||areaScale<1e-6)return null
  const correction=widthSquared/areaScale
  const depthScale=Math.min(correction,3.4)
  const compactPin=entry.action.startsWith('poi:')?.84:1
  const platePixel=pixel*compactPin*(width<540?.9:1)
  const shapeScale=platePixel*depthScale/correction
  const halfWidth=(w+5)*shapeScale,halfHeight=(h+2)*platePixel*depthScale
  const cx=(projectedCenter.x+1)*width/2,cy=(1-projectedCenter.y)*height/2
  const angle=Math.atan2(wx<0?wy:-wy,Math.abs(wx))
  const scale=Math.sqrt(widthSquared)*shapeScale/(2*pixel)
  const cos=Math.cos(angle),sin=Math.sin(angle)
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const {u,v,p} of corners){
    const across=vertical?0:v*halfHeight
    p.set(anchorCenter.x+u*nz*halfWidth+nx*across,
      anchorCenter.y-(vertical?v*halfHeight:0),
      anchorCenter.z-u*nx*halfWidth+nz*across).project(camera)
    if(Math.abs(p.z)>1)return null
    p.x=(p.x+1)*width/2
    p.y=(1-p.y)*height/2
    left=Math.min(left,p.x);right=Math.max(right,p.x)
    top=Math.min(top,p.y);bottom=Math.max(bottom,p.y)
  }
  const quad=corners.map(({p})=>({x:p.x,y:p.y}))
  const rect={left,right,top,bottom,quad}
  if(right<0||left>width||bottom<0||top>height||
    occupied.some(obstacle=>left<obstacle.right&&right>obstacle.left&&top<obstacle.bottom&&bottom>obstacle.top&&
      (!obstacle.quad||projectedOverlap(quad,obstacle.quad))))return null
  const localCorners=corners.map(({p})=>{
    const x=p.x-cx,y=p.y-cy
    return {x:w+(x*cos+y*sin)/scale,y:h+(y*cos-x*sin)/scale}
  })
  const plate=planeTransform(localCorners,w*2,h*2)
  if(!plate)return null
  pin.dataset.anchorSide=faceNames[entry.face]
  pin.dataset.anchorPlane=vertical?'side':'top'
  pin.style.setProperty('--anchor-plate',plate)
  pin.style.transform='translate('+cx+'px,'+cy+'px) rotate('+angle+'rad) scale('+scale+') translate('+(-w)+'px,'+(-h)+'px)'
  return rect
}

// Each candidate is on the actual residence, not merely inside its screen
// bounds. Test visibility again for every alternate wall, roof or garden point.
function* anchors({pos,unit,floor,action,drawer},camera,mode){
  const {x,y,z}=pos, eye=camera.position
  if(action==='tower'){
    // Approach the left edge of the roof in camera space. Prefer a short
    // leader outside the silhouette when there is room alongside the tower.
    const right=camera.matrixWorld.elements
    yield [new Vector3(x-9.5*clamp(right[0]*4,-1,1),21.4,z-6.5*clamp(right[2]*4,-1,1)),null,{side:-1}]
    yield [new Vector3(x,22.6,z-5*Math.sign(eye.z-z))]
  }else if(action==='houses'){
    // Use a real roof, rather than the street between the four plots.
    for(const [a,b] of Object.values(houses).sort(([ax,az],[bx,bz])=>
      (ax-bx)*(eye.x-x)+(az-bz)*(eye.z-z)))yield [new Vector3(a,7.6,b)]
  }else if(unit&&!unit.floor){
    yield [new Vector3(x,7.6,z),null,{roof:true}]
  }else if(mode!=='overview'&&(action==='poi:piscina'||action==='poi:praca')){
    // Route the two leaders away from their shared deck, even after orbit.
    const pool=action==='poi:piscina',axis=camera.matrixWorld.elements
    const dir=pool?-1:1,side=Math.abs(axis[2])>.76?dir*Math.sign(axis[2]):0
    yield [new Vector3(x,y,z+(pool?-2.1:1.6)),null,{side,below:dir*axis[6]<0}]
  }
  if(!floor)yield [pos.clone(),unit]
  if(floor || unit?.floor || action==='tower'){
    const dx=eye.x+15,dz=eye.z+7
    const side=Math.sign(dx)*10.26, front=Math.sign(dz)*7.17
    const factor=Math.max(Math.abs(dx)/10.26,Math.abs(dz)/7.17)
    const top=action==='tower'
    const half=unit?.side===1?-1:1
    if(drawer){
      // The rightmost corner on the camera-facing side of the tower.
      const right=Math.sign(dz)||1
      if(Math.abs(dz)>7.17)yield [new Vector3(-15+right*9.25,y,-7+front)]
      if(Math.abs(dx)>10.26)yield [new Vector3(-15+side,y,-7-Math.sign(dx)*6.12)]
    }
    if(eye.y>20.58 && (top || floor===6 || unit?.floor===6))yield [new Vector3(x,20.6,z)]
    if(factor<=1)return
    // The storey anchor follows the eye around the perimeter, remaining at
    // mid-storey height. If one face is obscured, try a visible part of it.
    const levels=top?[20.6,18.6,15.25,11.9,8.55,5.2,1.85]:[y,y+1.34,y-1.34]
    for(const level of levels){
      if(!unit)yield [new Vector3(-15+dx/factor,level,-7+dz/factor)]
      if(Math.abs(dz)>7.17){
        for(const offset of unit?[0,3*half,-3*half]:[0,2.5,-2.5,5,-5,8.5,-8.5])
          yield [new Vector3((unit?x:-15)+offset,level,-7+front)]
      }
      if(Math.abs(dx)>10.26 && (!unit||Math.sign(dx)===half)){
        for(const offset of [0,2,-2,4,-4,6,-6])yield [new Vector3(-15+side,level,-7+offset)]
      }
    }
  }else if(unit){
    for(const offset of [0,2.8,-2.8]){
      if(Math.abs(eye.z-z)>4.26)yield [new Vector3(x+offset,5.1,z+Math.sign(eye.z-z)*4.26)]
      if(Math.abs(eye.x-x)>5.02)yield [new Vector3(x+Math.sign(eye.x-x)*5.02,5.1,z+offset)]
      if(eye.y>6.73)yield [new Vector3(x+offset,6.75,z)]
    }
  }else if(action.startsWith('poi:')){
    const garden=action==='poi:jardim',pool=action==='poi:piscina'
    for(const delta of [1,-1]){
      yield [new Vector3(garden?x:pool?-13+delta*5:-14+delta*2.5,y,garden?z+delta*3:z)]
    }
  }
}

// A clear path to the anchor is part of the footprint. Later pins cannot
// cover a leader, and a leader cannot cross the clock or another label.
function place(entry,x,y,lift,width,height,occupied,limit,underControl=false,side=0){
  const {w,h}=entry
  if(x<5||x>width-5||y<5||y>height-5)return
  const desired=x+(entry.drawer?1:side)*(w+24)
  const cx=clamp(desired,w+9,width-w-9),cy=clamp(y-lift,h+9,height-h-9)
  let best
  function attempt(a,b){
    const cost=(a-desired)**2+(b-y+lift)**2
    if(cost>limit*limit || best&&cost>=best.cost)return
    const rect={left:a-w,right:a+w,top:b-h,bottom:b+h}
    if(rect.left<8||rect.top<8||rect.right>width-8||rect.bottom>height-8)return
    const gap=Math.hypot(Math.max(0,Math.abs(x-a)-w+h),b-y)-h
    if((lift||side)&&gap<10)return
    const line=gap>=7?{left:Math.min(a,x)-3,right:Math.max(a,x)+3,top:Math.min(b,y)-3,bottom:Math.max(b,y)+3}:null
    if(occupied.some(r=>overlaps(rect,r)||line&&overlaps(line,r)&&
      !(underControl&&r.control&&x>=r.left-8&&x<=r.right+8&&y>=r.top-8&&y<=r.bottom+8)))return
    // Reserve an actual name-sized space even in the icon-only state.
    // This keeps a stationary cursor on the same icon when the name appears.
    let label
    if(entry.labelWidth){
      const dx=w+5+entry.labelWidth/2,outer=a<width/2?-1:1
      const sides=width<540&&b>y?[0,outer,-outer]:[outer,-outer]
      for(const dir of sides){
        const cx=a+dir*dx,cy=dir?b:b+2*h+6
        const box={left:cx-entry.labelWidth/2,right:cx+entry.labelWidth/2,top:cy-h,bottom:cy+h}
        if(box.left<8||box.right>width-8||box.bottom>height-8||occupied.some(r=>overlaps(box,r)))continue
        label={box,dir}
        break
      }
      if(!label)return
    }
    best={a,b,x,y,rect,line,cost,label}
  }
  attempt(cx,cy)
  if(best||!limit)return best
  for(const r of occupied){
    if(!overlaps({left:cx-w,right:cx+w,top:cy-h,bottom:cy+h},r))continue
    attempt(r.left-w-8,cy)
    attempt(r.right+w+8,cy)
    attempt(cx,r.top-h-8)
    attempt(cx,r.bottom+h+8)
  }
  const rise=h+24
  attempt(cx,y-rise)
  attempt(cx,y+rise)
  attempt(x-w-22,y)
  attempt(x+w+22,y)
  return best
}

export function createMarkers(onMeasure){
  const glass=[]
  let entries=[],obstacles=[]
  function measure(){
    onMeasure?.()
    const pins=[...document.querySelectorAll('#markers [data-point]')]
    const hidden=pins.map(pin=>pin.hidden)
    for(const pin of pins){
      if(pin.hidden)pin.hidden=false
      if(!pin.classList.contains('drawer-label'))pin.style.left=pin.style.top='0'
    }
    entries=pins.map((pin,index)=>{
      const {action,point,rank,unit,floor}=pin.dataset
      const pos=new Vector3(...point.split(',').map(Number))
      const owner=unit?unitFor(unit):null,level=Number(floor)
      const drawer=pin.classList.contains('drawer-label')
      const volume=!drawer&&markerVolume(action,owner,level,pos)
      pin.classList.toggle('world-pin',!!volume)
      const labelWidth=pin.matches('.amenity-pin:not(.selected)')&&!volume?pin.lastElementChild.offsetWidth:0
      return {pin,index,action,pos,volume,
        w:pin.offsetWidth/2,h:pin.offsetHeight/2,labelWidth,short:pin.classList.contains('short'),
        drawer,selected:pin.classList.contains('selected'),rank:Number(rank)||0,
        floor:level,unit:owner}
    })
    const bounds=key=>document.querySelector(key).getBoundingClientRect()
    obstacles=['#trail','#hint','#panel','header','#motion-editor','#lens-editor']
      .map(key=>document.querySelector(key)?.getBoundingClientRect()).filter(b=>b?.width&&b.height)
    // Reserve the complete path even if a wheel event stops the camera
    // before the CSS transition has finished. No layout reads during orbit.
    const notice=bounds('#notice')
    const offset=parseFloat(document.documentElement.style.getPropertyValue('--offset'))||0
    const travel=notice.width?(document.documentElement.clientWidth-offset-notice.left-notice.right)/2:0
    function sweep(r,dx){
      obstacles.push({left:r.left+Math.min(dx,0),right:r.right+Math.max(dx,0),top:r.top,bottom:r.bottom,control:true})
    }
    if(notice.width)sweep(notice,travel)
    sweep(bounds('.tools'),travel*2)
    for(const e of entries){
      let line=e.pin.previousElementSibling
      if(!line?.classList.contains('marker-link')){
        line=document.createElement('i')
        line.className='marker-link'+(e.selected?' active-link':'')
        line.setAttribute('aria-hidden','true')
        e.pin.before(line)
        e.pin.hidden=line.hidden=true
      }else e.pin.hidden=hidden[e.index]
      e.line=line
    }
  }
  function project(camera,width,height,mode,hover,slides,reserve){
    glass.length=0
    const occupied=[...obstacles],grounded=[...obstacles],plan=mode==='isolated',active=document.activeElement
    for(const entry of entries){
      entry.hover=entry.action===hover
      entry.focus=active===entry.pin
      entry.depth=entry.pos.distanceToSquared(camera.position)
    }
    // Points of interest already have space for their names. Reordering
    // them on hover can move the very icon that triggered the preview.
    entries.sort((a,b)=>b.selected-a.selected||
      (mode==='overview'||mode==='areas'||mode==='amenity'?0:b.focus-a.focus||b.hover-a.hover)||
      b.rank-a.rank||a.depth-b.depth||a.index-b.index)
    for(const entry of entries){
      // Keep the selected marker first. Reserve the projected controls
      // before secondary labels, so hovering a label cannot move a dial.
      if(reserve&&(!entry.selected||width<370)){
        reserve(occupied)
        reserve=null
      }
      const {pin,line,unit,floor,short,selected,focus}=entry
      if(entry.drawer&&!entry.hover){
        if(!pin.hidden)pin.hidden=true
        if(!line.hidden)line.hidden=true
        continue
      }
      if(entry.volume&&!plan){
        const rect=groundedMarker(entry,camera,width,height,slides,grounded)
        pin.hidden=!rect
        line.hidden=true
        if(rect){
          pin.classList.toggle('preview',entry.hover)
          occupied.push(rect)
          grounded.push(rect)
        }
        continue
      }
      let result,backup
      for(const [point,owner,anchor] of anchors(entry,camera,mode)){
        if(!plan&&!visiblePoint(camera,point,owner?.id))continue
        const level=floor||unit?.floor
        if(level)point.x+=slides[level]
        point.project(camera)
        if(Math.abs(point.z)>1)continue
        const x=(point.x+1)*width/2, y=(1-point.y)*height/2
        if(anchor?.side&&entry.action==='tower'&&x<2*entry.w+34)continue
        const spacing=width*camera.projectionMatrix.elements[0]*2.5/Math.sqrt(entry.depth)
        // Keep the small façade strip readable when retaining the wide view.
        const compact=selected&&(floor||unit?.floor)&&spacing<entry.w+34
        const away=mode==='overview'&&entry.labelWidth
        const side=anchor?.side||(away&&entry.action==='poi:jardim'&&width>=540?-1:0)
        const lifted=selected&&unit?.floor?Math.max(42,entry.h+18+spacing*.35):compact?42:0
        const lift=side?0:away||anchor?.below?-(entry.h+21):short&&!anchor?.roof?lifted:entry.h+29
        const limit=plan?0:selected||focus?98:unit&&mode==='list'?39:80
        result=place(entry,x,y,lift,width,height,occupied,limit,false,side)
        if(result)break
        // On very tight crops the whole storey can be behind the time
        // controls. Only a leader may then run *under* that UI, never a pin.
        if(selected||focus){
          const fallback=place(entry,x,y,lift,width,height,occupied,112,true,side)
          if(fallback&&(!backup||fallback.cost<backup.cost))backup=fallback
        }
      }
      result??=backup
      if(pin.hidden!==!result)pin.hidden=!result
      if(line.hidden!==!result?.line)line.hidden=!result?.line
      if(!result)continue
      const {a,b,x,y,rect}=result
      if(!selected&&!entry.drawer)glass.push(result)
      occupied.push(rect)
      if(result.label){
        occupied.push(result.label.box)
        pin.classList.toggle('name-left',result.label.dir<0)
        pin.classList.toggle('name-below',result.label.dir===0)
      }
      if(result.line){
        occupied.push(result.line)
        // Clip leaders at the capsule rim, including diagonal attachments.
        const distance=Math.hypot(a-x,b-y)
        const ax=Math.abs(a-x)/distance,ay=Math.abs(b-y)/distance
        const side=Math.max(0,entry.w-entry.h)
        const edge=ay*side<=ax*entry.h?ax*side+Math.sqrt(Math.max(0,entry.h**2-(ay*side)**2)):entry.h/ay
        const length=Math.max(0,distance-edge+.35).toFixed(2)
        if(entry.length!==length){
          line.style.width=length+'px'
          entry.length=length
        }
        line.style.transform='translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px) rotate('+Math.atan2(b-y,a-x).toFixed(6)+'rad)'
      }
      pin.classList.toggle('preview',entry.hover)
      // Keep the anchor in compositor space, leaving the centring
      // transform and the keyboard outline in the existing stylesheet.
      if(entry.drawer){
        pin.style.left=a+'px'
        pin.style.top=b+'px'
      }else pin.style.translate=a.toFixed(2)+'px '+b.toFixed(2)+'px'
    }
    reserve?.(occupied)
  }
  return {measure,project,glass}
}
