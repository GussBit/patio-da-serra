import { createElement, Spline, Play, RotateCcw, X, Camera, Building2 } from 'lucide/dist/esm/lucide/src/lucide.js'
import { bezier } from './motion.js'
import './motionPanel.css'

const icon=(shape,size=17)=>createElement(shape,{width:size,height:size,'stroke-width':1.7,'aria-hidden':'true'}).outerHTML
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
const x=t=>14+216*t, y=t=>126-112*t
const keys=['x1','y1','x2','y2']
const handle=i=>`<g data-handle="${i}">
  <circle r="14" fill="transparent"/><circle class="knob" r="5.5"/>
</g>`
const field=(key,name,min,max,unit='',step=1)=>`<label>${name}
  <span class="motion-value"><input type="number" name="${key}" aria-label="${name}" min="${min}" max="${max}" step="${step}"
  inputmode="${step===1?'numeric':'decimal'}">${unit?'<span>'+unit+'</span>':''}</span></label>`

export function createMotionPanel(settings,replay){
  const defaults=structuredClone(settings)
  const toggle=document.createElement('button')
  toggle.id='motion-toggle'
  toggle.className='surface round'
  toggle.title='Ajustar movimento'
  toggle.setAttribute('aria-label',toggle.title)
  toggle.setAttribute('aria-controls','motion-editor')
  toggle.setAttribute('aria-expanded','false')
  toggle.innerHTML=icon(Spline,21)
  document.querySelector('.tools').prepend(toggle)

  const panel=document.createElement('section')
  panel.id='motion-editor'
  panel.className='surface'
  panel.hidden=true
  panel.setAttribute('aria-labelledby','motion-title')
  panel.innerHTML=`
    <div class="panel-title">
      <h2 id="motion-title">Movimento</h2>
      <button class="motion-close" aria-label="Fechar ajustes de movimento" title="Fechar">${icon(X)}</button>
    </div>
    <div class="tabs" role="group" aria-label="Editar movimento">
      <button data-track="camera">${icon(Camera,16)}Câmera</button>
      <button data-track="buildings">${icon(Building2,16)}Edifícios</button>
    </div>
    <div class="motion-caption">Curva de Bézier<span class="motion-progress"></span></div>
    <svg class="motion-graph" viewBox="0 0 244 140" aria-hidden="true">
      <path class="motion-grid" d="M14 14H230V126H14Z M68 14V126 M122 14V126 M176 14V126 M14 42H230 M14 70H230 M14 98H230"/>
      <path class="motion-linear" d="M14 126L230 14"/>
      <path class="motion-lines"/>
      <path class="motion-curve"/>
      <circle cx="14" cy="126" r="3"/><circle cx="230" cy="14" r="3"/>
      <g class="motion-trail">${'<circle r="3.5"/>'.repeat(9)}</g>
      <g class="motion-playhead"><path/><circle r="5"/></g>
      ${handle(0)}${handle(2)}
    </svg>
    <div class="motion-points">${keys.map(key=>field(key,key,0,1,'',.01)).join('')}</div>
    <div class="motion-timing">
      ${field('duration','Duração',100,10000,'ms')}
      ${field('height','Altura inicial',1,120,'m',.1)}
      ${field('interval','Intervalo',0,3000,'ms')}
      ${field('focusDuration','Foco da seleção',100,10000,'ms')}
      ${field('panPercent','Pan por clique',2,30,'%')}
    </div>
    <div class="motion-actions">
      <button class="secondary" title="Restaurar esta seção" aria-label="Restaurar esta seção">${icon(RotateCcw)}</button>
      <button class="primary" title="Reproduzir abertura completa">${icon(Play,16)}Reproduzir</button>
    </div>`
  document.querySelector('main').append(panel)

  const get=q=>panel.querySelector(q)
  const tabs=panel.querySelectorAll('[data-track]')
  const inputs=[...panel.querySelectorAll('input')]
  const chart=get('.motion-graph'),curve=get('.motion-curve'),lines=get('.motion-lines')
  const handles=chart.querySelectorAll('[data-handle]')
  const head=get('.motion-playhead'),guide=head.querySelector('path'),dot=head.querySelector('circle')
  const percent=get('.motion-progress'),trail=chart.querySelectorAll('.motion-trail circle')
  let track='camera',drag,sequence
  const times={camera:null,buildings:null}

  function drawHead(){
    if(panel.hidden)return
    const t=times[track]
    percent.textContent=t==null?'':Math.round(t*100)+'%'
    // The first floor leads. Show the other pieces while they are in flight.
    trail.forEach((circle,i)=>{
      const time=track==='buildings'?sequence?.[i+1]:null
      const visible=time>0&&time<1
      circle.style.display=visible?'':'none'
      if(visible){
        circle.setAttribute('cx',x(time))
        circle.setAttribute('cy',y(bezier(settings.buildings.curve,time)))
      }
    })
    head.style.display=t==null?'none':''
    if(t==null)return
    const u=x(t),v=y(bezier(settings[track].curve,t))
    guide.setAttribute('d',`M14 ${v}H${u}V126`)
    dot.setAttribute('cx',u)
    dot.setAttribute('cy',v)
  }
  function drawCurve(){
    const [a,b,c,d]=settings[track].curve
    const p=`${x(a)} ${y(b)}`,q=`${x(c)} ${y(d)}`
    handles[0].setAttribute('transform',`translate(${p})`)
    handles[1].setAttribute('transform',`translate(${q})`)
    lines.setAttribute('d',`M14 126L${p}M230 14L${q}`)
    curve.setAttribute('d',`M14 126C${p} ${q} 230 14`)
    drawHead()
  }
  function showTrack(name){
    track=name
    for(const tab of tabs){
      const selected=tab.dataset.track===track
      tab.classList.toggle('active',selected)
      tab.setAttribute('aria-pressed',selected)
    }
    for(const input of inputs){
      const value=settings[track].curve[keys.indexOf(input.name)]??settings[track][input.name]
      input.closest('label').hidden=value==null
      input.value=value??''
    }
    drawCurve()
  }
  for(const tab of tabs)tab.onclick=()=>showTrack(tab.dataset.track)
  function update(input,commit){
    const index=keys.indexOf(input.name)
    const values=index<0?settings[track]:settings[track].curve
    const key=index<0?input.name:index
    if(!commit&&!input.validity.valid)return
    const next=input.valueAsNumber
    if(Number.isFinite(next)){
      const scale=1/Number(input.step)
      values[key]=Math.round(clamp(next,+input.min,+input.max)*scale)/scale
    }
    if(commit)input.value=values[key]
    drawCurve()
  }
  for(const input of inputs){
    input.oninput=()=>update(input,false)
    input.onblur=()=>update(input,true)
    input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
  }
  function move(e){
    if(drag?.id!==e.pointerId)return
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(chart.getScreenCTM().inverse())
    const point=[(p.x-14)/216,(126-p.y)/112]
    for(let j=0;j<2;j++){
      const i=drag.index+j
      inputs[i].value=settings[track].curve[i]=Math.round(clamp(point[j],0,1)*100)/100
    }
    drawCurve()
  }
  chart.onpointerdown=e=>{
    const knob=e.target.closest('[data-handle]')
    if(!knob||drag||e.button!==0)return
    e.preventDefault()
    document.activeElement?.blur()
    chart.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,index:+knob.dataset.handle}
  }
  chart.onpointermove=move
  chart.onlostpointercapture=()=>{drag=null}
  get('.secondary').onclick=()=>{
    Object.assign(settings[track],structuredClone(defaults[track]))
    showTrack(track)
  }
  get('.primary').onclick=replay

  function close(){
    if(panel.hidden)return
    const restore=panel.contains(document.activeElement)
    panel.hidden=true
    toggle.setAttribute('aria-expanded','false')
    if(restore)toggle.focus({preventScroll:true})
  }
  toggle.onclick=()=>{
    if(!panel.hidden)return close()
    panel.hidden=false
    toggle.setAttribute('aria-expanded','true')
    showTrack(track)
    get('.active').focus({preventScroll:true})
  }
  get('.motion-close').onclick=close
  document.addEventListener('keydown',e=>{
    if(panel.hidden||e.key!=='Escape'||document.querySelector('dialog[open]'))return
    e.stopPropagation()
    close()
  },true)
  function progress(cameraTime,buildingTime,allTimes=null){
    times.camera=cameraTime
    times.buildings=buildingTime
    sequence=allTimes
    const last=allTimes?.at(-1)??buildingTime
    panel.classList.toggle('playing',(cameraTime!=null&&cameraTime<1)||(last!=null&&last<1))
    drawHead()
  }
  return {progress,close}
}
