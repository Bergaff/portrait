// Separate Worker. No public HTTP endpoint, no client data in Telegram.
async function notify(env,text) {
  if (!env.TELEGRAM_BOT_TOKEN || !/^[1-9]\d+$/.test(env.ADMIN_TELEGRAM_ID)) throw Error('Missing notification settings')
  const result=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'content-type':'application/json'},
    body:JSON.stringify({chat_id:env.ADMIN_TELEGRAM_ID,text:'City Portrait · '+text})
  }).catch(()=>null)
  if (!result?.ok || !(await result.json()).ok) throw Error('Telegram delivery failed')
}

async function probe(path) {
  try {
    const response=await fetch('https://cityportrait.app/'+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)})
    if(!response.ok) return false
    return path ? (await response.json()).status==='healthy' : (await response.text()).includes('id="analyze-btn"')
  } catch { return false }
}

async function monitor(env) {
  const key='alerts:health'
  const [previous,home,api]=await Promise.all([env.STATE.get(key),probe(''),probe('api/health')])
  const down=!home || !api
  if(down && previous!=='down'){
    if(previous!=='pending') return env.STATE.put(key,'pending')
    await notify(env,'Две проверки подряд не прошли. '+(!home?'Не открывается главная страница. ':'')+(!api?'Ошибка проверки API.':''))
    await env.STATE.put(key,'down')
  } else if(!down && previous) {
    if(previous==='down') await notify(env,'Сайт и API снова доступны.')
    await env.STATE.delete(key)
  }
}

async function digest(env,now) {
  const day=new Date(now-86400000).toISOString().slice(0,10)
  const key='alerts:daily:'+day
  if(await env.STATE.get(key)) return
  const row=await env.LEDGER.prepare(`
    SELECT (SELECT previews FROM traffic WHERE day=?1) previews,
      count(*) FILTER(WHERE status='done' AND ref NOT LIKE 'test:%') paid,
      count(*) FILTER(WHERE status='done' AND ref LIKE 'test:%') tests,
      count(*) FILTER(WHERE status='failed') failed,
      count(*) FILTER(WHERE status='running') running
    FROM orders WHERE started>=?1 AND started<date(?1,'+1 day')`).bind(day).first()
  await notify(env,day+' UTC · по дате запуска\nБесплатные обзоры — '+(row.previews||0)+
    '\nГотовые платные разборы — '+row.paid+'\nТестовые — '+row.tests+'\nОшибки — '+row.failed+'\nВ работе — '+row.running)
  await env.STATE.put(key,'sent',{expirationTtl:172800})
}

export default {
  async scheduled({scheduledTime},env,ctx){
    if(!env.ADMIN_TELEGRAM_ID || !env.TELEGRAM_BOT_TOKEN) return
    ctx.waitUntil(monitor(env))
    const time=new Date(scheduledTime)
    if(time.getUTCHours()===0 && time.getUTCMinutes()>=10) ctx.waitUntil(digest(env,scheduledTime))
  },
  async email(message,env,ctx) {
    if(message.to.toLowerCase()!=='support@cityportrait.app' || !env.SUPPORT_FORWARD_TO) {
      message.setReject('Mailbox unavailable')
      return
    }
    await message.forward(env.SUPPORT_FORWARD_TO)
    ctx.waitUntil(notify(env,'Новое письмо на support@cityportrait.app. Проверьте входящие.'))
  }
}
