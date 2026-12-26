// Production bundle only. Run npm run build && npm run perf. Optional reference
// directory: an unchanged previous dist (no instrumentation inside the build).
import {chromium} from 'playwright'
import {readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve,extname,join,sep} from 'node:path'
import {createServer} from 'node:http'
import {gzipSync} from 'node:zlib'
import os from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
const [name='balanced',folder='dist']=process.argv.slice(2),base=resolve(folder)
const cpuRate=Number(process.env.CPU_RATE||1)
assert(Number.isFinite(cpuRate)&&cpuRate>=1)
const reference=name.startsWith('antes'),low=name==='economy'
const out=process.env.OUT || 'qa/metricas'
mkdirSync(out,{recursive:true})
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm','.glb':'model/gltf-binary','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.ktx2':'image/ktx2','.woff2':'font/woff2','.svg':'image/svg+xml'}
const server=createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname
  const file=join(base,pathname==='/'?'index.html':decodeURIComponent(pathname))
  if(!file.startsWith(base+sep)||!existsSync(file)){res.writeHead(404);res.end();return}
  let data=readFileSync(file)
  const ext=extname(file)
  // Counterfactual for the old version at equal resolution, independent of DPR.
  if(name==='antes-1x'&&ext==='.js')data=Buffer.from(data.toString().replace('Math.min(2,Math.max(1.38,devicePixelRatio),Math.sqrt(42e5/(b*x)))','1'))
  res.setHeader('Content-Type',types[ext]||'application/octet-stream')
  if(['.css','.html','.js','.json','.svg','.wasm'].includes(ext)){
    data=gzipSync(data);res.setHeader('Content-Encoding','gzip')
  }
  res.setHeader('Content-Length',data.length)
  res.end(data)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const startUnit=process.env.START_UNIT,air=process.env.ATMOSPHERE
const url='http://127.0.0.1:'+server.address().port+'/?perf=1'
  +(startUnit?'&unidade='+encodeURIComponent(startUnit):'')
  +(air?'&atmosfera='+encodeURIComponent(air):'')
const args=process.platform==='darwin'?['--enable-gpu','--use-angle=metal']:[]
if(low)args.push('--js-flags=--max-old-space-size=128')
const b=await chromium.launch({channel:'chromium',headless:true,executablePath:process.env.CHROME||undefined,args})
const sys=await b.newBrowserCDPSession()
const data={browser:b.version(),args,cpuRate,startUnit,air,settled:!!process.env.SETTLED,system:[os.platform(),os.release(),os.cpus()[0].model,os.totalmem()],name,runs:[]}
try{
for(const width of (process.env.WIDTH?[+process.env.WIDTH]:[1920,2560])){
  const height=width*9/16
  const page=await b.newPage({viewport:{width,height},deviceScaleFactor:1})
  const errors=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,750))})
  page.on('console',m=>{if(m.type()==='warning'&&/Textura alternativa|Texturas locais mantidas|Usando geometria local|Falha ao preparar/.test(m.text()))errors.push(m.text().slice(0,200))})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])})
  page.setDefaultTimeout(12000)
  const cdp=await page.context().newCDPSession(page)
  if(cpuRate>1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpuRate})
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled',{cacheDisabled:true})
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:2500000,uploadThroughput:2500000})
  await page.addInitScript(({name,low})=>{
    localStorage.setItem('patio.quality',low?'auto':name)
    if(low)Object.defineProperty(navigator,'deviceMemory',{get:()=>6})
    const P=WebGL2RenderingContext.prototype
    let calls=0,tris=0,last=0
    window.stats={trace:[]}
    for(const fn of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const prev=P[fn]
      P[fn]=function(...a){
        if(this.canvas.id==='site'){
          calls++
          if(a[0]===4)tris+=(fn.includes('Arrays')?a[2]:a[1])*(fn.includes('Instanced')?a.at(-1):1)/3
        }
        return prev.apply(this,a)
      }
    }
    function tick(t){
      if(calls){
        if(!stats.first)stats.first=performance.now()
        stats.trace.push([t,last?t-last:0,calls,tris])
        calls=tris=0;last=t
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  },{name,low})
  const check=async (fn)=>{try{await page.waitForFunction(fn)}catch(e){console.error(errors);throw e}}
  await page.goto(url,{waitUntil:'domcontentloaded'})
  await check(()=>stats.first)
  await check(()=>!document.getElementById('markers').classList.contains('arriving'))
  // Keep the original interruption test. SETTLED measures the same
  // gesture after the buildings have physically landed and labels appeared.
  if(process.env.SETTLED&&!reference)await check(()=>window.patioPerf?.read().metrics.ready>0&&!window.patioPerf.read().arriving)
  const ready=await page.evaluate(()=>performance.now())
  await page.waitForTimeout(1050)
  const row=await page.evaluate(()=>{
    const c=document.querySelector('#site'),gl=c.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info')
    const resources=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
    const before=t=>resources.filter(r=>r.startTime<=t).reduce((s,r)=>s+r.transferSize,0)
    return {css:[c.clientWidth,c.clientHeight],buffer:[c.width,c.height],gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'indisponível',
      first:stats.first,transferStartedByFirst:before(stats.first),transferSettled:before(Infinity),
      settled:stats.trace.at(-1),panel:window.patioPerf?.read(),requests:resources.map(r=>[r.name.split('/').at(-1),Math.round(r.startTime),r.transferSize])}
  })
  if(startUnit)assert.equal(row.panel.view,'unit')
  row.ready=ready
  data.runs.push(row)
  row.rssSamples=[]
  if(!reference&&process.platform==='darwin'){
    const poll=async()=>{
      try{
        const {processInfo}=await sys.send('SystemInfo.getProcessInfo')
        const {stdout}=await promisify(execFile)('ps',['-p',processInfo.map(p=>p.id).join(','),'-o','pid=,rss='])
        const rss={total:0}
        for(const line of stdout.trim().split('\n')){
          const [pid,kb]=line.trim().split(/\s+/).map(Number)
          const type=processInfo.find(p=>p.id===pid)?.type
          rss.total+=kb;rss[type]=(rss[type]||0)+kb
        }
        row.rssSamples.push(rss)
      }catch{}
    }
    const timer=setInterval(poll,1200)
    page.on('close',()=>clearInterval(timer))
  }
  row.heapLimit=await page.evaluate(()=>performance.memory?.jsHeapSizeLimit)
  const shot=async key=>{if(process.env.SHOTS)await page.screenshot({path:join(process.env.SHOTS,name+'-'+width+'-'+key.replaceAll(':','-')+'.jpg'),quality:89})}
  await shot('overview')
  const click=async action=>page.evaluate(key=>{
    const btn=document.querySelector('#panel [data-action="'+key+'"]')||document.querySelector('[data-action="'+key+'"]')
    if(!btn)throw Error('Ação ausente '+key)
    btn.click()
  },action)
  const start=async()=>page.evaluate(()=>{stats.trace=[];window.patioPerf?.reset()})
  const finish=async()=>page.evaluate(()=>{
    const frames=stats.trace.slice(1)
    const q=(i,p)=>frames.map(f=>f[i]).sort((a,b)=>a-b)[Math.ceil(frames.length*p)-1]
    const total=frames.reduce((s,f)=>s+f[1],0)
    return {frames:frames.length,fps:1000*frames.length/total,p95:q(1,.95),p99:q(1,.99),slow:frames.filter(f=>f[1]>33.3).length/frames.length,
      calls50:q(2,.5),tris50:q(3,.5),perf:window.patioPerf?.read()}
  })
  const orbit=async()=>{
    await page.mouse.move(width*.46,height*.51)
    await page.mouse.down()
    await start()
    await page.evaluate(async()=>{
      const site=document.querySelector('#site'),slider=document.querySelector('#slider')
      // A real pointerdown arms capture. Timed positions don't depend on achieved fps.
      const t0=performance.now()
      let n=0
      await new Promise(done=>requestAnimationFrame(function draw(t){
        const u=Math.min(1,Math.max(0,(t-t0)/4500)),a=2*Math.PI*u
        site.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,bubbles:true,buttons:1,clientX:innerWidth*.46+260*Math.sin(a),clientY:innerHeight*.51+45*(1-Math.cos(a))}))
        slider.value=9+12*u; slider.dispatchEvent(new Event('input'))
        if(n<Math.floor(24*u))site.dispatchEvent(new WheelEvent('wheel',{deltaY:++n<=12?-45:45,clientX:innerWidth*.45,clientY:innerHeight*.47,cancelable:true}))
        if(u<1)requestAnimationFrame(draw);else done()
      }))
    })
    await page.mouse.up()
    return finish()
  }
  row.orbit=await orbit()
  await page.waitForTimeout(900)
  await shot('night')
  console.log(name,width,row.gpu,row.buffer,row.first,row.transferStartedByFirst,row.settled,JSON.stringify(row.orbit).slice(0,330),errors.slice(0,3))
  if(!reference&& !process.env.QUICK)await journeys({page,click,start,finish,check,row,shot,cdp})
  if(!reference){
    assert.equal(row.panel.quality.name,low?'economy':name)
    if(!process.env.QUICK){
      assert.equal(row.idleDraws,0)
      assert(row.assets.some(a=>a[0].includes('.ktx2'))&&row.assets.some(a=>a[0].includes('.glb')))
    }
  }
  row.errors=errors
  writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n')
  await page.close()
  assert.deepEqual(errors,[])
}
}finally{await b.close();server.close()}

async function journeys({page,click,start,finish,check,row,shot,cdp}){
  const read=()=>page.evaluate(()=>window.patioPerf.read())
  const wait=ms=>page.waitForTimeout(ms)
  const point=async key=>{
    const snap=await read()
    const memory=await cdp.send('Runtime.getHeapUsage')
    const {usedSize,embedderHeapUsedSize,backingStorageSize}=memory
    row.views[key]={...snap,heap:{usedSize,embedderHeapUsedSize,backingStorageSize}}
    if(snap.hour!==21)throw Error('Relógio perdeu a hora '+snap.hour)
    await shot(key)
  }
  row.views={}
  const action=async (key,ms=2600)=>{
    await start();await click(key);await wait(ms)
    await point(key)
  }
  const room=async dest=>{
    await start()
    await page.locator('#rooms [data-destination="'+dest+'"]').click()
    await check(()=>document.querySelector('#rooms')?.dataset.moving==='false')
    await wait(170)
    await point(dest==='sala'?'sala-'+await page.locator('#rooms').getAttribute('data-id'):dest)
  }
  const walk=async id=>{
    await start()
    await page.locator('#panel [data-action=walk]').click()
    await check(()=>window.patioPerf.read().interior&&window.patioPerf.read().metrics.visit!=null)
    await wait(350)
    await point(id)
  }
  const leave=async()=>{
    await page.locator('#rooms [data-leave]').click()
    await check(()=>!window.patioPerf.read().interior)
  }
  async function ab(key){
    const tests=[]
    for(const enabled of [false,true]){
      await page.evaluate(on=>window.patioPerf.occlusion(on),enabled)
      await wait(250)
      await start()
      await page.evaluate(async()=>{
        for(let i=0;i<66;i++){patioPerf.refresh();await new Promise(requestAnimationFrame)}
      })
      tests.push((await finish()).perf)
    }
    row[key]=tests
  }
  await ab('exteriorAB')
  await action('tower',3200)
  await action('floor:5')
  await ab('closeAB')
  await action('isolate',2350)
  await action('unit:502',3000)
  await walk('502')
  await room('varanda')
  await room('sala')
  await room('cozinha')
  await ab('interiorAB')
  await leave()
  await click('houses')
  await action('unit:C01',3000)
  await walk('C01')
  await room('jardim')
  await room('sala')
  await room('suite')
  for(const i of [1,0]){
    await start()
    await page.locator('#rooms [data-cut="'+i+'"]').click()
    await wait(300);await point('C01-corte-'+i)
  }
  await leave()
  await page.emulateMedia({reducedMotion:'reduce'})
  row.cycles=[]
  for(let i=0;i<4;i++){
    await click('overview');await wait(180)
    const id=i%2?'C01':'502'
    if(id==='502'){await click('tower');await click('floor:5')}
    else await click('houses')
    await click('unit:'+id)
    await wait(400)
    await page.locator('#panel [data-action=walk]').click()
    await check(()=>window.patioPerf.read().interior)
    await wait(400)
    await leave()
    await click('overview');await wait(480)
    const r=await read()
    row.cycles.push({id,memory:r.memory,textures:r.textures,geometries:r.geometries,cache:r.cache,heap:await cdp.send('Runtime.getHeapUsage')})
  }
  await wait(6000)
  // Separate diagnostic retention from JS's opportunistic collection.
  row.preGC=await cdp.send('Runtime.getHeapUsage')
  await cdp.send('HeapProfiler.collectGarbage')
  row.postGC=await cdp.send('Runtime.getHeapUsage')
  row.rest=await read()
  await wait(500)
  row.idleDraws=(await read()).frame-row.rest.frame
  row.assets=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>/\.ktx2|\.glb|basis_transcoder/.test(r.name)).map(r=>[r.name.split('/').at(-1),r.transferSize]))
  console.log('Fim',row.rest.memory,'idle',row.idleDraws,'INP',row.rest.metrics.INP,'occlusion',row.interiorAB.map(v=>v.main))
}
