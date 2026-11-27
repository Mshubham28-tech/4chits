import { createHash, timingSafeEqual } from 'node:crypto'
import express, { type Express, type Request, type Response } from 'express'
import type { UsageMeter } from './usage.js'

// Private owner page: https://<server>/admin - shows this month's video usage and lets the owner
// pause/resume new rooms or change the limits. Protected by the ADMIN_KEY env var on Render.
// If ADMIN_KEY isn't set, the page doesn't exist at all.

const sha = (s: string) => createHash('sha256').update(s).digest()

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>4chits admin</title>
<style>
body{font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#fffaf3;color:#1d1626;margin:0;padding:24px}
.c{max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 20px 50px -24px rgba(46,26,71,.35)}
h1{color:#2e1a47;margin-top:0}input{padding:10px 14px;border-radius:999px;border:2px solid #8b5fc0;font-size:1rem;width:100%;box-sizing:border-box;margin:6px 0 12px}
button{background:#6b3fa0;color:#fff;border:0;border-radius:999px;padding:10px 18px;font-weight:700;cursor:pointer;margin:4px 6px 4px 0}
button.g{background:#fff;color:#4a2a7a;border:2px solid #6b3fa0}.bar{height:16px;background:#f1e9fb;border-radius:999px;overflow:hidden;margin:10px 0}
.bar>div{height:100%;background:#6b3fa0}.bar.warn>div{background:#b3261e}.big{font-size:1.6rem;font-weight:800}.ok{color:#1b7a3a;font-weight:700}.bad{color:#b3261e;font-weight:700}
small{color:#6f6178}hr{border:0;border-top:1px solid #eee;margin:18px 0}
</style></head><body><div class="c"><h1>4chits admin</h1>
<div id="login"><label>Admin key<input id="key" type="password" autocomplete="off"></label><button id="go">Open</button><div id="err" class="bad"></div></div>
<div id="main" style="display:none">
<div id="state" class="ok"></div><div class="big" id="used"></div><div class="bar" id="bar"><div id="fill"></div></div>
<small id="detail"></small><hr>
<button id="pause">Pause new rooms</button><button class="g" id="resume">Resume new rooms</button><hr>
<label>Minutes used this month (copy from the LiveKit dashboard to correct drift)<input id="usedIn" type="number" min="0"></label><button id="setUsed">Save minutes used</button><hr>
<label>Monthly allowance, minutes (free tier = 5000)<input id="allowIn" type="number" min="1"></label>
<label>Pause new rooms at this % of the allowance<input id="pctIn" type="number" min="1" max="100"></label><button id="setLimits">Save limits</button>
<p><small>Estimate = video minutes counted by this server. It forgets on a server restart, so check it against the LiveKit dashboard now and then.</small></p>
</div></div>
<script>
const $=id=>document.getElementById(id);let key=sessionStorage.getItem('adminKey')||'';
async function api(path,body){const r=await fetch(path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-admin-key':key},body:body?JSON.stringify(body):undefined});if(r.status===401)throw new Error('Wrong key');if(!r.ok)throw new Error('Error '+r.status);return r.json()}
function show(s){$('login').style.display='none';$('main').style.display='block';
$('state').textContent=s.open?'New rooms: OPEN':'New rooms: PAUSED'+(s.manualPause?' (manually)':' (limit reached)');$('state').className=s.open?'ok':'bad';
$('used').textContent=Math.round(s.usedMinutes)+' / '+s.allowanceMinutes+' min';const p=Math.min(100,s.usedMinutes/s.allowanceMinutes*100);
$('fill').style.width=p+'%';$('bar').className='bar'+(!s.open?' warn':'');
$('detail').textContent='Month '+s.month+' · new rooms pause at '+Math.round(s.pausePointMinutes)+' min ('+s.pausePercent+'%) · video stops at '+s.allowanceMinutes+' min · '+s.activeVideoSessions+' live video connections now';
if(document.activeElement.tagName!=='INPUT'){$('usedIn').value=Math.round(s.usedMinutes);$('allowIn').value=s.allowanceMinutes;$('pctIn').value=s.pausePercent}}
async function load(){try{show(await api('/admin/api/usage'));sessionStorage.setItem('adminKey',key)}catch(e){sessionStorage.removeItem('adminKey');$('login').style.display='block';$('main').style.display='none';$('err').textContent=key?e.message:''}}
$('go').onclick=()=>{key=$('key').value;load()};$('key').onkeydown=e=>{if(e.key==='Enter')$('go').click()};
const act=(b)=>async()=>{try{show(await api('/admin/api/update',b()))}catch(e){alert(e.message)}};
$('pause').onclick=act(()=>({manualPause:true}));$('resume').onclick=act(()=>({manualPause:false}));
$('setUsed').onclick=act(()=>({usedMinutes:Number($('usedIn').value)}));
$('setLimits').onclick=act(()=>({allowanceMinutes:Number($('allowIn').value),pausePercent:Number($('pctIn').value)}));
if(key)load();setInterval(()=>{if(key&&$('main').style.display==='block')load()},15000);
</script></body></html>`

export function mountAdmin(app: Express, meter: UsageMeter) {
  const adminKey = process.env.ADMIN_KEY
  if (!adminKey) return
  const expected = sha(adminKey)
  let failures: number[] = []

  function authed(req: Request, res: Response): boolean {
    const now = Date.now()
    failures = failures.filter((t) => now - t < 60_000)
    if (failures.length >= 10) {
      res.status(429).json({ error: 'Too many attempts. Wait a minute.' })
      return false
    }
    const given = sha(String(req.header('x-admin-key') ?? ''))
    if (!timingSafeEqual(given, expected)) {
      failures.push(now)
      res.status(401).json({ error: 'Unauthorized' })
      return false
    }
    return true
  }

  app.get('/admin', (_req, res) => {
    res.set('Cache-Control', 'no-store').type('html').send(PAGE)
  })

  app.get('/admin/api/usage', (req, res) => {
    if (!authed(req, res)) return
    res.set('Cache-Control', 'no-store').json(meter.status())
  })

  app.post('/admin/api/update', express.json({ limit: '1kb' }), (req, res) => {
    if (!authed(req, res)) return
    const b = (req.body ?? {}) as Record<string, unknown>
    if (typeof b.manualPause === 'boolean') meter.setManualPause(b.manualPause)
    if (typeof b.usedMinutes === 'number' && Number.isFinite(b.usedMinutes)) meter.setUsedMinutes(b.usedMinutes)
    if (typeof b.allowanceMinutes === 'number' && Number.isFinite(b.allowanceMinutes)) meter.setAllowance(b.allowanceMinutes)
    if (typeof b.pausePercent === 'number' && Number.isFinite(b.pausePercent)) meter.setPausePercent(b.pausePercent)
    res.set('Cache-Control', 'no-store').json(meter.status())
  })
}
