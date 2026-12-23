import {browser,page} from './harness.mjs'
import {readFileSync} from 'node:fs'
const image=(name,cls)=>`<div class="${cls}"><img src="data:image/png;base64,${readFileSync('evidence/'+name+'.png').toString('base64')}"></div>`
await page.setViewportSize({width:1600,height:1152})
await page.setContent(`<!doctype html><style>
*{box-sizing:border-box}body{margin:0;padding:32px 44px;background:#0b151e;color:#eef6ff;font:20px "Segoe UI","Microsoft YaHei UI"}
header,section{display:flex;align-items:center;justify-content:space-between}
header strong{font-size:34px}header b{color:#51e7d7;font-size:32px}
header span,footer{font-size:19px;color:#a8bfd0}
section{margin:26px 0 12px}section b{font-weight:550;font-size:23px}
section i{display:inline-block;border-radius:3px;width:25px;height:12px;background:#6ce9fa;margin-right:12px}
section.warm i{background:#ffab35}
main{display:flex;gap:20px}main div{width:746px;height:420px;overflow:hidden;position:relative;border-radius:10px}
img{position:absolute}.web img{width:1152px;top:-69px;left:-180px}.bl img{width:948px;top:-26px;left:-17px}
footer{margin-top:19px;letter-spacing:.4px}
</style>
<header><strong><b>EV 01</b>　材质节点与贴图同步</strong><span>1024 × 1024　 /　 颜色、表面参数与法线</span></header>
<section><b><i></i>Blender　·　图像纹理与噪波混合</b><b>网页　·　第一次烘焙</b></section>
<main>${image('shot_ocean','bl')}${image('V2-Ocean','web')}</main>
<section class="warm"><b><i></i>Blender　·　修改色相节点</b><b>网页　·　自动更新后</b></section>
<main>${image('shot_amber','bl')}${image('V2-Amber','web')}</main>
<footer>示例采用同一镜头，左侧为 Blender 材质预览，右侧为浏览器实时渲染。两端环境光不同。</footer>`)
await page.screenshot({path:'evidence/EV_Surface_Pair.png'})
await browser.close()
