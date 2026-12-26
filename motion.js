// x is elapsed time, y is distance travelled. CSS timing functions sample
// y at the parameter that produces x, not at the elapsed time itself.
const sample=(a,b,s)=>s*(3*a+s*(3*b-6*a+s*(1+3*a-3*b)))
export function bezier([x1,y1,x2,y2],t){
  if(t<=0)return 0
  if(t>=1)return 1
  let lo=0,hi=1,s=t
  for(let i=0;i<26;i++){
    const error=sample(x1,x2,s)-t
    if(Math.abs(error)<1e-12)break
    if(error<0)lo=s
    else hi=s
    const slope=3*(x1+2*s*(x2-2*x1)+s*s*(1+3*x1-3*x2))
    const next=s-error/slope
    // Also handles a flat tangent (e.g. cubic-bezier(1,0,0,1)).
    s=next>lo&&next<hi?next:(lo+hi)/2
  }
  return sample(y1,y2,s)
}

export const motionSettings={
  camera:{curve:[.42,0,.25,1],duration:1800,focusDuration:1950,panPercent:10},
  buildings:{curve:[.39,0,.22,1],duration:1040,height:62,interval:180}
}

export const openingMotion={
  lead:1450,
  curve:[0,0,.58,1],
  ruler:{step:24,duration:345},
  photos:{start:270,step:155,duration:650,settle:2250},
  buttons:{start:600,step:72,duration:515},
  menu:{start:460,duration:650},
}

const progress=(elapsed,duration)=>Math.min(1,Math.max(0,elapsed/duration))
const drawerCurve=[.17,.8,.23,1]
const slide=20.48*.05

export function createBuildingMotion({tower,houses},land,renderer){
  // Stack the tower from the ground up. The terrace rides with floor six.
  const floors=Array.from({length:6},(_,i)=>tower.children.filter(mesh=>mesh.userData.floor===i+1))
  const blocks=[...floors,...['C04','C03','C02','C01'].map(id=>[houses[id]])]
  const homes=blocks.map(parts=>parts.map(part=>part.position.y))
  const slides=new Float64Array(7)
  const drawers=new Map()
  let open=0,landing
  function lift(i,height){
    const parts=blocks[i], home=homes[i]
    if(parts[0].position.y===home[0]+height)return
    parts.forEach((part,j)=>{part.position.y=home[j]+height})
    if(i===0)land.setContact(tower.name,height)
    else if(i>=floors.length)land.setContact(parts[0].name,height)
    renderer.shadowMap.needsUpdate=true
  }
  function descend(elapsed,{curve,duration,interval,height}){
    landing=null
    return blocks.map((_,i)=>{
      const t=progress(elapsed-i*interval,duration)
      lift(i,height*(1-bezier(curve,t)))
      return t
    })
  }
  function settle(now){
    const from=blocks.map(([part],i)=>part.position.y-homes[i][0])
    if(from.some(Boolean))landing={from,start:now}
  }
  function shift(floor,x){
    slides[floor]=x
    // Roof terrace and sixth floor have the same floor ID.
    for(const mesh of tower.children){
      if(mesh.userData.floor===floor)mesh.position.x=x
    }
    renderer.shadowMap.needsUpdate=true
  }
  function drawer(floor,now){
    if(open===floor)return
    if(open)drawers.set(open,{from:slides[open],to:0,start:now})
    if(floor)drawers.set(floor,{from:slides[floor],to:slide,start:now})
    open=floor
  }
  function update(now){
    if(landing){
      const t=progress(now-landing.start,145)
      landing.from.forEach((y,i)=>lift(i,y*(1-bezier(drawerCurve,t))))
      if(t===1)landing=null
    }
    for(const [f,{from,to,start}] of drawers){
      const t=progress(now-start,265)
      shift(f,t===1?to:from+(to-from)*bezier(drawerCurve,t))
      if(t===1)drawers.delete(f)
    }
    return !!(landing||drawers.size)
  }
  function reset(){
    landing=null
    blocks.forEach((_,i)=>lift(i,0))
    drawers.clear()
    slides.forEach((x,i)=>{if(x)shift(i,0)})
    open=0
  }
  return {descend,settle,drawer,update,reset,slides}
}

// Analytic critically damped motion. Each axis follows an input destination,
// independent of event and refresh rates. Travel in log distance so the same
// wheel notch feels equally strong at the façade and in the aerial view.
export function createManualCamera(){
  const axes=new Map()
  let previous=null
  function aim(key,goal,rate=48){
    const axis=axes.get(key)
    if(axis){axis.goal=goal;axis.rate=rate}
    else axes.set(key,{goal,velocity:0,rate})
  }
  function zoom(distance,factor,min,max){
    const pending=axes.get('distance')
    // Reverse from the displayed view, not the end of a queued scroll.
    if(pending&&(pending.goal-distance)*(factor-1)<0)axes.delete('distance')
    const base=axes.get('distance')?.goal??distance
    const goal=Math.min(max,Math.max(min,base*factor))
    aim('distance',goal,23)
    return goal
  }
  function orbit(yaw,pitch){
    aim('yaw',yaw)
    aim('pitch',pitch)
  }
  function pan(shiftX,shiftY){
    aim('shiftX',shiftX)
    aim('shiftY',shiftY)
  }
  function step(pose,dx,dy){
    for(const key of ['distance','pitch','yaw'])axes.delete(key)
    // Repeated presses accumulate whole steps, even mid-ease. A change
    // of direction starts at the displayed pose, like wheel reversal.
    for(const [key,delta] of [['shiftX',dx],['shiftY',dy]]){
      if(!delta)continue
      const axis=axes.get(key)
      const forward=axis&&(axis.goal-pose[key])*delta>0
      aim(key,(forward?axis.goal:pose[key])+delta,25)
    }
  }
  function stop(){
    axes.clear()
    previous=null
  }
  function update(pose,now,reduced){
    if(!axes.size)return false
    const dt=previous==null?1/60:Math.min(.064,Math.max(0,(now-previous)/1000))
    previous=now
    for(const [key,axis] of axes){
      const lens=key==='distance',rate=axis.rate
      const error=lens?Math.log(pose[key]/axis.goal):pose[key]-axis.goal
      if(error*axis.velocity>0)axis.velocity=0
      const decay=Math.exp(-rate*dt)
      const step=(axis.velocity+rate*error)*dt
      const next=(error+step)*decay
      if(reduced||next*error<=0||Math.abs(next)<(lens ? .00006 : .000012)){
        pose[key]=axis.goal
        axes.delete(key)
      }else{
        pose[key]=lens?axis.goal*Math.exp(next):axis.goal+next
        axis.velocity=(axis.velocity-rate*step)*decay
      }
    }
    if(!axes.size)previous=null
    return axes.size>0
  }
  return {zoom,orbit,pan,step,update,stop}
}
