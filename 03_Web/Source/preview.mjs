import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const web=new URL('../../05_Render/Web/',import.meta.url)
const drawings=['01-Exterior','03-Xray','15-Exploded','07-Pack','10-Gears','18-Drive']
const images=drawings.map(n=>'data:image/png;base64,'+readFileSync(new URL(n+'.png',web)).toString('base64'))
const b=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
try {
const page=await b.newPage({viewport:{width:2498,height:2257},offline:true})
await page.setContent(`<style>*{margin:0}body{display:grid;grid-template-columns:repeat(2,1246px);gap:6px;background:#101720}figure{width:1246px;height:748px;overflow:hidden}img{transform:translate(-300px,-67px)}</style>`+images.map(s=>'<figure><img src="'+s+'"></figure>').join(''))
await page.screenshot({path:fileURLToPath(new URL('EV_Views.jpg',web)),quality:94})
} finally {await b.close()}
