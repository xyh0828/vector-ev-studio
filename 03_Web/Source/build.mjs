import {build} from 'esbuild'
import {readFileSync as read, writeFileSync as write} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const source='./'
const worker=(await build({absWorkingDir:process.cwd(),entryPoints:[source+'lab-worker.mjs'],bundle:true,write:false,minify:true,target:'chrome115'})).outputFiles[0].text
const css=read('style.css','utf8')+['research','validation','showroom','studio','workbench'].map(n=>read(source+n+'.css','utf8')).join('\n')
const js=(await build({define:{__LAB_WORKER__:JSON.stringify(worker)},absWorkingDir:process.cwd(),entryPoints:['main.mjs'],bundle:true,write:false,format:'iife',minify:true,target:'chrome115',legalComments:'inline'})).outputFiles[0].text
const model=read('../../02_Models/EV_Optimized.glb').toString('base64')
const licenses=['three','lucide'].map(n=>read('node_modules/'+n+'/LICENSE','utf8')).join('\n')
const html=read('shell.html','utf8').replace('<body>',()=>'<body><!--\n'+licenses+'\n-->').replace('/*STYLE*/',()=>css).replace('/*APP*/',()=>js.replaceAll('</script','<\\/script')).replace('/*MODEL*/',()=>model)
write('../EV_DigitalTwin.html',html)
console.log('EV 01 • HTML bytes',Buffer.byteLength(html))
