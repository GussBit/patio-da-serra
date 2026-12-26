import './edgePan.css'

const directions={
  left:[-1,0,0,'para a esquerda'],right:[1,0,180,'para a direita'],
  top:[0,-1,90,'para cima'],bottom:[0,1,-90,'para baixo']
}
const obstacles='#air-panel:not([hidden]),header>*,#trail:not(:empty),#hint,#time,#notice,.tools,#panel,#time-arc .timer-tick.hour,#time-arc .timer-tick.major,#time-arc .arc-period,#site-gallery,'+
  '#motion-editor,#lens-editor,#markers .marker,#markers .marker-link,#status:not(:empty),#loading'

// Work along the selected edge. Allow a shallower crescent beside controls,
// and only slide its centre if the strip itself is interrupted by a label.
function fit(side,b,pointer){
  const vertical=side==='left'||side==='right'
  const start=vertical?b.top:b.left,end=vertical?b.bottom:b.right
  const limits=[]
  for(const node of document.querySelectorAll(obstacles)){
    if(node.hidden)continue
    const r=node.getBoundingClientRect()
    if(!r.width||!r.height||r.right<=b.left||r.left>=b.right||r.bottom<=b.top||r.top>=b.bottom)continue
    const gap={left:r.left-b.left,right:b.right-r.right,top:r.top-b.top,bottom:b.bottom-r.bottom}[side]
    if(gap<48)limits.push({a:vertical?r.top:r.left,b:vertical?r.bottom:r.right,gap:gap-3})
  }
  for(const length of [92,60]){
    const half=length/2,pad=half+4
    const clamp=x=>Math.max(start+half,Math.min(end-half,x))
    const options=[clamp(pointer)]
    if(length===60){
      for(const r of limits)options.push(clamp(r.a-pad),clamp(r.b+pad))
      options.sort((a,b)=>Math.abs(a-pointer)-Math.abs(b-pointer))
    }
    for(const center of options){
      if(Math.abs(center-pointer)>130)break
      let depth=length===92?44:32
      for(const r of limits)if(center+pad>r.a&&center-pad<r.b)depth=Math.min(depth,r.gap)
      if(depth<(length===92?30:13))continue
      return {x:vertical?b[side]:center,y:vertical?center:b[side],length,depth}
    }
  }
}

export function createEdgePan({pan,bounds,blocked,wheel,startDrag}){
  const canHover=matchMedia('(any-hover:hover) and (any-pointer:fine)')
  const element=document.createElement('button')
  element.id='edge-pan'
  element.type='button'
  element.innerHTML='<span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7"/></svg></span>'
  const haze=document.createElement('div')
  haze.id='edge-pan-blur'
  haze.setAttribute('aria-hidden','true')
  document.querySelector('#markers').before(haze)
  document.querySelector('main').append(element)
  function placeHaze(side,b,pos){
    const vertical=side==='left'||side==='right'
    const start=vertical?b.top:b.left,end=vertical?b.bottom:b.right
    const center=vertical?pos.y:pos.x
    const span=(end-start)*.7
    const leading=Math.max(start,Math.min(end-span,center-span/2))
    const depth=Math.min(200,(vertical?b.right-b.left:b.bottom-b.top)*.25)
    const x=vertical?(side==='left'?b.left:b.right-depth):leading
    const y=vertical?leading:(side==='top'?b.top:b.bottom-depth)
    Object.assign(haze.style,{left:x+'px',top:y+'px',
      width:(vertical?depth:span)+'px',height:(vertical?span:depth)+'px'})
    haze.style.setProperty('--pan-focus',(center-leading)/span*100+'%')
    haze.dataset.side=side
  }
  let pressed=null
  function hide(){
    if(element.dataset.side)delete element.dataset.side
    if(haze.dataset.side)delete haze.dataset.side
  }
  function track(e){
    if(pressed===e.pointerId)return
    if(!canHover.matches||e.pointerType==='touch'||e.buttons||e.shiftKey||
      (e.target.id!=='site'&&e.target!==element))return hide()
    const b=bounds()
    const distances={left:e.clientX-b.left,right:b.right-e.clientX,top:e.clientY-b.top,bottom:b.bottom-e.clientY}
    let side=element.dataset.side||'left'
    for(const key in distances)if(distances[key]<distances[side])side=key
    if(distances[side]<0||distances[side]>68||blocked())return hide()
    // Hold the hit target still, except when crossing a corner diagonal.
    if(e.target===element&&side===element.dataset.side)return
    const pos=fit(side,b,side==='left'||side==='right'?e.clientY:e.clientX)
    if(!pos)return hide()
    const {x,y,depth,length}=pos
    const [,,angle,label]=directions[side]
    if(element.dataset.side!==side){
      element.setAttribute('aria-label','Mover vista '+label)
      element.dataset.side=side
    }
    element.classList.toggle('slim',depth<19)
    placeHaze(side,b,pos)
    element.style.width=depth+'px'
    element.style.height=length+'px'
    element.style.transform='translate3d('+x+'px,'+(y-length/2)+'px,0) rotate('+angle+'deg)'
  }
  document.addEventListener('pointermove',track,{capture:true,passive:true})
  document.addEventListener('pointerdown',e=>{if(e.target!==element)hide()},true)
  document.addEventListener('wheel',e=>{if(e.target!==element)hide()},{capture:true,passive:true})
  document.addEventListener('keydown',e=>{if(e.target!==element||e.key==='Escape')hide()},true)
  document.documentElement.addEventListener('pointerleave',hide)
  window.addEventListener('blur',hide)
  window.addEventListener('resize',hide)
  canHover.addEventListener('change',hide)
  element.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch'||blocked())return hide()
    if(e.button===1||(e.button===0&&e.shiftKey)){
      hide()
      startDrag(e)
      return
    }
    if(e.button!==0)return hide()
    e.preventDefault()
    pressed=e.pointerId
    element.setPointerCapture(pressed)
  })
  element.addEventListener('lostpointercapture',()=>{pressed=null})
  element.addEventListener('pointercancel',hide)
  element.addEventListener('pointerup',e=>{
    if(document.elementFromPoint(e.clientX,e.clientY)!==element)hide()
  })
  element.addEventListener('click',e=>{
    const side=element.dataset.side
    if(!side||blocked()||e.pointerType==='touch')return hide()
    const [dx,dy]=directions[side]
    pan(dx,dy)
  })
  element.addEventListener('wheel',e=>{
    hide()
    wheel(e)
  },{passive:false})
  return {element,hide}
}
