import {icon, planGraphic} from './ui.js'
import './tour.css'

// Vite returns URL strings. An image is requested only when load() assigns src.
const media=import.meta.glob('./visita/*.webp',{eager:true,query:'?url',import:'default'})
// x and y are fractions of the uncropped photo. "position" uses plan metres.
// An outward-facing view has its way back just below the camera.
const stop=(title,position,alt,links,focus=.5)=>({title,position,alt,links,focus})
const point=(to,label,x,y,back=false)=>({to,label,x,y,back})
const returnTo=(to,label,x=.5,y=.87)=>point(to,label,x,y,true)
const routes={
  '502':{
    entrada:stop('Entrada',[5,-5.3],'Corredor entre os quartos, com vista para a sala e a varanda.',[
      point('sala','Ir à sala',.565,.695)
    ]),
    sala:stop('Sala',[5.1,1.65],'Sofá de linho à esquerda e varanda pela porta de correr aberta.',[
      point('varanda','Ir à varanda',.725,.69),
      returnTo('entrada','Voltar à entrada')
    ],.645),
    varanda:stop('Varanda',[5.2,7.68],'Vista do quinto andar sobre a piscina, o pergolado e os jardins.',[
      returnTo('sala','Voltar à sala',.57,.87)
    ])
  },
  C01:{
    entrada:stop('Entrada',[.8,-3.6],'Entrada da casa com bancada à esquerda, escada à direita e a sala à frente.',[
      point('sala','Ir à sala',.453,.71)
    ]),
    sala:stop('Sala',[.5,-.34],'Sala com abertura central para o deck e escada à direita da mesa de jantar.',[
      point('jardim','Ir ao jardim',.42,.615),
      point('escada','Ir à escada',.887,.555),
      returnTo('entrada','Voltar à entrada',.53)
    ],.455),
    jardim:stop('Jardim privativo',[.5,5.87],'Deck de madeira, mesa de jardim e gramado entre as duas árvores.',[
      returnTo('sala','Voltar à sala')
    ]),
    escada:stop('Escada',[-3.87,-2.86],'Degraus de madeira levam ao andar de cima. À esquerda, a sala e o jardim.',[
      point('superior','Subir ao pavimento superior',.54,.34),
      returnTo('sala','Voltar à sala',.468,.87)
    ]),
    superior:stop('Pavimento superior',[-3.8,2.95],'Desembarque da escada à esquerda e portas dos quartos à direita.',[
      returnTo('escada','Descer a escada',.285,.884)
    ],.36)
  }
}
export function createTour(){
  const host=document.createElement('dialog')
  host.id='visit'
  host.setAttribute('aria-labelledby','visit-title')
  host.innerHTML=`
    <div class="visit-scene"></div>
    <div class="visit-heading" aria-live="polite" aria-atomic="true">
      <span></span><h2 id="visit-title"></h2>
      <small hidden>Imagens ilustrativas</small>
    </div>
    <button class="visit-exit" aria-label="Voltar à ficha">${icon('x',19)}<span>Voltar à ficha</span></button>
    <button class="visit-map" aria-controls="visit-plan" aria-expanded="false">${icon('map',18)}<span>Ver planta</span></button>
    <div id="visit-plan" hidden></div>
    <div class="visit-pan-tip">${icon('pan',18)}Deslize para os lados</div>
    <div class="visit-status" role="status"></div>
  `
  document.body.append(host)
  const find=q=>host.querySelector(q)
  const scene=find('.visit-scene'), status=find('.visit-status'), plan=find('#visit-plan')
  const toggle=find('.visit-map'), exit=find('.visit-exit')
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  let unit,route,current,request=0,loading=false
  const cache=new Map()
  function load(key,priority='low'){
    if(cache.has(key))return cache.get(key)
    const img=new Image()
    img.decoding='async'
    img.fetchPriority=priority
    img.draggable=false
    img.alt=route[key].alt
    if(unit.mirrored){
      img.style.transform='scaleX(-1)'
      if(key==='sala')img.alt='Sofá de linho à direita e varanda pela porta de correr aberta.'
    }
    if(unit.floor&&unit.id!==unit.tourId&&key==='varanda'){
      img.alt='Vista ilustrativa da varanda sobre a piscina, o pergolado e os jardins.'
    }
    img.src=media['./visita/'+unit.tourId.toLowerCase()+'-'+key+'.webp']
    const job=img.decode().then(()=>img).catch(()=>{
      if(cache.get(key)===job)cache.delete(key)
      return null
    })
    cache.set(key,job)
    return job
  }
  function showPlan(open){
    plan.hidden=!open
    toggle.setAttribute('aria-expanded',open)
    toggle.querySelector('span').textContent=open?'Fechar planta':'Ver planta'
  }
  function layout(){
    if(!host.open||!current)return
    const frame=scene.lastElementChild
    const img=frame.querySelector('img')
    const {clientWidth:w,clientHeight:h}=scene
    const ratio=img.naturalWidth/img.naturalHeight
    // Horizontal travel on narrow screens uses the actual photograph. The
    // coordinates track the image while the user pans, with off-screen arrows.
    const width=Math.max(w,ratio*h)
    const height=width/ratio
    const pan=frame.querySelector('.visit-pan')
    img.style.width=width+'px'
    img.style.height=height+'px'
    img.style.top=(h-height)/2+'px'
    const photoX=x=>unit.mirrored?1-x:x
    let focus=photoX(current.focus)
    if(w>=h&&current.links.length>2)focus=.65
    pan.scrollLeft=width*focus-w/2
    const pins=[...frame.querySelectorAll('button')]
    const geometry=current.links.map((link,i)=>{
      const pad=Math.max(32,pins[i].querySelector('span').offsetWidth/2+10)
      const y=Math.min(h-(w<h?149:79),Math.max(102,h/2+height*(link.y-.5)))
      return {link,pad,y}
    })
    function align(){
      const dx=pan.scrollLeft
      geometry.forEach(({link,pad,y},i)=>{
        const pin=pins[i]
        const px=link.back&&link.to!=='escada'&&w<h?w/2:width*photoX(link.x)-dx
        const x=Math.min(w-pad,Math.max(pad,px))
        const off=px<pad-16?-1:px>w-pad+16?1:0
        pin.style.left=x+'px'
        pin.style.top=(i===1&&!link.back&&off?y-52:y)+'px'
        pin.style.setProperty('--bearing',(off?(link.back?-90:90)*off:0)+'deg')
      })
    }
    pan.onscroll=align
    align()
  }
  const observer=new ResizeObserver(layout)
  function button(link){
    const el=document.createElement('button')
    el.className='visit-point'+(link.back?' return':'')
    el.dataset.to=link.to
    el.innerHTML='<span>'+link.label+'</span><i>'+icon(link.back?'down':'up',26)+'</i>'
    return el
  }
  async function go(key,keyboard=false){
    if(loading||!Object.hasOwn(route,key))return
    const token=++request
    loading=true
    showPlan(false)
    const old=scene.lastElementChild
    status.textContent=''
    host.setAttribute('aria-busy','true')
    const waiting=setTimeout(()=>{if(token===request)status.textContent='Abrindo '+route[key].title.toLowerCase()+'…'},260)
    const img=await load(key,'high')
    clearTimeout(waiting)
    if(token!==request||!host.open)return
    status.textContent=''
    host.setAttribute('aria-busy','false')
    if(!img){
      status.innerHTML='A imagem não carregou. <button>Tentar novamente</button>'
      status.querySelector('button').onclick=()=>go(key,true)
      loading=false
      return
    }
    const stop=route[key],level=Number(key==='superior')
    current=stop
    host.dataset.stop=key
    const frame=document.createElement('div')
    frame.className='visit-frame'
    const pan=document.createElement('div')
    pan.className='visit-pan'
    pan.append(img)
    frame.append(pan,...stop.links.map(button))
    if(old){
      old.inert=true
      old.querySelectorAll('button').forEach(pin=>pin.remove())
    }
    scene.append(frame)
    layout()
    const location=unit.floor?unit.floor+'º andar':level?'Área íntima':key==='escada'?'Entre andares':'Térreo'
    find('.visit-heading span').textContent=unit.name+' · '+location
    find('#visit-title').textContent=stop.title
    const [x,z]=stop.position
    plan.innerHTML=planGraphic(unit.plan,level,[unit.mirrored?-x:x,z])+'<small>Sua posição · '+stop.title+'</small>'
    const adjacent=new Set(stop.links.map(link=>link.to))
    for(const cached of cache.keys())if(cached!==key&&!adjacent.has(cached))cache.delete(cached)
    for(const neighbor of adjacent)load(neighbor)
    if(keyboard)frame.querySelector('button').focus({preventScroll:true})
    if(old&&!reduce.matches){
      await frame.animate([{opacity:0},{opacity:1}],{duration:245,easing:'ease-out'}).finished.catch(()=>{})
    }
    if(token!==request)return
    old?.remove()
    loading=false
  }
  scene.addEventListener('click',e=>{
    const pin=e.target.closest('button[data-to]')
    if(pin)go(pin.dataset.to,e.detail===0)
  })
  exit.onclick=()=>host.close()
  toggle.onclick=()=>showPlan(plan.hidden)
  host.addEventListener('cancel',e=>{
    if(!plan.hidden){e.preventDefault();showPlan(false);toggle.focus()}
  })
  host.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||!current)return
    const link=current.links.find(l=>l.back?e.key==='ArrowDown'||e.key==='ArrowLeft':
      l.to==='escada'?e.key==='ArrowRight':e.key==='ArrowUp'||(current.links.length<=2&&e.key==='ArrowRight'))
    if(link){e.preventDefault();go(link.to,true)}
  })
  host.addEventListener('close',()=>{
    request++
    delete host.dataset.stop
    current=null
    loading=false
    observer.disconnect()
    cache.clear()
    scene.replaceChildren()
    plan.replaceChildren()
    showPlan(false)
  })
  function open(u,first='entrada',backLabel='Voltar à ficha'){
    if(host.open||!u||!routes[u.tourId])return
    unit=u
    route=routes[u.tourId]
    exit.setAttribute('aria-label',backLabel)
    exit.querySelector('span').textContent=backLabel
    find('.visit-heading small').hidden=u.id===u.tourId
    find('.visit-heading span').textContent='Tour 3D por imagens'
    find('#visit-title').textContent=u.name
    host.dataset.unit=u.id
    host.showModal()
    observer.observe(scene)
    go(Object.hasOwn(route,first)?first:'entrada',document.activeElement?.matches(':focus-visible'))
  }
  return {open,visible:()=>host.open}
}
