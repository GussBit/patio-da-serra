import { createElement, Hand, MonitorCog, MoveHorizontal, Layers, Building2, House, Trees, SlidersHorizontal, Maximize, Minimize, Sun, Moon, Sunrise, Sunset,
  Camera, ChevronUp, ChevronDown, Plus, Minus, Scan, Box, ArrowLeft, ArrowUpRight, X, Share2, Expand, CalendarDays, Waves, Armchair, Leaf, Snowflake, Flower2, 
  ChevronRight, ChevronLeft, Mouse, Move3d, Rotate3d, Lightbulb, Footprints, Check, Copy, MapPin, Map, LayoutGrid,
  BedDouble, CarFront, Ruler, Focus, View, PanelTop, CircleHelp, LocateFixed, MousePointerClick } from 'lucide/dist/esm/lucide/src/lucide.js'
import apartmentCover from './galeria/mini/502-sala.jpg'
import houseCover from './galeria/mini/c01-sala.jpg'
import { plans,roomCenter } from './plans.js'
import { unitPoint } from './selection.js'
import { unitFor,units,amenities } from './catalog.js'
const icons={quality:MonitorCog,pan:MoveHorizontal,camera:Camera,up:ChevronUp,down:ChevronDown,layers:Layers,building:Building2,house:House,trees:Trees,sliders:SlidersHorizontal,full:Maximize,
  shrink:Minimize,sun:Sun,moon:Moon,sunrise:Sunrise,sunset:Sunset,plus:Plus,minus:Minus,scan:Scan,box:Box,back:ArrowLeft,
  arrow:ArrowUpRight,x:X,share:Share2,expand:Expand,date:CalendarDays,waves:Waves,armchair:Armchair,next:ChevronRight,
  prev:ChevronLeft,mouse:Mouse,move:Move3d,orbit:Rotate3d,lamp:Lightbulb,walk:Footprints,check:Check,copy:Copy,pin:MapPin,
  map:Map,grid:LayoutGrid,bed:BedDouble,car:CarFront,ruler:Ruler,focus:Focus,view:View,top:PanelTop,help:CircleHelp,
  hand:Hand,locate:LocateFixed,pointer:MousePointerClick,leaf:Leaf,snow:Snowflake,flower:Flower2}
export const $=s=>document.querySelector(s)
export function icon(name,size=18){
  return createElement(icons[name],{width:size,height:size,'aria-hidden':'true','stroke-width':1.65}).outerHTML
}
export const tool=(name,label,action)=>'<button title="'+label+'" aria-label="'+label+'" data-action="'+action+'">'+icon(name,20)+'</button>'
export const btn=(label,action,ic='',cls='')=>'<button class="'+cls+'" data-action="'+action+'">'+(ic?icon(ic):'')+label+'</button>'
export const modeNames={overview:'Visão geral',tower:'Apartamentos',houses:'Casas',areas:'Áreas comuns'}
export const presets=[['Nascer do sol',6,'sunrise'],['Tarde',15,'sun'],['Pôr do sol',18,'sunset'],['Noite',21,'moon']]
export function staticUI(){
  $('#modes').innerHTML=Object.entries(modeNames).map(([key,name],i)=>btn(name,key,['layers','building','house','trees'][i])).join('')
  $('#tour-shortcut').innerHTML=icon('orbit',19)+'Tour 3D'
  $('#search').innerHTML=icon('sliders')+'Buscar imóveis'
  $('#full').innerHTML=icon('full',20)
  $('#hint').innerHTML=btn('','help','help','surface round')+'<span>Arraste para girar</span>'
  $('#hint button').setAttribute('aria-label','Como explorar')
  $('#hint button').title='Como explorar'
  $('#zoom').innerHTML=tool('plus','Aproximar','plus')+tool('minus','Afastar','minus')
  $('#move-view').innerHTML=icon('hand',21)
  $('#views').innerHTML=tool('box','Vista superior','top')+tool('locate','Recentralizar','center')
  $('#presets').innerHTML=presets.map(([name,h,ic])=>btn(name,'hour:'+h,ic)).join('')
}
export function pin(point,action,ic,label,style='',rank=0,unit='',title=label,floor=''){
  const landmark=action==='tower'||action==='houses'
  const place=action.startsWith('poi:')
  const kind=landmark?' landmark':place?' amenity-pin':''
  const hint=place?'':' title="'+title+'"'
  return '<button data-floor="'+floor+'" data-rank="'+rank+'" data-unit="'+unit+'"'+hint+' data-point="'+point+'" class="marker '+style+kind+'" data-action="'+action+'" aria-label="'+title+'">'+
    (ic?icon(ic,landmark?20:16):'')+'<span>'+label+'</span></button>'
}
export function pieces(data,results){
  const {mode,id,floor}=data
  const tower=pin([-15,21.3,-7],'tower','building','Torre residencial','',4)
  const homes=pin([15,7,-3.5],'houses','house','Casas','',3)
  const areaPins=Object.entries(amenities).map(([key,item])=>{
    const point=mode==='overview'&&key==='piscina'?[-17.8,.3,8.3]:item.point
    const chosen=key===data.poi
    return pin(point,'poi:'+key,item.icon,item.name,chosen?'selected':'',chosen?20:key==='piscina'?2:1)
  })
  if(mode==='overview')return tower+homes+areaPins.join('')
  if(mode==='areas'||mode==='amenity')return areaPins.join('')
  const tag=(unit,style='')=>pin(unitPoint(unit.id),'unit:'+unit.id,unit.floor?'':'house',unit.id,'short '+style,3,unit.id,unit.name)
  if(mode==='houses')return units.filter(u=>!u.floor).map(u=>tag(u)).join('')
  if(mode==='list'&&results.length<units.length)return results.map(u=>tag(u,'matched')).join('')
  if(mode==='tower'){
    // Preview pins cannot intercept the cursor while the floor moves.
    const previews=Array.from({length:6},(_,i)=>i+1).filter(f=>f!==floor).map(f=>
      '<span hidden aria-hidden="true" class="marker short drawer-label" data-point="-15,'+
      (.18+(f-.5)*3.35)+',-7" data-floor="'+f+'" data-action="floor:'+f+'">'+icon('layers',15)+f+'º andar</span>').join('')
    if(!floor)return previews+pin([-15,21.3,-7],'tower','building','Torre residencial','selected',25)
    const label=floor+'º andar'
    const chosen=pin([-15,.18+(floor-.5)*3.35,-7],'isolate','layers',label,
      'short selected',25,'','Isolar '+label,floor)
    return previews+chosen+units.filter(u=>u.floor===floor).map(u=>tag(u)).join('')
  }
  if(mode==='unit'){
    const unit=unitFor(id)
    const others=data.fromFilter&&results.length<units.length?
      results.filter(u=>u.id!==id).map(u=>tag(u,'matched')).join(''):''
    return pin(unitPoint(id),'visit','orbit','Tour 3D · '+id,
      'short selected',20,id,'Tour 3D por imagens · '+unit.name)+others
  }
  if(mode==='isolated')return units.filter(u=>u.floor===floor).map(u=>
    pin([u.side===1?-20:-10,.60+(floor-1)*3.35,-7],'unit:'+u.id,'','Apto. '+u.id,'short',u.side*3)).join('')
  return ''
}

export function planGraphic(planId,level,position=null) {
  const plan=plans[planId]
  const [x,z,r,b]=plan.bounds
  const w=r-x,d=(level?4:b)-z, same=item=>item[4]===level
  const line=([a,b,c,d])=>'<path d="M'+a+' '+b+' L'+c+' '+d+'"/>'
  const items=plan.furniture.filter(same).map(([a,b,c,d])=>'<rect x="'+(a-c/2)+'" y="'+(b-d/2)+'" width="'+c+'" height="'+d+'" rx=".08"/>')
  const rooms=plan.rooms.filter(room=>room.level===level)
  const text=rooms.map(room=>{
    let [cx,cz]=roomCenter(planId,room)
    const width=Math.max(52,room.label.length*7.5+14)
    if(position&&Math.abs(cx-position[0])<width*.025+.5&&Math.abs(cz-position[1])<1.1){
      cz=position[1]+(cz>position[1]?1.2:-1.2)
    }
    return '<g class="map-room" transform="translate('+cx+' '+cz+') scale(.05)"><rect x="'+(-width/2)+'" y="-12" width="'+width+'" height="24" rx="6"/><text text-anchor="middle" y="5">'+room.label+'</text></g>'
  })
  return '<svg class="plan" viewBox="'+[x-.3,z-.3,w+.6,d+.6].join(' ')+'" aria-label="Planta do imóvel">'+
    '<rect x="'+x+'" y="'+z+'" width="'+w+'" height="'+d+'" fill="#eeebe2" stroke="#b6ae9c" stroke-width=".05"/>'+
    (planId==='C01'&&!level?'<rect x="-4.8" y="4" width="9.6" height="5" fill="#d6dec2"/>':'')+
    '<g stroke="#c5bda9" fill="#dfd8ca" stroke-width=".035">'+items.join('')+'</g>'+
    '<g stroke="#505549" stroke-width=".135" stroke-linecap="square">'+plan.walls.filter(same).map(line).join('')+'</g>'+
    '<g stroke="#7d9f9c" stroke-width=".07">'+plan.windows.filter(same).map(line).join('')+'</g>'+
    text.join('')+(position?'<g class="tour-position" transform="translate('+position.join(' ')+')" aria-label="Sua posição"><circle r=".36" fill="#b6501d" stroke="white" stroke-width=".1"/><circle r=".11" fill="white"/></g>':'')+'</svg>'
}

export function rows(result,open=false){
  return result.map(u=>'<div class="unit-row">'+
    '<button data-action="unit:'+u.id+'" class="row" aria-label="Abrir ficha de '+u.name+' · '+u.status+' · '+u.amount+'">'+
    '<span><strong>'+(u.floor?'Apto. '+u.id:u.name)+'</strong><small>'+u.area+' m² · '+u.bedrooms+' dorm.</small></span>'+
    '<span><span class="availability '+u.status+'">'+u.status+'</span><small>'+(open?'Abrir ficha':u.amount)+'</small></span>'+
    icon('next',14)+'</button>'+
    '<button class="row-tour" aria-haspopup="dialog" aria-label="Tour 3D por imagens de '+u.name+'" data-action="visit:'+u.id+'">'+
    icon('orbit',17)+'Tour 3D</button></div>').join('') ||
    '<p>Nenhum imóvel atende aos filtros atuais.</p>'
}

// The two thumbnails are fetched only when the chooser is displayed.
export function tourPicker(){
  function section(title,description,cover,items){
    return '<section aria-label="'+title+'"><div class="tour-cover"><img src="'+cover+'" alt="">'+
      '<div><h3>'+title+'</h3><small>'+description+'</small></div></div>'+
      '<div class="tour-units">'+items.map(u=>
        '<button aria-haspopup="dialog" data-action="visit:'+u.id+'" aria-label="Visitar '+u.name+'">'+u.id+'</button>'
      ).join('')+'</div></section>'
  }
  return '<div class="tour-picker"><p>Escolha a unidade para iniciar a visita.</p>'+
    section('Apartamentos','Entrada, sala e varanda',apartmentCover,units.filter(u=>u.floor))+
    section('Casas','Jardim privativo e dois pavimentos',houseCover,units.filter(u=>!u.floor))+
    '</div>'
}

export function filters(state){
  const fields=[
    ['type','Tipo',['Apartamento','Casa']],
    ['beds','Dormitórios',['1','2']],
    ['status','Disponibilidade',['Disponível','Reservado','Vendido']],
    ['floor','Andar',['1','2','3','4','5','6']]
  ]
  return '<div class="filters">'+fields.filter(([key])=>!(key==='floor'&&state.type==='Casa')).map(([key,title,choices])=>
    '<label>'+title+'<select data-key="'+key+'"><option value="">Todos</option>'+choices.map(value=>'<option '+(state[key]===value?'selected':'')+' value="'+value+'">'+value+(key==='floor'?'º andar':'')+'</option>').join('')+'</select></label>'
  ).join('')+'</div>'
}
export function tabs(unit) {
  if(unit.floor)return ''
  return '<div class="tabs">'+btn('Planta do térreo','expand:0','layers')+btn('Pav. superior','expand:1','layers')+'</div>'
}
export const detailsNote='<small class="fine">Preço e disponibilidade fictícios para demonstração.</small>'
export function sheet(unit,expanded){
  const facts=[['Área',unit.area+' m²'],['Dormitórios',unit.bedrooms],
    ['Pavimento',unit.floor?unit.floor+'º andar':'2 pavimentos']]
  return '<dl class="unit-facts">'+facts.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>'+
    btn('Tour 3D por imagens','visit','orbit','primary wide')+
    '<details class="unit-details"'+(expanded?' open':'')+'><summary>Planta e detalhes'+icon('down',16)+'</summary>'+
    tabs(unit)+
    '<button class="drawing" data-action="expand" title="Ampliar planta" aria-label="Ampliar planta">'+planGraphic(unit.plan,0)+'<span>'+icon('expand',17)+'</span></button>'+
    '<div class="amount">'+unit.amount+'<span class="availability '+unit.status+'">'+unit.status+'</span></div>'+
    '<small>'+unit.parking+(unit.parking===1?' vaga':' vagas')+'</small>'+
    '<div class="actions">'+(unit.walk?btn('Explorar em tempo real','walk','walk','secondary'):'')+
    btn('Agendar visita','schedule','date','secondary')+
    btn('Compartilhar unidade','share','share','link')+'</div>'+detailsNote+'</details>'
}

export function labelFor(action) {
  if(!action)return ''
  const [key,value]=action.split(':')
  if(key==='floor')return value+'º andar'
  if(key==='unit')return unitFor(value)?.name
  if(key==='poi')return amenities[value]?.name
  if(key==='tower')return 'Torre residencial'
  return modeNames[key]
}
