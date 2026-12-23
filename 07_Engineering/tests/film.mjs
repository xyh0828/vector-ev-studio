import {browser,page,events,shot,wait,input,click,until,open,check} from './harness.mjs'
import {writeFileSync} from 'node:fs'
try{
 await open()
 await shot('01-Live')
 await input('#panel [data-param=wheelbase]',2.99)
 await until(()=>events.some(m=>m.type==='state'&&m.measured.wheelbase===2.99))
 await page.selectOption('#panel [data-choice=ratio]','10.5')
 await until(()=>events.some(m=>m.type==='state'&&m.measured.ratio===10.5))
 await input('#door',42)
 await until(()=>events.some(m=>m.type==='state'&&Math.abs(m.measured.doorAngle)>20))
 await shot('02-Transfer')
 await click('#renderMovie')
 await until(()=>events.some(m=>m.type==='job'&&m.status==='running'))
 await until(()=>events.some(m=>m.type==='job'&&m.status!=='running'),900)
 const job=events.filter(m=>m.type==='job').at(-1)
 if(job.status!=='done')throw Error(job.message)
 await click('#results')
 await page.waitForFunction(()=>document.querySelector('video')?.videoWidth===3840)
 await shot('09-Movie')
 check()
 writeFileSync('tests/movie.json',JSON.stringify(job,null,2))
}finally{await browser.close()}
