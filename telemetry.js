import {onLCP,onCLS,onINP} from 'web-vitals'
import {icon} from './ui.js'
import {residency} from './residency.js'

const mib=1048576
const round=x=>Math.round(x*100)/100
const quantile=(sorted,p)=>sorted[Math.ceil(sorted.length*p)-1]??null
const mean=a=>a.length?round(a.reduce((a,b)=>a+b,0)/a.length):null
const duration=n=>n==null?'indisponível':round(n)+' ms'

// Track *allocations*, including internal PMREMs, renderbuffers and atlas
// uniforms invisible to a scene traverse. The default surface is an estimate.
export function trackAllocations(gl){
  const sizes=new Map(),textures=new Map(),buffers=new Map()
  let bound,unit=gl.TEXTURE0
  const bpp=new Map()
  for(const [n,names] of [[1,'R8 R8UI'],[2,'R16F RG8 DEPTH_COMPONENT16 RGB565 RGBA4'],[3,'RGB8 SRGB8 RGB'],
    [4,'R32F RG16F RGBA RGBA8 SRGB8_ALPHA8 DEPTH_COMPONENT24 DEPTH_COMPONENT32F DEPTH24_STENCIL8'],
    [6,'RGB16F'],[8,'RGBA16F RG32F DEPTH32F_STENCIL8'],[16,'RGBA32F']])
    for(const name of names.split(' '))bpp.set(gl[name],n)
  const ms=gl.getParameter(gl.SAMPLES)||1,depth=gl.getParameter(gl.DEPTH_BITS)>0?4:0
  function estimate(format,w,h,levels=1){
    let bytes=0
    // Basis transcodes used here are 4x4 BC, ASTC or ETC blocks.
    const small=[0x83f0,0x83f1,0x8c4c,0x8c4d,0x9274,0x9275,0x8d64].includes(format)
    for(let i=0;i<levels;i++){
      bytes+=bpp.has(format)?w*h*bpp.get(format):Math.ceil(w/4)*Math.ceil(h/4)*(small?8:16)
      w=Math.max(1,w>>1);h=Math.max(1,h>>1)
    }
    return bytes
  }
  // No per-draw getParameter or readback. Only storage changes are counted.
  function wrap(name,before){
    const original=gl[name]
    gl[name]=function(...args){before(...args);return original.apply(gl,args)}
  }
  const set=(obj,type,n)=>{if(obj)sizes.set(obj,[type,n])}
  const key=t=>unit*65536+(t>=gl.TEXTURE_CUBE_MAP_POSITIVE_X&&t<=gl.TEXTURE_CUBE_MAP_NEGATIVE_Z?gl.TEXTURE_CUBE_MAP:t)
  wrap('activeTexture',v=>unit=v)
  wrap('bindTexture',(t,tex)=>textures.set(key(t),tex))
  wrap('texStorage2D',(t,l,f,w,h)=>set(textures.get(key(t)),'textures',estimate(f,w,h,l)*(t===gl.TEXTURE_CUBE_MAP?6:1)))
  wrap('texStorage3D',(t,l,f,w,h,d)=>set(textures.get(key(t)),'textures',estimate(f,w,h,l)*d))
  wrap('texImage2D',(t,l,f,w,h,...rest)=>{
    if(l)return
    const source=rest[0]
    if(rest.length===1){w=source?.width;h=source?.height}
    if(w&&h)set(textures.get(key(t)),'textures',estimate(f,w,h)*(t>=34069&&t<=34074?6:1))
  })
  wrap('bindRenderbuffer',(_,r)=>bound=r)
  wrap('renderbufferStorage',(_,f,w,h)=>set(bound,'targets',estimate(f,w,h)))
  wrap('renderbufferStorageMultisample',(_,s,f,w,h)=>set(bound,'targets',estimate(f,w,h)*Math.max(s,1)))
  wrap('bindBuffer',(t,b)=>buffers.set(t,b))
  wrap('bufferData',(t,d)=>set(buffers.get(t),'geometry',d?.byteLength??d??0))
  for(const k of ['Texture','Renderbuffer','Buffer'])wrap('delete'+k,obj=>sizes.delete(obj))
  gl.canvas.addEventListener('webglcontextlost',()=>{sizes.clear();buffers.clear();textures.clear()})
  return ()=>{
    const out={textures:0,targets:0,geometry:0,defaultSurface:gl.drawingBufferWidth*gl.drawingBufferHeight*((4+depth)*ms+(ms>1?4:0))}
    for(const [k,v] of sizes.values())out[k]+=v
    out.total=out.textures+out.targets+out.defaultSurface
    for(const k of Object.keys(out))out[k]=round(out[k]/mib)
    return out
  }
}

function gpuClock(gl){
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if(!ext)return {start(){},end(){},reset(){},supported:false}
  const queue=[]
  let active=null,cadence=0
  function reset(){cadence=0;for(const q of queue)gl.deleteQuery(q);queue.length=0}
  return {supported:true,reset,start(){
    // Query at 15 Hz on a 60 Hz display. CPU and interval statistics
    // still count every frame, including frames between GPU samples.
    if((cadence++%4)!==0||gl.isContextLost())return
    // Poll the disjoint flag only after a completed query is available.
    // The flag is sticky between reads. Invalid samples never reach the UI.
    let sample
    while(queue.length&&gl.getQueryParameter(queue[0],gl.QUERY_RESULT_AVAILABLE)){
      if(gl.getParameter(ext.GPU_DISJOINT_EXT)){reset();return null}
      const q=queue.shift()
      sample=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6
      gl.deleteQuery(q)
    }
    if(queue.length<6){
      active=gl.createQuery()
      if(active)gl.beginQuery(ext.TIME_ELAPSED_EXT,active)
    }
    return sample
  },end(){
    if(!active)return
    gl.endQuery(ext.TIME_ELAPSED_EXT);queue.push(active);active=null
  }}
}
const counts=()=>({calls:0,triangles:0})
const categories=['opaque','transparent','sun','local','selection','post','reflection','cinema','other']
export function createTelemetry(renderer,mainCamera,quality,allocation){
  const diagnostic=import.meta.env.DEV||new URLSearchParams(location.search).has('perf')
  const gl=renderer.getContext(),gpu=gpuClock(gl),info=renderer.info
  const sampleCount=diagnostic?1800:180
  const submitted=new Set()
  let parts,cpuStart,gpuMs=null,prior=0,continuous=false,meta={},n=0,visit,post='post',inFrame=false
  let frames=[],cpus=[],devices=[],shadowFrames=0,lastUI=0,first=false,peak=0
  const modeNames={overview:'Implantação',unit:'Imóvel',tower:'Torre',houses:'Casas',isolated:'Corte',areas:'Lazer',amenity:'Lazer',list:'Busca'}
  const metrics={LCP:null,INP:null,CLS:null,first:null,ready:null,interactive:null,visit:null}
  for(const observe of [onLCP,onINP,onCLS])observe(m=>metrics[m.name]=m.value,{reportAllChanges:true})
  info.autoReset=false
  const renderDirect=renderer.renderBufferDirect
  renderer.renderBufferDirect=function(camera,scene,geo,mat,obj,group){
    if(!inFrame)return renderDirect.apply(this,arguments)
    const kind=mat.isMeshDepthMaterial||mat.isMeshDistanceMaterial?(camera.isOrthographicCamera?'sun':'local'):
      camera.userData.planar?'reflection':camera===mainCamera?(mat.transparent?'transparent':'opaque'):
      obj.isMesh&&mat.isShaderMaterial&&camera.isOrthographicCamera?post:'other'
    const c=info.render.calls,t=info.render.triangles
    renderDirect.apply(this,arguments)
    if(camera===mainCamera&&info.render.calls>c)submitted.add(obj)
    parts[kind].calls+=info.render.calls-c
    parts[kind].triangles+=info.render.triangles-t
  }
  function begin(){
    cpuStart=performance.now()
    const t=gpu.start()
    if(t!==undefined)gpuMs=t
    if(t===null)devices=[]
    if(t!=null)push(devices,t)
    info.reset()
    submitted.clear()
    parts=Object.fromEntries(categories.map(k=>[k,counts()]))
    inFrame=true;post='post'
  }
  function push(a,v){if(a.length>=sampleCount)a.shift();a.push(v)}
  function end(now,details,next){
    gpu.end();inFrame=false
    const cpu=performance.now()-cpuStart
    const interval=continuous&&prior?now-prior:null
    if(interval>0)push(frames,interval)
    push(cpus,cpu)
    prior=now;continuous=next
    n++
    if(parts.sun.calls)shadowFrames++
    const main={calls:parts.opaque.calls+parts.transparent.calls,triangles:parts.opaque.triangles+parts.transparent.triangles}
    meta={...details,visible:submitted.size,candidates:details.visible,main,passes:parts,total:{calls:info.render.calls,triangles:info.render.triangles},
      textures:info.memory.textures,geometries:info.memory.geometries,frame:n,cpu:round(cpu),interval,gpu:gpuMs}
    if(!first){
      first=true
      performance.mark('patio-first-submit')
      requestAnimationFrame(()=>{
        performance.mark('patio-first-frame')
        metrics.first=performance.now()
        // The first paint and full landing are independent of input readiness.
      })
    }
    if(!metrics.ready&&!details.arriving){
      metrics.ready=-1
      requestAnimationFrame(()=>{metrics.ready=performance.now();performance.mark('patio-ready')})
    }
    if(visit&&details.interior){
      const click=visit;visit=0
      requestAnimationFrame(()=>{metrics.visit=performance.now()-click;performance.mark('patio-interior-frame')})
    }
    if(n%12===1){
      const current=allocation().total
      peak=Math.max(peak,current)
      if(current>(quality.current.compact?130:246))residency.collect(true)
    }
    if(panel&&!panel.hidden&&(!next||now-lastUI>250)){lastUI=now;paint()}
    if(interval>0)quality.sample(interval,cpu,gpuMs)
  }
  function read(){
    const sorted=frames.slice().sort((a,b)=>a-b),canvas=renderer.domElement
    const memory=allocation()
    peak=Math.max(peak,memory.total)
    return {...meta,shadowFrames,frames:frames.length,avg:mean(frames),p95:quantile(sorted,.95),p99:quantile(sorted,.99),
      slow:frames.length?round(frames.filter(t=>t>33.3).length/frames.length*100):null,
      cpuMean:mean(cpus),gpuMean:mean(devices),gpuSupported:gpu.supported,metrics:{...metrics},
      css:[canvas.clientWidth,canvas.clientHeight],buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
      memory,peak,cache:residency.stats(),quality:quality.current}
  }
  function reset(){frames=[];cpus=[];devices=[];shadowFrames=0;prior=0;peak=0;gpu.reset();gpuMs=null}
  let panel
  function paint(){
    if(!panel||panel.hidden)return
    const d=read(),m=d.metrics
    const row=(title,value,warn=false)=>'<div class="perf-row">'+title+'<output class="'+(warn?'warn':'')+'">'+value+'</output></div>'
    const fmt=x=>x==null?'—':round(x)
    const cost=p=>p.calls+' / '+Math.round(p.triangles).toLocaleString('pt-BR')
    const list=d.passes||{}
    panel.querySelector('.perf-results').innerHTML=
      row(d.quality.title+' · '+(d.room||modeNames[d.view]||''),d.frames+' amostras')+
      row('Intervalo médio · fps',d.avg?duration(d.avg)+' · '+Math.round(1000/d.avg):'Em repouso')+
      row('p95 / p99 (ms)',fmt(d.p95)+' / '+fmt(d.p99),d.p95>20||d.p99>33.3)+
      row('Acima de 33,3 ms',d.slow==null?'—':fmt(d.slow)+'%')+
      row('CPU · GPU',duration(d.cpuMean)+' · '+duration(d.gpuMean))+'<hr>'+
      row('Passe · chamadas / triângulos',cost(d.total))+
      row('Principal',cost(d.main),d.main.calls>150||d.main.triangles>400000)+
      row('Inclui transparências',cost(list.transparent))+
      row('Sombras solares / locais',cost(list.sun)+' · '+cost(list.local))+
      (d.quality.name==='ultra'?row('Reflexo / efeitos',cost(list.reflection)+' · '+cost(list.cinema)):'')+
      row('Seleção / pós',cost(list.selection)+' · '+cost(list.post))+
      row('Visíveis / frustum / oclusão',[d.visible,d.frustum,d.occluded].join(' / '))+
      row('LOD 0 / 1 / 2',d.lods?.join(' / '))+'<hr>'+
      row('Canvas CSS',d.css.join(' × '))+row('Framebuffer',d.buffer.join(' × '))+
      row('Texturas / envios pendentes',d.textures+' / '+d.uploads)+
      row('Texturas e alvos',d.memory.total+' MiB',d.memory.total>256)+
      row('Buffers de geometria',d.memory.geometry+' MiB')+
      row('Cache · em fila ou carregando',d.cache.pending)+'<hr>'+
      row('Primeira imagem / interação',duration(m.first)+' / '+duration(m.interactive))+
      row('Implantação completa',duration(m.ready))+
      row('Entrada no interior',duration(m.visit))+
      row('LCP / INP / CLS',fmt(m.LCP)+' / '+fmt(m.INP)+' / '+fmt(m.CLS))
  }
  function attach(api){
    if(!diagnostic)return
    panel=document.createElement('section')
    panel.id='perf-panel';panel.hidden=true
    panel.innerHTML='<div class="perf-title"><strong>Diagnóstico</strong><button aria-label="Fechar diagnóstico">'+icon('x',17)+'</button></div><div class="perf-results"></div><div class="perf-actions"><button>Reiniciar</button><button>Oclusão</button><button>Salvar JSON</button></div>'
    document.body.append(panel)
    const [close,clear,cull,save]=panel.querySelectorAll('button')
    const show=()=>{panel.hidden=!panel.hidden;if(meta.main)paint()}
    const menu=document.querySelector('#quality-box')
    const launch=document.createElement('button')
    launch.id='open-diagnostics'
    launch.innerHTML='Diagnóstico <small>Shift + D</small>'
    launch.onclick=()=>{document.querySelector('#quality-toggle').click();show()}
    menu.append(launch)
    close.onclick=show
    clear.onclick=()=>{reset();paint()}
    cull.onclick=()=>{api.occlusion(!api.occlusion());sync()}
    function sync(){cull.textContent=api.occlusion()?'Oclusão ligada':'Oclusão desligada';cull.setAttribute('aria-pressed',api.occlusion())}
    sync()
    save.onclick=()=>{
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([JSON.stringify(read(),null,2)],{type:'application/json'}))
      link.download='patio-diagnostico.json';link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
    }
    document.addEventListener('keydown',e=>{
      if(e.code==='KeyD'&&e.shiftKey&&!e.repeat&&!e.target.closest('input,textarea,select'))show()
    })
    window.patioPerf={read,reset,show,choose:quality.choose,...api}
  }
  function interactive(){
    if(metrics.interactive!=null)return
    metrics.interactive=performance.now()
    performance.mark('patio-interactive')
  }
  return {begin,end,attach,interactive,visit:()=>{visit=performance.now();metrics.visit=null},pass:kind=>post=kind,
    pause(){prior=0;continuous=false;gpu.reset()},read}
}
