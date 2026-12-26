import {icon} from './ui.js'
import {daysInMonth} from './solarClock.js'
import {reservePath} from './siteEdges.js'
import {createSolarSurface} from './solarSurface.js'
import './solarCalendar.css'

const monthFormat=new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',month:'long'})
const monthNames=Array.from({length:12},(_,i)=>monthFormat.format(Date.UTC(2024,i,1)))
const monthLabels=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ']
const seasonInfo={
  fall:['Outono','leaf'],winter:['Inverno','snow'],spring:['Primavera','flower'],summer:['Verão','sun'],
}
const two=value=>String(value).padStart(2,'0')
const dayMs=86_400_000
const dayIndex=({year,month,day})=>(Date.UTC(year,month-1,day)-Date.UTC(year,0,1))/dayMs
const daysInYear=year=>dayIndex({year,month:12,day:31})+1
export function createSolarCalendar(scene){
  const element=document.createElement('aside')
  element.id='solar-calendar'
  element.setAttribute('aria-label','Data da simulação solar')
  element.hidden=true
  const months=monthLabels.map(label=>'<g class="solar-tick"><line/><text>'+label+'</text></g>').join('')
  element.innerHTML='<svg class="solar-face" aria-hidden="true" focusable="false">'+
    '<defs><radialGradient id="solar-date-glow"><stop offset="0"/><stop offset=".36"/>'+
    '<stop offset=".7"/><stop offset="1"/></radialGradient></defs>'+
    '<ellipse class="solar-glow" fill="url(#solar-date-glow)"/>'+
    '<path class="solar-weeks"/>'+months+
    '<polyline class="solar-track"/></svg>'+
    '<input class="solar-keyboard" type="range" min="0" max="364" step="1" name="dayOfYear" aria-label="Data da simulação solar">'+
    '<output class="solar-current" aria-hidden="true"></output>'+
    '<div class="solar-seasons" role="group" aria-label="Estações do ano">'+
    Object.entries(seasonInfo).map(([key,[name,glyph]])=>
      '<button type="button" class="solar-period" data-season="'+key+'" aria-label="'+name+'">'+icon(glyph,15)+'</button>'
    ).join('')+'</div>'
  document.querySelector('main').append(element)
  const rail=element.querySelector('.solar-keyboard'),current=element.querySelector('.solar-current')
  const glow=element.querySelector('.solar-glow'),weeks=element.querySelector('.solar-weeks')
  const periods=Object.fromEntries([...element.querySelectorAll('.solar-period')].map(button=>[button.dataset.season,button]))
  const track=element.querySelector('.solar-track')
  const surface=createSolarSurface(scene,monthLabels,periods)
  const ticks=Array.from(element.querySelectorAll('.solar-tick'),group=>({
    group,line:group.querySelector('line'),label:group.querySelector('text')
  }))
  let previousDate,previousSeasons,path,area,pathKey,segments=[],length=0,drag,origin={x:0,y:0}
  let dateSlots=[],weekSlots=[],selectedDate=0,activeSeason,reveal=1,edgeTravel=0
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value))
  function paintRail(date,seasons){
    const size=daysInYear(date.year)-1,value=dayIndex(date)
    rail.max=size
    rail.value=value
    const spoken=date.day+' de '+monthNames[date.month-1]+' de '+date.year
    rail.setAttribute('aria-valuetext',spoken)
    current.value=two(date.day)+'/'+two(date.month)
    selectedDate=value/size
    dateSlots=ticks.map(({group},index)=>{
      const monthStart=dayIndex({year:date.year,month:index+1,day:1})
      const distance=Math.abs(value-monthStart)
      group.style.setProperty('--spread',distance<46?((1+Math.cos(distance*Math.PI/46))*44)+'%':'0%')
      group.toggleAttribute('data-active',index+1===date.month)
      return monthStart/size
    })
    // Weekly intervals run from January 1. A prominent month mark takes
    // precedence when the two would land on nearly the same date.
    const slots=Array.from({length:Math.floor(size/7)},(_,i)=>(i+1)*7/size)
    weekSlots=slots.filter(slot=>dateSlots.every(month=>Math.abs(month-slot)*size>2))
    activeSeason=seasons.findLast(season=>dayIndex(season)<=value)??seasons.at(-1)
    for(const season of seasons){
      const button=periods[season.id]
      button.setAttribute('aria-pressed',String(activeSeason===season))
      button.title=seasonInfo[season.id][0]+' · '+two(season.day)+'/'+two(season.month)
    }
    draw()
  }

  function pointAt(fraction){
    const d=fraction*length
    const segment=segments.find(s=>d<=s.start+s.length)??segments.at(-1)
    const {a,b,u,v,start}=segment
    const t=clamp((d-start)/segment.length,0,1)
    return {x:a.x+(d-start)*u,y:a.y+(d-start)*v,u,v,depth:1/((1-t)/a.depth+t/b.depth)}
  }

  function drawWeeks(compact){
    const radius=compact?2.25:2.8
    const pitch=length*7/Number(rail.max)
    const stride=Math.max(1,Math.ceil(2.65/pitch))
    const marks=[]
    let previousDay=-Infinity
    for(const fraction of weekSlots){
      const day=Math.round(fraction*Number(rail.max))
      if(day-previousDay<stride*7||dateSlots.some(month=>Math.abs(month-fraction)*length<1.8))continue
      const {x,y,u,v,depth}=pointAt(fraction)
      surface.week(x,y,depth,radius*2,Math.atan2(v,u))
      marks.push('M'+(x+v*radius)+' '+(y-u*radius)+'l'+(-2*v*radius)+' '+(2*u*radius))
      previousDay=day
    }
    weeks.setAttribute('d',marks.join(' '))
  }

  function screenPoint(point,offset,margin,along=0){
    const x=clamp(point.x-point.v*offset+point.u*along,area.left+margin,area.right-margin)
    const y=clamp(point.y+point.u*offset+point.v*along,area.top+16,area.bottom-16)
    return {x,y,depth:point.depth}
  }
  function place(node,{x,y}){
    node.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)'
  }

  function draw(){
    if(!length)return
    surface.start()
    const mobile=area.right<680
    const size=mobile?7.5:9,labelGap=mobile?13:19,seasonGap=mobile?31:47
    element.classList.toggle('compact-calendar',mobile)
    drawWeeks(mobile)
    const active=pointAt(selectedDate)
    if(mobile)surface.hideDisplay()
    else{
      place(current,screenPoint(pointAt(.50),112,96))
      const display=two(previousDate.day)+' '+monthLabels[previousDate.month-1]
      surface.display(display,seasonInfo[activeSeason.id][0],edgeTravel,reveal)
    }
    const labels=[]
    ticks.forEach(({group,label},index)=>{
      const p=pointAt(dateSlots[index]),isActive=group.hasAttribute('data-active')
      const spread=(parseFloat(group.style.getPropertyValue('--spread'))||0)/100
      surface.tick(p.x,p.y,p.depth,isActive?4:2.5,isActive?13:9,Math.atan2(p.v,p.u),isActive?1:spread)
      // All captions use the same outward offset from their own tick.
      // The depth buffer hides them when scenery crosses this line.
      labels.push({index,label,x:p.x-p.v*labelGap,y:p.y+p.u*labelGap,depth:p.depth})
    })
    // Very short projections cannot fit adjacent captions. Keep the slot
    // fixed and suppress only the conflicting glyph, never its tick.
    const shown=[]
    const currentMonth=previousDate.month-1
    const first=labels[currentMonth]
    for(const candidate of [first,...labels.filter((_,index)=>index!==currentMonth)]){
      const {index,label,x,y,depth}=candidate
      const inFrame=x>=size&&x<=area.right-size&&y>=size&&y<=area.bottom-size
      const fits=inFrame&&!shown.some(p=>Math.abs(x-p.x)<size*2.05&&Math.abs(y-p.y)<size*.9)
      label.toggleAttribute('data-crowded',!fits)
      if(fits){
        shown.push(candidate)
        surface.month(index,x,y,depth,size)
      }
    }
    const glowWidth=clamp(length/8,25,54)*2,glowHeight=55
    glow.setAttribute('rx',glowWidth/2)
    glow.setAttribute('ry',glowHeight/2)
    surface.light(active.x,active.y,active.depth,glowWidth,glowHeight,Math.atan2(active.v,active.u))
    for(const season of previousSeasons){
      const point=pointAt(dayIndex(season)/Number(rail.max))
      const x=point.x-point.v*seasonGap,y=point.y+point.u*seasonGap
      const button=periods[season.id]
      place(button,{x,y})
      surface.season(season.id,x,y,point.depth,mobile?14:17,activeSeason===season,button.matches(':hover,:focus-visible'))
    }
    surface.finish(reveal)
  }

  function setPath(points,nextArea){
    if(points&&drag)return
    const key=points?.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)+','+p.depth.toFixed(3)).join(' ')+
      (nextArea?' '+nextArea.right+' '+nextArea.bottom:'')
    if(key===pathKey)return
    pathKey=key
    path=points
    length=0
    segments=[]
    element.hidden=!points
    if(!points){surface.hide();return}
    area=nextArea
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y
      const run=Math.hypot(dx,dy)
      if(!run)continue
      segments.push({a,b,u:dx/run,v:dy/run,start:length,length:run})
      length+=run
    }
    track.setAttribute('points',points.map(({x,y})=>x+','+y).join(' '))
    draw()
  }

  function setDay(index){
    const {year}=scene.solarState().date
    const instant=new Date(Date.UTC(year,0,1)+index*dayMs)
    scene.setSolarDate({year,month:instant.getUTCMonth()+1,day:instant.getUTCDate()})
  }

  function dragTo(event){
    const x=event.clientX-origin.x,y=event.clientY-origin.y
    let error=Infinity,best=0
    for(const s of segments){
      const dx=x-s.a.x,dy=y-s.a.y
      const distance=clamp(dx*s.u+dy*s.v,0,s.length)
      const miss=(dx-s.u*distance)**2+(dy-s.v*distance)**2
      if(miss<error){error=miss;best=s.start+distance}
    }
    if(length)setDay(Math.round(best/length*Number(rail.max)))
  }
  track.addEventListener('pointerdown',event=>{
    if(event.button!==0||drag!==undefined||!length)return
    event.preventDefault()
    scene.pauseCamera()
    const {left,top}=element.getBoundingClientRect()
    origin={x:left,y:top}
    drag=event.pointerId
    element.classList.add('adjusting')
    track.setPointerCapture(drag)
    rail.focus({preventScroll:true})
    dragTo(event)
  })
  track.addEventListener('pointermove',event=>{if(event.pointerId===drag)dragTo(event)})
  for(const type of ['pointerup','pointercancel','lostpointercapture'])track.addEventListener(type,event=>{
    if(event.pointerId!==drag)return
    drag=undefined
    element.classList.remove('adjusting')
    scene.refresh()
  })

  function update({date,seasons}){
    if(previousDate!==date||previousSeasons!==seasons){
      previousDate=date
      previousSeasons=seasons
      paintRail(date,seasons)
    }
  }
  for(const [key,button] of Object.entries(periods))button.addEventListener('click',()=>{
    const date=previousSeasons.find(season=>season.id===key)
    if(date)scene.setSolarDate(date)
  })
  rail.addEventListener('input',()=>setDay(rail.valueAsNumber))
  rail.addEventListener('keydown',event=>{
    if(event.key!=='PageUp'&&event.key!=='PageDown')return
    event.preventDefault()
    const {year,month,day}=scene.solarState().date
    const target=new Date(Date.UTC(year,month-1+(event.key==='PageUp'?-1:1),1))
    const nextYear=target.getUTCFullYear(),nextMonth=target.getUTCMonth()+1
    scene.setSolarDate({year:nextYear,month:nextMonth,day:Math.min(day,daysInMonth(nextYear,nextMonth))})
  })
  for(const type of ['pointerover','pointerout','focusin','focusout']){
    element.addEventListener(type,()=>{draw();scene.refresh()})
  }
  update(scene.solarState())
  function frame(camera,width,height,opacity,travel){
    surface.frame(camera,width,height)
    if(reveal!==opacity||edgeTravel!==travel){
      edgeTravel=travel
      reveal=opacity
      draw()
    }
  }
  return {element,group:surface.group,frame,update,setPath,reserve:occupied=>reservePath(path,occupied,area),get dragging(){return drag!==undefined}}
}
