import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
import {writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('../../',import.meta.url)))
const edge=process.argv.includes('edge')
const browser=await chromium.launch({headless:true,executablePath:edge?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--no-first-run']})
const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true,acceptDownloads:true})
const errors=[],net=[],checks=[]
const wait=t=>page.waitForTimeout(t)
const snap=async(name)=>{await wait(870);await page.screenshot({path:'05_Render/Web/'+name+'.png',timeout:20000});console.log(name,await page.innerText('#stats'),await page.innerText('#fps'))}
const test=(condition,name)=>{assert.ok(condition,name);checks.push(name)}
const click=sel=>page.locator(sel).first().click()
const txt=sel=>page.locator(sel).first().innerText()
const input=(sel,x)=>page.locator(sel).first().evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},x)
const select=(sel,x)=>page.selectOption(sel,String(x))
const menu=(id,key)=>click('#'+id).then(()=>click('[data-do="'+key+'"]'))
const mode=x=>menu('modeName',x)
page.setDefaultTimeout(9000)
page.on('pageerror',e=>{console.error(e);errors.push(String(e))})
page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,380))})
page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())})
try{
 await page.goto(new URL('../EV_DigitalTwin.html',import.meta.url).href)
 await page.waitForSelector('#loading',{state:'detached',timeout:18000})
 test(await page.locator('#sr-title').isVisible(),'打开即进入展厅')
 await click('[data-area=engine]')
 const renderer=await page.evaluate(()=>{const g=document.querySelector('canvas').getContext('webgl2');return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)})
 console.log(renderer,browser.version())
 await snap(edge?'Edge':'01-Exterior')
 test(await page.locator('.branch.l0').count()===13,'13 个系统')
 if(process.argv.includes('smoke')){
    for(const i of [1,4,5,10,11,13]){await mode(i);await snap('check'+i)}
    console.log('errors',errors,net)
    process.exitCode=errors.length?1:0
 }else{
    test(errors.length===0&&net.length===0,'离线加载')
    if(edge){
       await click('#tour')
       const chapters=[]
       for(let i=0;i<11;i++){
          await page.waitForFunction(n=>document.getElementById('chap')?.value===String(n),i,{timeout:12000})
          await wait(480)
          chapters.push(await page.locator('#chap option:checked').innerText())
          test(await page.locator('#viewport canvas').count()===1,'单一画布 '+i)
       }
       await page.waitForSelector('#chap',{state:'detached',timeout:11500})
       test((await txt('#modeName')).includes('整车外观'),'完整自动讲解复原')
       test(net.length===0&&errors.length===0,'Edge 离线全程无联网请求及脚本错误')
       writeFileSync('04_Simulation/Tests/edge.json',JSON.stringify({date:new Date(),browser:browser.version(),renderer,chapters,checks,errors,net},null,2))
       console.log('PASS Edge',chapters)
    }else{

    const downloads={}
    async function file(key,f){
       const [d]=await Promise.all([page.waitForEvent('download'),f()])
       const path='work/'+d.suggestedFilename()
       await d.saveAs(path)
       const buf=readFileSync(path)
       downloads[key]={file:d.suggestedFilename(),bytes:buf.length}
       test(buf.length>50,key+' 文件非空')
       return buf
    }
    const runMode=async(i,name)=>{await mode(i);await snap(name)}
    const param=(key,x)=>input('#panel [data-param="'+key+'"]',x)
    const chooser=(key,x)=>select('#panel [data-choice="'+key+'"]',x)
    const metrics=async()=>await txt('#summary')
    const perf={}
    async function benchmark(k){
      await wait(890)
      perf[k]=await page.evaluate(async()=>{
        const frames=[]
        await new Promise(done=>{const tick=t=>{frames.push(t);if(t-frames[0]>=3000)done();else requestAnimationFrame(tick)};requestAnimationFrame(tick)})
        const times=frames.slice(1).map((t,i)=>t-frames[i]).sort((a,b)=>a-b)
        return {frames:times.length,fps:+(times.length*1000/(frames.at(-1)-frames[0])).toFixed(2),p95ms:+times[Math.floor(times.length*.95)].toFixed(2),stats:document.querySelector('#stats').textContent}
      })
      console.log(k,perf[k])
    }
    const checkLabels=async pattern=>test(pattern.test(await txt('#labels')),'标注 '+pattern)
    if(!process.argv.includes('tail')){
    await click('#play');await benchmark('exterior');await click('#play')
    await click('#doors');await snap('02-Doors');await input('#door',25);await click('#doors')
    await click('#v1');await snap('03-Xray');await click('#orbit');await benchmark('xray');await click('#home')
    await click('#v2');await snap('04-Structure')
    await click('#v3');await snap('05-Chassis')
    await click('#v4');await snap('06-Battery')
    await input('#separate',65);await snap('07-Pack');await checkLabels(/模组/)
    await click('#implode');await click('#module');await snap('08-Module')
    await click('#cell');await wait(640);test((await txt('#part')).includes('方形电芯'),'单体电芯选择')
    await click('#target')
    const alpha=await file('alpha',()=>menu('export','alpha'))
    test(alpha.readUint32BE(16)===2160&&alpha[25]===6,'2160 px RGBA')
    await click('#solo');await click('#showWorking');await click('#v5');await click('#motor');await snap('09-Edrive')
    await click('#solo');await click('#gears');await click('#play');await snap('10-Gears');await click('#play')
    await click('#backAll')
    await menu('more',6);await input('#turn',400);await select('#bump','single');await snap('11-Steering')
    for(const v of ['both','roll','']){await select('#bump',v);await wait(100)}
    await click('#play')
    await runMode(7,'12-Thermal');await runMode(8,'13-HV');await runMode(9,'14-Cabin')
    await click('#v10');await snap('15-Exploded');await checkLabels(/动力电池/)
    await input('#separate',100);await wait(700);await click('#implode');await wait(620)
    test(await page.locator('#labels span').count()===0,'拆解复位清除引导线')
    await select('#preset',6);await snap('16-Regen')
    test((await txt('#runstatus')).includes('回收'),'下坡回收')
    await select('#preset',12);await snap('17-Charging')
    test((await txt('#runstatus')).includes('充电'),'直流充电')
    await click('#reset')
    await click('[data-tab="drive"]');await param('target',72);await snap('18-Drive')
    test((await metrics()).includes('4911 rpm')&&(await metrics()).includes('545.7 rpm'),'72 km/h 转速')
    await click('#play');await click('#v13')
    for(const axis of [0,1,2]){await select('#axis',axis);await input('#cut',50);await click('#flip');await click('#flip')}
    await snap('19-Cut');await benchmark('section');await click('#uncut')
    for(const i of [1,2,3,4,5,6,7,0]){await menu('cammenu',i);await wait(570);if(i===7)await snap('20-Driver')}
    await click('#ortho');test(await page.locator('#ortho.on').count()===1,'正交投影');await click('#ortho')
    await click('#home');await wait(740)
    const canvas=page.locator('#viewport canvas'),rect=await canvas.boundingBox()
    const point=async(x,y,dbl=false)=>{const position={x:rect.width*x,y:rect.height*y};if(dbl)await canvas.dblclick({position});else await canvas.click({position})}
    await point(.5,.45)
    test(await page.locator('.chosen').count()===1,'视口拾取联动树')
    await point(.5,.45,true);await wait(580);await click('#seeAll');await wait(700)
    for(const [k,rx,n] of [['distance',/mm/,2],['angle',/°/,3],['box',/×/,1],['coords',/，/,1],['size',/2950 mm/,0]]){
      await menu('ruler',k)
      for(const pt of [[.38,.44],[.56,.45],[.47,.53]].slice(0,n))await point(...pt)
      await checkLabels(rx)
    }
    await snap('21-Measure');await menu('ruler','clear')
    await click('#home');await click('#collapseTree')
    await click('[data-node=Exterior] .toggle')
    await click('[data-node=Exterior] .eye');test(await page.locator('.muted[data-node=Exterior]').count()===1,'隐藏系统')
    await click('[data-node=Exterior] .eye')
    await select('#sys','Exterior');await input('#opacity',22)
    test((await txt('#opacityLabel'))==='22%','透明度')
    await page.fill('#query','F_Gear_1');await click('[data-node=F_Gear_1] .bname')
    test((await txt('#part')).includes('F_Gear_1'),'搜索及零件说明')
    await click('#clearQuery');await click('#seeAll');await click('#reset')
    await click('[data-panel=spec]')
    for(const [k,x] of Object.entries({wheelbase:3.01,trackF:1.59,trackR:1.66,clearance:.17,radius:.33,front:175,rear:240,capacity:98}))await param(k,x)
    await chooser('ratio',10.5);await chooser('layout','dual');await chooser('modules',8)
    test((await txt('#specs')).includes('144S1P')&&(await txt('#specs')).includes('415 kW'),'8 模组与双电机功率')
    await menu('ruler','size');await checkLabels(/3010 mm/);await checkLabels(/1590 mm/);await checkLabels(/1660 mm/)
    await click('#v4');await snap('22-Design')
    await click('#resetP');await click('[data-panel=run]')
    await click('[data-drive=drive]')
    for(const [k,x] of Object.entries({throttle:50,brake:5,steering:120,load:240,grade:2,soc:85,split:33,regen:90,ambient:32,flow:23,fan:77}))await param(k,x)
    await page.locator('#panel details').evaluateAll(ds=>ds.forEach(d=>d.open=true))
    await click('#pump');await click('#pump')
    await click('#play');await wait(480);await click('#play');test(parseFloat(await txt('#metrics strong'))===0,'双踏板下制动优先')
    await param('brake',0);await click('#play');await wait(520);await click('#play')
    test(parseFloat(await txt('#metrics strong'))>0,'释放制动后积分起步')
    await click('[data-drive=charge]');await param('charge',170);await click('[data-drive=speed]')
    await click('#slow');await click('#slow');await select('#rate','5×');await select('#span',120)
    await click('#chartsToggle');await click('#chartsToggle')
    for(const k of await page.locator('.chart').first().locator('option').evaluateAll(os=>os.map(o=>o.value))){
       await page.locator('.chart select').first().selectOption(k);await wait(36)
       test(!/NaN|undefined/.test(await txt('.chart')),'曲线 '+k)
    }
    await page.locator('.chart select').first().selectOption('speed')
    }
    for(let i=1;i<17;i++){await select('#preset',i);await wait(125);test((await txt('#runstatus')).includes('运行'),'预设 '+i)}
    await click('#rewind');await click('#tour');await click('#hold');await click('#hold');await click('#next');await click('#prev')
    for(let i=1;i<=10;i++){await select('#chap',i);await wait(110);if(i===6)await snap('23-Tour')}
    await click('#stop')
    await click('#settings');await click('#dim');await click('#grid');await click('#closeModal')
    await click('#leftToggle');await click('#rightToggle');await click('#focus');await click('#focus')
    await click('#reset');await click('#full');await wait(540)
    test(await page.evaluate(()=>!!document.fullscreenElement),'全屏');await click('#full')
    await click('[data-tab=compare]');await wait(900);await snap('24-Compare')
    await click('#configB summary')
    const before=await txt('#metricsCompare')
    await input('#configB [data-param=rear]',255);await wait(400)
    test((await txt('#metricsCompare'))!==before,'B 方案对比联动')
    await click('#applyB')
    await click('[data-tab=compare]');await click('#applyA')
    await click('[data-tab=cycle]');await click('#cycleWLTC');await input('#cycleSeek',482);await snap('25-WLTC')
    test((await txt('#cycleName')).includes('WLTC'),'WLTC')
    await click('#cycleCLTC');await snap('26-CLTC');test((await txt('#cycleName')).includes('CLTC'),'CLTC')
    const cycle=await file('cycle',()=>click('#cycleExport'));test(cycle.toString().trim().split('\n').length===1802,'工况 CSV 1801 点')
    const csv=async str=>{await page.setInputFiles('#cycleFile',{name:'profile.csv',mimeType:'text/csv',buffer:Buffer.from(str)});await wait(400)}
    await csv('0,0\n0,18\n');test((await txt('#cycleError')).length>0,'拒绝重复时间')
    await csv('0,0\n30,60\n60,0\n');test(!(await txt('#cycleError')),'自定义 CSV 导入')
    await click('#closeModal');await click('#reset');await select('#preset',2);await wait(1450);if((await txt('#runstatus')).includes('运行'))await click('#play')
    await input('#time',4);await click('#play');await wait(440);await click('#play')
    for(const k of ['csv','json','png','svg']){
      const buf=await file(k,()=>menu('export',k))
      if(k==='csv')downloads.t=Number(buf.toString().trim().split('\n').at(-1).split(',')[0])
      if(k==='json')test(JSON.parse(buf.toString()).state.t===downloads.t,'CSV 和 JSON 末时刻一致')
      if(k==='png')test(buf.readUInt32BE(16)===2160,'高清 PNG 宽度')
      if(k==='svg')test(!buf.includes('NaN')&&buf.includes('<path'),'有效曲线 SVG')
    }
    await file('topShot',()=>click('#shot'))
    await page.evaluate(()=>{window.print=()=>document.body.dataset.print='requested'})
    await menu('export','print');await page.waitForSelector('body[data-print=requested]')
    await page.pdf({path:'work/technical.pdf',format:'A4',printBackground:true})
    test(readFileSync('work/technical.pdf').length>20000,'打印报告实测 PDF')
    await click('#reset')
    await page.setViewportSize({width:2560,height:1440});await snap('27-QHD');await click('#play');await benchmark('QHD')
    await click('#v10');await benchmark('explodedQHD')
    test(net.length===0&&errors.length===0,'全程无联网请求及脚本错误')
    if(!process.argv.includes('tail'))writeFileSync('04_Simulation/Tests/browser.json',JSON.stringify({date:new Date(),browser:browser.version(),renderer,checks,net,errors,perf,downloads},null,2))
    console.log('PASS',checks.length)

    }
 }
}finally{await browser.close()}
