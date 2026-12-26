import {chromium,webkit,devices} from 'playwright'
import assert from 'node:assert/strict'

// node qa/clima.mjs [base URL with trailing slash]
const base=process.argv[2]||'http://127.0.0.1:8789/'
const modes=['Seco','Garoa','Chuva','Forte']
for(const [engine,launch,context] of [
  [chromium,{executablePath:process.env.CHROME},{viewport:{width:1280,height:800}}],
  [webkit,{executablePath:process.env.WEBKIT},devices['iPhone 15']]
]){
  const browser=await engine.launch(launch)
  try{
    const page=await browser.newPage({...context,reducedMotion:'reduce'})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,350))})
    page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
    const at=s=>page.locator(s)
    const current=()=>at('[data-weather][aria-pressed=true]').getAttribute('data-weather')
    const guide=()=>at('#sun-guides').getAttribute('aria-checked')
    const set=(sel,n)=>at(sel).evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},n)
    const goto=async suffix=>{
      await page.goto(new URL(suffix,base).href,{waitUntil:'domcontentloaded'})
      await at('#markers button').first().waitFor({state:'attached'})
      await at('#air-toggle').click()
      await at('#air-panel').waitFor()
    }
    await goto('?atmosfera=padrao')
    assert.equal(await at('#hour').textContent(),'18:30')
    assert.equal(await current(),'Seco')
    assert.equal(await guide(),'true')
    assert.deepEqual(await at('[data-weather]').allTextContents(),modes)
    assert.equal(await at('#air-toggle svg,[data-weather] svg,#sun-guides svg').count(),6)
    assert.doesNotMatch(await at('#air-panel').textContent(),/\p{Extended_Pictographic}/u)
    assert.ok(await at('#air-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    for(const mode of modes){
      await at('[data-weather="'+mode+'"]').click()
      assert.equal(await current(),mode)
      await page.waitForTimeout(160)
    }
    await set('#slider',10)
    const morning=await at('#sun-position').textContent()
    assert.match(morning,/^\d+° \/ \d+°$/)
    const day='input[name=dayOfYear]'
    await set(day,(Number(await at(day).inputValue())+182)%365)
    assert.notEqual(await at('#sun-position').textContent(),morning)
    await set('#slider',21)
    assert.equal(await at('#sun-position').textContent(),'Abaixo do horizonte')
    await at('#sun-guides').click()
    assert.equal(await guide(),'false')
    await at('#air-power').click()
    assert.equal(await current(),'Seco')
    await at('[data-weather=Chuva]').click()
    assert.equal(await at('#air-power').getAttribute('aria-checked'),'true')
    await goto('')
    assert.equal(await current(),'Chuva')
    assert.equal(await guide(),'false')
    await goto('?hora=10&chuva=garoa&guias=1')
    assert.equal(await current(),'Garoa')
    assert.equal(await guide(),'true')
    await at('#air-reset').click()
    assert.equal(await current(),'Seco')
    assert.equal(await at('#air-state').textContent(),'Padrão')
    assert.equal(new URL(page.url()).searchParams.has('chuva'),false)
    await page.keyboard.press('Escape')
    await at('#air-panel').waitFor({state:'hidden'})
    assert.ok(await at('#air-toggle').evaluate(el=>el===document.activeElement))
    assert.deepEqual(errors,[])
    console.log(engine.name(),page.viewportSize(),'Clima, horário, data, SVG, persistência e restauração OK')
  }finally{await browser.close()}
}
