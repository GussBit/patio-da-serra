// Shared GPU uniforms. Keep the clock separate from wall time so a hidden
// tab or a paused tour does not send a whole column of drops to the ground.
export const weather={rain:{value:0},time:{value:0}}
export const showers={'Seco':0,'Garoa':.30,'Chuva':.67,'Forte':1}
const storageKey='patio.weather.v1'
const params=new URLSearchParams(globalThis.location?.search)
export const climate={rain:0,guides:true}
try{
  const saved=JSON.parse(localStorage.getItem(storageKey))
  if(Object.values(showers).includes(saved?.rain))climate.rain=saved.rain
  if(typeof saved?.guides==='boolean')climate.guides=saved.guides
}catch{}
const preview=Object.keys(showers).find(key=>key.toLowerCase()===params.get('chuva')?.toLowerCase())
if(preview)climate.rain=showers[preview]
if(params.get('chuva')==='1')climate.rain=showers.Chuva
if(params.get('chuva')==='0')climate.rain=0
if(params.has('guias'))climate.guides=params.get('guias')!=='0'

export function chooseWeather(changes){
  Object.assign(climate,changes)
  const url=new URL(location.href)
  for(const key of ['chuva','guias'])url.searchParams.delete(key)
  if(url.href!==location.href)history.replaceState(history.state,'',url)
  try{localStorage.setItem(storageKey,JSON.stringify(climate))}catch{}
}
