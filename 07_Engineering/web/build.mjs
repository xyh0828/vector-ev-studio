import {build} from '../../03_Web/Source/node_modules/esbuild/lib/main.js'
import {readFileSync as read,writeFileSync as write} from 'node:fs'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('.',import.meta.url))
process.chdir(root)
const modules=fileURLToPath(new URL('../../03_Web/Source/node_modules',import.meta.url))
const source='../../03_Web/Source/'
const worker=(await build({absWorkingDir:process.cwd(),entryPoints:[source+'lab-worker.mjs'],bundle:true,write:false,minify:true,target:'chrome115'})).outputFiles[0].text
const css=read('style.css','utf8')+['research','validation','showroom','studio','workbench'].map(n=>read(source+n+'.css','utf8')).join('\n')
const js=(await build({define:{__LAB_WORKER__:JSON.stringify(worker)},absWorkingDir:root,nodePaths:[modules],entryPoints:['main.mjs'],bundle:true,write:false,format:'iife',minify:true,target:'chrome115',legalComments:'inline'})).outputFiles[0].text
const licenses=['three','lucide'].map(n=>read(modules+'/'+n+'/LICENSE','utf8')).join('\n')
const html=read('shell.html','utf8').replace('<body>',()=>'<body><!--\n'+licenses+'\n-->').replace('/*STYLE*/',()=>css).replace('/*APP*/',()=>js.replaceAll('</script','<\\/script')).replace('/*MODEL*/',()=>read('../../02_Models/EV_Optimized.glb').toString('base64'))
write('../app/index.html',html)
console.log('EV Live',Buffer.byteLength(html))
