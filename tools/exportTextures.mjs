import { PNG } from 'pngjs'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, statSync, copyFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { materialSamples } from '../interiorFinishes.js'
import { surfaceMap } from '../facade.js'

const dir='public/finishes', tmp=mkdtempSync(join(tmpdir(),'patio-'))
mkdirSync(dir,{recursive:true})
mkdirSync('public/basis',{recursive:true})
for(const file of ['basis_transcoder.js','basis_transcoder.wasm','README.md'])
  copyFileSync('node_modules/three/examples/jsm/libs/basis/'+file,'public/basis/'+file)
const encoder=process.env.BASISU || 'node_modules/@gpu-tex-enc/basis/bin/'+process.platform+'-'+process.arch+'/basisu'+(process.platform==='win32'?'.exe':'')
const manifest={}
function encode(key,texture,sensitive=false){
  const {width,height,data}=texture.image
  const src=tmp+'/map.png',file=key+'-'+width+'.ktx2',out=dir+'/'+file
  writeFileSync(src,PNG.sync.write({width,height,data:Buffer.from(data)}))
  const flags=sensitive?['-uastc','-uastc_level','1','-uastc_rdo_l','1.25','-linear','-mip_linear']:['-q','190']
  execFileSync(encoder,['-ktx2','-mipmap','-max_threads','4',...flags,'-file',src,'-output_file',out])
  const variants=manifest[key]??=[]
  variants.push({file,width,bytes:statSync(out).size,space:sensitive?'linear':'srgb',
    encoding:sensitive?'UASTC':'ETC1S',priority:width>1024?4:2})
  console.log(key,width,variants.at(-1).bytes)
}
try{
  for(const size of [512,1024])encode('facade',surfaceMap(size),true)
  for(const scale of [1,2,4]){
    const samples=materialSamples(scale)
    for(const [key,mat] of Object.entries(samples)){
      encode(key,mat.map)
      encode(key+'-hr',mat.bumpMap,true)
    }
  }
  writeFileSync(dir+'/manifest.json',JSON.stringify(manifest,null,2)+'\n')
}finally{rmSync(tmp,{recursive:true,force:true})}
