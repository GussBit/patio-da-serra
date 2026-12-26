import {icon,presets} from './ui.js'
import {firstClockHour as dawn,lastClockHour as dusk} from './solarClock.js'
import './timeArc.css'

const span=dusk-dawn, minutesPerTick=15, divisions=span*60/minutesPerTick
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const two=n=>String(n).padStart(2,'0')

function tick(i){
  const name=i%16===0?'major':i%4===0?'hour':i%2===0?'minor half':'minor quarter'
  return '<line class="timer-tick '+name+'"/>'
}
export function createTimeArc(onHour){
  const element=document.createElement('div')
  element.id='time-arc'
  element.hidden=true
  element.tabIndex=0
  element.setAttribute('role','slider')
  element.setAttribute('aria-label','Horário na maquete')
  element.setAttribute('aria-valuemin',dawn)
  element.setAttribute('aria-valuemax',dusk)
  element.setAttribute('aria-description','Use as setas para avançar uma marca ou Page Up e Page Down para avançar uma hora.')
  element.innerHTML=`<svg class="arc-face" aria-hidden="true" focusable="false" preserveAspectRatio="none">
    <defs><radialGradient id="time-arc-glow">
      <stop class="arc-glow-center" offset="0%" stop-opacity=".50"/>
      <stop class="arc-glow-mid" offset="36%" stop-opacity=".21"/>
      <stop class="arc-glow-edge" offset="68%" stop-opacity=".055"/>
      <stop class="arc-glow-edge" offset="100%" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="time-arc-bloom">
      <stop offset="0" stop-opacity=".305"/>
      <stop offset=".25" stop-opacity=".247"/>
      <stop offset=".5" stop-opacity=".130"/>
      <stop offset=".75" stop-opacity=".032"/>
      <stop offset="1" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="time-arc-core">
      <stop offset="0" stop-opacity=".01"/>
      <stop offset=".125" stop-opacity=".05"/>
      <stop offset=".25" stop-opacity=".21"/>
      <stop offset=".375" stop-opacity=".54"/>
      <stop offset=".5" stop-opacity=".75"/>
      <stop offset=".625" stop-opacity=".54"/>
      <stop offset=".75" stop-opacity=".21"/>
      <stop offset=".875" stop-opacity=".05"/>
      <stop offset="1" stop-opacity=".01"/>
    </linearGradient>
    <radialGradient id="period-shadow">
      <stop offset="0" stop-opacity=".052"/>
      <stop offset=".28" stop-opacity=".040"/>
      <stop offset=".5" stop-opacity=".021"/>
      <stop offset=".7" stop-opacity=".007"/>
      <stop offset="1" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="period-rim" x1=".05" y1="0" x2=".75" y2="1">
      <stop offset=".06" stop-color="white"/>
      <stop offset=".5" stop-color="var(--shade)"/>
      <stop offset=".92" stop-color="var(--glass-highlight)"/>
      <stop offset="1" stop-color="var(--glass-reflex)"/>
    </linearGradient></defs>
    <g class="arc-light">
      <ellipse class="arc-glow" rx="29" ry="29" fill="url(#time-arc-glow)"/>
      <ellipse class="arc-bloom" rx="19" ry="34" fill="url(#time-arc-bloom)"/>
    </g>
    <g class="tick-projection">
      <svg class="timer-ticks" height="1" overflow="visible" stroke-linecap="round">${Array.from({length:divisions+1},(_,i)=>tick(i)).join('')}</svg>
    </g>
    <rect class="arc-inner-light" x="-4" width="8" rx="3" fill="url(#time-arc-core)"/>
    <polyline class="arc-track" fill="none" stroke="transparent" stroke-width="42"
              stroke-linecap="round" stroke-linejoin="round"/>
    ${presets.map(([,time,name])=>'<g class="arc-period-slot">'+
      '<circle cx="7.5" cy="15" r="41" fill="url(#period-shadow)"/>'+
      '<g class="arc-period" data-hour="'+time+'">'+
      '<rect x="-7.5" y="-7.5" width="30" height="30"/>'+icon(name,15)+'</g></g>').join('')}
  </svg><span class="arc-time" aria-hidden="true"></span>`
  const svg=element.querySelector('.arc-face')
  const track=svg.querySelector('.arc-track')
  const glow=svg.querySelector('.arc-glow'),innerLight=svg.querySelector('.arc-inner-light')
  const light=glow.parentElement,bloom=light.querySelector('.arc-bloom')
  const tickBox=svg.querySelector('.timer-ticks'),projection=tickBox.parentElement
  const ticks=[...svg.querySelectorAll('.timer-tick')]
  const periods=[...svg.querySelectorAll('.arc-period')]
  const label=element.querySelector('.arc-time')
  let shortcutHours=presets.map(([,time])=>time)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let left,top,run=0,segments=[],pathKey,pending,drag,frame
  let hour=document.querySelector('#slider').valueAsNumber,lift=0,speed=0,deformed=false
  let tickStep=1,coloredTicks=[],colorKey,activeTick=-1,compact=false
  const tickPosition=()=>clamp(Math.round((hour-dawn)*4/tickStep)*tickStep,0,divisions)
  let straight=false
  function drawTick(i){
    const tick=ticks[i]
    const normal=i%16===0?11:i%4===0?7.6:i%2===0?5.2:4
    const radius=(i===activeTick?17.3*(1+.13*lift):normal)*(compact?.83:1)
    if(straight){
      const x=(100*i/divisions)+'%'
      tick.setAttribute('x1',x)
      tick.setAttribute('x2',x)
      tick.setAttribute('y1',radius)
      tick.setAttribute('y2',-radius)
    }else{
      const {x,y,u,v}=at(i/divisions)
      tick.setAttribute('x1',x-v*radius)
      tick.setAttribute('y1',y+u*radius)
      tick.setAttribute('x2',x+v*radius)
      tick.setAttribute('y2',y-u*radius)
    }
    if(i===activeTick){
      innerLight.setAttribute('y',-radius-1)
      innerLight.setAttribute('height',2*radius+2)
      bloom.setAttribute('ry',radius+17)
    }
  }

  // A side change bends the timer around the corner of the plot. Distances
  // along this same polyline drive the marks, knob and inverse pointer mapping.
  function at(t){
    const d=t*run
    const s=segments.find(s=>d<=s.start+s.length)??segments.at(-1)
    return {x:s.x+s.u*(d-s.start),y:s.y+s.v*(d-s.start),u:s.u,v:s.v,angle:s.angle}
  }
  function nearest(x,y){
    let best=Infinity,d=0
    for(const s of segments){
      const dx=x-s.x,dy=y-s.y
      const a=clamp(dx*s.u+dy*s.v,0,s.length)
      const error=(dx-s.u*a)**2+(dy-s.v*a)**2
      if(error<best){best=error;d=s.start+a}
    }
    return d/run
  }
  function setPath(points){
    if(drag){pending=points;return}
    const key=points?.map(p=>p.x+','+p.y).join(' ')
    if(key===pathKey)return
    pathKey=key
    run=0
    segments=[]
    for(let i=1;i<(points?.length||0);i++){
      const {x,y}=points[i-1],dx=points[i].x-x,dy=points[i].y-y
      const length=Math.hypot(dx,dy)
      if(!length)continue
      segments.push({x,y,u:dx/length,v:dy/length,start:run,length,angle:Math.atan2(dy,dx)*180/Math.PI})
      run+=length
    }
    if(element.hidden!==!run)element.hidden=!run
    if(!run)return
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y)
    left=Math.min(...xs)-20
    top=Math.min(...ys)-20
    const width=Math.max(...xs)+20-left,height=Math.max(...ys)+20-top
    element.style.transform='translate('+left+'px,'+top+'px)'
    element.style.width=width+'px'
    element.style.height=height+'px'
    svg.setAttribute('viewBox',[left,top,width,height].join(' '))
    track.setAttribute('points',key)
    // Fade subdivisions in as space opens up instead of popping on rotation.
    const pitch=run/divisions
    tickStep=pitch>=6.5?1:pitch*2>=6.5?2:4
    svg.style.setProperty('--whole',clamp((pitch*4-5)/2,0,1))
    svg.style.setProperty('--half',clamp((pitch*2-5.5)/2,0,1))
    svg.style.setProperty('--quarter',clamp((pitch-5.5)/2,0,1))
    // A straight edge only needs one rigid projection and a viewport
    // width. Percentage X positions stretch the spacing, never the round
    // strokes or their heights. Keep the polyline logic during corner turns.
    const small=innerWidth<680||run<220,linear=segments.length===1
    const redraw=!linear||linear!==straight||small!==compact
    compact=small
    straight=linear
    if(straight){
      const {x,y,u,v}=segments[0]
      projection.setAttribute('transform','matrix('+[u,v,-v,u,x,y].join(' ')+')')
      tickBox.setAttribute('width',run)
    }else{
      projection.removeAttribute('transform')
      tickBox.setAttribute('width',width)
    }
    if(redraw)ticks.forEach((_,i)=>drawTick(i))
    layoutPeriods()
    paint()
  }
  // Keep the hit targets apart while the underlying times remain exact.
  function layoutPeriods(){
    if(!run)return
    const size=compact?13:15,gap=compact?25:28
    let limit=1
    for(let i=periods.length-1;i>=0;i--){
      const hour=shortcutHours[i]
      const t=Math.max(0,Math.min(limit,(hour-dawn)/span))
      const p=at(t),a=at(Math.max(0,t-size/run)),b=at(Math.min(1,t+size/run))
      const length=Math.hypot(b.x-a.x,b.y-a.y)
      const u=length?(b.x-a.x)/length:p.u,v=length?(b.y-a.y)/length:p.v
      const x=p.x-v*gap,y=p.y+u*gap
      const mins=Math.round(hour*60)
      periods[i].dataset.hour=hour
      periods[i].setAttribute('aria-label',presets[i][0]+' '+two(Math.floor(mins/60))+':'+two(mins%60))
      periods[i].parentElement.setAttribute('transform','translate('+x+' '+y+') scale('+size/15+') translate(-7.5 -7.5)')
      limit=Math.max(0,t-(compact?27:31)/run)
    }
  }
  function setShortcuts(times){
    if(!times||times===shortcutHours)return
    shortcutHours=times
    layoutPeriods()
  }
  function paint(){
    if(!run)return
    const index=tickPosition()
    const tickChanged=activeTick!==index
    if(tickChanged){
      const previous=activeTick
      activeTick=index
      if(previous>=0){ticks[previous].removeAttribute('data-active');drawTick(previous)}
      ticks[activeTick].setAttribute('data-active','')
    }
    if(tickChanged||lift||deformed)drawTick(activeTick)
    const t=index/divisions
    const position=index/tickStep
    const key=index+' '+tickStep
    if(key!==colorKey){
      colorKey=key
      for(const tick of coloredTicks)tick.style.removeProperty('--arc-weight')
      coloredTicks=[]
      const reach=3.75
      for(let i=Math.ceil(position-reach);i<=Math.floor(position+reach);i++){
        const tick=ticks[i*tickStep]
        if(!tick)continue
        const distance=Math.abs(i-position)/reach
        const strength=Math.pow(.5+.5*Math.cos(distance*Math.PI),.8)
        tick.style.setProperty('--arc-weight',(strength*100).toFixed(1)+'%')
        coloredTicks.push(tick)
      }
    }
    const {x,y,u,v,angle}=at(t)
    const transform='translate('+x+' '+y+') rotate('+angle+')'
    element.style.setProperty('--arc-night',night.toFixed(3))
    light.setAttribute('transform',transform)
    innerLight.setAttribute('transform',lift?'translate(0 '+(-2*lift).toFixed(2)+') '+transform:transform)
    glow.setAttribute('rx',clamp(run*tickStep/divisions*3.6,29,54)*(1+.62*night))
    glow.setAttribute('ry',29+24*night)
    if(!lift&&!deformed)return
    deformed=!!lift
    ticks.forEach((tick,i)=>{
      const distance=(i/divisions-t)*run
      const dy=-2*lift*Math.exp(-distance*distance/700)
      if(Math.abs(dy)>.005){
        const {u,v}=segments[0]
        tick.setAttribute('transform','translate('+(straight?dy*v:0)+' '+(straight?dy*u:dy)+')')
      }
      else if(tick.hasAttribute('transform'))tick.removeAttribute('transform')
    })
  }
  let night=0
  function setHour(value,sceneNight=night){
    const next=clamp(value,dawn,dusk)
    if(next===hour&&sceneNight===night&&label.textContent)return
    hour=next
    night=sceneNight
    const minutes=Math.round(hour*60)
    const time=two(Math.floor(minutes/60))+':'+two(minutes%60)
    if(label.textContent!==time){
      label.textContent=time
      element.setAttribute('aria-valuetext',time)
      element.setAttribute('aria-valuenow',+(minutes/60).toFixed(6))
    }
    paint()
  }
  function choose(minutes){
    const step=minutesPerTick*tickStep
    const next=clamp(dawn*60+Math.round((minutes-dawn*60)/step)*step,dawn*60,dusk*60)/60
    if(next===hour)return
    setHour(next)
    onHour(next)
  }

  // Analytic damped oscillator, with the current velocity carried across
  // a quick grab or release. One small overshoot, settled by 280 ms.
  function spring(target){
    cancelAnimationFrame(frame)
    if(reduced.matches){
      lift=speed=0
      paint()
      return
    }
    const start=performance.now(),a=lift-target,b=(speed+20*a)/17
    function step(now){
      const t=Math.max(0,now-start)/1000
      const decay=Math.exp(-20*t),c=Math.cos(17*t),s=Math.sin(17*t)
      const delta=decay*(a*c+b*s)
      lift=target+delta
      speed=17*decay*(b*c-a*s)-20*delta
      if(t<.28)frame=requestAnimationFrame(step)
      else{lift=target;speed=0}
      paint()
    }
    frame=requestAnimationFrame(step)
  }
  reduced.addEventListener('change',()=>spring(drag?1:0))
  function adjust(event){
    if(drag?.id!==event.pointerId)return
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(drag.inverse)
    if(drag.tap){
      if(Math.hypot(p.x-drag.tap.x,p.y-drag.tap.y)<5)return
      drag.tap=null
    }
    const value=nearest(p.x,p.y)
    const t=value*run<.75?0:(1-value)*run<.75?1:value+drag.offset
    choose((dawn+t*span)*60)
  }
  element.addEventListener('pointerdown',event=>{
    if(drag||!run||event.button!==0||!event.isPrimary)return
    const inverse=svg.getScreenCTM()?.inverse()
    if(!inverse)return
    event.preventDefault()
    element.focus({preventScroll:true})
    element.setPointerCapture(event.pointerId)
    const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(inverse)
    const t=tickPosition()/divisions,k=at(t)
    const grip=Math.hypot(p.x-k.x,p.y-k.y)<10
    const period=event.target.closest('.arc-period')
    const target=period?(Number(period.dataset.hour)-dawn)/span:t
    drag={id:event.pointerId,inverse,tap:period?p:null,offset:period||grip?target-nearest(p.x,p.y):0}
    element.classList.add('adjusting')
    if(period){
      const exact=Number(period.dataset.hour)
      setHour(exact)
      onHour(exact)
    }
    else adjust(event)
    spring(1)
  })
  element.addEventListener('pointermove',adjust)
  function release(event){
    if(!drag||event.type!=='blur'&&drag.id!==event.pointerId)return
    const id=drag.id
    if(event.type==='pointerup')adjust(event)
    drag=null
    if(element.hasPointerCapture(id))element.releasePointerCapture(id)
    element.classList.remove('adjusting')
    if(pending!==undefined){setPath(pending);pending=undefined}
    spring(0)
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])element.addEventListener(type,release)
  window.addEventListener('blur',release)
  element.addEventListener('keydown',event=>{
    if(drag||event.metaKey||event.altKey||event.ctrlKey)return
    const minute=dawn*60+tickPosition()*minutesPerTick,step=minutesPerTick*tickStep
    const next={ArrowRight:minute+step,ArrowUp:minute+step,ArrowLeft:minute-step,ArrowDown:minute-step,
      Home:dawn*60,End:dusk*60,PageUp:minute+60,PageDown:minute-60}[event.key]
    if(typeof next!=='number')return
    event.preventDefault()
    event.stopPropagation()
    choose(next)
  })
  setHour(hour)
  return {element,setHour,setShortcuts,setPath,get dragging(){return !!drag}}
}
