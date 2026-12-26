import { Aperture, Box, ChevronUp, Crosshair, Pin, RotateCcw, X, createElement } from 'lucide/dist/esm/lucide/src/lucide.js'
import { lensDefaults, lensRanges, lensSettings, saveLensSettings } from './lens.js'
import './lensPanel.css'

const icon=(shape,size=18)=>createElement(shape,{
  width:size,height:size,'aria-hidden':'true','stroke-width':1.65
}).outerHTML

const meters=n=>n.toFixed(1).replace('.',',')+' m'
const range=(key,label,unit='%',limits=lensRanges[key],step=1)=>`
  <label class="lens-field">
    <span>${label} <output></output></span>
    <input type="range" name="${key}" min="${limits[0]}" max="${limits[1]}"
      step="${step}" aria-label="${label}" data-unit="${unit}">
  </label>`

export function createLensPanel(scene,beforeOpen){
  const toggle=document.createElement('button')
  toggle.id='lens-toggle'
  toggle.type='button'
  toggle.className='surface round'
  toggle.title='Ajustar lente'
  toggle.setAttribute('aria-label',toggle.title)
  toggle.setAttribute('aria-controls','lens-editor')
  toggle.setAttribute('aria-expanded','false')
  toggle.innerHTML=icon(Aperture,21)
  document.querySelector('#motion-toggle').after(toggle)

  const panel=document.createElement('section')
  panel.id='lens-editor'
  panel.className='surface'
  panel.hidden=true
  panel.setAttribute('aria-labelledby','lens-title')
  panel.innerHTML=`
    <div class="panel-title">
      <h2 id="lens-title">Lente</h2>
      <span class="lens-reading">Foco <strong class="lens-depth"></strong></span>
      <button type="button" class="lens-fold" aria-controls="lens-settings">${icon(ChevronUp)}</button>
      <button type="button" class="lens-close" aria-label="Fechar ajustes de lente">${icon(X)}</button>
    </div>
    <div class="lens-prompt" hidden>
      ${icon(Crosshair)}
      <span role="status"></span>
      <button class="secondary" type="button">Cancelar</button>
    </div>
    <div id="lens-settings" class="lens-settings">
      <label class="lens-mode">Plano de foco
        <select name="focusMode"><option value="auto">Automático</option><option value="manual">Distância manual</option></select>
      </label>
      <div class="lens-object">
        <div class="lens-object-actions">
          <button type="button" class="secondary lens-pick" aria-pressed="false">${icon(Box,16)}Escolher objeto</button>
          <button type="button" class="secondary lens-pick-point" aria-pressed="false">${icon(Crosshair,16)}Escolher ponto</button>
        </div>
        <div class="lens-state">
          ${icon(Pin,14)}
          <span class="lens-target" role="status"></span>
          <button type="button" class="lens-unpin" hidden>Soltar foco</button>
        </div>
        ${range('pointOffset','Ajuste fino',' m',[-5,5],.1)}
      </div>
      ${range('focusDistance','Distância de foco',' m')}
      <div class="lens-preview">
        <label><input type="checkbox" name="diagnostic" aria-controls="lens-key">Mostrar plano de foco</label>
        <div id="lens-key" hidden>
          <span>Alvo protegido</span><span>Primeiro plano</span><span>Desfoque</span>
        </div>
      </div>
      <fieldset>
        <legend>Profundidade de campo</legend>
        ${range('blur','Intensidade do blur')}
        ${range('depth','Faixa de nitidez')}
      </fieldset>
      <fieldset>
        <legend>Vinheta</legend>
        ${range('vignette','Intensidade')}
        ${range('size','Tamanho')}
      </fieldset>
      <div class="lens-actions">
        <button type="button" class="secondary lens-bypass" aria-pressed="false">Sem efeitos</button>
        <button type="button" class="secondary lens-reset">${icon(RotateCcw,16)}Restaurar</button>
      </div>
    </div>`
  document.querySelector('main').append(panel)

  const find=selector=>panel.querySelector(selector)
  const ranges=[...panel.querySelectorAll('input[type=range]')]
  const mode=find('select')
  const closer=find('.lens-close')
  const fold=find('.lens-fold')
  const bypass=find('.lens-bypass')
  const picks={object:find('.lens-pick'),point:find('.lens-pick-point')}
  const unpin=find('.lens-unpin')
  const target=find('.lens-target')
  const prompt=find('.lens-prompt')
  const cancel=prompt.querySelector('button')
  const depth=find('.lens-depth')
  const diagnostic=find('[name=diagnostic]')
  let armed=false,pinned=null,lastDepth

  // Depth follows the camera even though the offset is relative to a fixed
  // surface. Avoid announcing or redrawing the readout on every orbit frame.
  function updateDepth(value){
    if(!Number.isFinite(value))return
    lastDepth=value
    if(panel.hidden)return
    const text=meters(value)
    if(depth.textContent!==text)depth.textContent=text
  }
  function updateRange(input){
    const n=input.valueAsNumber
    const formatted=input.name==='pointOffset'?(n>0?'+':'')+meters(n):input.value+input.dataset.unit
    input.setAttribute('aria-valuetext',formatted)
    const value=(n-Number(input.min))/(Number(input.max)-Number(input.min))
    input.style.setProperty('--progress',100*value+'%')
    input.closest('label').querySelector('output').textContent=formatted
  }
  function updatePanel(){
    for(const input of ranges){
      input.value=lensSettings[input.name]??0
      updateRange(input)
    }
    mode.value=lensSettings.focusMode
    find('[name=focusDistance]').closest('label').hidden=mode.value!=='manual'
    find('.lens-object').hidden=mode.value!=='auto'
    find('[name=pointOffset]').closest('label').hidden=pinned?.kind!=='point'
    unpin.hidden=!pinned
    target.textContent=pinned?.label||'Acompanha a seleção ou o alvo do zoom.'
    diagnostic.checked=!!lensSettings.diagnostic
    find('#lens-key').hidden=!diagnostic.checked
    bypass.setAttribute('aria-pressed',String(lensSettings.bypass))
    updateDepth(lastDepth)
  }
  function apply(){
    updatePanel()
    saveLensSettings()
    scene.measure()
  }
  function arm(kind){
    armed=kind
    scene.armLensPick(kind)
    panel.classList.toggle('picking',!!kind)
    prompt.hidden=!kind
    prompt.querySelector('span').textContent=kind==='point'?'Toque na superfície que deseja focar.':'Selecione uma casa, torre ou andar.'
    for(const [key,button] of Object.entries(picks))button.setAttribute('aria-pressed',String(key===kind))
    if(kind)cancel.focus({preventScroll:true})
    scene.measure()
  }
  function cancelPick(){
    const button=picks[armed]
    arm(false)
    button.focus()
  }
  function clearObject(){
    pinned=null
    lensSettings.pointOffset=0
    scene.clearLensObject()
  }
  function picked(label,kind='object',distance){
    pinned={kind,label:kind==='point'?(label?'Ponto · '+label:'Ponto na maquete'):label}
    lensSettings.focusMode='auto'
    lensSettings.pointOffset=0
    lensSettings.bypass=false
    arm(false)
    updateDepth(distance)
    apply()
    if(kind==='point')find('[name=pointOffset]').focus()
    else unpin.focus()
  }
  function setExpanded(expanded){
    fold.title=expanded?'Recolher ajustes':'Expandir ajustes'
    fold.setAttribute('aria-label',fold.title)
    fold.setAttribute('aria-expanded',String(expanded))
    find('.lens-settings').hidden=!expanded
  }
  function close(restore=false){
    if(panel.hidden)return
    if(armed)arm(false)
    // The diagnostic overlay is a temporary preview, never a saved setting.
    lensSettings.diagnostic=false
    panel.hidden=true
    toggle.setAttribute('aria-expanded','false')
    if(restore)toggle.focus({preventScroll:true})
    scene.measure()
  }

  toggle.onclick=()=>{
    if(!panel.hidden)return close()
    beforeOpen()
    panel.hidden=false
    setExpanded(true)
    updatePanel()
    find('.lens-settings').scrollTop=0
    toggle.setAttribute('aria-expanded','true')
    closer.focus({preventScroll:true})
    scene.measure()
  }
  fold.onclick=()=>{
    setExpanded(find('.lens-settings').hidden)
    scene.measure()
  }
  closer.onclick=()=>close(true)
  cancel.onclick=cancelPick
  for(const input of ranges){
    input.oninput=()=>{
      lensSettings[input.name]=input.valueAsNumber
      updateRange(input)
      scene.refresh()
    }
    if(input.name!=='pointOffset')input.onchange=saveLensSettings
  }
  for(const [kind,button] of Object.entries(picks))button.onclick=()=>arm(kind)
  unpin.onclick=()=>{
    const button=picks[pinned.kind]
    clearObject()
    apply()
    button.focus()
  }
  mode.onchange=()=>{
    if(pinned)clearObject()
    lensSettings.focusMode=mode.value
    apply()
  }
  diagnostic.onchange=()=>{
    lensSettings.diagnostic=diagnostic.checked
    if(diagnostic.checked)lensSettings.bypass=false
    updatePanel()
    if(diagnostic.checked)find('#lens-key').scrollIntoView({block:'nearest'})
    scene.measure()
  }
  bypass.onclick=()=>{
    lensSettings.bypass=!lensSettings.bypass
    if(lensSettings.bypass)lensSettings.diagnostic=false
    updatePanel()
    scene.measure()
  }
  find('.lens-reset').onclick=()=>{
    clearObject()
    Object.assign(lensSettings,lensDefaults,{bypass:false,diagnostic:false})
    apply()
  }
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||panel.hidden||document.querySelector('dialog[open]'))return
    event.stopPropagation()
    if(armed)cancelPick()
    else close(true)
  },true)
  return {close,picked,updateDepth}
}
