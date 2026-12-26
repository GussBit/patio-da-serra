import {Vector3,MathUtils} from 'three'
import {icon} from './ui.js'
import {bezier,openingMotion} from './motion.js'
import {createTimeArc} from './timeArc.js'
import {createClockDisplay} from './clockDisplay.js'
import {createGallery} from './gallery.js'
import {createEdgePan} from './edgePan.js'
import {createEdgeMotion,timerPath,reservePath,createPhotoRail} from './siteEdges.js'
import {createSiteControls} from './siteControls.js'
import './perimeter.css'

const {clamp}=MathUtils
const {curve,ruler,photos,buttons,menu}=openingMotion
const sides=['south','east','north','west']
// Reserve each part of a receding strip separately. A single large
// bounding rectangle would hide markers on the adjacent homes.
function photoBounds(gallery,camera,width,height,area,occupied){
  const {group}=gallery,point=new Vector3(),depth=gallery.depth/2
  let inFrame=true,visible=false
  for(const {left,right} of gallery.visibleRects()){
    const box={left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity}
    for(const xLocal of [left,right])for(const z of [-depth,depth]){
      point.set(xLocal,.055,z).applyMatrix4(group.matrixWorld).project(camera)
      if(Math.abs(point.z)>1)return {inFrame:false,visible:false}
      const x=(1+point.x)*width/2,y=(1-point.y)*height/2
      box.left=Math.min(box.left,x)
      box.right=Math.max(box.right,x)
      box.top=Math.min(box.top,y)
      box.bottom=Math.max(box.bottom,y)
    }
    if(box.left<0||box.right>area.right||box.top<0||box.bottom>area.bottom)inFrame=false
    if(box.right>0&&box.left<area.right&&box.top<height&&box.bottom>0){
      visible=true
      occupied.push(box)
    }
  }
  return {inFrame,visible}
}
export function createPerimeter(scene,calendar){
  const canvas=document.querySelector('#site'),main=canvas.parentElement
  const panel=document.querySelector('#panel'),handButton=document.querySelector('#move-view')
  const gallery=createGallery(scene.world,scene.refresh,focusPhoto,scene.returnFromPhotos),arc=createTimeArc(scene.setHour)
  const advance=createEdgeMotion(),clockDisplay=createClockDisplay(scene,calendar.group)
  const position=createPhotoRail(scene.world,gallery)
  const shortcut=document.createElement('button')
  shortcut.id='focus-gallery'
  shortcut.className='surface round'
  shortcut.setAttribute('aria-label','Ver fotos na maquete')
  shortcut.title='Ver fotos na maquete'
  shortcut.innerHTML=icon('camera',20)
  shortcut.hidden=true
  handButton.after(shortcut)
  shortcut.onclick=()=>{
    const current=card.querySelector('.gallery-open[data-index="'+card.dataset.index+'"]')
    current?.click()
  }
  const spatial=createSiteControls(scene)
  const {group}=gallery
  const fallbackClock=document.querySelector('#time')
  const card=gallery.element,dial=arc.element
  card.hidden=dial.hidden=true
  main.append(dial,card)
  let hand=false,active=null,track,columns=0,fromShortcut=false
  function focusPhoto(photo){
    if(!group.visible)return
    if(!gallery.open)fromShortcut=document.activeElement===shortcut
    edge.hide()
    gallery.setFocused(true)
    const point=group.localToWorld(new Vector3(photo.x,.055,0))
    scene.focusPhoto({point,yaw:group.rotation.y,span:photo.width*group.scale.x,depth:photo.depth*group.scale.x})
  }
  function closeGallery(){
    gallery.setFocused(false)
    if(fromShortcut)shortcut.focus({preventScroll:true})
  }
  function bounds(){
    const {height,width}=canvas.getBoundingClientRect()
    const right=!panel.hidden&&width>679?panel.getBoundingClientRect().left:width
    return {left:0,top:0,right,bottom:height}
  }
  function busy(){return arc.dragging||calendar.dragging||gallery.dragging||gallery.open||active?.node.id==='slider'}
  const edge=createEdgePan({bounds,pan:scene.panStep,wheel:scene.wheel,startDrag:scene.startDrag,
    blocked:()=>!!(busy()||scene.isInteracting()||document.querySelector('dialog[open]'))})

  function setHand(next){
    hand=next
    scene.preview(null)
    canvas.classList.toggle('pan-mode',hand)
    handButton.setAttribute('aria-pressed',String(hand))
    document.querySelector('#hint span').textContent=hand?'Arraste para mover':'Arraste para girar'
    scene.measure()
  }
  handButton.onclick=()=>setHand(!hand)
  handButton.addEventListener('keydown',e=>{
    const delta={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
    if(!delta)return
    e.preventDefault()
    scene.panStep(...delta)
  })
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&hand&&!document.querySelector('dialog[open],#lens-editor:not([hidden]),#motion-editor:not([hidden])')){
      e.stopPropagation()
      setHand(false)
    }
  },true)

  // Pinch belongs to the canvas. A second contact on a photo, clock
  // or gizmo must not turn into a camera gesture.
  document.addEventListener('pointerdown',e=>{
    const onMarker=e.pointerType==='touch'&&e.target.closest('#markers button')
    const node=onMarker?canvas:e.target.closest('#site,#time-arc,#solar-calendar,#slider,#site-gallery,#gallery-controls,#edge-pan,#orbit-gizmo')
    if(!node)return
    // Native canvas touches manage their own contacts. Navigation buttons
    // in the header and sheet are independent of gesture ownership.
    if(node===canvas&&e.pointerType==='touch'&&'TouchEvent' in window)return
    if(active&&!active.ids.has(e.pointerId)){
      const canvasPair=active.node===canvas&&node===canvas&&active.touch&&
        e.pointerType==='touch'&&active.ids.size<2
      if(canvasPair){active.ids.add(e.pointerId);return}
      e.preventDefault()
      e.stopImmediatePropagation()
      return
    }
    active={ids:new Set([e.pointerId]),node,touch:e.pointerType==='touch'}
    if(node===card&&!gallery.open)scene.pauseCamera()
  },true)
  function release(e){
    if(!active?.ids.delete(e.pointerId))return
    if(!active.ids.size)active=null
    scene.refresh()
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(name,release,true)
  window.addEventListener('blur',()=>{active=null;edge.hide()})
  const watch=new ResizeObserver(()=>scene.measure())
  for(const selector of ['.tools','#time'])watch.observe(document.querySelector(selector))

  const tools=main.querySelector('.tools')
  const targets=[dial,calendar.element,card,tools,main.querySelector('.head-actions'),main.querySelector('#hint')]
  let entrance=[],introPending=false,introStart=null
  function startIntro(){
    entrance.forEach(animation=>animation.cancel())
    introPending=true
    introStart=null
    targets.forEach(node=>{node.inert=true})
    const fade=(node,delay,duration,{slide=0,property='opacity'}={})=>{
      const from={[property]:0},to={[property]:1}
      if(slide){
        from.translate='0 '+slide+'px'
        to.translate='0 0'
      }
      const animation=node.animate([from,to],{
        delay,duration,easing:'cubic-bezier('+curve.join(',')+')',fill:'backwards'
      })
      animation.pause()
      animation.currentTime=0
      entrance.push(animation)
    }
    const ticks=[...dial.querySelectorAll('.timer-tick')]
    const min=Number(dial.getAttribute('aria-valuemin')),max=Number(dial.getAttribute('aria-valuemax'))
    ticks.forEach((tick,index)=>fade(tick,index*ruler.step,ruler.duration,{property:'strokeOpacity'}))
    dial.querySelectorAll('.arc-period').forEach(node=>{
      const index=Math.round((Number(node.dataset.hour)-min)/(max-min)*(ticks.length-1))
      fade(node.parentElement,index*ruler.step+110,440)
    })
    fade(dial.querySelector('.arc-light'),345,520)
    fade(dial.querySelector('.arc-inner-light'),345,520,{property:'fillOpacity'})
    main.querySelectorAll('#site-gallery .gallery-nav button').forEach((node,index)=>
      fade(node,buttons.start+index*buttons.step,buttons.duration,{slide:5}))
    main.querySelectorAll('.head-actions > button,.tools > :not(#quality-box),#hint button')
      .forEach((node,index)=>fade(node,buttons.start+index*buttons.step,buttons.duration,{slide:7}))
  }
  function revealIntro(now,instant=false){
    if(!introPending&&!instant)return
    introPending=false
    introStart=instant?null:now
    const batch=entrance
    if(instant){
      batch.forEach(animation=>animation.cancel())
      targets.forEach(node=>{node.inert=false})
      return
    }
    batch.forEach(animation=>animation.play())
    Promise.allSettled(batch.map(animation=>animation.finished)).then(()=>{
      if(entrance===batch)targets.forEach(node=>{node.inert=false})
    })
  }

  function project({camera,pose,width,height,occupied,selectionBox,now,reduced}){
    const elapsed=introStart===null?Infinity:now-introStart
    if(elapsed>=photos.settle)introStart=null
    else scene.refresh()
    gallery.setIntroElapsed(elapsed)
    const selectorFade=bezier(curve,clamp((elapsed-menu.start)/menu.duration,0,1))
    if(gallery.open){
      calendar.setPath(null)
      clockDisplay.hide()
      spatial.hide()
      if(card.hidden)card.hidden=false
      gallery.project(camera,width,height)
      return
    }
    const right=width-Math.max(0,parseFloat(document.documentElement.style.getPropertyValue('--offset'))||0)
    const area={left:0,top:0,right,bottom:height}
    const holdArc=arc.dragging||active?.node===dial
    const holdCalendar=calendar.dragging||active?.node===calendar.element
    const holdCard=gallery.dragging||gallery.open||active?.node===card
    const {side,travel,moving}=advance(pose.yaw,now,reduced,holdArc||holdCalendar||holdCard)
    spatial.project(camera,width,height,area,occupied,travel,side,now,reduced,selectorFade)
    if(shortcut.disabled!==!!moving)shortcut.disabled=!!moving
    if(moving)scene.refresh()
    if(dial.dataset.side!==sides[side]){
      dial.dataset.side=sides[side]
      card.dataset.side=sides[(side+1)%4]
    }
    if(canvas.classList.contains('lens-picking')){
      position(0,false)
      if(!card.hidden)card.hidden=true
      calendar.setPath(null)
      clockDisplay.hide()
      gallery.project(camera,width,height)
      return
    }
    if(!holdArc){
      track=timerPath(travel,camera,width,height,area,occupied)
      arc.setPath(track)
    }
    // A tight crop can put every edge of the site outside a phone's
    // viewport. Keep the same time input reachable until an edge returns.
    const fallback=width<680&&!panel.hidden&&(dial.hidden||active?.node.id==='slider')
    if(fallbackClock.hidden===!!fallback)fallbackClock.hidden=!fallback
    const displayReveal=bezier(curve,clamp((elapsed-140)/520,0,1))
    if(dial.hidden||width<680)clockDisplay.hide()
    else clockDisplay.position(dial.querySelector('.arc-time').textContent,travel,displayReveal)
    reservePath(track,occupied)
    if(!holdCalendar){
      const compact=width<680
      const datePath=(edge,gap,minRun)=>timerPath(edge,camera,width,height,area,occupied,undefined,{gap,minRun})
      let dateEdge=travel-1
      let path=datePath(dateEdge,compact?24:28,compact?52:87)??datePath(dateEdge,18,compact?52:74)
      if(!path){
        dateEdge=travel-2
        path=datePath(dateEdge,compact?24:28,compact?68:87)
      }
      calendar.frame(camera,width,height,displayReveal,dateEdge,track)
      calendar.setPath(path,area)
    }else camera.layers.enable(5)
    calendar.reserve(occupied)
    if(!holdCard){
      // Count from the available length in CSS pixels at the orbit centre.
      // The estimate is invariant under yaw, so rotating in place never
      // reshuffles the photos. A small dead band filters wheel inertia.
      const length=side%2?60.28:44.28
      const pixels=length*height/(2*pose.distance*Math.tan(pose.fov*Math.PI/360))
      const available=Math.min(right*.96,pixels)
      let next=5
      while(next>1&&available*gallery.minimumFraction(next)<105)next--
      if(!moving&&next!==columns&&(!columns||next<columns||available*gallery.minimumFraction(next)>117)){
        columns=next
        gallery.setCount(columns)
      }
      position(travel,true)
    }
    const photoStart=occupied.length
    if(group.visible){
      const {inFrame,visible}=photoBounds(gallery,camera,width,height,area,occupied)
      if(card.hidden!==!visible)card.hidden=!visible
      if(!holdCard&&shortcut.hidden!==inFrame)shortcut.hidden=inFrame
    }else if(!card.hidden)card.hidden=true
    gallery.project(camera,width,height,occupied.slice(0,photoStart))
  }
  function setView(view){
    edge.hide()
    gallery.setView(view)
    spatial.setView(view)
  }
  return {group,spatialGroup:spatial.group,solarGroup:calendar.group,get hand(){return hand},get busy(){return !!busy()},project,bounds,setView,
    setHour(hour,night,shortcuts){arc.setShortcuts(shortcuts);arc.setHour(hour,night)},closeGallery,startIntro,revealIntro,get introPending(){return introPending},hideGallery:()=>{calendar.setPath(null);clockDisplay.hide();spatial.hide();position(0,false)}}
}
