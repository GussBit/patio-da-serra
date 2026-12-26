import { Quaternion, Ray, Vector3 } from 'three'
import { btn, modeNames } from './ui.js'
import { houses } from './catalog.js'
import { buildingVolume } from './selection.js'
import { timerPath } from './siteEdges.js'
import { createMenuSurface } from './spatialMenuSurface.js'
import './siteControls.css'
import './gizmoGlass.css'

const axes=[
  ['x','X','Vista direita (+X)',[1,0,0]],['-x','−X','Vista esquerda (−X)',[-1,0,0]],
  ['y','Y','Vista superior (+Y)',[0,1,0]],['-y','','Eixo vertical inferior',[0,-1,0]],
  ['z','Z','Vista frontal (+Z)',[0,0,1]],['-z','−Z','Vista posterior (−Z)',[0,0,-1]],
]
const ns='http://www.w3.org/2000/svg'
const sides=['norte','oeste','sul','leste']
const sphereRadius=44
const axisRadius=sphereRadius*.79
const residences=['tower',...Object.keys(houses).map(id=>'unit:'+id)].map(buildingVolume)
const rings=[]
for(let i=0;i<6;i++){
  const yaw=i*Math.PI/6
  rings.push(Array.from({length:33},(_,j)=>{
    const t=j*Math.PI/16
    return new Vector3(Math.cos(yaw)*Math.sin(t),Math.cos(t),Math.sin(yaw)*Math.sin(t))
  }))
}
for(const y of [-.65,-.33,0,.33,.65]){
  const r=Math.sqrt(1-y*y)
  rings.push(Array.from({length:33},(_,j)=>{
    const t=j*Math.PI/16
    return new Vector3(r*Math.cos(t),y,r*Math.sin(t))
  }))
}

export function createSiteControls(scene){
  const group=document.createElement('div')
  group.id='site-modes'
  group.hidden=true
  group.setAttribute('role','group')
  group.setAttribute('aria-label','Navegar na maquete')
  group.innerHTML=Object.entries(modeNames).map(([key,label],i)=>
    btn(label,key,['layers','building','house','trees'][i])).join('')
  for(const name of ['top','bottom','start','end']){
    const edge=document.createElement('span')
    edge.className='site-mode-edge'
    edge.dataset.edge=name
    edge.setAttribute('aria-hidden','true')
    group.append(edge)
  }
  document.querySelector('main').append(group)
  const modes=[...group.querySelectorAll('button')]
  const surface=createMenuSurface(scene.world,group,scene.refresh)
  const touchMenu=matchMedia('(pointer:coarse), (hover:none)')
  let pose=null,lastFrame=0,hover=false,focus=false,raised=false
  function raise(){
    raised=!touchMenu.matches&&(hover||focus)
    group.classList.toggle('raised',raised)
    if(raised)surface.plate.visible=false
    scene.refresh()
  }
  for(const edge of group.querySelectorAll('.site-mode-edge')){
    edge.addEventListener('pointerenter',event=>{
      if(event.pointerType==='touch')return
      hover=true
      raise()
    })
  }
  group.addEventListener('pointerleave',()=>{hover=false;raise()})
  group.addEventListener('focusin',event=>{focus=event.target.matches(':focus-visible');raise()})
  group.addEventListener('focusout',event=>{
    focus=group.contains(event.relatedTarget)&&event.relatedTarget.matches(':focus-visible')
    raise()
  })
  function hide(){
    if(!group.hidden)group.hidden=true
    surface.hide()
    pose=null
  }

  const gizmo=document.createElement('div')
  gizmo.id='orbit-gizmo'
  gizmo.setAttribute('role','group')
  gizmo.setAttribute('aria-label','Gizmo de orientação em três eixos')
  gizmo.setAttribute('aria-description','Arraste a esfera para orbitar ou clique num eixo para alinhar a câmera.')
  gizmo.title='Arraste para orbitar'
  const diagram=document.createElementNS(ns,'svg')
  diagram.setAttribute('viewBox','0 0 104 104')
  diagram.setAttribute('aria-hidden','true')
  diagram.innerHTML=`
    <defs>
      <radialGradient id="gizmo-glass">
        <stop offset="0" stop-color="var(--glass-depth)" stop-opacity=".05"/>
        <stop offset=".67" stop-color="var(--glass-depth)" stop-opacity=".07"/>
        <stop offset=".86" stop-color="var(--glass-shade)" stop-opacity=".09"/>
        <stop offset=".94" stop-color="white" stop-opacity=".11"/>
        <stop offset="1" stop-color="var(--glass-depth)" stop-opacity=".13"/>
      </radialGradient>
      <linearGradient id="gizmo-glint">
        <stop stop-color="white" stop-opacity="0"/>
        <stop offset=".43" stop-color="white"/>
        <stop offset="1" stop-color="white" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="gizmo-rim" x1="18%" y1="10%" x2="83%" y2="87%">
        <stop stop-color="white"/>
        <stop offset=".22" stop-color="var(--glass-edge)" stop-opacity=".72"/>
        <stop offset=".54" stop-color="var(--glass-shade)" stop-opacity=".32"/>
        <stop offset=".8" stop-color="var(--glass-light)"/>
        <stop offset="1" stop-color="white"/>
      </linearGradient>
    </defs>
    <circle cx="52" cy="52" r="${sphereRadius}" fill="url(#gizmo-glass)" class="gizmo-sphere"/>
    <path class="gizmo-back"/>
    <path class="gizmo-front"/>
    <g class="gizmo-glints">
      <path d="M12 37a43 43 0 0 1 33-27" stroke-width="1.7"/>
      <path d="M16 35a40 40 0 0 1 17-18" stroke-width="2.7" opacity=".46"/>
      <path d="M93 65a43 43 0 0 1-36 30" stroke-width="1.5"/>
      <path d="M91 62a40 40 0 0 1-35 30" stroke-width="2.7" opacity=".6"/>
    </g>`
  const front=diagram.querySelector('.gizmo-front'),back=diagram.querySelector('.gizmo-back')
  gizmo.append(diagram)
  const links=axes.map(([axis,text,label,xyz])=>{
    const line=document.createElementNS(ns,'line')
    line.setAttribute('x1','52')
    line.setAttribute('y1','52')
    line.dataset.axis=axis.at(-1)
    diagram.append(line)
    const dot=document.createElement(text?'button':'span')
    dot.dataset.axis=axis.at(-1)
    dot.style.left=dot.style.top='50%'
    dot.className='gizmo-dot'+(axis.startsWith('-')?' far':'')
    dot.textContent=text
    if(text){
      dot.type='button'
      dot.title=label
      dot.setAttribute('aria-label',label)
      dot.onclick=()=>scene.orientAxis(axis)
    }else dot.setAttribute('aria-hidden','true')
    gizmo.append(dot)
    return {line,dot,direction:new Vector3(...xyz)}
  })
  document.querySelector('.tools').prepend(gizmo)

  let drag=null,ignoreClick=false
  gizmo.addEventListener('pointerdown',event=>{
    if(drag||!event.isPrimary||event.button!==0)return
    ignoreClick=false
    const target=event.target.closest('button')||gizmo
    target.setPointerCapture(event.pointerId)
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,started:false}
  })
  gizmo.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y
    if(!drag.started){
      if(Math.hypot(dx,dy)<4)return
      scene.pauseCamera()
      drag.pose=scene.save()
      drag.started=true
      ignoreClick=true
      gizmo.classList.add('dragging')
    }
    scene.orbitDrag(drag.pose,dx,dy)
  })
  function endDrag(event){
    if(drag?.id!==event.pointerId)return
    drag=null
    gizmo.classList.remove('dragging')
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])gizmo.addEventListener(type,endDrag)
  gizmo.addEventListener('click',event=>{
    if(ignoreClick&&event.detail!==0){
      event.preventDefault()
      event.stopPropagation()
      ignoreClick=false
    }
  },true)

  const rotation=new Quaternion(),point=new Vector3()
  const touchRay=new Ray(),hit=new Vector3(),forward=new Vector3()
  // The overlay and its depth-tested copy use the same unrotated box.
  // Only typography and responsive layout changes need a new measurement.
  let layout
  const invalidateLayout=()=>{layout=null;scene.refresh()}
  new ResizeObserver(invalidateLayout).observe(group)
  touchMenu.addEventListener('change',invalidateLayout)
  window.addEventListener('resize',invalidateLayout)
  document.fonts?.addEventListener('loadingdone',invalidateLayout)
  function measure(){
    const w=group.offsetWidth,h=group.offsetHeight,left=group.clientLeft
    const style=getComputedStyle(group)
    const width=parseFloat(style.width)||w,height=parseFloat(style.height)||h
    const buttons=modes.map(button=>({
      button,x:left+button.offsetLeft,bw:button.offsetWidth,bh:button.offsetHeight
    }))
    return {w,h,width,height,buttons}
  }
  function enableVisibleButtons(camera,width,height,depth,cx,cy,cos,sin){
    forward.set(0,0,-1).applyQuaternion(camera.quaternion)
    touchRay.origin.copy(camera.position)
    for(const {button,x:left,bw} of layout.buttons){
      // Buttons are vertically centred. Rotate their local centres with
      // the menu instead of forcing layout for every individual button.
      const dx=left+bw/2-layout.width/2
      const x=cx+dx*cos,y=cy+dx*sin
      touchRay.direction.set(2*x/width-1,1-2*y/height,.5).unproject(camera).sub(camera.position).normalize()
      const occluded=residences.some(box=>touchRay.intersectBox(box,hit)&&
        hit.sub(camera.position).dot(forward)<depth-.1)
      button.classList.toggle('occluded',occluded)
    }
  }
  const projected=rings.map(ring=>ring.map(()=>new Vector3()))
  let lastRotation
  function updateSphere(){
    if(lastRotation&&Math.abs(rotation.dot(lastRotation))>.9999997)return
    lastRotation??=new Quaternion()
    lastRotation.copy(rotation)
    let visible='',receding=''
    for(let i=0;i<rings.length;i++){
      const ring=rings[i],row=projected[i]
      let previous
      for(let j=0;j<row.length;j++){
        const p=row[j].copy(ring[j]).applyQuaternion(rotation)
        const coords=(52+p.x*sphereRadius).toFixed(1)+','+(52-p.y*sphereRadius).toFixed(1)
        if(j){
          // Keep separate line segments, including the dash phase on the back.
          if(row[j-1].z+p.z>=0)visible+='M'+previous+'L'+coords
          else receding+='M'+previous+'L'+coords
        }
        previous=coords
      }
    }
    front.setAttribute('d',visible)
    back.setAttribute('d',receding)
    for(const {line,dot,direction} of links){
      point.copy(direction).applyQuaternion(rotation)
      const x=52+point.x*axisRadius,y=52-point.y*axisRadius
      line.setAttribute('x2',x)
      line.setAttribute('y2',y)
      line.style.opacity=String(.54+.36*point.z)
      dot.style.translate='calc(-50% + var(--gizmo-size) * '+((x-52)/104)+') calc(-50% + var(--gizmo-size) * '+((y-52)/104)+')'
      dot.style.zIndex=String(Math.round((point.z+1)*10)+1)
      dot.style.opacity=String(.94+.06*point.z)
    }
  }
  function project(camera,width,height,area,occupied,travel,side,now,reduced,reveal=1){
    rotation.copy(camera.quaternion).invert()
    updateSphere()

    // Use precisely the same edge projection, outward gap and obstacle
    // clipping as the time ruler. Lift the far edge above the buildings.
    const touch=touchMenu.matches
    if(group.hidden){group.hidden=false;layout=null}
    if(touch&&!layout)layout=measure()
    const menuWidth=touch?layout.w:0
    let longest
    function projectedEdge(edge,elevation,obstacles,minLength){
      const path=timerPath(edge,camera,width,height,area,obstacles,elevation)
      let candidate
      for(let i=1;i<(path?.length??0);i++){
        const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y
        const length=Math.hypot(dx,dy)
        const angle=Math.atan2(dx<0?-dy:dy,Math.abs(dx))
        // Keep the labels readable at steep camera angles.
        if(Math.abs(angle)>Math.PI*.29)continue
        const position={x:(a.x+b.x)/2,y:(a.y+b.y)/2,angle}
        if(!candidate||length>candidate.length)candidate={a,b,...position,length}
      }
      return candidate?.length>=minLength?candidate:null
    }
    for(const elevation of [17.5,15.5]){
      longest=projectedEdge(travel+2,elevation,occupied,touch?menuWidth+6:149)
      if(longest)break
    }
    if(touch&&!longest){
      for(const edge of [travel+2,travel+1,travel+3,travel]){
        longest=projectedEdge(edge,17.5,[],menuWidth*.78)
        if(longest)break
      }
      if(!longest)return hide()
    }
    if(group.dataset.side!==sides[side])group.dataset.side=sides[side]
    group.classList.toggle('direct-menu',!longest)
    group.classList.toggle('touch-projection',touch)
    group.style.opacity=reveal===1?'':String(reveal)
    if(group.inert!==(reveal<.85))group.inert=reveal<.85
    if(!raised||!pose){
      const compact=group.classList.contains('compact')
      const next=!longest||longest.length<(compact?441:412)
      if(next!==compact){group.classList.toggle('compact',next);layout=null}
    }
    layout??=measure()
    const {w,h}=layout
    const target=longest?{
      x:longest.x,y:longest.y,
      angle:longest.angle,depth:2/(1/longest.a.depth+1/longest.b.depth)
    }:{x:(area.left+area.right)/2,y:Math.max(88,height*.19),angle:0,depth:camera.near*2}
    const dt=Math.max(.001,Math.min(.05,(now-lastFrame)/1000))
    lastFrame=now
    let settling=false
    if(!pose||reduced||(!raised&&Math.abs(pose.angle-target.angle)>.9))pose=target
    else if(!raised){
      const rate=1-Math.exp(-12*dt)
      for(const key in target)pose[key]+=(target[key]-pose[key])*rate
      settling=Math.abs(pose.x-target.x)+Math.abs(pose.y-target.y)>.35||
        Math.abs(pose.angle-target.angle)>.001||Math.abs(pose.depth-target.depth)>.05
      if(!settling)pose=target
    }
    group.style.transform='translate('+(pose.x-w/2).toFixed(2)+'px,'+(pose.y-h/2).toFixed(2)+'px) rotate('+pose.angle.toFixed(5)+'rad)'
    if(longest)surface.position(camera,width,height,pose,layout,raised,reveal)
    else surface.hide()
    if(settling)scene.refresh()
    // CSS applies a short lift animation only while the desktop menu is
    // raised. During orbit we already know its entire transformed footprint.
    if(raised){occupied.push(group.getBoundingClientRect());return}
    const cos=Math.cos(pose.angle),sin=Math.sin(pose.angle)
    const cx=pose.x+(layout.width-w)/2,cy=pose.y+(layout.height-h)/2
    const dx=(Math.abs(cos)*layout.width+Math.abs(sin)*layout.height)/2
    const dy=(Math.abs(sin)*layout.width+Math.abs(cos)*layout.height)/2
    if(touch)enableVisibleButtons(camera,width,height,pose.depth,cx,cy,cos,sin)
    occupied.push({left:cx-dx,top:cy-dy,right:cx+dx,bottom:cy+dy})
  }
  function setView(view){
    const unit=view.mode==='unit'
    const section=unit?(view.id.startsWith('C')?'houses':'tower'):
      ({isolated:'tower',amenity:'areas',list:'overview'}[view.mode]||view.mode)
    modes.forEach(button=>{
      const active=button.dataset.action===section
      button.classList.toggle('active',active)
      button.setAttribute('aria-pressed',String(active))
    })
  }
  return {project,setView,hide,group:surface.group}
}
