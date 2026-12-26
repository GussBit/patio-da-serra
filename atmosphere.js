// Percent of the calibrated response for each channel. Use one live object
// for both the HDR and forward renderers, including manual quality changes.
export const airLimits={density:[0,250],height:[25,250],depth:[0,200],rays:[0,200],glow:[0,220]}
export const defaultAtmosphere=Object.freeze({density:136,height:192,depth:71,rays:84,glow:220})
export const airPresets={
  'Suave':{density:48,height:70,depth:60,rays:55,glow:65},
  'Cinema':{density:100,height:100,depth:100,rays:100,glow:100},
  'Densa':{density:172,height:144,depth:142,rays:129,glow:134}
}
const key='patio.atmosphere.v1'
export const atmosphere={...defaultAtmosphere}
export const settings={...atmosphere}
export let enabled=true
export const isDefaultAtmosphere=()=>Object.keys(defaultAtmosphere).every(k=>settings[k]===defaultAtmosphere[k])
function apply(){
  Object.assign(atmosphere,settings)
  if(!enabled)atmosphere.density=atmosphere.glow=0
}
function update(values){
  for(const [name,[min,max]] of Object.entries(airLimits)){
    if(Number.isFinite(values?.[name]))settings[name]=Math.max(min,Math.min(max,Math.round(values[name])))
  }
}
try{
  const saved=JSON.parse(localStorage.getItem(key))
  update(saved?.values)
  enabled=saved?.enabled!==false
}catch{
  // Private browsing can prevent persistence.
}
// One-off presentation links must not overwrite the saved controls.
const preview=new URLSearchParams(location.search).get('atmosfera')?.toLowerCase()
const variant=Object.keys(airPresets).find(name=>name.toLowerCase()===preview)
if(preview==='padrao'){update(defaultAtmosphere);enabled=true}
else if(variant){update(airPresets[variant]);enabled=true}
apply()
export function setAtmosphere(values,on=true){
  update(values)
  enabled=on
  apply()
}
export function saveAtmosphere(){
  if(preview){
    const url=new URL(location.href)
    if(url.searchParams.has('atmosfera')){
      url.searchParams.delete('atmosfera')
      history.replaceState(history.state,'',url)
    }
  }
  try{
    if(enabled&&isDefaultAtmosphere())localStorage.removeItem(key)
    else localStorage.setItem(key,JSON.stringify({values:settings,enabled}))
  }catch{}
}

