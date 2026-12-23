import type {Env,Lang} from './env'

// English is the default. Internal category keys stay Russian on purpose:
// the browser translates them on display (frontend/js/i18n.js).
export function requestLang(req:Request):Lang {
  const value=req.headers.get('x-lang') || new URL(req.url).searchParams.get('lang')
  return value==='ru' || value==='de' ? value : 'en'
}

const names:Record<Lang,string>={en:'English',de:'German',ru:'Russian'}

/** Instruction for the model. Prompts are Russian, so name the output language explicitly. */
export function writeIn(env:Pick<Env,'UI_LANG'>):string {
  return 'Write the entire answer, including headings, in '+names[env.UI_LANG || 'en']+'. Keep names of places and streets unchanged.\n'
}
