// Only the tier is retained. No model identifier is stored or sent to a server.
export function galaxyTier(text){
  const code=/\bSM-S(\d{3})(?!\d{2})/i.exec(text)
  if(code){
    const n=Number(code[1])
    // S24 / Plus / Ultra start at S921. FE has a separate S721 series.
    return (n>=921&&n<=999)||(n>=721&&n<800&&n%10===1)?'galaxy':'standard'
  }
  const name=/\bGalaxy[ _-]*S[ _-]*(\d{2})(?!\d)/i.exec(text)
  if(name)return Number(name[1])>=24?'galaxy':'standard'
  return null
}

export function phoneTier(nav,screen,dpr){
  const ua=nav.userAgent
  if(/iPhone/i.test(ua)||nav.platform==='iPhone'){
    // Some embedded browsers report an identifier. iPhone15,2 and 15,3
    // are the 14 Pro generation. Never use the iOS version as a model.
    const hw=/iPhone(\d+),(\d+)/i.exec(ua)
    if(hw)return +hw[1]>15||(+hw[1]===15&&+hw[2]>=4)?'iphone':'standard'
    const name=/iPhone\s*(\d{2})(?![\d,])/i.exec(ua)
    if(name)return +name[1]>=15?'iphone':'standard'
    // Safari normally gives only "iPhone". Use the full screen in points,
    // independent of orientation, address bar and the open property sheet.
    const w=Math.min(screen.width,screen.height),h=Math.max(screen.width,screen.height)
    if(dpr<2.75)return 'standard'
    if(w===390&&h===844)return 'shared' // 16e/17e and several older models
    if((w===414&&h===896)||(w===428&&h===926))return 'standard'
    return w>=393&&h>=852?'iphone-screen':'standard'
  }
  if(/Android/i.test(ua)||nav.userAgentData?.platform==='Android'){
    return galaxyTier(ua)||'android'
  }
  return 'desktop'
}

// The reduced Android user agent can say just "K". Ask for the model only,
// without holding the first frame hostage to the availability of Client Hints.
export async function androidTier(nav){
  try{
    const info=await nav.userAgentData?.getHighEntropyValues?.(['model'])
    return galaxyTier(info?.model||'')||'standard'
  }catch{return 'standard'}
}

export function highPhone(tier){
  return tier==='iphone'||tier==='galaxy'||tier==='iphone-screen'
}
