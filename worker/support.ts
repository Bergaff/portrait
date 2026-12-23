import type {Env} from './env'
import {fail,json} from './http'
import {planStatus} from './auth'

// Account requests go to the owner's Telegram through the sign-in bot.
const kinds:Record<string,string>={
  copy:'Копия данных с сервера',delete:'Удаление аккаунта',withdrawal:'Отказ от договора или возврат',purchase:'Покупка разборов',other:'Вопрос в поддержку'
}

export async function supportRequest(env:Env,req:Request,allowed:(id:string)=>Promise<boolean>):Promise<Response> {
  if(req.headers.get('origin')!==new URL(req.url).origin) return fail(403,'Недопустимый источник запроса.')
  const user=await planStatus(env,req)
  if(!user.user_id) return fail(401,'Сеанс истёк. Войдите в аккаунт заново.')
  const body=await req.json().catch(()=>null) as {kind?:unknown;text?:unknown;contact?:unknown}|null
  const kind=typeof body?.kind==='string' && Object.hasOwn(kinds,body.kind)?body.kind:''
  if(!kind) return fail(400,'Выберите тип запроса.')
  const clean=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):''
  const message=clean(body?.text,1500),contact=clean(body?.contact,120)
  if(kind==='other' && !message) return fail(400,'Опишите вопрос.')
  const chats=(env.ADMIN_TELEGRAM_ID||'').split(/[,;\s]+/).filter(id=>/^[1-9]\d{0,18}$/.test(id))
  const token=env.TELEGRAM_BOT_TOKEN?.trim()
  if(!token || !chats.length) return fail(503,'Отправка в Telegram пока не настроена. Напишите на support@cityportrait.app.')
  if(!await allowed(user.user_id)) return fail(429,'Вы уже отправили несколько запросов сегодня. Мы ответим на них.')
  let username=''
  try { username=JSON.parse(await env.PORTRAIT_KV.get('acct:'+user.user_id)||'{}').username||'' } catch { /* Google and X accounts have no local profile */ }
  const id=crypto.randomUUID().slice(0,8)
  const lines=['City Portrait · '+kinds[kind],'№ '+id,'Аккаунт: '+user.user_id,
    user.email && 'Почта: '+user.email,username && 'Telegram: @'+username,contact && 'Контакт для ответа: '+contact,
    'Язык: '+(env.UI_LANG||'en'),message && '\n'+message].filter(Boolean).join('\n')
  const sent=await Promise.all(chats.map(async chat_id=>{
    try {
      const r=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({chat_id,text:lines,link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(8000)})
      return r.ok
    } catch { return false }
  }))
  // Never report success when nobody received the message.
  return sent.some(Boolean)?json({ok:true,id}):fail(502,'Не удалось отправить запрос. Напишите на support@cityportrait.app.')
}
