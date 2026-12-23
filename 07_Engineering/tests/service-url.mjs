import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

export function serviceURL(){
 const root=fileURLToPath(new URL('../../',import.meta.url))
 const config="import tomllib,pathlib;print(tomllib.loads(pathlib.Path('ev.local.toml').read_text('utf-8-sig'))['port'])"
 const port=execFileSync(root+'.venv/Scripts/python.exe',['-c',config],{cwd:root,encoding:'utf8',windowsHide:true}).trim()
 return 'http://127.0.0.1:'+port
}
