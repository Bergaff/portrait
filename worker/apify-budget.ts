import type {Ledger} from './budget'

// Amounts are integer US cents. Never use estimated cost per result to authorize a run.
export async function prepareSpend(db:Ledger) {
  await db.prepare('CREATE TABLE IF NOT EXISTS apify_cap(id INTEGER PRIMARY KEY CHECK(id=1), cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 10000))').run()
  await db.prepare('CREATE TABLE IF NOT EXISTS apify_holds(run TEXT PRIMARY KEY, day TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100))').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS apify_day ON apify_holds(day)').run()
}
const cap="min(daily*100,COALESCE((SELECT cents FROM apify_cap WHERE id=1),daily*100))"
// Keep the full hold until UTC midnight even for failed or unfinished runs.
// Include pre-upgrade runs today conservatively. New requests without a hold
// cannot start an actor. A provider overrun stops further starts for the day.
const spent=`COALESCE((SELECT sum(cents) FROM apify_holds WHERE day=date('now')),0)
  + 100*(SELECT count(*) FROM orders o WHERE started>=date('now') AND cached=0
    AND (status IN ('failed','done') OR ai IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM apify_holds h WHERE h.run=o.run))`
const over=`EXISTS(SELECT 1 FROM apify_holds h JOIN orders o ON h.run=o.run
  WHERE h.day=date('now') AND o.actor_usd>h.cents/100.0)`
export async function spendStatus(db:Ledger) {
  return db.prepare(`SELECT ${cap} cap,${spent} reserved,${over} stopped,
    (SELECT cents FROM apify_cap WHERE id=1) configured FROM limits_config WHERE id=1`).first()
}
export async function reserveActor(db:Ledger,run:string,cents:number) {
  // A single conditional insert serializes concurrent starts across Workers.
  const r=await db.prepare(`INSERT INTO apify_holds(run,day,cents)
    SELECT ?,date('now'),? FROM limits_config WHERE id=1 AND ${spent}+?<=${cap}
    AND NOT ${over} AND EXISTS(SELECT 1 FROM orders WHERE run=? AND status='running' AND ai IS NULL)`)
    .bind(run,cents,cents,run).run()
  return r.meta.changes===1
}
export async function releaseUnstarted(db:Ledger,run:string,test:boolean) {
  const guard=" WHERE run=? AND status='running' AND ai IS NULL AND NOT EXISTS(SELECT 1 FROM apify_holds WHERE run=?)"
  await db.prepare((test?'DELETE FROM orders':"UPDATE orders SET status='ready',started=NULL,area=NULL,run=NULL")+guard).bind(run,run).run()
}
