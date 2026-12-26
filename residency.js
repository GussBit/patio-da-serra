// One job per asset, even when two floors or the next view request it together.
// A lease remains held until the replacement is actually displayed.
export function createResidency(){
  const entries=new Map(),waiting=[]
  let limit=3,active=0,maxBytes=48*1048576,ttl=18000,timer
  function forget(e){
    if(entries.get(e.key)===e)entries.delete(e.key)
    if(e.ready)e.dispose(e.value)
    else{
      e.controller.abort()
      e.reject(e.controller.signal.reason)
    }
  }
  function collect(force=false){
    clearTimeout(timer)
    let total=0,next=Infinity
    const idle=[]
    for(const e of entries.values()){
      total+=e.size
      if(!e.refs&&e.ready)idle.push(e)
    }
    idle.sort((a,b)=>a.last-b.last)
    for(const e of idle){
      const remaining=e.last+ttl-performance.now()
      if(force||total>maxBytes||remaining<=0){total-=e.size;forget(e)}
      else next=Math.min(next,remaining)
    }
    if(next<Infinity)timer=setTimeout(collect,next+10)
  }
  function pump(){
    waiting.sort((a,b)=>a.priority-b.priority)
    while(waiting.length&&(active<limit||waiting[0].priority===0)){
      const e=waiting.shift(),signal=e.controller.signal
      if(signal.aborted)continue
      active++
      Promise.resolve().then(()=>e.load(signal)).then(value=>{
        if(signal.aborted){e.dispose(value);return}
        e.size=typeof e.bytes==='function'?e.bytes(value):e.bytes
        e.value=value;e.ready=true;e.load=null
        e.resolve(value)
        collect()
      }).catch(error=>{
        if(entries.get(e.key)===e)entries.delete(e.key)
        e.reject(error)
      }).finally(()=>{active--;pump()})
    }
  }
  function acquire(key,load,{bytes=0,priority=3,dispose=v=>v.dispose?.()}={}){
    let e=entries.get(key)
    if(!e){
      e={key,refs:0,load,priority,dispose,bytes,size:0,controller:new AbortController()}
      e.promise=new Promise((resolve,reject)=>Object.assign(e,{resolve,reject}))
      entries.set(key,e);waiting.push(e)
    }
    e.priority=Math.min(priority,e.priority)
    e.refs++
    let held=true
    pump()
    return {promise:e.promise,release(drop=false){
      if(!held)return
      held=false
      if(--e.refs)return
      e.last=performance.now()
      if(!e.ready||drop)forget(e)
      collect()
    }}
  }
  return {acquire,collect,profile(compact){
    limit=compact?2:3;maxBytes=(compact?14:48)*1048576;ttl=compact?4000:18000
    collect();pump()
  },stats(){
    let bytes=0,used=0,pending=0
    for(const e of entries.values()){bytes+=e.size;used+=Number(e.refs>0);pending+=Number(!e.ready)}
    return {used,count:entries.size,bytes,pending}
  }}
}
export const residency=createResidency()
