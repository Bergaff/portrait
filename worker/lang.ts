import type {Env,Lang} from './env'

// English is the default. Internal category keys stay Russian on purpose:
// the browser translates them on display (frontend/js/i18n.js).
export function requestLang(req:Request):Lang {
  const value=req.headers.get('x-lang') || new URL(req.url).searchParams.get('lang')
  return value==='ru' || value==='de' ? value : 'en'
}

export const langNames:Record<Lang,string>={en:'English',de:'German',ru:'Russian'}

/** Instruction for the model. Prompts are Russian, so name the output language explicitly. */
export function writeIn(env:Pick<Env,'UI_LANG'>):string {
  return 'Write the entire answer, including headings, in '+langNames[env.UI_LANG || 'en']+'. Keep names of places and streets unchanged.\n'
}

/** Language of a chat question. Short or ambiguous text falls back to the interface language. */
export function questionLang(text:string,fallback:Lang):Lang {
  const q=text.toLowerCase()
  if(/[а-яё]/.test(q)) return 'ru'
  if(/[äöüß]/.test(q)) return 'de'
  if(/\b(what|which|where|how|is|are|the|there|any|for|does|do|can|this)\b/.test(q)) return 'en'
  if(/\b(ist|sind|gibt|wie|wo|was|welche[rsn]?|der|die|das|und|fehlt|hier|gegend|ruhig|laut|kinder|schulen?|haltestellen?|einkaufen|besichtigung)\b/.test(q)) return 'de'
  return fallback
}

/** True when a reply is clearly not in the requested language: Cyrillic is the reliable sign. */
export function wrongLanguage(text:string,lang:Lang):boolean {
  const letters=text.match(/\p{L}/gu)?.length||0
  const share=(text.match(/[а-яё]/gi)?.length||0)/Math.max(1,letters)
  return letters>0 && (lang==='ru'?share<0.4:share>0.2)
}
