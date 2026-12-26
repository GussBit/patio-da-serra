import {RepeatWrapping,SRGBColorSpace,NoColorSpace} from 'three'
import {residency} from './residency.js'

// Only imported on a close approach or when a visit becomes likely.
export function createFinishes(renderer,buildings,invalidate){
  const root=import.meta.env.BASE_URL
  const slots=new Map(),pending=[]
  let loader,manifest,revision=0,previous='',samples,scheduled=0
  function setup(){
    manifest??=fetch(root+'finishes/manifest.json').then(r=>r.json())
    loader??=import('three/addons/loaders/KTX2Loader.js').then(({KTX2Loader})=>
      new KTX2Loader().setTranscoderPath(root+'basis/').setWorkerLimit(1).detectSupport(renderer))
    return Promise.all([manifest,loader])
  }
  function drop(key){
    const slot=slots.get(key)
    if(!slot)return
    slot.job?.release()
    slot.assign(slot.base)
    slot.lease?.release()
    slots.delete(key)
  }
  function request(key,variant,assign,base,decoder){
    let slot=slots.get(key)
    if(!slot){slot={base,assign};slots.set(key,slot)}
    if(slot.file===variant.file)return
    slot.file=variant.file
    slot.job?.release()
    const lease=slot.job=residency.acquire(variant.file,async signal=>{
      const res=await fetch(root+'finishes/'+variant.file,{signal})
      if(!res.ok)throw Error(res.statusText)
      const buffer=await res.arrayBuffer()
      signal.throwIfAborted()
      const tex=await new Promise((done,fail)=>decoder.parse(buffer,done,fail))
      tex.colorSpace=variant.space==='srgb'?SRGBColorSpace:NoColorSpace
      tex.wrapS=tex.wrapT=RepeatWrapping
      tex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())
      tex.name=variant.file
      tex.needsUpdate=true
      return tex
    },{bytes:tex=>tex.mipmaps.reduce((n,m)=>n+m.data.byteLength,0),priority:variant.priority})
    lease.promise.then(tex=>{
      if(slot.job!==lease||slots.get(key)!==slot)return
      pending.push({key,slot,lease,tex})
      invalidate()
    }).catch(e=>{if(e.name!=='AbortError')console.warn('Textura alternativa mantida',key,e)})
  }
  async function sync(ticket,facade,interior){
    const [files,decoder]=await setup()
    if(ticket!==revision)return
    if(facade){
      const target=buildings.tower.children[0].material.userData.facadeMap
      request('facade',files.facade[facade-1],t=>target.value=t,target.value,decoder)
    }
    if(!interior)return
    samples??=(await import('./interiorFinishes.js')).materialSamples()
    if(ticket!==revision)return
    for(const [key,mat] of Object.entries(samples)){
      const level=interior-1
      request(key,files[key][level],t=>mat.map=t,mat.map,decoder)
      request(key+'-hr',files[key+'-hr'][level],t=>mat.bumpMap=mat.roughnessMap=t,mat.bumpMap,decoder)
    }
  }
  function target(config,view,inRoom,distance,cssHeight){
    const likely=view.mode==='unit'&&['C01','502'].includes(view.id)
    const close=(view.mode==='tower'||view.mode==='unit')&&!inRoom
    // First show a 512 px procedural tile without any network or transcoder.
    const ultra=config.name==='ultra',high=config.name==='high'
    const facade=close&&!config.compact?(ultra||(high&&distance<60)?2:1):0
    const fullSize=!config.mobile&&(ultra||(high&&cssHeight>=900))
    const interior=likely?(inRoom&&!config.compact?(fullSize?3:2):1):0
    const next=facade+'-'+interior
    if(next===previous)return
    previous=next
    const ticket=++revision
    clearTimeout(scheduled)
    for(const key of slots.keys())if(key==='facade'?!facade:!interior)drop(key)
    if(!interior&&!facade)return
    scheduled=setTimeout(()=>sync(ticket,facade,interior).catch(e=>console.warn('Texturas locais mantidas',e)),inRoom?70:200)
  }
  function pump(){
    while(pending.length){
      const {key,slot,lease,tex}=pending.shift()
      if(slots.get(key)!==slot||slot.job!==lease)continue
      renderer.initTexture(tex)
      slot.assign(tex)
      slot.lease?.release()
      slot.job=null;slot.lease=lease
      break
    }
    if(pending.length)invalidate()
    return pending.length
  }
  return {target,pump}
}
