export const houses = {C01:[8,6], C02:[22,6], C03:[8,-13], C04:[22,-13]}
export const amenities = {
  piscina:{name:'Piscina',icon:'waves',point:[-13,.3,8.3],copy:'Uma raia de 16 metros em meio às palmeiras, com solário e espreguiçadeiras nas duas margens.'},
  praca:{name:'Praça',icon:'armchair',point:[-14,3.3,17],copy:'Sob o pergolado de madeira, bancos voltados para os jardins formam uma área de encontro junto à piscina.'},
  jardim:{name:'Jardins',icon:'trees',point:[-26,2,8],copy:'Uma alameda sombreada pela vegetação contorna a piscina e conecta a torre à praça.'}
}
const apartments=Array.from({length:12},(_,index)=>{
  const floor=Math.floor(index/2)+1,side=index%2+1
  const id=floor+'0'+side
  const office=side===1 && floor!==5
  return {
    id, type:'Apartamento', floor, side,
    area:140, bedrooms:office?1:2, parking:2, price:906000+floor*35000+side*9000,
    status:id==='502'?'Disponível':['Disponível','Reservado','Vendido','Disponível'][index%4],
    plan:office?'office':'50'+side
  }
})
const homes=Object.keys(houses).map((id,index)=>({
  id, type:'Casa', area:154, bedrooms:2, parking:2,
  price:1680000+index*26000, status:['Disponível','Vendido','Reservado','Disponível'][index],plan:'C01'
}))
export const units = [...apartments,...homes].map(item=>({...item,
  name:item.type+' '+item.id,
  // A shared set of photographs is independent from a modelled interior.
  tourId:item.floor?'502':'C01',mirrored:item.side===1,
  walk:['502','C01'].includes(item.id),
  amount:item.price.toLocaleString('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0})}))
export const unitFor = id=>units.find(unit=>unit.id===id)
