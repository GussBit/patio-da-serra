import {icon} from './ui.js'
import './quality.css'
import {phoneTier,androidTier,highPhone} from './mobileQuality.js'

const profiles={
  economy:{title:'Econômico',description:'Menor uso de memória · 6 GB',scale:.8,shadow:1024,bias:.55,cap:1480000,blur:3},
  balanced:{title:'Equilibrado',description:'Detalhe e fluidez',scale:1,shadow:2048,bias:1,cap:3080000,blur:2},
  high:{title:'Alto',description:'Mais definição em detalhes',scale:1.32,shadow:4096,bias:1.2,cap:5100000,blur:2},
  ultra:{title:'Super alta',description:'Luz, reflexos e materiais no máximo',scale:2,shadow:4096,bias:1.55,cap:8294400,blur:2},
}
const auto={title:'Automática',description:'Ajusta durante a navegação'}
const options={auto,...profiles}
const key='patio.quality'
export function createQuality(renderer,apply){
  // Device Memory may be absent or rounded. Manual choices always survive a reload.
  const ram=navigator.deviceMemory,cores=navigator.hardwareConcurrency
  const constrained=!!((ram&&ram<=6)||cores<=4||(!ram&&(!cores||cores<=6)))
  let tier=phoneTier(navigator,window.screen,window.devicePixelRatio)
  const mobile=tier!=='desktop'
  // A screen shared by the 16e and earlier iPhones gets a 2x trial.
  // Promote it only after measuring sustained headroom during interaction.
  let preference='auto'
  try{
    const saved=localStorage.getItem(key)
    if(Object.hasOwn(options,saved))preference=saved
  }catch{}
  // A shared preview may request a profile without changing the saved one.
  const preview=new URLSearchParams(location.search).get('qualidade')
  if(Object.hasOwn(options,preview))preference=preview
  let gpuStep=0,cpuStep=0,slow=0,stable=0
  const history=[]
  function read(){
    const adaptive=preference==='auto',step=adaptive?gpuStep:0
    const boosted=highPhone(tier),trial=tier==='shared'
    const compact=constrained&&!boosted&&!trial
    let name=preference
    if(adaptive){
      if(boosted)name=step<2?'high':step<4?'balanced':'economy'
      else name=compact||step>=2?'economy':'balanced'
    }
    const p=profiles[name],cpu=adaptive&&cpuStep>0
    let scale=p.scale
    if(mobile&&(name==='high'||name==='ultra'))scale=Math.min(step?2:3,window.devicePixelRatio||1)
    else if(adaptive&&boosted)scale=[1.5,1,.8][step-2]
    else if(adaptive&&trial)scale=[2,1.25,.8][step]
    else if(step)scale=step===1&&!compact ? .90 : .75
    return {...p,name,preference,compact:compact||name==='economy',cpu,mobile,scale,
      bias:p.bias*(cpu?.70:1),blur:step?3:p.blur,
      shadow:Math.min(renderer.capabilities.maxTextureSize,compact||mobile?2048:4096,p.shadow),
      cap:Math.min(compact?2100000:mobile?3000000:Infinity,p.cap),ram:ram||null,cores}
  }
  let config=read()
  const toggle=document.createElement('button'),menu=document.createElement('section')
  toggle.id='quality-toggle';toggle.className='round surface'
  toggle.title='Qualidade de imagem'
  toggle.setAttribute('aria-label',toggle.title)
  toggle.setAttribute('aria-controls','quality-box')
  toggle.innerHTML=icon('quality',20)
  document.querySelector('#full').before(toggle)
  menu.id='quality-box';menu.className='surface'
  menu.setAttribute('aria-label',toggle.title)
  menu.innerHTML='<strong>Qualidade de imagem</strong>'+Object.entries(options).map(([id,o])=>
    '<button data-quality="'+id+'"><span>'+o.title+'<small>'+o.description+'</small></span>'+icon('check')+'</button>').join('')+'<output></output>'
  document.body.append(menu)
  const buttons=menu.querySelectorAll('button')
  function sync(){
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.quality===preference))
    const fallback=config.name==='ultra'&&!renderer.extensions.has('EXT_color_buffer_float')
    menu.querySelector('output').textContent=config.title+' · '+renderer.domElement.width+' × '+renderer.domElement.height+' px · Sombras '+config.shadow+(fallback?' · HDR indisponível':'')
  }
  function open(show){
    menu.hidden=!show
    toggle.setAttribute('aria-expanded',String(show))
    if(show){sync();menu.querySelector('[aria-pressed=true]').focus({preventScroll:true})}
  }
  function update(){
    slow=stable=history.length=0
    config=read()
    apply(config)
    sync()
  }
  function choose(next){
    if(!Object.hasOwn(options,next))return
    preference=next;gpuStep=cpuStep=0
    try{localStorage.setItem(key,next)}catch{}
    if(preview){
      const url=new URL(location.href)
      url.searchParams.delete('qualidade')
      window.history.replaceState(window.history.state,'',url)
    }
    update()
  }
  toggle.onclick=()=>open(menu.hidden)
  menu.onclick=e=>{
    const b=e.target.closest('[data-quality]')
    if(b){choose(b.dataset.quality);open(false);toggle.focus({preventScroll:true})}
  }
  document.addEventListener('pointerdown',e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!toggle.contains(e.target))open(false)
  },true)
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!menu.hidden){e.preventDefault();e.stopPropagation();open(false);toggle.focus()}
  },true)
  open(false)
  if(tier==='android')androidTier(navigator).then(result=>{
    tier=result
    // Don't override a manual choice made while the model was pending.
    if(highPhone(tier)&&preference==='auto')update()
  })
  // Non-overlapping windows of continuous interaction. Idle time never counts
  // as a slow or a healthy frame. Reduce after ~2 s, restore after ~8 s.
  function sample(interval,cpu,gpu){
    if(preference!=='auto'||!interval)return
    history.push([interval,cpu,gpu])
    if(history.length<30)return
    const mean=i=>history.reduce((a,b)=>a+(b[i]||0),0)/history.length
    const app=mean(1),device=mean(2),avg=mean(0)
    const misses=history.filter(x=>x[0]>21).length
    history.length=0
    const limited=avg>21||misses>=7
    slow=limited?slow+1:0
    stable=avg<17.7&&misses<2&&app<10&&device<12?stable+1:0
    if(slow>=3){
      if(app>=13&&app>device&&cpuStep===0)cpuStep++
      else if(gpuStep<(highPhone(tier)?4:2))gpuStep++
      else if(cpuStep===0)cpuStep++
      else return
      update()
    }else if(tier==='shared'&&stable>=3&&!cpuStep&&!gpuStep){
      tier='iphone-screen'
      update()
    }else if(stable>=16&&(cpuStep||gpuStep)){
      if(cpuStep)cpuStep--
      else gpuStep--
      update()
    }
  }
  return {get current(){return config},choose,sync,sample}
}
