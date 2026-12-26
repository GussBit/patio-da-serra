import '@fontsource-variable/dm-sans'
import './style.css'
import { createScene } from './scene.js'
import { $,icon,btn,tool,staticUI,pieces,modeNames,presets,planGraphic,rows,filters,sheet,labelFor,tourPicker } from './ui.js'
import { units,unitFor,amenities } from './catalog.js'
import { createTour } from './tour.js'
import {createAtmospherePanel} from './atmospherePanel.js'
import { createPerimeter } from './perimeter.js'
import { createSolarCalendar } from './solarCalendar.js'
import { firstClockHour,lastClockHour } from './solarClock.js'
import './sceneGlass.css'

staticUI()
const tour=createTour()
let state={mode:'overview'}, historyStack=[], query={}, statusTimer
const panel=$('#panel'), dialog=$('#dialog')
function tell(message){
  $('#status').textContent=message
  clearTimeout(statusTimer)
  statusTimer=setTimeout(()=>$('#status').textContent='',3400)
}
const presetButtons=[...$('#presets').querySelectorAll('button')]
let previousShortcuts
function showTime(value,{shortcuts,altitude}){
  const minutes=Math.round(value*60)
  $('#hour').value=String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0')
  $('#slider').setAttribute('aria-valuetext',$('#hour').value)
  $('#slider').value=value
  $('#slider').style.setProperty('--value',((value-firstClockHour)/(lastClockHour-firstClockHour)*100)+'%')
  if(previousShortcuts!==shortcuts){
    presetButtons.forEach((button,i)=>{button.dataset.action='hour:'+shortcuts[i]})
    previousShortcuts=shortcuts
  }
  const index=altitude< -12?3:value<shortcuts[1]-2?0:value<shortcuts[2]-.75?1:2
  if($('#weather').dataset.index!==String(index)){
    $('#weather').dataset.index=index
    $('#weather').innerHTML=icon(presets[index][2],25)
    presetButtons.forEach((b,i)=>b.classList.toggle('chosen',i===index))
  }
}
const rollover=document.createElement('div')
rollover.className='rollover'
rollover.hidden=true
rollover.setAttribute('aria-hidden','true')
$('main').append(rollover)
function tooltip(action,x,y) {
  if(!action){rollover.hidden=true;return}
  const name=labelFor(action)
  if(!name){rollover.hidden=true;return}
  if(name!==rollover.textContent||rollover.hidden){
    rollover.textContent=name
    rollover.hidden=false
  }
  const w=rollover.offsetWidth,h=rollover.offsetHeight
  const obstacles=[...document.querySelectorAll('.marker.selected:not([hidden]),#time,#panel:not([hidden]),#trail,.tools,header,#site-modes:not([hidden]),#site-gallery,#time-arc .timer-tick.hour,#time-arc .timer-tick.major,#time-arc .arc-period,#edge-pan[data-side],#solar-calendar .solar-current,#solar-calendar .solar-period')]
    .map(el=>el.getBoundingClientRect())
  const clamp=(x,min,max)=>Math.max(min,Math.min(x,max))
  for(const [dx,dy] of [[15,-h-10],[15,19],[-w-15,-h-10],[-w-15,19],[0,-h-62],[0,66]]){
    const a=clamp(x+dx,10,innerWidth-w-10),b=clamp(y+dy,10,innerHeight-h-10)
    if(obstacles.some(r=>r.width&&a<r.right+4&&a+w>r.left-4&&b<r.bottom+4&&b+h>r.top-4))continue
    rollover.style.transform='translate('+a+'px,'+b+'px)'
    return
  }
  rollover.hidden=true
}
function preview(action){
  for(const b of panel.querySelectorAll('.row,.floors button,.area')){
    b.classList.toggle('preview',b.dataset.action===action)
  }
}
const offset=()=>panel.hidden||matchMedia('(max-width: 679px)').matches?0:panel.offsetWidth+30
let solarCalendar,atmospherePanel
const scene=createScene($('#site'),{preview,tooltip,select:act,time:showTime,offset,solar:sample=>{solarCalendar?.update(sample);atmospherePanel?.solar(sample)}})
atmospherePanel=createAtmospherePanel(scene.refreshAtmosphere,scene.solarState)
solarCalendar=createSolarCalendar(scene)
scene.setControls(createPerimeter(scene,solarCalendar))
function go(next,replace=false) {
  if(!replace)historyStack.push({state,query:{...query},pose:scene.save(),scroll:panel.scrollTop})
  state={...next}
  draw()
}
function back(){
  const last=historyStack.pop()
  state=last?.state||{mode:'overview'}
  query=last?.query||{}
  draw(last?.pose)
  panel.scrollTop=last?.scroll||0
}
function matched(){
  return units.filter(u=>(!query.type||u.type===query.type)&&(!query.beds||String(u.bedrooms)===query.beds)&&
    (!query.status||u.status===query.status)&&(!query.floor||String(u.floor)===query.floor))
}
function draw(restore,replay=false){
  const {mode,id,floor,poi}=state
  panel.dataset.mode=mode
  $('#search').setAttribute('aria-controls','panel')
  $('#search').setAttribute('aria-expanded',String(mode==='list'))
  const unit=unitFor(id), results=matched()
  const shortcut=$('#tour-shortcut')
  shortcut.setAttribute('aria-controls',unit?'visit':'dialog')
  shortcut.title=unit?'Tour 3D por imagens de '+unit.name:'Tour 3D por imagens de todas as unidades'
  shortcut.setAttribute('aria-label',shortcut.title)
  const section=unit?(unit.floor?'tower':'houses'):({isolated:'tower',amenity:'areas'}[mode]||mode)
  $('#modes').querySelectorAll('button').forEach(b=>{
    b.classList.toggle('active',b.dataset.action===section)
    b.setAttribute('aria-pressed',b.dataset.action===section)
  })
  const path=[btn('Empreendimento','overview')]
  if(section==='tower')path.push(btn('Torre','tower'))
  if(section==='houses')path.push(btn('Casas','houses'))
  if(section==='areas')path.push(btn('Áreas comuns','areas'))
  if(floor||unit?.floor)path.push(btn((floor||unit.floor)+'º andar','floor:'+(floor||unit.floor)))
  if(unit)path.push(btn(unit.name,'unit:'+id))
  if(mode==='isolated')path.push('Planta em corte')
  if(poi)path.push(amenities[poi].name)
  if(mode==='list')path.push('Buscar imóveis')
  $('#trail').innerHTML=mode==='overview'?'':tool('back','Voltar','back')+'<div class="crumbs">'+path.join(icon('next',13))+'</div>'
  $('#markers').innerHTML=pieces(state,results)
  let title='',overline='',content=''
  if(mode==='list'){
    title='Buscar imóveis'
    content=filters(query)+'<div class="split">'+results.length+(results.length===1?' imóvel':' imóveis')+btn('Limpar filtros','clear')+'</div>'+rows(results)+
      '<small class="fine">Preços e disponibilidade fictícios.</small>'
  }else if(mode==='tower'){
    title=floor?floor+'º andar':'Torre residencial'
    overline=floor?'Torre residencial':'Apartamentos'
    content='<div class="floor-action">'+(floor?btn('Isolar andar','isolate','layers','primary isolate'):'<p>Selecione um pavimento</p>')+
      '</div><div class="floors" role="group" aria-label="Pavimentos">'+[6,5,4,3,2,1].map(f=>
      btn(f+'º andar'+icon('next',15),'floor:'+f,'',f===floor?'active':'')).join('')+'</div>'+
      (floor?'<div class="units-title">Apartamentos</div>'+rows(units.filter(u=>u.floor===floor),true):'')
  }else if(mode==='houses'){
    title='Casas'
    content=rows(units.filter(u=>!u.floor),true)
  }else if(mode==='areas'||mode==='amenity'){
    title=poi?amenities[poi].name:'Áreas comuns'
    overline=poi?'Áreas comuns':''
    content=(poi?'<p>'+amenities[poi].copy+'</p>':'')+Object.entries(amenities).map(([key,a])=>btn(a.name+icon('next',15),'poi:'+key,a.icon,'area'+(key===poi?' chosen':''))).join('')
  }else if(mode==='isolated'){
    title=floor+'º andar'
    overline='Torre residencial'
    content='<p>Escolha um apartamento na planta ou na lista.</p>'+rows(units.filter(u=>u.floor===floor),true)
  }else if(unit){
    title=unit.name
    overline=unit.floor?'Torre residencial':'Casas'
    content=sheet(unit,!matchMedia('(max-width: 679px)').matches)
  }
  const previous=document.activeElement
  const keyboard=keyboardMode&&previous?.matches(':focus-visible')
  panel.hidden=!title
  panel.innerHTML=title?'<div class="panel-title"><div>'+(overline?'<small>'+overline+'</small>':'')+'<h1>'+title+'</h1></div>'+tool('x','Fechar','overview')+'</div>'+content:''
  panel.scrollTop=0
  panel.setAttribute('aria-label',title||'Detalhes da maquete')
  for(const b of panel.querySelectorAll('.tabs button,.floors button,.area')){
    b.setAttribute('aria-pressed',b.matches('.active,.chosen'))
  }
  if(previous?.dataset.key){
    panel.querySelector('[data-key="'+previous.dataset.key+'"]')?.focus({preventScroll:true})
  }else if(keyboard&&!replay){
    const action=previous.dataset.action
    const next=panel.hidden?$('#site-modes .active'):
      panel.querySelector('[data-action="'+action+'"].active')||
      panel.querySelector('.primary,select,.floors button,.row,.area')
    next?.focus()
  }
  document.documentElement.style.setProperty('--offset',offset()+'px')
  scene.show(state,results.map(u=>u.id),restore,offset(),replay)
}
function act(action){
  if(!action||scene.pickLensAction(action))return
  const [key,value]=action.split(':')
  const {id,mode}=state
  if((key==='unit'&&mode==='unit'&&value===id)||(key==='poi'&&state.poi===value)||
     (key==='tower'&&mode==='tower'&&!state.floor)||(key==='floor'&&mode==='tower'&&Number(value)===state.floor)){
    scene.center()
    return
  }
  if(key==='back')back()
  else if(key==='floor')go({mode:'tower',floor:Number(value)},mode==='tower'&&!!state.floor)
  else if(key==='isolate')go({mode:'isolated',floor:state.floor})
  else if(key==='unit')go({mode:'unit',id:value,fromFilter:mode==='list'||!!state.fromFilter})
  else if(key==='poi')go({mode:'amenity',poi:value})
  else if(key==='hour')scene.changeHour(Number(value))
  else if(key==='walk'&&unitFor(id)?.walk){
    scene.enter(id).catch(()=>tell('Não foi possível abrir o 3D. Tente novamente ou use as imagens.'))
  }
  else if(key==='tours'&&!id){
    scene.preview(null)
    modalBox('Tour 3D por imagens',tourPicker())
  }
  else if(key==='visit'||key==='tours'||key==='photo-tour'){
    // Keep the originating list, camera, filters and scroll in place.
    const unit=unitFor(key==='visit'&&value?value:id)
    if(!unit)return
    scene.preview(null)
    const fromPhoto=key==='photo-tour'
    const backLabel=dialog.open?'Escolher outra unidade':fromPhoto?'Voltar à foto':
      mode==='unit'?'Voltar à ficha':'Voltar à lista'
    tour.open(unit,fromPhoto?value:'entrada',backLabel)
  }
  else if(key==='plus'||key==='minus')scene.zoom(key==='plus'?.83:1.2)
  else if(key==='center')scene.center()
  else if(key==='north')scene.north()
  else if(key==='top')scene.top()
  else if(key==='full'){
    if(document.fullscreenElement)document.exitFullscreen()
    else document.documentElement.requestFullscreen().catch(()=>tell('Tela cheia indisponível neste navegador.'))
  }
  else if(key==='clear'){query={};draw(scene.save())}
  else if(key in modeNames||key==='list'){
    if(key==='overview'){historyStack=[];query={}}
    go({mode:key},key==='overview'||key===mode)
  }else modalAction(key,value)
}
let keyboardMode=false
document.addEventListener('pointerdown',()=>keyboardMode=false)
function previewTarget(target){
  const action=target?.closest?.('#markers button,#panel button[data-action]')?.dataset.action
  return action?.startsWith('visit:')?'unit:'+action.slice(6):action
}
for(const event of ['pointerover','focusin']){
  document.addEventListener(event,e=>{
    if(e.target.id==='site'){scene.preview(null);return}
    scene.preview(previewTarget(e.target)||null)
  })
}
document.addEventListener('focusout',e=>{if(!previewTarget(e.relatedTarget))scene.preview(null)})
document.addEventListener('click',e=>act(e.target.closest('[data-action]')?.dataset.action))
document.addEventListener('keydown',e=>{
  keyboardMode=true
  if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('.viewing-photos')&&!document.querySelector('dialog[open]')&&state.mode!=='overview')back()
})
document.addEventListener('fullscreenchange',()=>$('#full').innerHTML=icon(document.fullscreenElement?'shrink':'full',20))
panel.addEventListener('change',e=>{
  if(!e.target.dataset.key)return
  query[e.target.dataset.key]=e.target.value
  if(query.type==='Casa')delete query.floor
  draw(scene.save())
})
$('#slider').addEventListener('input',e=>scene.setHour(Math.round(+e.target.value*60)/60))
$('#slider').addEventListener('keydown',e=>{
  const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,PageUp:60,PageDown:-60}[e.key]
  if(!delta)return
  e.preventDefault()
  const minutes=Math.round(+e.target.value*60)+delta
  scene.setHour(Math.max(firstClockHour,Math.min(lastClockHour,minutes/60)))
})
const params=new URLSearchParams(location.search)
const linked=params.get('unidade')
if(unitFor(linked))state={mode:'unit',id:linked}
draw()
if(unitFor(linked)&&params.has('visita'))tour.open(unitFor(linked),params.get('visita'))

function modalBox(title,content){
  dialog.setAttribute('aria-labelledby','dialog-title')
  dialog.innerHTML='<div class="panel-title"><h2 id="dialog-title">'+title+'</h2>'+tool('x','Fechar janela','close')+'</div>'+content
  if(!dialog.open)dialog.showModal()
}
function modalAction(key,value){
  const u=unitFor(state.id)
  if(key==='close')dialog.close()
  else if(key==='expand'){
    const level=Number(value||0)
    const selector=u.floor?'':'<div class="tabs">'+btn('Térreo','expand:0','',level?'':'active')+btn('Pavimento superior','expand:1','',level?'active':'')+'</div>'
    modalBox(u.name+' · Planta',selector+'<div class="big-plan">'+planGraphic(u.plan,level)+'</div>')
  }else if(key==='share'){
    const url=new URL(location.pathname,location.origin)
    url.searchParams.set('unidade',u.id)
    const fallback=()=>{
      modalBox('Compartilhar unidade','<label>Link de '+u.name+'<input id="copyLink" readonly></label>')
      $('#copyLink').value=url.href
      $('#copyLink').select()
    }
    if(!navigator.clipboard)return fallback()
    navigator.clipboard.writeText(url.href).then(()=>tell('Link de '+u.name+' copiado.')).catch(fallback)
  }else if(key==='schedule'){
    const day=new Date()
    const earliest=new Date(day.getTime()-day.getTimezoneOffset()*60000).toISOString().slice(0,10)
    modalBox('Agendar visita','<p>Demonstração de agendamento. A confirmação será simulada.</p>'+
      '<form><label>Imóvel<input readonly name="imovel" value="'+u.name+'"></label>'+
      '<label>Nome<input required autocomplete="name" name="nome" pattern=".*[^ ].*" placeholder="Seu nome"></label>'+
      '<label>E-mail<input required type="email" name="email" autocomplete="email" placeholder="seu@email.com"></label>'+
      '<label>Data da visita<input required type="date" name="data" min="'+earliest+'"></label>'+
      '<button class="primary" type="submit">Simular agendamento</button></form>')
  }else if(key==='help'){
    const help=[
      ['orbit','Girar e aproximar','Arraste para girar. Use a roda do mouse ou faça uma pinça com dois dedos para aproximar.'],
      ['hand','Mover a maquete','Use dois dedos, Shift e arraste, o botão central do mouse ou as setas das bordas. Com o botão da mão em foco, use as setas do teclado.'],
      ['sunset','Mudar o horário','Deslize pela régua ou toque em um dos quatro ícones de luz.'],
      ['camera','Explorar as imagens','Toque nas fotos laterais para ampliá-las. Use Voltar para recuperar a vista anterior.'],
      ['orbit','Tour 3D por imagens','Toque em Tour 3D no topo e escolha uma unidade. Use as setas sobre as imagens para mudar de ambiente e Esc para voltar.'],
    ]
    modalBox('Como explorar','<div class="guide">'+help.map(([name,title,text])=>
      '<div>'+icon(name,20)+'<div><strong>'+title+'</strong><p>'+text+'</p></div></div>').join('')+
      '</div>'+btn('Explorar','close','arrow','primary wide'))
  }
}
dialog.addEventListener('submit',event=>{
  event.preventDefault()
  const date=event.target.elements.data.value.split('-').reverse().join('/')
  modalBox('Simulação concluída','<p>'+unitFor(state.id).name+' · '+date+'</p><p>Visita simulada. Os dados ficaram apenas nesta demonstração.</p>'+btn('Concluir','close','check','primary'))
})
dialog.addEventListener('click',event=>{
  if(event.target===dialog&&event.target.getBoundingClientRect().left>event.clientX)dialog.close()
})
