import { Body, Observer, Equator, Horizon, SearchRiseSet, SearchHourAngle, SearchAltitude, Seasons } from 'astronomy-engine'

export const defaultSolarSite={
  latitude:-23.5505,longitude:-46.6333,timeZone:'America/Sao_Paulo',north:0,
}
export const firstClockHour=5,lastClockHour=22
export const daysInMonth=(year,month)=>new Date(Date.UTC(year,month,0)).getUTCDate()
export const solarSteps=96
const dayMs=86_400_000
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value))
const smoothstep=(value,min,max)=>{
  const t=clamp((value-min)/(max-min),0,1)
  return t*t*(3-2*t)
}

function civilTime(timeZone){
  const formatter=new Intl.DateTimeFormat('en-GB',{
    timeZone,year:'numeric',month:'numeric',day:'numeric',
    hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23',
  })
  const parts=date=>Object.fromEntries(formatter.formatToParts(date)
    .filter(part=>part.type!=='literal').map(part=>[part.type,Number(part.value)]))
  const epoch=({year,month,day,hour=0,minute=0,second=0})=>
    Date.UTC(year,month-1,day,hour,minute,second)
  const offset=millis=>epoch(parts(new Date(millis)))-millis
  function instant(date,hour=0){
    const wall=epoch(date)+Math.round(hour*3600)*1000
    // Sample both offsets near a transition, preferring the earlier instance
    // of a repeated hour and stepping forward through a skipped hour.
    const candidates=[...new Set([offset(wall-dayMs),offset(wall+dayMs)])]
      .map(zoneOffset=>wall-zoneOffset).sort((a,b)=>a-b)
    const exact=candidates.find(millis=>epoch(parts(new Date(millis)))===wall)
    return new Date(exact??candidates.at(-1))
  }
  const format=new Intl.DateTimeFormat('pt-BR',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  return {parts,instant,format}
}

export function createSolarClock(initialSite=defaultSolarSite,now=new Date()){
  let site={...initialSite},clock=civilTime(site.timeZone)
  let observer=new Observer(site.latitude,site.longitude,0)
  const {year,month,day}=clock.parts(now)
  let date={year,month,day},events
  let lastHour,lastState,seasons,seasonKey

  function observe(instant){
    const equatorial=Equator(Body.Sun,instant,observer,true,true)
    const {azimuth,altitude}=Horizon(instant,observer,equatorial.ra,equatorial.dec)
    // Scene bearings start at +Z, with geographical east on +X.
    return {azimuth,altitude,sceneAzimuth:(180-azimuth+site.north)*Math.PI/180}
  }

  // Time, not altitude, orders the trail. Store unit rays in plot space so
  // neither a north crossing nor a passage overhead can flip the curve.
  function dailyPath(start,end){
    const path=new Float32Array((solarSteps+1)*3)
    for(let i=0;i<=solarSteps;i++){
      const {sceneAzimuth:b,altitude}=observe(new Date(start+(end-start)*i/solarSteps))
      const a=altitude*Math.PI/180
      path[3*i]=Math.cos(a)*Math.sin(b)
      path[3*i+1]=Math.sin(a)
      path[3*i+2]=Math.cos(a)*Math.cos(b)
    }
    return path
  }

  function rebuild(){
    const key=date.year+' '+site.timeZone+' '+(site.latitude<0)
    if(key!==seasonKey){
      const {mar_equinox,jun_solstice,sep_equinox,dec_solstice}=Seasons(date.year)
      const steps=[mar_equinox,jun_solstice,sep_equinox,dec_solstice]
      const order=site.latitude<0?['fall','winter','spring','summer']:['spring','summer','fall','winter']
      seasons=steps.map(({date},i)=>{
        const {year,month,day}=clock.parts(date)
        return {id:order[i],year,month,day}
      })
      seasonKey=key
    }
    const start=clock.instant(date), end=clock.instant({...date,day:date.day+1})
    const duration=(end-start)/dayMs
    const rise=SearchRiseSet(Body.Sun,observer,+1,start,duration)?.date
    const set=SearchRiseSet(Body.Sun,observer,-1,start,duration)?.date
    const transit=SearchHourAngle(Body.Sun,observer,0,start).time.date
    const noon=transit<end?transit:null
    const nightfall=set&&SearchAltitude(Body.Sun,observer,-1,set,(end-set)/dayMs,-12)?.date
    const afternoon=noon&&set&&new Date((+noon+ +set)/2)
    const timeOfDay=(instant,fallback)=>{
      if(!instant)return fallback
      const {hour,minute,second}=clock.parts(instant)
      return clamp(Math.round(hour*60+minute+second/60)/60,firstClockHour,lastClockHour)
    }
    const shortcuts=[timeOfDay(rise,6),timeOfDay(afternoon,15),timeOfDay(set,18),timeOfDay(nightfall,21)]
    const begin=rise&&(!set||rise<set)?+rise:+start
    const finish=set&&(!rise||set>rise)?+set:+end
    events={rise,set,noon,shortcuts,begin,finish,path:dailyPath(begin,finish),times:Object.fromEntries(Object.entries({rise,noon,set})
      .map(([key,time])=>[key,time?clock.format.format(time):'—']))}
    lastState=null
  }
  rebuild()

  function sample(hour){
    if(lastState&&hour===lastHour)return lastState
    const instant=clock.instant(date,hour)
    const {azimuth,altitude,sceneAzimuth}=observe(instant)
    const night=1-smoothstep(altitude,-9,-1)
    const noon=events.noon??clock.instant(date,12)
    const beforeNoon=instant<noon
    const rise=events.rise??clock.instant(date,6)
    const set=events.set??clock.instant(date,18)
    const phase=beforeNoon
      ?6+6*clamp((instant-rise)/Math.max(1,noon-rise),0,1)
      :12+6.7*clamp((instant-noon)/Math.max(1,set-noon),0,1)
    lastHour=hour
    lastState={site,date,seasons,shortcuts:events.shortcuts,times:events.times,azimuth,altitude,
      sceneAzimuth,phase,night,path:events.path,
      progress:clamp((instant-events.begin)/(events.finish-events.begin),0,1)}
    return lastState
  }

  function setDate(next){
    const year=Number(next.year),month=Number(next.month),day=Number(next.day)
    if(![year,month,day].every(Number.isInteger)||year<1900||year>2100||month<1||month>12||day<1)return false
    const validDay=Math.min(day,daysInMonth(year,month))
    if(year===date.year&&month===date.month&&validDay===date.day)return true
    date={year,month,day:validDay}
    rebuild()
    return true
  }

  function setSite(next){
    const {latitude,longitude,north,timeZone}=next
    if(![latitude,longitude,north].every(Number.isFinite)||Math.abs(latitude)>90||Math.abs(longitude)>180)return false
    if(typeof timeZone!=='string'||!timeZone.trim())return false
    let updatedClock
    try{updatedClock=civilTime(timeZone.trim())}catch{return false}
    site={latitude,longitude,north:((north%360)+360)%360,timeZone:timeZone.trim()}
    clock=updatedClock
    observer=new Observer(latitude,longitude,0)
    rebuild()
    return true
  }
  return {sample,setDate,setSite}
}
