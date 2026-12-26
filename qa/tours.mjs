import assert from 'node:assert/strict'
import {createRequire} from 'node:module'

const {chromium,webkit,devices}=createRequire(process.cwd()+'/package.json')('playwright')
// node qa/tours.mjs [URL] [--mobile]  (CHROME and WEBKIT override browser paths)
const base=process.argv.slice(2).find(arg=>!arg.startsWith('--'))||'http://127.0.0.1:8789/'
const mobile=process.argv.includes('--mobile')
const engine=mobile?webkit:chromium
const browser=await engine.launch({executablePath:mobile?process.env.WEBKIT:process.env.CHROME})
try{
  const context=mobile?devices['iPhone 15']:{viewport:{width:1280,height:800}}
  const page=await browser.newPage({...context,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,300))})
  page.on('response',res=>{if(res.status()>=400)errors.push(res.status()+' '+res.url())})
  const at=selector=>page.locator(selector)
  const name=id=>(id.startsWith('C')?'Casa ':'Apartamento ')+id
  const go=async (id,where)=>{
    const url=new URL(base)
    url.searchParams.set('unidade',id)
    url.searchParams.set('visita',where)
    await page.goto(url.href,{waitUntil:'domcontentloaded'})
  }
  const titles={entrada:'Entrada',sala:'Sala',varanda:'Varanda',jardim:'Jardim privativo',
    escada:'Escada',superior:'Pavimento superior'}
  async function stop(id,key){
    const root=at('#visit[open][data-unit="'+id+'"][data-stop="'+key+'"][aria-busy="false"]')
    const image=root.locator('.visit-frame:last-child img')
    await image.waitFor()
    const src=await image.evaluate(img=>img.naturalWidth&&img.naturalHeight&&img.alt&&img.currentSrc)
    assert.ok(src,id+' '+key+' sem imagem ou descrição')
    const file=new URL(src).pathname.split('/').pop()
    const template=id.startsWith('C')?'c01':'502'
    assert.match(file,new RegExp('^'+template+'-'+key+'(?:-[A-Za-z0-9_-]+)?[.]webp$'),id+' '+key)
    assert.equal(await root.locator('#visit-title').textContent(),titles[key])
    assert.ok((await root.locator('.visit-heading').textContent()).includes(name(id)),id)
    assert.equal(await root.locator('button:not(:has(svg))').count(),0,'Ícone ausente em '+id)
  }
  async function close(escape=false){
    if(escape)await page.keyboard.press('Escape')
    else await at('#visit .visit-exit').click()
    await at('#visit').waitFor({state:'hidden'})
    await at('#visit .visit-frame').waitFor({state:'detached'})
  }
  async function sheet(id){
    assert.equal(await at('#panel[data-mode="unit"] h1').textContent(),name(id))
    assert.equal(await at('#panel [data-action="walk"]').count(),Number(['502','C01'].includes(id)),id)
    assert.ok(await at('#panel [data-action="visit"] svg').first().isVisible(),id)
  }

  await page.goto(new URL('?atmosfera=padrao',base).href,{waitUntil:'domcontentloaded'})
  await at('#markers button').first().waitFor({state:'attached'})
  await at('#tour-shortcut').click()
  assert.equal(await at('.tour-picker button').count(),16)
  assert.equal(await at('#tour-shortcut svg').count(),1)
  assert.doesNotMatch(await at('.tour-picker').textContent(),/\p{Extended_Pictographic}/u)
  for(const id of ['101','C04']){
    await at('#dialog [data-action="visit:'+id+'"]').click()
    await stop(id,'entrada')
    if(id==='101'){
      await at('#visit [data-to=sala]').click()
      await stop(id,'sala')
      assert.ok(await at('#visit .visit-frame:last-child img').evaluate(e=>e.style.transform==='scaleX(-1)'))
      await at('#visit .visit-map').click()
      assert.match(await at('#visit-plan .tour-position').getAttribute('transform'),/-5\.1 /)
      await page.keyboard.press('Escape')
    }
    await close()
    await at('#dialog[open]').waitFor()
  }
  await at('#dialog [data-action=close]').click()
  console.log(engine.name(),'Seletor, planta espelhada e retorno OK')

  // The link remains tied to the selected unit, including a sold house.
  for(const [id,where] of [['202','sala'],['C02','superior'],['101','invalido']]){
    await go(id,where)
    await stop(id,where==='invalido'?'entrada':where)
    await at('#visit .visit-map').click()
    await at('#visit-plan svg').first().waitFor()
    await page.keyboard.press('Escape')
    await at('#visit-plan').waitFor({state:'hidden'})
    await close(true)
    await sheet(id)
  }
  console.log(engine.name(),'Links diretos, planta, Esc e fallback OK')

  // All 16 units must expose an image tour, regardless of inventory status.
  const ids=['101','102','201','202','301','302','401','402','501','502','601','602','C01','C02','C03','C04']
  const statuses=new Set()
  for(const id of ids){
    await at('#search').click()
    const list=at('#panel[data-mode="list"]')
    const quick=list.locator('[data-action="visit:'+id+'"]')
    assert.ok(await quick.locator('svg').first().isVisible(),id)
    if(id==='202'||id==='C03'){
      await quick.click()
      await stop(id,'entrada')
      await close()
      await list.waitFor()
    }
    await list.locator('[data-action="unit:'+id+'"]').click()
    await sheet(id)
    if(id==='202'){
      await at('#tour-shortcut').click()
      await stop(id,'entrada')
      await close()
      await page.waitForTimeout(500)
      assert.equal(await at('#site-gallery').getAttribute('data-album'),id)
      if(await at('#focus-gallery').isVisible())await at('#focus-gallery').click()
      else await at('.gallery-open[data-index="0"]').click()
      await at('#gallery-tour').click()
      await stop(id,'sala')
      await page.keyboard.press('ArrowUp')
      await stop(id,'varanda')
      await close(true)
      await at('#gallery-back').click()
      await at('#gallery-back').waitFor({state:'hidden'})
      console.log(engine.name(),'Tour direto da galeria e retorno à foto OK')
    }
    statuses.add((await at('#panel .availability').textContent()).trim())
    await at('#panel [data-action="visit"]').click()
    await stop(id,'entrada')
    const route=id.startsWith('C')
      ? ['sala','jardim','sala','escada','superior','escada','sala','entrada']
      : ['sala','varanda','sala','entrada']
    for(const key of route){
      await at('#visit .visit-point[data-to="'+key+'"]').click()
      await stop(id,key)
    }
    await close()
    await sheet(id)
    assert.deepEqual(errors,[],id+' com erros '+errors.join(', '))
    console.log(name(id),'OK')
  }
  assert.deepEqual(statuses,new Set(['Disponível','Vendido','Reservado']))
  console.log(engine.name(),ids.length,'unidades, atalhos, ida e volta e todos os estados do estoque OK')
}finally{await browser.close()}
