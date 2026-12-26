import {createSunGuides,solarRadius} from './sunGuides.js'
import {createRainField} from './rainField.js'
import {climate,weather} from './weather.js'
import {enabled as atmosphereOn} from './atmosphere.js'
import {createFrost} from './frost.js'
import {createPlanar} from './planar.js'
import {configureSUVs} from './suv.js'
import {createVisibility} from './visibility.js'
import {createTelemetry,trackAllocations} from './telemetry.js'
import {createQuality} from './quality.js'
import {residency} from './residency.js'
import {createFinishes} from './finishesStream.js'
import { lensHit } from './lensPick.js'
import { lensSettings } from './lens.js'
import * as T from 'three'
import { unitPoint, visiblePoint, buildingVolume } from './selection.js'
import { createSelection, amenityAt } from './highlight.js'
import { createDirectSurface } from './directSurface.js'
import { createMarkers } from './markers.js'
import { createBuildings } from './buildings.js'
import { installGlazing } from './glazing.js'
import { createLandscape } from './landscape.js'
import { createLighting } from './lighting.js'
import { createSolarClock,firstClockHour,lastClockHour } from './solarClock.js'
import { houses, amenities, unitFor } from './catalog.js'
import { createFloorDrawing } from './floorDrawing.js'
import { bezier, createBuildingMotion, createManualCamera, motionSettings, openingMotion } from './motion.js'
import { createOcclusion } from './occlusion.js'

const vec=(...args)=>new T.Vector3(...args)
const clamp=T.MathUtils.clamp
const smooth=x=>x*x*(3-2*x)
const motionMedia=matchMedia('(prefers-reduced-motion: reduce)')
const angleTo=(current,goal)=>current+Math.atan2(Math.sin(goal-current),Math.cos(goal-current))
const homeAngle=-.54

export function createScene(canvas, actions) {
  let reduced=motionMedia.matches
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(28,1,.055,1800)
  camera.rotation.order='YXZ'
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:false,powerPreference:'high-performance'})
  const allocations=trackAllocations(renderer.getContext())
  const quality=createQuality(renderer,applyQuality)
  const telemetry=createTelemetry(renderer,camera,quality,allocations)
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.06
  const lighting=createLighting(scene,renderer),solarClock=createSolarClock()
  const buildings=createBuildings(), land=createLandscape(buildings)
  const planar=createPlanar(scene,renderer,land,buildings)
  const useMirror=new URLSearchParams(location.search).get('planar')!=='0'
  const adaptGlazing=installGlazing(buildings,invalidate,quality.current)
  scene.add(land.group,buildings.group)
  const defaultHour=Number(document.querySelector('#slider').defaultValue)
  const previewTime=Number(new URLSearchParams(location.search).get('hora'))
  let night=0,hour=previewTime>=firstClockHour&&previewTime<=lastClockHour?Math.round(previewTime*60)/60:defaultHour,view={},frame=0
  let move,timeMove,dragging,floorDrawing
  let visualSolar,solarMove,displayHour=hour
  const drawings=new Map()
  let width=0,height=0
  const initial={x:0,y:3.15,z:0, yaw:homeAngle,pitch:.48, distance:209, fov:16,offset:0,offsetX:0,offsetY:0,shiftX:0,shiftY:0}
  let pose={...initial}
  const surface=createDirectSurface(renderer)
  const sunGuides=createSunGuides(scene,invalidate)
  const highlight=createSelection(scene,buildings,land,renderer,reduced,surface)
  const updateOcclusion=createOcclusion(land,renderer,reduced)
  let warmed=false,projectionFrame=0
  let rooms,roomsJob,ticket=0,culling=true,shadowTimeout,clockDrag=false
  const rainField=createRainField(scene)
  const visibility=createVisibility(buildings,land,renderer,camera,()=>rooms?.active?rooms:null)
  const finishes=createFinishes(renderer,buildings,invalidate)
  const architecture=createBuildingMotion(buildings,land,renderer)
  const manual=createManualCamera()
  let cursor,hoverFrame=0,zoomCursor,zoomAnchor,lensAnchor
  let focusAnchor=null,acquireAnchor=false
  let zoomSubject=null,pinnedSubject=null,pickingSubject=false,selectedSubject=null
  let pinnedPoint=null,pointOwner=null
  const pins=document.querySelector('#markers')
  const pivot=vec()
  const zoomTranslation=vec()
  const orbitRotation=new T.Euler(0,0,0,'YXZ')
  let selectionBox, zoomBox, focusDistance=0
  const lensEnvelope=new T.Box3()
  const browseBuildings=()=>view.mode==='overview'||view.mode==='list'||view.mode==='houses'
  const frost=createFrost(renderer,invalidate)
  const markers=createMarkers(frost.measure,invalidate)
  let controls,photoSession
  let results=[],hover=null
  function measure(){
    markers.measure()
    invalidate()
  }
  document.fonts.ready.then(measure)
  document.querySelector('#time').addEventListener('transitionend',measure)
  function preview(action){
    if(move?.sequence)action=null
    if(!action)actions.tooltip(null)
    if(action===hover)return
    hover=action
    const floor=view.mode==='tower'&&hover?.startsWith('floor:')?Number(hover.slice(6)):0
    architecture.drawer(reduced?0:floor,performance.now())
    highlight.update(view,results,hover)
    actions.preview(hover)
    invalidate()
  }
  // Reserve room for the upright compass lettering outside the band.
  // Fit the horizon in plan view separately, without shrinking the orbit.
  function baseDistance(offset=0,top=false) {
    const usable=width-offset
    const diameter=top?Math.min(usable,height):usable
    const margin=top&&height<=usable?56:clamp(diameter*.053,21,39)
    const focal=height/(2*Math.tan(T.MathUtils.degToRad(initial.fov/2)))
    const fit=solarRadius*focal/Math.max(1,diameter/2-margin)
    if(top)return Math.max(fit,baseDistance(offset))
    const horizontal=Math.hypot(fit,solarRadius*Math.cos(initial.pitch))
    return Math.max(307+clamp((770-height)*.25,0,120),horizontal)
  }
  // Keep both sides of the solar ring inside the usable area as well as
  // the perimeter labels. Toggling guides must never move the camera.
  const overviewPitch=()=>initial.pitch+.245*T.MathUtils.smoothstep(height/width,1.04,1.6)
  function overviewFrame(offset=0){
    return {distance:baseDistance(offset),offset,offsetX:0,offsetY:0,pitch:overviewPitch()}
  }
  function fitSubject(shot,box,minimum){
    if(!box||width<1||height<1)return shot
    const center=box.getCenter(vec())
    const rotation=new T.Quaternion().setFromEuler(new T.Euler(-shot.pitch,shot.yaw,0,'YXZ')).invert()
    const compact=width<=679
    const sideMargin=compact?43:56
    const top=Math.min(height*.28,Math.max(document.querySelector('header').getBoundingClientRect().bottom,
      document.querySelector('#trail').getBoundingClientRect().bottom)+16)
    const panel=document.querySelector('#panel')
    const bottom=compact&&!panel.hidden?clamp(panel.getBoundingClientRect().top-14,height*.55,height-22):height-44
    const halfHeight=Math.tan(T.MathUtils.degToRad(shot.fov)/2)
    const horizontal=halfHeight*Math.max(40,width-shot.offset-sideMargin*2)/height
    const vertical=halfHeight*(bottom-top)/height
    let distance=minimum
    // In camera space, each corner needs enough depth to fit both axes.
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
      const corner=vec(x,y,z).sub(center).applyQuaternion(rotation)
      distance=Math.max(distance,corner.z+Math.max(Math.abs(corner.x)/horizontal,Math.abs(corner.y)/vertical))
    }
    return {...shot,x:center.x,y:center.y,z:center.z,distance,offsetY:(height-top-bottom)/2}
  }
  function destination(data,offset) {
    const focus = (x,y,z,distance,pitch,yaw=pose.yaw)=>({
      x,y,z,distance:distance*Math.max(1,1.22*height/(width-offset)),pitch,
      yaw:angleTo(pose.yaw,yaw),fov:28,offset,offsetX:0,offsetY:0,shiftX:0,shiftY:0
    })
    if(data.mode==='tower'){
      const yaw=clamp(Math.atan2(Math.sin(pose.yaw),Math.cos(pose.yaw)),-.68,.68)
      if(data.floor){
        const y=.18+(data.floor-.5)*3.35
        return fitSubject(focus(-15,y,-7,52,.16,yaw),subjectBounds.get('floor:'+data.floor),43)
      }
      return fitSubject(focus(-15,11.8,-7,82,.31,yaw),subjectBounds.get('tower'),54)
    }
    if(data.mode==='houses')return focus(15,2,-2,74,.75)
    if(data.mode==='areas')return focus(-14,1,10,56,.88)
    if(data.mode==='amenity'){
      const [x,y,z]=amenities[data.poi].point
      return focus(x,y,z,31,.62)
    }
    if(data.mode==='unit'){
      const u=unitFor(data.id)
      if(u.floor){
        return fitSubject(focus(u.side===1?-19:-11,.18+(u.floor-.5)*3.35,-5,44,.24,u.side===1?-.53:.48),
          buildingVolume('unit:'+data.id),37)
      }
      const [x,z]=houses[data.id]
      const lot=subjectBounds.get('unit:'+data.id).clone().expandByPoint(vec(x,.18,z+9))
      return fitSubject(focus(x,2.4,z+1.6,35,.57,-.38),lot,32)
    }
    if(data.mode==='isolated')return focus(-15,.18+(data.floor-1)*3.35+.92,-7,43,1.29,0)
    return {...initial,...overviewFrame(offset),yaw:angleTo(pose.yaw,homeAngle)}
  }
  // If the subject already fits, change only the orbit pivot. Expressing
  // the old eye position in camera space preserves every pixel on opening
  // the panel, and keeps the subject fixed on screen during the next drag.
  function keepFraming(data,offset){
    let center, extent
    if(data.mode==='tower'){
      center=vec(-15,data.floor?.18+(data.floor-.5)*3.35:11.8,-7)
      extent=[10.4,data.floor?1.72:11.85,7.2]
      if(data.floor&&pose.pitch>1.21)return
    }else if(data.mode==='unit'){
      center=vec(...unitPoint(data.id))
      if(!visiblePoint(camera,center.clone(),data.id))return
      extent=unitFor(data.id).floor?[5.05,1.72,7.2]:[5.1,3.5,5.1]
    }else if(data.mode==='amenity'){
      center=vec(...amenities[data.poi].point)
      if(!visiblePoint(camera,center.clone()))return
      extent=({piscina:[8.22,.22,3],praca:[6.7,2.9,2.2],jardim:[2.75,2,9.1]})[data.poi]
    }else if(data.mode==='list'){
      center=vec(0,3,0)
      extent=[30,3,22]
    }else return
    const [dx,dy,dz]=extent
    for(const x of [-dx,dx])for(const y of [-dy,dy])for(const z of [-dz,dz]){
      const p=vec(x,y,z).add(center).project(camera)
      const sx=(p.x+1)*width/2,sy=(1-p.y)*height/2
      if(Math.abs(p.z)>1||sx<12||sx>width-offset-12||sy<73||sy>height-88)return
    }
    const local=camera.position.clone().sub(center).applyQuaternion(camera.quaternion.clone().invert())
    if(local.z<=0)return
    return {...pose,x:center.x,y:center.y,z:center.z,distance:local.z,shiftX:local.x/local.z,shiftY:local.y/local.z}
  }
  function applyOrbit() {
    const {x,y,z,pitch,yaw,distance}=pose
    camera.rotation.set(-pitch,yaw,0,'YXZ')
    camera.position.set(pose.shiftX,pose.shiftY,1).multiplyScalar(distance)
      .applyQuaternion(camera.quaternion).add(vec(x,y,z))
  }
  function project(now) {
    camera.fov=pose.fov
    camera.near=Math.max(.18,pose.distance*.025)
    camera.setViewOffset(width,height,pose.offset/2+pose.offsetX,pose.offsetY,width,height)
    camera.updateMatrixWorld()
    if(move?.sequence&&controls?.introPending){
      controls.hideGallery()
    }else{
      if(quality.current.cpu&&dragging?.moved&&++projectionFrame%2===0)return
      const markersMoving=markers.project(camera,width,height,view.mode,hover,architecture.slides,now,reduced,baseDistance(pose.offset)/pose.distance,occupied=>
        controls?.project({camera,pose,width,height,occupied,selectionBox,now,reduced}))
      if(markersMoving)invalidate()
    }
  }
  function invalidate() {
    if(!frame&&!document.hidden)frame=requestAnimationFrame(render)
  }
  function requestRooms(){
    return roomsJob??=import('./rooms.js').then(({createRooms})=>{
      rooms=createRooms({scene,camera,renderer,buildings,canvas,invalidate,onExit:exitRooms})
      return rooms
    }).catch(error=>{roomsJob=null;throw error})
  }
  function exitRooms(){
    ticket++
    rooms?.close()
    surface.release()
    highlight.update(view,results)
    controls?.setView(view)
    resize(false)
    invalidate()
  }
  async function enter(id){
    telemetry.visit()
    const seq=++ticket
    const loading=document.querySelector('#loading')
    loading.hidden=false
    try{
      const api=await requestRooms()
      if(seq!==ticket||view.id!==id)return
      interrupt()
      architecture.reset()
      preview(null)
      if(!await api.open(id)){
        if(seq===ticket)throw Error('Falha na visita')
        return
      }
      highlight.suspend()
      controls?.hideGallery()
      renderer.shadowMap.needsUpdate=true
      resize(false)
      invalidate()
    }finally{if(seq===ticket)loading.hidden=true}
  }
  function selectContent(now,room){
    const config=quality.current
    const visible=visibility.visible
    // The distant panorama produced no occlusion rejects. Avoid testing
    // fully visible blocks until the visitor approaches the architecture.
    const stats=visibility.prepare(culling&&(!!room||pose.distance<155),room?.exterior,
      config.cpu||config.compact)
    const blocks=buildings.updateLOD(camera,height,view,invalidate,{bias:config.bias,visible,interior:!!room})
    const outdoor=land.prepare(camera,height,config,view,renderer,visible)
    const lods=blocks.lods.map((n,i)=>n+outdoor.lods[i]+(room?.lods[i]||0))
    if(blocks.changed)renderer.shadowMap.needsUpdate=true
    finishes.target(config,view,!!room,pose.distance,height)
    const uploads=finishes.pump()+blocks.ready
    lighting.shadows(now,config,room?.id,!!timeMove||!!solarMove||clockDrag)
    return {interior:!!room,arriving:!!move?.sequence,view:view.mode,room:room?.room,level:room?.level,hour,
      visible:stats.visible+(room?.visible||0),frustum:stats.frustum+(room?.frustum||0),
      occluded:stats.occluded+(room?.occluded||0),lods,uploads}
  }
  let trafficTimer,weatherStamp,fadeStart,fromRain=0,toRain
  function stepWeather(now){
    const goal=atmosphereOn?climate.rain:0
    if(toRain!==goal){
      fadeStart=toRain===undefined?now-800:now
      fromRain=weather.rain.value
      toRain=goal
    }
    const t=reduced?1:clamp((now-fadeStart)/680,0,1)
    const rain=t===1?goal:T.MathUtils.lerp(fromRain,goal,smooth(t))
    if(rain!==weather.rain.value){
      weather.rain.value=rain
      lighting(visualSolar)
    }
    if(rain>0&&!reduced&&weatherStamp!=null)
      weather.time.value+=clamp(now-weatherStamp,0,70)*.001
    weatherStamp=now
    return t<1
  }
  function render(now) {
    frame=0
    clearTimeout(trafficTimer)
    if(document.hidden)return
    telemetry.begin()
    const weatherMoving=stepWeather(now)
    if(solarMove)advanceSun(now)
    if(timeMove){
      const t=clamp((now-timeMove.start)/timeMove.duration,0,1)
      setHour(T.MathUtils.lerp(timeMove.from,timeMove.to,smooth(t)),true)
      if(t===1)timeMove=null
    }
    if(rooms?.active){
      frost.draw(width,height,markers.glass,false)
      planar.hide()
      sunGuides(null,width,height,0,false)
      rainField.update(camera,quality.current,night,false,reduced)
      land.traffic(now,false)
      const room=rooms.frame({now,width,height,hour,night,reduced,occlusion:culling,profile:quality.current.name})
      const restoring=updateOcclusion(camera,null,now,null,0)
      const stats=selectContent(now,room)
      surface.draw(scene,camera)
      if(restoring||room.moving||timeMove||solarMove||weatherMoving)invalidate()
      telemetry.end(now,stats,!!frame||!!dragging||clockDrag||!!rooms?.dragging)
      return
    }
    if(move){
      // The first WebGL frame compiles shaders and uploads the site. Start
      // the shared clock on the next frame so this never skips the tower.
      if(move.warmup)move.warmup=false
      else move.start??=now
      const elapsed=move.start===null?0:Math.max(0,now-move.start)
      const {from,to,curve,duration,sequence,arc}=move
      const t=clamp(elapsed/duration,0,1)
      const u=bezier(curve,t)
      // A single progress value drives orbit angles, pivot, view offset,
      // distance and lens. No independent lookAt tween or late correction.
      for(const key in to)pose[key]=t===1?to[key]:T.MathUtils.lerp(from[key],to[key],u)
      if(arc&&t<1)pose.yaw+=arc*16*u*u*(1-u)*(1-u)
      const times=sequence?architecture.descend(elapsed,sequence):null
      actions.progress?.(t,times?.[0]??null,times)
      if(sequence&&controls?.introPending){
        const finish=Math.max(duration,sequence.duration+(times.length-1)*sequence.interval)
        if(elapsed>=finish-openingMotion.lead){
          pins.classList.remove('arriving')
          controls.revealIntro(now)
        }
      }
      if(t===1&&(!times||times.at(-1)===1)){
        move=null
        pins.inert=false
        pins.classList.remove('arriving')
      }
    }
    if(photoSession?.returning&&!move)finishPhotos()
    // A burst of trackpad deltas should not raycast the entire site for
    // every event. Resolve the latest anchor against the displayed camera.
    if(zoomAnchor){
      const next=buildingVolume(actionAtPoint(zoomAnchor,acquireAnchor))
      if(next!==zoomBox)focusDistance=next?pose.distance:0
      zoomBox=next
      zoomAnchor=null
    }else if(acquireAnchor&&lensAnchor)actionAtPoint(lensAnchor,true)
    acquireAnchor=false
    const previousDistance=pose.distance
    const navigating=manual.update(pose,now,reduced)
    if(lensAnchor&&pose.distance!==previousDistance){
      // Translate the eye along the cursor's viewing ray at each damped
      // step. Subtract the displacement already produced by orbit dolly.
      const halfHeight=Math.tan(T.MathUtils.degToRad(pose.fov)/2)
      const rayX=(2*lensAnchor.x-width+pose.offset+2*pose.offsetX)*halfHeight/height
      const rayY=(height-2*lensAnchor.y-2*pose.offsetY)*halfHeight/height
      orbitRotation.set(-pose.pitch,pose.yaw,0)
      zoomTranslation.set(-rayX-pose.shiftX,-rayY-pose.shiftY,0)
        .multiplyScalar(pose.distance-previousDistance).applyEuler(orbitRotation)
      pose.x+=zoomTranslation.x
      pose.y+=zoomTranslation.y
      pose.z+=zoomTranslation.z
    }
    if(!navigating)lensAnchor=null
    const movingParts=architecture.update(now)
    const trafficActive=!reduced&&!photoSession
    land.traffic(now,trafficActive)
    applyOrbit()
    project(now)
    if(!navigating&&zoomCursor){
      const point=zoomCursor
      zoomCursor=null
      if(!dragging&&browseBuildings())hoverAt(point)
    }
    const target=view.mode==='isolated'?null:pivot.set(pose.x,pose.y,pose.z)
    // The panel can open without moving the eye. Start revealing the subject
    // in that very frame, even when the orbit pivot is still at site scale.
    const box=selectionBox||(browseBuildings()&&(buildingVolume(hover)||zoomBox))
    const retreat=focusDistance?pose.distance/focusDistance:1
    const focus=1-T.MathUtils.smoothstep(retreat,1.4,2.0)
    const fading=updateOcclusion(camera,target,now,box,focus)
    // Only the optical target can protect geometry. In particular a drawer
    // hover, a search result and a commercial outline never enter this path.
    const cut=!!photoSession||view.mode==='isolated'
    const auto=!cut&&lensSettings.focusMode==='auto'
    const usePoint=auto&&!!pinnedPoint
    if(usePoint)pointOwner.mesh.localToWorld(pinnedPoint.copy(pointOwner.local))
    const subject=auto&&!usePoint?(pinnedSubject||selectedSubject||zoomSubject):null
    let lensBox=buildingVolume(subject)
    // The drawer moves the visible floor, but its hover proxy must stay
    // where it was. Offset only the lens envelope for that same floor.
    if(lensBox&&subject!=='tower'){
      const level=subject.startsWith('floor:')?Number(subject.slice(6)):unitFor(subject.slice(5))?.floor
      const dx=architecture.slides[level]
      if(dx){
        lensBox=lensEnvelope.copy(lensBox)
        lensBox.min.x+=dx
        lensBox.max.x+=dx
      }
    }
    const detail=usePoint||!!(auto&&pinnedSubject)||view.mode==='unit'||(view.mode==='tower'&&!!view.floor)
    highlight.protectLensSubject(subject)
    const refocusing=highlight.focus(camera,now,pose,lensBox,usePoint?pinnedPoint:focusAnchor,
      width,height,cut,reduced,detail,usePoint)
    actions.lensDepth?.(highlight.lensDepth())
    const exterior=!cut&&!move?.sequence
    const adjusting=controls?.adjustingSun||clockDrag||!!timeMove||!!solarMove
    const guideMoving=sunGuides(visualSolar,width,height,pose.distance/baseDistance(pose.offset),
      exterior,climate.guides,adjusting,now,reduced)
    rainField.update(camera,quality.current,night,exterior,reduced)
    const stats=selectContent(now)
    const moving=!!(move||movingParts||navigating||timeMove||solarMove||clockDrag||dragging)
    planar.update(camera,now,hour,{skip:cut,moving,pass:telemetry.pass})
    const entering=highlight.draw(camera,now,hour,night,cut,reduced,moving)
    telemetry.pass('post')
    frost.draw(width,height,markers.glass,!photoSession&&!quality.current.mobile&&!quality.current.compact&&!pickingSubject&&!controls?.hand)
    // Event handlers are already bound, and picking now has a camera and
    // a valid set of initial proxies. Input can interrupt the opening here.
    telemetry.interactive()
    if(!warmed){
      warmed=true
      // Kick off the second shader variant while the introductory flight
      // is still in progress. The first useful frame has already submitted.
      requestAnimationFrame(()=>{if(!rooms?.active&&!document.hidden)highlight.warmup(camera)})
    }
    const falling=exterior&&!reduced&&weather.rain.value>0
    if(timeMove||move||entering||fading||movingParts||navigating||refocusing||weatherMoving||falling||guideMoving||solarMove)invalidate()
    if(trafficActive&&!frame)trafficTimer=setTimeout(invalidate,28)
    telemetry.end(now,stats,!!frame||!!dragging||clockDrag||!!rooms?.dragging)
  }
  function interrupt(stopManual=true){
    if(stopManual){
      manual.stop()
      zoomAnchor=zoomCursor=lensAnchor=null
      acquireAnchor=false
      focusAnchor=view.mode==='amenity'?vec(...amenities[view.poi].point):null
      zoomSubject=null
      clearCursor()
    }
    if(!move)return
    if(move.sequence){
      const now=performance.now()
      controls?.revealIntro(now,reduced)
      architecture.settle(now)
      pins.inert=false
      pins.classList.remove('arriving')
    }
    move=null
    actions.progress?.(null,null,null)
    invalidate()
  }
  function transition(to,{opening=false,focus=false}={}){
    interrupt()
    preview(null)
    if(reduced||(!opening&&Object.keys(to).every(k=>pose[k]===to[k]))){
      pose={...to}
      actions.progress?.(null,null,null)
    }else{
      // Snapshot both tracks. Editing the curve affects the next playback.
      const {curve,duration,focusDuration}=motionSettings.camera
      move={from:{...pose},to,curve:[...curve],duration:focus?focusDuration:duration,start:null}
      if(focus){
        const travel=vec(to.x-pose.x,to.y-pose.y,to.z-pose.z).length()
        const yawTravel=to.yaw-pose.yaw
        const scale=clamp((travel-7)/24,0,1)
        move.arc=(yawTravel<-.035?-1:1)*.10*scale
      }
      if(opening){
        move.sequence=structuredClone(motionSettings.buildings)
        move.warmup=true
        pins.inert=true
        pins.classList.add('arriving')
        controls?.startIntro()
      }
    }
    invalidate()
  }
  // The photograph is a textured plane on the site itself. Aim the same
  // camera normal to that plane; use its actual dimensions to fit the print.
  function photoPose({point,yaw,span,depth}){
    const fov=24
    const fit=Math.max(span/(width*.87),depth/Math.max(height*.5,height-148))
    const distance=fit*height/(2*Math.tan(T.MathUtils.degToRad(fov/2)))
    return {x:point.x,y:point.y,z:point.z,distance,fov,pitch:Math.PI/2,
      yaw:angleTo(pose.yaw,yaw),offset:0,offsetX:0,offsetY:Math.min(30,height*.075),shiftX:0,shiftY:0}
  }
  function focusPhoto(target){
    const first=!photoSession
    if(first){
      photoSession={pose:{...pose},width,height,anchor:focusAnchor?.clone(),subject:zoomSubject}
      canvas.parentElement.classList.add('viewing-photos')
      // The sheet stays mounted so it retains the selection and scroll.
      if(canvas.clientHeight!==height)resize(false)
    }
    photoSession.target=target
    photoSession.returning=false
    transition(photoPose(target))
    if(move)move.duration=first?900:420
  }
  function returnFromPhotos(){
    if(!photoSession||photoSession.returning)return
    photoSession.returning=true
    transition(photoSession.pose)
    if(move)move.duration=850
  }
  function finishPhotos(){
    const saved=photoSession
    photoSession=null
    canvas.parentElement.classList.remove('viewing-photos')
    controls.closeGallery()
    if(canvas.clientHeight!==height)resize(false)
    const resized=width!==saved.width||height!==saved.height
    pose=resized?destination(view,actions.offset()):{...saved.pose}
    focusAnchor=saved.anchor
    zoomSubject=saved.subject
    measure()
  }
  function openSite(){
    interrupt()
    architecture.reset()
    zoomBox=null
    focusDistance=0
    const goal={...initial,...overviewFrame()}
    pose={...goal,x:2.6,y:4.8,z:-2.5,yaw:homeAngle-.16,pitch:.615,
      distance:goal.distance*1.23,fov:17.6}
    transition(goal,{opening:true})
  }
  // Sliders report the requested value immediately. The light and its two
  // guides share one visual sample, even when a drag reverses mid-flight.
  function applySun(sample,shownHour){
    visualSolar=sample
    displayHour=shownHour
    night=lighting(sample)
    land.update(night)
    buildings.update(night,shownHour,scene.environmentRotation.y)
  }
  function advanceSun(now){
    const {from,to,origin,start,duration,calendar}=solarMove
    solarMove.last=now
    const t=clamp((now-start)/duration,0,1)
    if(t===1||reduced){
      solarMove=null
      applySun(to,hour)
      return
    }
    const u=1-(1-t)**3
    const shown=T.MathUtils.lerp(origin,hour,u)
    if(!calendar)return applySun(solarClock.sample(shown),shown)
    // Morph the track and follow it during a calendar change, even across
    // the zenith. At night the sun is outside the daylight track.
    const next={...to,path:new Float32Array(to.path.length)}
    const mix=T.MathUtils.lerp
    for(const k of ['altitude','phase','night','progress'])next[k]=mix(from[k],to[k],u)
    for(let i=0;i<to.path.length;i++)next.path[i]=mix(from.path[i],to.path[i],u)
    if(from.altitude>0&&to.altitude>0){
      const last=next.path.length/3-1,step=next.progress*last
      const i=Math.min(last-1,Math.floor(step))
      const component=k=>mix(next.path[i*3+k],next.path[i*3+k+3],step-i)
      const x=component(0),y=component(1),z=component(2)
      next.altitude=T.MathUtils.radToDeg(Math.atan2(y,Math.hypot(x,z)))
      next.sceneAzimuth=Math.atan2(x,z)
    }else{
      next.sceneAzimuth=mix(from.sceneAzimuth,angleTo(from.sceneAzimuth,to.sceneAzimuth),u)
    }
    applySun(next,shown)
  }
  function setHour(next,animating=false,calendar=false) {
    if(!animating){
      timeMove=null
      clockDrag=true
      clearTimeout(shadowTimeout)
      shadowTimeout=setTimeout(()=>{clockDrag=false;invalidate()},85)
    }
    hour=next
    const solar=solarClock.sample(hour)
    if(!animating&&!reduced&&!rooms?.active&&visualSolar&&visualSolar!==solar){
      const duration=calendar?230:clamp(105+Math.abs(displayHour-hour)*23,105,390)
      const start=solarMove?.last??solarMove?.start??performance.now()
      solarMove={from:visualSolar,to:solar,origin:displayHour,start,duration,calendar}
    }else{
      solarMove=null
      applySun(solar,hour)
    }
    actions.solar?.(solar)
    actions.time(hour,solar)
    controls?.setHour(hour,solar.night,solar.shortcuts)
    if(!animating)invalidate()
  }
  function changeHour(to) {
    solarMove=null
    timeMove={from:displayHour,to,start:performance.now(),duration:reduced?1:Math.min(3200,750+Math.abs(to-displayHour)*225)}
    invalidate()
  }
  function show(data,matches,restore,offset,replay=false) {
    if(photoSession)finishPhotos()
    interrupt()
    architecture.drawer(0,performance.now())
    results=matches
    hover=null
    actions.preview(null)
    actions.tooltip(null)
    canvas.classList.remove('actionable')
    const resized=height!==canvas.clientHeight
    if(resized)resize(false)
    else markers.measure()
    const old=view
    view={...data}
    const next=++ticket
    document.querySelector('#loading').hidden=true
    if(view.mode==='unit'&&unitFor(view.id)?.visit){
      requestRooms().then(api=>{
        if(next===ticket)api.prefetch(data.id)
      }).catch(()=>{})
    }else rooms?.prefetch(null)
    controls?.setView(view)
    focusAnchor=data.mode==='amenity'?vec(...amenities[data.poi].point):null
    selectedSubject=data.mode==='unit'?'unit:'+data.id:
      data.mode==='tower'?(data.floor?'floor:'+data.floor:'tower'):
      data.mode==='amenity'?'poi:'+data.poi:null
    selectionBox=buildingVolume(selectedSubject)
    zoomBox=null
    const cut=data.mode==='isolated'
    if(floorDrawing)floorDrawing.visible=false
    if(cut){
      // There are two left-hand layouts. The right-hand plan is common.
      const plan=unitFor(data.floor+'01').plan
      if(!drawings.has(plan)){
        const sheet=createFloorDrawing(plan)
        highlight.registerGallery(sheet)
        scene.add(sheet)
        drawings.set(plan,sheet)
      }
      floorDrawing=drawings.get(plan)
      floorDrawing.position.y=.18+(data.floor-1)*3.35
      floorDrawing.visible=true
    }
    buildings.setCut(cut?data.floor:null)
    highlight.update(data,results)
    renderer.shadowMap.needsUpdate=true
    if(cut)architecture.reset()
    if(data.mode==='overview'&&(!old.mode||replay))return openSite()
    const focusing=!!selectionBox&&!restore&&!!old.mode
    const keep=!focusing&&!resized&&!restore&&old.mode&&old.mode!=='isolated'&&keepFraming(data,offset)
    if(keep){
      pose=keep
      focusDistance=selectionBox?pose.distance:0
      invalidate()
      return
    }
    const target=restore&&restore.offset<=width-260?restore:destination(data,offset)
    focusDistance=selectionBox?target.distance:0
    if(!old.mode)pose={...target}
    transition(target,{focus:focusing})
  }
  function resolution(config){
    const cap=renderer.capabilities.maxTextureSize
    const scale=Math.min(config.scale,Math.sqrt(config.cap/(width*height)),cap/width,cap/height)
    if(canvas.width!==Math.floor(width*scale)||canvas.height!==Math.floor(height*scale)||renderer.getPixelRatio()!==scale)
      renderer.setDrawingBufferSize(width,height,scale)
    quality.sync()
  }
  function applyQuality(config){
    surface.release()
    residency.profile(config.compact)
    adaptGlazing(config)
    planar.configure({...config,planar:useMirror})
    configureSUVs(land.group,config,camera)
    highlight.configure(config,telemetry.pass)
    resolution(config)
    invalidate()
  }
  function resize(refit=true) {
    const wasHomePitch=width>0&&Math.abs(pose.pitch-overviewPitch())<.0001
    width=canvas.clientWidth;height=canvas.clientHeight
    if(!width||!height)return
    resolution(quality.current)
    if(rooms?.active){invalidate();return}
    const offset=actions.offset()
    document.documentElement.style.setProperty('--offset',offset+'px')
    markers.measure()
    if(photoSession){
      if(photoSession.target&&refit){
        interrupt()
        if(!photoSession.returning)pose=photoPose(photoSession.target)
      }
      invalidate()
      return
    }
    if(view.mode){
      if(['overview','list'].includes(view.mode)&&!pose.shiftX&&!pose.shiftY){
        const top=pose.pitch>1.56
        const fit=overviewFrame(offset)
        Object.assign(pose,fit,{pitch:wasHomePitch?fit.pitch:pose.pitch,distance:top?baseDistance(offset,true):fit.distance})
      }
      if(!pose.shiftX&&!pose.shiftY)pose.offset=offset
      interrupt()
      if(refit&&selectionBox){
        pose=destination(view,offset)
        focusDistance=pose.distance
      }
    }
    invalidate()
  }
  const ray=new T.Raycaster()
  const sitePlane=new T.Plane(vec(0,1,0),-.18)
  // Pick the original triangles even when a drawer is open or the user
  // interrupts a descent. Share geometry, and never move the rendered meshes
  // during raycasting. Reflection-only glass is backed by the actual panes.
  const pickable=[], subjectBounds=new Map()
  buildings.group.updateMatrixWorld(true)
  buildings.group.traverse(node=>{
    if(!node.isMesh||!node.userData.kind)return
    if(!node.geometry.boundingBox)node.geometry.computeBoundingBox()
    const surface=new T.Mesh(node.geometry,node.material)
    surface.userData=node.userData
    surface.matrixWorld.copy(node.matrixWorld)
    const envelope=node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld)
    pickable.push({surface,node,box:envelope.clone().expandByScalar(.04)})
    const keys=node.userData.kind==='tower'?['tower','floor:'+node.userData.floor]:['unit:'+node.userData.id]
    for(const key of keys){
      if(!subjectBounds.has(key))subjectBounds.set(key,new T.Box3())
      subjectBounds.get(key).union(envelope)
    }
  })
  function actionAtCursor(remember=false){
    const candidates=[]
    for(const {surface,node,box} of pickable){
      if(node.visible&&node.parent.visible&&ray.ray.intersectsBox(box))candidates.push(surface)
    }
    const hit=ray.intersectObjects(candidates,false)[0]
    let key
    if(hit){
      const {kind,id,floor}=hit.object.userData
      if(kind==='house')key='unit:'+id
      if(kind==='tower'){
        key=['list','unit'].includes(view.mode)?'unit:'+floor+'0'+(hit.point.x< -15?'1':'2'):
          view.mode==='tower'?'floor:'+floor:'tower'
      }
    }
    const point=!key&&ray.ray.intersectPlane(sitePlane,vec())
    if(remember){
      focusAnchor=hit?.point||point||null
      zoomSubject=key||null
    }
    if(key)return key
    const area=point&&amenityAt(point.x,point.z)
    return area?'poi:'+area:null
  }
  function actionAtPoint({x,y},remember=false){
    ray.setFromCamera(new T.Vector2(2*x/width-1,1-2*y/height),camera)
    return actionAtCursor(remember)
  }
  function clearCursor(){
    if(hoverFrame)cancelAnimationFrame(hoverFrame)
    hoverFrame=0
    cursor=null
  }
  function hoverAt(point){
    const key=actionAtPoint(point)
    canvas.classList.toggle('actionable',!!key)
    if(!pickingSubject)preview(key)
    actions.tooltip(key?.startsWith('floor:')?null:key,point.x,point.y)
  }
  function flushHover(){
    hoverFrame=0
    if(cursor&&!dragging&&!move)hoverAt(cursor)
    cursor=null
  }
  function armLensPick(armed){
    pickingSubject=armed
    canvas.classList.toggle('lens-picking',!!armed)
    canvas.classList.toggle('point-picking',armed==='point')
    if(armed)preview(null)
    invalidate()
  }
  function pickLensAction(action){
    if(pickingSubject!=='object'||!buildingVolume(action))return false
    pinnedPoint=pointOwner=null
    pinnedSubject=action
    armLensPick(false)
    actions.lensPicked?.(action,'object')
    invalidate()
    return true
  }
  function pick(event){
    ray.setFromCamera(new T.Vector2(event.clientX/width*2-1,1-event.clientY/height*2),camera)
    if(pickingSubject){
      const pointMode=pickingSubject==='point'
      const hit=lensHit(ray,camera,buildings,land,pointMode)
      if(!hit){actions.lensMiss?.(pointMode);return}
      const {object,point}=hit
      const local=object.worldToLocal(point.clone())
      const {kind,id,floor}=object.userData
      const area=!kind&&amenityAt(point.x,point.z)
      let action
      if(kind==='house')action='unit:'+id
      else if(kind==='tower'){
        action=['list','unit'].includes(view.mode)?'unit:'+floor+'0'+(local.x<0?'1':'2'):
          view.mode==='tower'?'floor:'+floor:'tower'
      }else if(area)action='poi:'+area
      if(pointMode){
        pinnedSubject=null
        pinnedPoint=point.clone()
        pointOwner={mesh:object,local}
        armLensPick(false)
        actions.lensPicked?.(action,'point',-point.applyMatrix4(camera.matrixWorldInverse).z)
      }else pickLensAction(action)
      return
    }
    if(view.mode==='isolated'){
      const point=ray.ray.intersectPlane(new T.Plane(vec(0,1,0),-floorDrawing.position.y),vec())
      if(point&&point.x>=-25&&point.x<=-5&&point.z>=-14&&point.z<=0)actions.select('unit:'+view.floor+(point.x<-15?'01':'02'))
      return
    }
    const action=actionAtCursor()
    if(action)actions.select(action)
  }
  const manualSensitivity=()=>selectionBox||['amenity','isolated'].includes(view.mode)?1:.62
  function panStep(dx,dy){
    if(dragging||pickingSubject)return
    interrupt(false)
    clearCursor()
    preview(null)
    zoomAnchor=zoomCursor=lensAnchor=null
    acquireAnchor=false
    // Move the eye in its own screen plane. The inverse projection at
    // the pivot depth is independent of orbit angle and view offset.
    const perPixel=2*Math.tan(T.MathUtils.degToRad(pose.fov)/2)/height
    const scale=perPixel*motionSettings.camera.panPercent/100
    const bounds=controls.bounds()
    manual.step(pose,dx*(bounds.right-bounds.left)*scale,-dy*(bounds.bottom-bounds.top)*scale)
    invalidate()
  }
  function zoom(factor,event) {
    interrupt(false)
    clearCursor()
    const distance=manual.zoom(pose.distance,factor**manualSensitivity(),9,Math.max(158,baseDistance(pose.offset)*1.45))
    const point=event?{x:event.clientX,y:event.clientY}:null
    lensAnchor=dragging?null:point
    acquireAnchor=!!lensAnchor&&!selectionBox&&view.mode!=='amenity'&&view.mode!=='isolated'
    if(browseBuildings()){
      if(factor<1){
        zoomAnchor=point||{x:(width-pose.offset)/2-pose.offsetX,y:height/2-pose.offsetY}
      }else{
        zoomAnchor=null
        if(distance>=focusDistance){
          zoomBox=null
          focusDistance=0
        }
      }
    }
    zoomCursor=browseBuildings()&&point&&!dragging?point:null
    if(zoomCursor)actions.tooltip(null)
    else preview(null)
    invalidate()
  }
  canvas.addEventListener('pointerleave',()=>{
    clearCursor()
    zoomCursor=null
    preview(null)
  })
  const touches=new Map()
  const nativeTouch='TouchEvent' in window
  let touchGesture=null
  function touchBase(suppressTap=false){
    const [a,b]=[...touches.values()]
    if(!a){touchGesture=null;return}
    touchGesture={...pose,x0:a.x,y0:a.y,marker:a.marker,moved:suppressTap,pan:!pickingSubject&&controls?.hand}
    if(b){
      touchGesture.pair={
        x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(12,Math.hypot(a.x-b.x,a.y-b.y))
      }
    }
  }
  function touchStart(e,capture=true){
    if(photoSession||dragging||touches.size>=2||(pickingSubject&&touches.size))return false
    if(!touches.size){
      interrupt()
      actions.tooltip(null)
      canvas.classList.remove('actionable')
    }
    if(capture)canvas.setPointerCapture(e.pointerId)
    touches.set(e.pointerId,{x:e.clientX,y:e.clientY,marker:e.target.closest('#markers button')})
    touchBase(touches.size===2)
    if(touches.size===2)preview(null)
    return true
  }
  function touchMove(e){
    if(!touches.has(e.pointerId)||!touchGesture)return
    const contact=touches.get(e.pointerId)
    contact.x=e.clientX
    contact.y=e.clientY
    const [a,b]=[...touches.values()]
    const start=touchGesture
    const scale=manualSensitivity()
    const halfHeight=Math.tan(T.MathUtils.degToRad(start.fov)/2)
    if(b){
      // Keep the same point on the plane of interest under the moving
      // midpoint, so pinch and two-finger pan can happen together.
      const span=Math.max(12,Math.hypot(a.x-b.x,a.y-b.y))
      const pinchGain=selectionBox?1:.84
      const distance=clamp(start.distance*(start.pair.span/span)**pinchGain,9,
        Math.max(158,baseDistance(start.offset)*1.45))
      const rayX=x=>(2*x-width+start.offset+2*start.offsetX)*halfHeight/height
      const rayY=y=>(height-2*y-2*start.offsetY)*halfHeight/height
      const x=(a.x+b.x)/2,y=(a.y+b.y)/2,delta=distance-start.distance
      orbitRotation.set(-start.pitch,start.yaw,0)
      zoomTranslation.set(
        rayX(start.pair.x)*start.distance-rayX(x)*distance-start.shiftX*delta,
        rayY(start.pair.y)*start.distance-rayY(y)*distance-start.shiftY*delta,0
      ).applyEuler(orbitRotation)
      pose.x=start.x+zoomTranslation.x
      pose.y=start.y+zoomTranslation.y
      pose.z=start.z+zoomTranslation.z
      pose.distance=distance
    }else{
      const dx=a.x-start.x0,dy=a.y-start.y0
      if(!start.moved&&Math.hypot(dx,dy)<5)return
      if(!start.moved)preview(null)
      start.moved=true
      if(start.pan){
        const perPixel=2*halfHeight/height
        pose.shiftX=start.shiftX-dx*perPixel
        pose.shiftY=start.shiftY+dy*perPixel
      }else{
        pose.yaw=start.yaw-dx*.006*scale
        pose.pitch=clamp(start.pitch+dy*.005*scale,.09,Math.PI/2-.001)
      }
    }
    invalidate()
  }
  function touchEnd(e){
    if(!touches.has(e.pointerId))return
    const tap=touches.size===1&&touchGesture&&!touchGesture.moved
    const marker=touchGesture?.marker
    touches.delete(e.pointerId)
    if(e.type==='pointerup'&&tap){
      if(marker?.isConnected){if(!pickLensAction(marker.dataset.action))actions.select(marker.dataset.action)}
      else if(!touchGesture.pan)pick(e)
    }
    touchBase(true)
    invalidate()
  }
  // Safari can withdraw the individual PointerEvents when a native
  // gesture starts. Use its actual touch list and cancel page gestures
  // only after a contact in the scene has been accepted.
  if(nativeTouch){
    const options={capture:true,passive:false}
    const overScene=target=>target.closest?.('#site,#markers button,#site-modes,#site-gallery,#time-arc')
    const overCanvas=target=>target.closest?.('#site,#markers button')
    const point=(touch,type)=>({
      pointerId:touch.identifier,clientX:touch.clientX,clientY:touch.clientY,target:touch.target,type
    })
    document.addEventListener('touchstart',event=>{
      const contacts=Array.from(event.touches)
      const pair=contacts.length===2&&contacts.every(contact=>overScene(contact.target))&&
        contacts.some(contact=>overCanvas(contact.target))
      let claimed=false
      for(const contact of pair?contacts:Array.from(event.changedTouches)){
        if(touches.has(contact.identifier))continue
        if(!pair&&(!overCanvas(contact.target)||(!touches.size&&controls?.busy)))continue
        claimed=touchStart(point(contact,'touchstart'),false)||claimed
      }
      if(claimed&&event.cancelable)event.preventDefault()
    },options)
    document.addEventListener('touchmove',event=>{
      if(!touches.size||!Array.from(event.changedTouches).some(t=>touches.has(t.identifier)))return
      if(event.cancelable)event.preventDefault()
      for(const contact of Array.from(event.changedTouches))touchMove(point(contact,'touchmove'))
    },options)
    function endTouches(event){
      if(!Array.from(event.changedTouches).some(t=>touches.has(t.identifier)))return
      if(event.cancelable)event.preventDefault()
      for(const contact of Array.from(event.changedTouches))
        touchEnd(point(contact,event.type==='touchcancel'?'pointercancel':'pointerup'))
    }
    document.addEventListener('touchend',endTouches,options)
    document.addEventListener('touchcancel',endTouches,options)
    // Safari can report a native GestureEvent when touch delivery is
    // interrupted. Use its scale only when the two-touch path is absent.
    let gesture=null
    document.addEventListener('gesturestart',event=>{
      if(!overScene(event.target)||photoSession||rooms?.active)return
      gesture={scale:event.scale||1,paired:touches.size===2}
      if(event.cancelable)event.preventDefault()
    },options)
    document.addEventListener('gesturechange',event=>{
      if(!gesture)return
      if(event.cancelable)event.preventDefault()
      if(touches.size===2)gesture.paired=true
      const scale=event.scale
      if(!gesture.paired&&scale>0){
        if(touchGesture)touchGesture.moved=true
        zoom(gesture.scale/scale,Number.isFinite(event.clientX)?event:null)
        gesture.scale=scale
      }
    },options)
    document.addEventListener('gestureend',()=>{gesture=null},options)
    function releaseTouches(){
      touches.clear()
      touchGesture=null
      gesture=null
    }
    window.addEventListener('blur',releaseTouches)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseTouches()})
  }

  function startDrag(e){
    if(e.pointerType==='touch')return nativeTouch?undefined:touchStart(e)
    if(photoSession||dragging||(e.button!==0&&e.button!==1))return
    const pan=e.button===1||e.shiftKey||(!pickingSubject&&controls?.hand)
    if(pan)e.preventDefault()
    interrupt()
    // Keep the focus through pointerdown and click. Only a true drag
    // ends a preview, and a selected residence stays in focus throughout.
    actions.tooltip(null)
    canvas.classList.remove('actionable')
    canvas.setPointerCapture(e.pointerId)
    dragging={id:e.pointerId,x:e.clientX,y:e.clientY,yaw:pose.yaw,pitch:pose.pitch,
      shiftX:pose.shiftX,shiftY:pose.shiftY,pan,moved:false}
  }
  canvas.addEventListener('pointerdown',startDrag)
  pins.addEventListener('pointerdown',event=>{
    if(!nativeTouch&&event.pointerType==='touch'&&event.target.closest('button'))touchStart(event)
  })
  canvas.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch')return nativeTouch?undefined:touchMove(e)
    if(photoSession)return
    if(!dragging){
      if(!move&&(!controls?.hand||pickingSubject)&&view.mode!=='isolated'&&e.pointerType!=='touch'){
        cursor={x:e.clientX,y:e.clientY}
        if(zoomCursor)zoomCursor=cursor
        if(!hoverFrame)hoverFrame=requestAnimationFrame(flushHover)
      }else preview(null)
      return
    }
    if(e.pointerId!==dragging.id)return
    const dx=e.clientX-dragging.x,dy=e.clientY-dragging.y
    if(Math.hypot(dx,dy)<3&&!dragging.moved)return
    if(!dragging.moved)preview(null)
    dragging.moved=true
    const sensitivity=manualSensitivity()
    if(dragging.pan){
      // Perspective projection uses vertical FOV for both pixel axes.
      const unitsPerPixel=2*Math.tan(T.MathUtils.degToRad(pose.fov)/2)/height
      manual.pan(dragging.shiftX-dx*unitsPerPixel*sensitivity,
        dragging.shiftY+dy*unitsPerPixel*sensitivity)
    }else{
      manual.orbit(dragging.yaw-dx*.006*sensitivity,
        clamp(dragging.pitch+dy*.005*sensitivity,.09,Math.PI/2-.001))
    }
    invalidate()
  })
  canvas.addEventListener('pointerup',e=>{
    if(e.pointerType==='touch')return nativeTouch?undefined:touchEnd(e)
    if(dragging?.id!==e.pointerId)return
    if(!dragging.pan&&!dragging.moved)pick(e)
    dragging=null
  })
  canvas.addEventListener('pointercancel',event=>{if(!nativeTouch)touchEnd(event)})
  canvas.addEventListener('lostpointercapture',e=>{
    if(e.pointerType==='touch')return nativeTouch?undefined:touchEnd(e)
    if(dragging?.id===e.pointerId)dragging=null
  })
  function wheel(e){
    e.preventDefault()
    if(dragging||touches.size||controls?.busy)return
    const unit=e.deltaMode===1?16:e.deltaMode===2?height:1
    if(e.deltaY)zoom(Math.exp(clamp(e.deltaY*unit,-180,180)*.00165),e)
  }
  canvas.addEventListener('wheel',wheel,{passive:false})
  // A click on UI controls also cancels the introduction. The timing
  // editor is exempt so its tabs can be inspected during playback.
  const cancelOpening=e=>{
    if(move?.sequence&&!e.target.closest?.('#motion-editor,#motion-toggle,#lens-editor,#lens-toggle'))interrupt()
  }
  document.addEventListener('pointerdown',cancelOpening,true)
  document.addEventListener('keydown',cancelOpening,true)
  motionMedia.addEventListener('change',event=>{
    reduced=event.matches
    if(reduced){
      controls?.revealIntro(performance.now(),true)
      if(move)pose={...move.to}
      interrupt()
      architecture.reset()
      if(timeMove)setHour(timeMove.to)
    }
    invalidate()
  })
  window.addEventListener('resize',()=>resize())
  let hiddenAt=0
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      hiddenAt=performance.now()
      cancelAnimationFrame(frame);frame=0
      clearTimeout(trafficTimer)
      land.traffic(hiddenAt,false)
      clearCursor()
      telemetry.pause()
      residency.collect(true)
    }else{
      const elapsed=performance.now()-hiddenAt
      if(move?.start!=null)move.start+=elapsed
      if(timeMove)timeMove.start+=elapsed
      invalidate()
    }
  })
  canvas.addEventListener('webglcontextrestored',()=>{renderer.shadowMap.needsUpdate=true;invalidate()})
  telemetry.attach({
    occlusion(value){
      if(value!==undefined){culling=!!value;invalidate()}
      return culling
    },
    save:()=>({...pose}),refresh:invalidate
  })
  resize()
  applyQuality(quality.current)
  setHour(hour,true)
  return {world:scene,enter,show,setHour,changeHour,zoom,preview,save:()=>({...pose}),
    panStep,wheel,startDrag,measure,focusPhoto,returnFromPhotos,
    solarState:()=>solarClock.sample(hour),
    setSolarDate(next){
      if(!solarClock.setDate(next))return false
      setHour(hour,false,true)
      return true
    },
    setSolarSite(next){
      if(!solarClock.setSite(next))return false
      setHour(hour,false,true)
      return true
    },
    refreshAtmosphere(){land.update(night);invalidate()},
    setControls(next){controls=next;highlight.registerGallery(next.group);highlight.registerGallery(next.spatialGroup);highlight.registerGallery(next.solarGroup);controls.setHour(hour,night,solarClock.sample(hour).shortcuts)},
    isInteracting:()=>!!(rooms?.active||dragging||touches.size||move?.sequence||pickingSubject),
    pauseCamera(){
      interrupt(false)
      manual.stop()
      zoomAnchor=zoomCursor=lensAnchor=null
      acquireAnchor=false
      clearCursor()
      preview(null)
    },
    orbitDrag(start,dx,dy){
      const gain=manualSensitivity()
      manual.orbit(start.yaw-dx*.006*gain,clamp(start.pitch+dy*.005*gain,.09,Math.PI/2-.001))
      invalidate()
    },
    north:()=>transition({...pose,yaw:angleTo(pose.yaw,T.MathUtils.degToRad(solarClock.sample(hour).site.north))}),
    orientAxis(axis){
      const direction={x:Math.PI/2,'-x':-Math.PI/2,z:0,'-z':Math.PI}
      const shot={...pose,shiftX:0,shiftY:0,pitch:axis==='y'?Math.PI/2-.001:.13,
        yaw:axis==='y'?pose.yaw:angleTo(pose.yaw,direction[axis])}
      if(axis==='y'&&view.mode==='overview'){
        shot.distance=baseDistance(shot.offset,true)
        shot.offsetY=0
      }
      const bounds=selectedSubject&&(subjectBounds.get(selectedSubject)||selectionBox)
      transition(bounds?fitSubject(shot,bounds,Math.min(pose.distance,42)):shot)
    },
    top:()=>transition({...pose,shiftX:0,shiftY:0,offsetY:0,offset:actions.offset(),pitch:1.569,yaw:angleTo(pose.yaw,0),distance:view.mode==='overview'?baseDistance(0,true):pose.distance}),
    center:()=>{
      const to=destination(view,actions.offset())
      zoomBox=null
      focusDistance=selectionBox?to.distance:0
      transition(to,{focus:!!selectionBox})
    },
    armLensPick,pickLensAction,
    clearLensObject:()=>{pinnedSubject=pinnedPoint=pointOwner=null;armLensPick(false)},
    refresh:invalidate,
  }
}
