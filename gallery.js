import {icon} from './ui.js'
import {unitFor} from './catalog.js'
import {createPhotoStand} from './photoStand.js'
import './gallery.css'

// Import asset URLs, not the photographs. Only the visible thumbnails
// and their neighbours are needed until the camera focuses on a photo.
const urls=import.meta.glob(['./galeria/*.jpg','./galeria/mini/*.jpg','./visita/*.webp'],
  {eager:true,query:'?url',import:'default'})
const albums={
  site:[
    ['torre-18','Torre ao pôr do sol'],
    ['torre-vertical','Torre e varandas · Vista conceitual',2/3],
    ['piscina-quadrada','Ladrilhos e piscina · Vista conceitual',1],
    ['piscina-9','Piscina e solário'],
    ['casa-21','Casas à noite'],
    ['praca-18','Praça e pergolado'],
    ['jardim-9','Caminho dos jardins']
  ],
  '502':[['502-sala','Sala'],['502-varanda','Varanda'],['502-entrada','Entrada']],
  C01:[['c01-sala','Sala'],['c01-jardim','Jardim privativo'],['c01-entrada','Entrada'],
    ['c01-escada','Escada'],['c01-superior','Pavimento superior']]
}
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const clamp=(value,max)=>Math.min(max,Math.max(0,value))
const count=n=>String(n).padStart(2,'0')

export function createGallery(scene,refresh,onFocus,onBack){
  const stand=createPhotoStand(scene,refresh)
  const element=document.createElement('section')
  element.id='site-gallery'
  element.setAttribute('aria-label','Galeria de fotos')
  element.setAttribute('aria-roledescription','carrossel')
  element.innerHTML=`
    <div class="gallery-photos"><div class="gallery-strip"></div></div>
    <div class="gallery-nav">
      <button class="gallery-prev" aria-label="Foto anterior">${icon('prev',19)}</button>
      <span class="gallery-label" role="status"></span>
      <button class="gallery-next" aria-label="Próxima foto">${icon('next',19)}</button>
    </div>`
  const strip=element.querySelector('.gallery-strip'),nav=element.querySelector('.gallery-nav')
  const prev=nav.querySelector('.gallery-prev'),next=nav.querySelector('.gallery-next')
  const arrows=[prev,next]
  const label=nav.querySelector('.gallery-label')
  const controls=document.createElement('div')
  controls.id='gallery-controls'
  controls.hidden=true
  controls.innerHTML=`
    <button id="gallery-back">${icon('back',18)}Voltar</button>
    <span class="gallery-title"></span>
    <button id="gallery-tour" hidden aria-haspopup="dialog">${icon('orbit',18)}Tour 3D</button>`
  document.body.append(controls)
  const back=controls.querySelector('#gallery-back'),title=controls.querySelector('.gallery-title')
  const visit=controls.querySelector('#gallery-tour')
  const saved=new Map()
  let selected
  let album,photos,columns=3,requested=3,index=0,first=0,position=0,focused=false,frame,gesture,dragged=false

  function loadAround(start){
    for(let i=Math.max(0,start-1);i<Math.min(photos.length,start+columns+1);i++){
      const key=photos[i][0]
      stand.load(key,urls['./galeria/mini/'+key+'.jpg'])
    }
  }
  function paint(x){
    position=x
    const {rects,inset,occupied}=stand.paint(x)
    for(const {index,left,width} of rects){
      const button=strip.children[index]
      button.style.left=(left-inset)/occupied*100+'%'
      button.style.width=width/occupied*100+'%'
    }
  }
  function showState(){
    element.dataset.index=index
    element.dataset.first=first
    const key=photos[index][0]
    title.textContent=(selected?.name||'Pátio da Serra')+' · '+photos[index][1]+
      (selected&&selected.tourId!==selected.id?' · Imagem ilustrativa':'')
    visit.hidden=!selected
    if(selected){
      visit.dataset.action='photo-tour:'+key.split('-')[1]
      visit.setAttribute('aria-label','Tour 3D de '+selected.name+' a partir de '+photos[index][1])
    }
    label.textContent=count(index+1)+' / '+count(photos.length)
    prev.setAttribute('aria-disabled',(focused?index:first)===0)
    next.setAttribute('aria-disabled',focused?index===photos.length-1:first+columns===photos.length)
    nav.hidden=focused?photos.length===1:columns===photos.length
    for(let i=0;i<photos.length;i++){
      const button=strip.children[i]
      button.inert=i<first||i>=first+columns
      if(focused&&i===index)button.setAttribute('aria-current','true')
      else button.removeAttribute('aria-current')
    }
    loadAround(first)
    if(focused)stand.load(key,urls[album==='site'?'./galeria/'+key+'.jpg':'./visita/'+key+'.webp'],true)
  }
  function settle(){
    cancelAnimationFrame(frame)
    const start=performance.now(),delta=position-first
    if(reduce.matches||Math.abs(delta)<.001)return paint(first)
    function tick(now){
      const t=Math.max(0,(now-start)/1000)
      if(t>=.275||reduce.matches)return paint(first)
      const rest=Math.exp(-20*t)*(Math.cos(18*t)+20/18*Math.sin(18*t))
      paint(clamp(first+delta*rest,photos.length-columns))
      frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
  }

  // A camera move must not also move the strip under the clicked image.
  // Advance the strip only when the requested image is beyond either end.
  function focusPhoto(i){
    i=clamp(i,photos.length-1)
    if(focused&&i===index)return settle()
    stand.hover(null)
    index=i
    first=Math.max(index-columns+1,Math.min(index,first))
    showState()
    settle()
    onFocus(stand.frame(index,first))
  }
  function moveTo(i){
    if(gesture)return
    if(focused)return focusPhoto(i)
    first=index=clamp(i,photos.length-columns)
    showState()
    settle()
  }
  function step(direction){
    if((direction<0?prev:next).getAttribute('aria-disabled')!=='true')
      moveTo((focused?index:first)+direction)
  }
  prev.onclick=()=>step(-1)
  next.onclick=()=>step(1)
  back.onclick=()=>onBack()
  function setFocused(active){
    if(active===focused)return
    focused=active
    controls.hidden=!active
    element.classList.toggle('focused',active)
    const returnFocus=controls.contains(document.activeElement)
    const container=active?controls:element
    container.append(nav)
    if(!active)stand.load(null,null,true)
    showState()
    if(active)back.focus({preventScroll:true})
    else if(returnFocus)strip.children[index].focus({preventScroll:true})
  }
  window.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]'))return
    if((!focused&&!element.contains(e.target))||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.key==='Escape'&&focused)onBack()
    else if(e.key==='ArrowLeft')step(-1)
    else if(e.key==='ArrowRight')step(1)
    else if(e.key==='Home')moveTo(0)
    else if(e.key==='End')moveTo(photos.length-1)
    else return
    e.preventDefault()
    e.stopPropagation()
  },true)

  strip.addEventListener('pointerdown',e=>{
    if(gesture||!e.isPrimary||e.button!==0)return
    cancelAnimationFrame(frame)
    dragged=false
    stand.hover(null)
    e.target.setPointerCapture(e.pointerId)
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,u:stand.slideX(e),start:position,
      delta:0,time:e.timeStamp,velocity:0,nearest:first}
  })
  strip.addEventListener('pointermove',e=>{
    if(e.pointerId!==gesture?.id)return
    if(!dragged&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<4)return
    dragged=true
    element.classList.add('dragging')
    const delta=gesture.u-stand.slideX(e)
    const dt=Math.max(1,e.timeStamp-gesture.time)
    gesture.velocity=.55*gesture.velocity+.45*(delta-gesture.delta)*1000/dt
    gesture.delta=delta
    gesture.time=e.timeStamp
    const page=focused?Math.max(index+delta-columns+1,Math.min(index+delta,first)):gesture.start+delta
    const x=clamp(page,photos.length-columns)
    if(Math.round(x)!==gesture.nearest)loadAround(gesture.nearest=Math.round(x))
    if(position!==x)paint(x)
  })
  function release(e){
    if(e.pointerId!==gesture?.id)return
    const {start,time,velocity,delta}=gesture
    gesture=null
    element.classList.remove('dragging')
    if(e.type==='pointerup'&&dragged){
      const flick=e.timeStamp-time<85?Math.max(-.42,Math.min(.42,velocity*.12)):0
      const offset=focused&&Math.abs(delta)>.16&&Math.abs(delta)<1?Math.sign(delta):delta+flick
      moveTo(Math.round((focused?index:start)+offset))
    }else if(position!==first)settle()
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])strip.addEventListener(type,release)
  function resize(){
    cancelAnimationFrame(frame)
    columns=stand.setAlbum(photos,requested,selected?.mirrored)
    first=clamp(Math.max(index-columns+1,Math.min(index,first)),photos.length-columns)
    element.dataset.count=columns
    showState()
    paint(first)
  }
  function setCount(n){
    if(focused||gesture)return
    requested=Math.min(5,Math.max(1,Math.round(n)))
    if(photos&&columns!==Math.min(requested,photos.length))resize()
  }
  function setView(view){
    selected=view.mode==='unit'?unitFor(view.id):null
    const id=selected?.id||'site'
    if(album===id)return
    if(album)saved.set(album,{index,first})
    cancelAnimationFrame(frame)
    gesture=null
    element.classList.remove('dragging')
    if(photos)stand.hover(null)
    album=element.dataset.album=id
    photos=albums[selected?.tourId||'site']
    first=saved.get(id)?.first||0
    index=saved.get(id)?.index||0
    strip.replaceChildren(...photos.map(([key,name],i)=>{
      const button=document.createElement('button')
      button.className='gallery-open'
      button.dataset.index=i
      button.setAttribute('aria-label','Focar foto de '+(selected?.name||'Pátio da Serra')+' · '+name)
      button.onpointerenter=e=>{
        if(e.pointerType!=='touch'&&!gesture&&!focused)stand.hover(key)
      }
      button.onpointerleave=()=>stand.hover(null)
      button.onclick=e=>{if(!e.detail||!dragged)focusPhoto(i)}
      return button
    }))
    resize()
  }
  return {
    element,setView,setFocused,setCount,group:stand.group,setIntroElapsed:stand.setIntroElapsed,
    visibleRects:stand.visibleRects,minimumFraction:stand.minimumFraction,get depth(){return stand.depth},
    project:(camera,width,height,occupied)=>stand.project(element,camera,width,height,
      focused||nav.hidden?null:arrows,occupied),
    get dragging(){return !!gesture},get open(){return focused},get count(){return columns}
  }
}
