import type {Env} from './env'
import {fail,json} from './http'
import {planStatus} from './auth'

// Account requests go to the owner's Telegram through the sign-in bot.
const kinds:Record<string,string>={
  copy:'Копия данных с сервера',delete:'Удаление аккаунта',withdrawal:'Отказ от договора или возврат',purchase:'Покупка разборов',other:'Вопрос в поддержку'
}

const ownerChats=(env:Env)=>(env.ADMIN_TELEGRAM_ID||'').split(/[,;\s]+/).filter(id=>/^[1-9]\d{0,18}$/.test(id))

/** True when at least one owner chat received the message. */
export async function notifyOwner(env:Env,text:string):Promise<boolean> {
  const token=env.TELEGRAM_BOT_TOKEN?.trim()
  if(!token) return false
  const sent=await Promise.all(ownerChats(env).map(async chat_id=>{
    try {
      const r=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({chat_id,text,link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(8000)})
      return r.ok
    } catch { return false }
  }))
  return sent.some(Boolean)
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
  if(!ownerChats(env).length || !env.TELEGRAM_BOT_TOKEN?.trim()) return fail(503,'Отправка в Telegram пока не настроена. Напишите на support@cityportrait.app.')
  if(!await allowed(user.user_id)) return fail(429,'Вы уже отправили несколько запросов сегодня. Мы ответим на них.')
  let username=''
  try { username=JSON.parse(await env.PORTRAIT_KV.get('acct:'+user.user_id)||'{}').username||'' } catch { /* Google and X accounts have no local profile */ }
  const id=crypto.randomUUID().slice(0,8)
  const lines=['City Portrait · '+kinds[kind],'№ '+id,'Аккаунт: '+user.user_id,
    user.email && 'Почта: '+user.email,username && 'Telegram: @'+username,contact && 'Контакт для ответа: '+contact,
    'Язык: '+(env.UI_LANG||'en'),message && '\n'+message].filter(Boolean).join('\n')
  // Never report success when nobody received the message.
  return await notifyOwner(env,lines)?json({ok:true,id}):fail(502,'Не удалось отправить запрос. Напишите на support@cityportrait.app.')
}
