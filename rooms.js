import {MathUtils,Vector3} from 'three'
import {createInterior} from './interiors.js'
import {plans} from './plans.js'
import {icon,planGraphic} from './ui.js'
import {unitFor} from './catalog.js'
import {residency} from './residency.js'
import './rooms.css'

const {clamp,lerp,smoothstep}=MathUtils
const heading=(x,z)=>Math.atan2(-x,-z)
const turn=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t
const toVector=p=>new Vector3(...p)

function estimateBytes(asset) {
  const buffers=new Set(), maps=new Set()
  asset.group.traverse(node=>{
    if(!node.isMesh)return
    const g=node.geometry
    for(const attr of [...Object.values(g.attributes),g.index,node.instanceMatrix,node.instanceColor]) {
      if(attr) buffers.add(attr.array.buffer)
    }
    if(node.material.map&&!node.material.bumpMap) maps.add(node.material.map)
  })
  let total=0
  for(const buffer of buffers) total+=buffer.byteLength
  for(const {image} of maps) total+=Math.ceil(image.width*image.height*4*4/3)
  return total
}

// Join the branch from the eye to the root (sala) to the target branch.
// On interruption, walk back to the preceding bend or continue to the next,
// whichever gives the shorter route. Never interpolate through a wall.
function itinerary(model,rooms) {
  const tree=new Map()
  for(const {key} of rooms) {
    const branch=model.route('sala',key).map(toVector)
    tree.set(key,branch)
  }
  const routeTo=key=>tree.get(key)
  return function pathTo(key,position) {
    const target=routeTo(key)
    let best,bestCost=Infinity
    for(const branch of tree.values()) {
      for(let i=0;i<branch.length;i++) {
        const v=branch[i], d=position.distanceTo(v)
        // Only nodes connected by the current corridor segment are valid.
        if(d>.001&&![branch[i-1],branch[i+1]].some(n=>n&&
          Math.abs(n.distanceTo(v)-n.distanceTo(position)-d)<.0001)) continue
        let common=0
        while(common<=i&&common<target.length&&branch[common].equals(target[common]))common++
        const points=[position.clone(),...branch.slice(common-1,i+1).reverse(),...target.slice(common)]
        const lengths=[0]
        for(let j=1;j<points.length;j++) lengths.push(lengths[j-1]+points[j-1].distanceTo(points[j]))
        if(lengths.at(-1)<bestCost) {
          bestCost=lengths.at(-1)
          best={points,lengths,total:bestCost}
        }
      }
    }
    return best
  }
}

function samplePath(path,distance,out) {
  const {points,lengths}=path
  for(let i=1;i<points.length;i++) {
    if(lengths[i]>=distance) {
      const u=(distance-lengths[i-1])/Math.max(1e-5,lengths[i]-lengths[i-1])
      return out.lerpVectors(points[i-1],points[i],u)
    }
  }
  return out.copy(points.at(-1))
}

export function createRooms({scene,camera,renderer,buildings,canvas,invalidate,onExit}) {
  const container=canvas.parentElement
  const el=document.createElement('section')
  el.id='rooms'
  el.hidden=true
  el.setAttribute('aria-label','Visita em 3D')
  container.append(el)
  const eye=new Vector3(), ahead=new Vector3()
  const lampById={C01:true,'502':true}
  let active=false,id,plan,lease,asset,pathTo,job,requested,savedCamera,abort
  let current,cut,level,trip,drag,yaw,pitch,fov,lastTime,returnFocus
  const previous=new Map()
  function prefetch(next) {
    if(next===requested&&lease)return job
    if(active&&id!==next) close()
    lease?.release(true)
    requested=next
    lease=job=null
    if(!next)return Promise.resolve()
    lease=residency.acquire('interior/'+next,async signal=>{
      // Let the external selection paint before allocating the furnished cut.
      await new Promise(resolve=>setTimeout(resolve,32))
      signal.throwIfAborted()
      const model=await createInterior(next,signal)
      try {
        model.setView(0,true)
        if(renderer.compileAsync)await renderer.compileAsync(model.group,camera,scene)
        return model
      } catch(error) {
        model.dispose()
        throw error
      }
    },{priority:0,bytes:estimateBytes})
    const pending=lease
    job=lease.promise.catch(error=>{
      if(pending===lease)lease=null
      if(error.name!=='AbortError')console.warn('Falha ao preparar o interior',error)
      return null
    })
    return job
  }
  function conceal(node) {
    if(!previous.has(node))previous.set(node,node.visible)
    node.visible=false
  }
  function replaceShell() {
    // The exterior is a solid volume. Swap only the floor being occupied,
    // retaining the view through the windows and the shadows of its neighbours.
    if(id==='C01')conceal(buildings.houses.C01)
    else for(const node of buildings.tower.children) {
      if(node.userData.floor===5||cut&&node.userData.floor>5)conceal(node)
      else if(previous.has(node)) node.visible=previous.get(node)
    }
  }
  async function open(next) {
    if(active&&next===id)return true
    const pending=prefetch(next)
    const loaded=await pending
    if(!loaded||pending!==job||requested!==next)return false
    if(active)return true
    id=next
    plan=plans[id]
    asset=loaded
    savedCamera=camera.clone()
    returnFocus=document.activeElement
    active=true
    container.classList.add('in-rooms')
    el.hidden=false
    camera.clearViewOffset()
    camera.near=.032
    camera.far=240
    scene.add(asset.group)
    pathTo=itinerary(asset,plan.rooms)
    createUI()
    visit('sala',true)
    return true
  }
  function close() {
    if(!active)return
    active=false
    abort.abort()
    el.hidden=true
    el.replaceChildren()
    container.classList.remove('in-rooms')
    asset.group.removeFromParent()
    for(const [node,visible] of previous) node.visible=visible
    previous.clear()
    // Preserve the camera identity used by the renderer and picking.
    camera.copy(savedCamera)
    camera.updateMatrixWorld(true)
    renderer.shadowMap.needsUpdate=true
    asset=trip=pathTo=drag=savedCamera=null
    returnFocus?.focus?.({preventScroll:true})
    invalidate()
  }
  function sync() {
    el.dataset.id=id
    el.dataset.level=level
    el.dataset.room=cut?'corte':current.key
    el.dataset.moving=String(!!trip)
    el.querySelector('[data-location]').textContent=cut?
      (id==='502'?'5º andar':level?'Superior':'Térreo')+' em corte':current.label
    for(const b of el.querySelectorAll('[data-destination]')) {
      b.setAttribute('aria-pressed',String(!cut&&b.dataset.destination===current.key))
    }
    for(const b of el.querySelectorAll('[data-cut]')) {
      b.setAttribute('aria-pressed',String(cut&&Number(b.dataset.cut)===level))
    }
    el.querySelector('[data-lights]').setAttribute('aria-pressed',String(lampById[id]))
    const map=el.querySelector('.rooms-plan')
    map.innerHTML=planGraphic(id,level)
    const destinations=plan.rooms.filter(r=>r.level===level)
    map.querySelectorAll('.map-room').forEach((item,i)=>{
      const key=destinations[i].key
      item.dataset.stop=key
      item.classList.toggle('here',!cut&&key===current.key)
    })
  }
  function cutTo(n) {
    trip=null
    cut=true
    level=n
    asset.setView(level,false)
    replaceShell()
    renderer.shadowMap.needsUpdate=true
    sync()
    invalidate()
  }
  function visit(key,instant=false) {
    current=plan.rooms.find(r=>r.key===key)
    level=current.level
    const look=current.look
    const target=heading(...look)
    const tilt=key==='varanda'?-1.017:key==='jardim'?-.045:-.17
    fov=key==='varanda'?67:63
    if(cut||instant||matchMedia('(prefers-reduced-motion: reduce)').matches) {
      eye.fromArray(asset.route(null,key).at(-1))
      yaw=target
      pitch=tilt
      trip=null
    } else {
      const route=pathTo(key,eye)
      if(route) {
        trip={...route,elapsed:0,ms:clamp(450+route.total*201,450,4400),
          yaw0:yaw,pitch0:pitch,yaw:target,pitch:tilt}
        lastTime=0
      }
    }
    if(cut||instant) {
      cut=false
      asset.setView(level,true)
      replaceShell()
      renderer.shadowMap.needsUpdate=true
    }
    sync()
    invalidate()
  }
  function advance(dt,reduced) {
    trip.elapsed+=dt
    const t=reduced?1:Math.min(1,trip.elapsed/trip.ms)
    const d=smoothstep(t,0,1)*trip.total
    samplePath(trip,d,eye)
    samplePath(trip,d+1.4,ahead).sub(eye)
    const walking=heading(ahead.x,ahead.z)
    const weight=trip.total>2.6 ? smoothstep(t,0,.2)*(1-smoothstep(t,.69,.97)) : 0
    yaw=turn(yaw,turn(turn(trip.yaw0,trip.yaw,t),walking,weight),1-Math.exp(-dt*.012))
    const lift=Math.atan2(ahead.y,Math.hypot(ahead.x,ahead.z))
    pitch=lerp(lerp(trip.pitch0,trip.pitch,t),lift*.68-.13,weight)
    if(t===1) {
      yaw=trip.yaw
      pitch=trip.pitch
      trip=null
      el.dataset.moving='false'
    }
  }
  function frame({now,width,height,hour,night,reduced,occlusion=true,profile}) {
    if(trip)advance(lastTime?clamp(now-lastTime,0,55):0,reduced)
    lastTime=now
    replaceShell()
    camera.aspect=width/height
    if(cut) {
      const upper=id==='C01'&&level===1
      const size=upper?10:15
      const distance=Math.max(size,12/camera.aspect)*.68/Math.tan(Math.PI/12)
      camera.position.set(id==='502'?-10:8,plan.origin[1]+level*3.15+distance,id==='502'?-7:upper?6:8.5)
      camera.fov=30
      camera.rotation.set(-Math.PI/2,0,0,'YXZ')
    } else {
      camera.position.copy(eye)
      camera.fov=fov
      camera.rotation.set(pitch,yaw,0,'YXZ')
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    asset.update(night,lampById[id],hour)
    const counts=asset.cells.update(camera,height,occlusion,current.key,profile)
    return {...counts,moving:!!trip,id,level,room:cut?'corte':current.key}
  }
  function createUI() {
    const name=unitFor(id).name
    el.innerHTML='<div class="rooms-bar surface">'+
      '<button data-leave aria-label="Voltar à ficha" title="Voltar à ficha">'+icon('back',20)+'</button>'+
      '<div><small>'+name+'</small><strong data-location aria-live="polite"></strong></div>'+
      '<button data-lights aria-label="Luzes internas" title="Luzes internas">'+icon('lamp',20)+'</button></div>'+
      '<div class="rooms-switch surface"><button data-cut="0">'+icon('layers',17)+(id==='502'?'Ver em corte':'Térreo')+'</button>'+
      (id==='C01'?'<button data-cut="1">Superior</button>':'')+
      '<button data-map aria-expanded="false">'+icon('map',17)+'Planta</button></div>'+
      '<div class="rooms-plan surface" hidden></div>'+
      '<div class="rooms-stops surface" role="group" aria-label="Ambientes">'+
      plan.rooms.map(room=>'<button data-destination="'+room.key+'">'+room.label+'</button>').join('')+'</div>'
    abort=new AbortController()
    const listen=(target,event,handler,opts={})=>target.addEventListener(event,handler,{...opts,signal:abort.signal})
    listen(el,'click',e=>{
      const target=e.target.closest('button,[data-stop]')
      if(!target)return
      const data=target.dataset
      if('leave' in data)return onExit()
      if('lights' in data) {
        lampById[id]=!lampById[id]
        target.setAttribute('aria-pressed',String(lampById[id]))
        invalidate()
      }
      if('destination' in data || 'stop' in data)visit(data.destination||data.stop)
      if('cut' in data)cutTo(Number(data.cut))
      if('map' in data) {
        const map=el.querySelector('.rooms-plan')
        map.hidden=!map.hidden
        target.setAttribute('aria-expanded',String(!map.hidden))
      }
    })
    listen(document,'keydown',e=>{
      if(e.defaultPrevented||document.querySelector('dialog[open]')||e.target.closest('#quality-box,#perf-panel'))return
      if(e.key==='Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if(!el.querySelector('.rooms-plan').hidden)el.querySelector('[data-map]').click()
        else onExit()
        return
      }
      if(e.target.closest('input,select')||cut||trip)return
      const amount={ArrowLeft:[.13,0],ArrowRight:[-.13,0],ArrowUp:[0,.1],ArrowDown:[0,-.1]}[e.key]
      if(amount) {e.preventDefault(); yaw+=amount[0]; pitch=clamp(pitch+amount[1],-1.35,1.2);invalidate()}
    },{capture:true})
    listen(canvas,'pointerdown',e=>{
      e.stopImmediatePropagation()
      if(e.button||drag||cut||trip)return
      canvas.setPointerCapture(e.pointerId)
      drag={x:e.clientX,y:e.clientY,id:e.pointerId,yaw,pitch}
    },{capture:true})
    listen(canvas,'pointermove',e=>{
      e.stopImmediatePropagation()
      if(drag?.id!==e.pointerId||trip||cut)return
      yaw=drag.yaw-(e.clientX-drag.x)*.004
      pitch=clamp(drag.pitch-(e.clientY-drag.y)*.004,-1.35,1.2)
      invalidate()
    },{capture:true})
    for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,event,e=>{
      if(e.pointerId===drag?.id)drag=null
    },{capture:true})
    listen(canvas,'wheel',e=>{
      e.stopImmediatePropagation()
      e.preventDefault()
      if(cut)return
      fov=clamp(fov+e.deltaY*.032,36,82)
      invalidate()
    },{capture:true,passive:false})
    el.querySelector('[data-leave]').focus({preventScroll:true})
  }
  return {get active(){return active},open,close,prefetch,frame,
    beforeShadow(){asset?.cells.beforeShadow()},
    afterShadow(){asset?.cells.afterShadow()}}
}
