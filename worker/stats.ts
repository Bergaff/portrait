import type {Env,Lang} from './env'
import type {Ledger} from './budget'

// Counters for the admin page. No user id, IP address or device data is stored.
const KEEP_DAYS=90

async function withTables(db:Ledger,write:()=>Promise<unknown>) {
  try { await write() } catch {
    await db.prepare('CREATE TABLE IF NOT EXISTS lang_stats(day TEXT NOT NULL, kind TEXT NOT NULL, lang TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day,kind,lang))').run()
    await db.prepare('CREATE TABLE IF NOT EXISTS chat_questions(day TEXT NOT NULL, question TEXT NOT NULL, lang TEXT NOT NULL, topic TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day,question))').run()
    await write()
  }
}

/** ui = interface language, browser = browser language, switch = manual change, preview and report = analyses. */
export async function countLang(env:Env,kind:'ui'|'browser'|'switch'|'preview'|'report',lang:string) {
  const db=env.LEDGER
  if(!db) return
  try {
    await withTables(db,()=>db.prepare(`INSERT INTO lang_stats(day,kind,lang,n) VALUES(date('now'),?,?,1)
      ON CONFLICT(day,kind,lang) DO UPDATE SET n=n+1`).bind(kind,lang).run())
  } catch { /* statistics must not break the site */ }
}

// The page calls this once per load and after a manual language change.
export async function visit(env:Env,req:Request):Promise<Response> {
  if(req.headers.get('origin')===new URL(req.url).origin) {
    const lang=env.UI_LANG||'en'
    const switched=new URL(req.url).searchParams.has('switch')
    await countLang(env,switched?'switch':'ui',lang)
    const browser=(req.headers.get('accept-language')||'').trim().toLowerCase().match(/^[a-z]{2,3}(?=$|[-,;])/)?.[0]
    if(!switched && browser) await countLang(env,'browser',browser)
  }
  return new Response(null,{status:204})
}

/** Contacts and long numbers are removed: only the subject of the question matters. */
export function cleanQuestion(text:string) {
  return text.normalize('NFKC').replace(/\S+@\S+|https?:\/\/\S+|(?<!\S)@\w+/g,'[…]').replace(/\+?\d[\d\s().-]{4,}\d/g,'[…]')
    .replace(/\s+/g,' ').trim().slice(0,200)
}
/** topic is empty when the chat refused to answer. */
export async function logQuestion(env:Env,text:string,lang:Lang,topic:string) {
  const db=env.LEDGER, question=cleanQuestion(text)
  if(!db || !question) return
  try {
    await withTables(db,()=>db.prepare(`INSERT INTO chat_questions(day,question,lang,topic,n) VALUES(date('now'),?,?,?,1)
      ON CONFLICT(day,question) DO UPDATE SET n=n+1`).bind(question,lang,topic).run())
    await db.prepare(`DELETE FROM chat_questions WHERE day<date('now','-${KEEP_DAYS} days')`).run()
  } catch { /* statistics must not break the chat */ }
}

export async function usageStats(db:Ledger) {
  const read=async(sql:string)=>{ try { return (await db.prepare(sql).all()).results } catch { return [] } }
  const recent="WHERE day>=date('now','-29 days')"
  const [langs,topics,questions]=await Promise.all([
    read(`SELECT kind,lang,sum(n) n FROM lang_stats ${recent} GROUP BY kind,lang ORDER BY n DESC`),
    read(`SELECT topic,sum(n) n FROM chat_questions ${recent} GROUP BY topic ORDER BY n DESC`),
    read(`SELECT question,lang,topic,sum(n) n,max(day) day FROM chat_questions ${recent} GROUP BY question ORDER BY n DESC,day DESC LIMIT 100`)
  ])
  return {langs,topics,questions}
}
