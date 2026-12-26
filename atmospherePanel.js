import {CloudFog, RotateCcw, X, createElement} from 'lucide/dist/esm/lucide/src/lucide.js'
import {airLimits,airPresets,defaultAtmosphere,isDefaultAtmosphere,settings,enabled,setAtmosphere,saveAtmosphere} from './atmosphere.js'
import './atmosphere.css'

const icon=(shape,size=18)=>createElement(shape,{
  width:size,height:size,'aria-hidden':'true','stroke-width':1.7
}).outerHTML
const labels={
  density:'Densidade',height:'Altura da névoa',depth:'Profundidade',
  rays:'Fachos de luz',glow:'Brilho difuso'
}

export function createAtmospherePanel(redraw){
  const toggle=document.createElement('button')
  toggle.id='air-toggle'
  toggle.className='surface round'
  toggle.title='Atmosfera'
  toggle.setAttribute('aria-label',toggle.title)
  toggle.setAttribute('aria-controls','air-panel')
  toggle.setAttribute('aria-expanded','false')
  toggle.innerHTML=icon(CloudFog,21)
  document.querySelector('#quality-toggle').before(toggle)
  const panel=document.createElement('section')
  panel.id='air-panel'
  panel.hidden=true
  panel.setAttribute('aria-labelledby','air-title')
  panel.innerHTML=`
    <div class="air-heading">
      <h2 id="air-title">Atmosfera</h2>
      <button type="button" role="switch" aria-label="Ativar atmosfera" title="Comparar com e sem atmosfera" id="air-power"></button>
      <button type="button" id="air-close" aria-label="Fechar atmosfera">${icon(X)}</button>
    </div>
    <div class="air-presets" role="group" aria-label="Estilos de atmosfera">
      ${Object.keys(airPresets).map(name=>`<button type="button" data-air="${name}">${name}</button>`).join('')}
    </div>
    <div class="air-levels">
      ${Object.entries(labels).map(([key,title])=>{
        const [min,max]=airLimits[key]
        return `<div class="air-range">
          <label for="air-${key}">${title}</label>
          <output for="air-${key}"></output>
          <input type="range" id="air-${key}" name="${key}" min="${min}" max="${max}" step="1">
        </div>`
      }).join('')}
    </div>
    <div class="air-bottom">
      <span id="air-state" role="status"></span>
      <button type="button" id="air-reset" title="Restaurar a atmosfera padrão">${icon(RotateCcw,14)}Restaurar</button>
    </div>`
  document.body.append(panel)
  const power=panel.querySelector('#air-power')
  const sliders=[...panel.querySelectorAll('input')]
  const presets=[...panel.querySelectorAll('[data-air]')]
  const status=panel.querySelector('#air-state')
  function paint(){
    power.setAttribute('aria-checked',String(enabled))
    let current
    for(const b of presets){
      const entry=airPresets[b.dataset.air]
      const chosen=Object.keys(entry).every(k=>entry[k]===settings[k])
      b.setAttribute('aria-pressed',String(enabled&&chosen))
      if(chosen)current=b.dataset.air
    }
    for(const el of sliders){
      const v=settings[el.name]
      el.value=v
      el.setAttribute('aria-valuetext',v+'%')
      el.style.setProperty('--fill',100*(v-el.min)/(el.max-el.min)+'%')
      el.previousElementSibling.value=v+'%'
    }
    const message=!enabled?'Desligada':isDefaultAtmosphere()?'Padrão':current?'Estilo '+current:'Personalizada'
    if(status.textContent!==message)status.textContent=message
  }
  function change(values,on=true,save=true){
    setAtmosphere(values,on)
    if(save)saveAtmosphere()
    paint()
    redraw()
  }
  function close(restore=false){
    panel.hidden=true
    toggle.setAttribute('aria-expanded','false')
    if(restore)toggle.focus({preventScroll:true})
  }
  toggle.onclick=()=>{
    if(!panel.hidden)return close(true)
    panel.hidden=false
    toggle.setAttribute('aria-expanded','true')
    paint()
    power.focus({preventScroll:true})
  }
  panel.querySelector('#air-close').onclick=()=>close(true)
  power.onclick=()=>change(null,!enabled)
  panel.querySelector('#air-reset').onclick=()=>change(defaultAtmosphere)
  for(const b of presets)b.onclick=()=>change(airPresets[b.dataset.air])
  for(const el of sliders){
    el.oninput=()=>change({[el.name]:el.valueAsNumber},true,false)
    el.onchange=saveAtmosphere
  }
  // Keep orbit, zoom and the time dial available while tuning the light.
  document.addEventListener('pointerdown',e=>{
    if(panel.hidden||panel.contains(e.target)||toggle.contains(e.target))return
    if(!e.target.closest('#site,#time-arc,#time,#orbit-gizmo,#zoom,#views'))close()
  },true)
  document.addEventListener('keydown',e=>{
    if(panel.hidden)return
    if(e.key==='Escape'){
      e.preventDefault()
      e.stopPropagation()
      close(true)
    }
  },true)
  panel.addEventListener('keydown',e=>{
    if(e.key==='Tab'&&e.shiftKey&&e.target===power){
      e.preventDefault()
      close(true)
    }
    if(e.key==='Tab'&&!e.shiftKey&&e.target.id==='air-reset'){
      e.preventDefault()
      close(true)
    }
    e.stopPropagation()
  })
}

