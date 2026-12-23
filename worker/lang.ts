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
  if(letters>0 && (lang==='ru'?share<0.4:share>0.2)) return true
  if(lang==='ru') return false
  // English and German share an alphabet, so compare their most common words.
  const count=(words:RegExp)=>text.match(words)?.length||0
  const de=count(/\b(der|die|das|und|ist|nicht|mit|sie|ein|eine)\b/gi), en=count(/\b(the|and|is|of|to|with|you|are|for)\b/gi)
  return lang==='de' ? en>de : de>en
}

/** Category keys are Russian inside the app. Models copy them into answers, so name them in the reader's language. */
const categoryNames:Record<string,[en:string,de:string]>={
  Еда:['cafes and restaurants','Cafés und Restaurants'],Здоровье:['health','Gesundheit'],Шопинг:['shops','Geschäfte'],
  Красота:['beauty','Schönheit'],Спорт:['sports','Sport'],Образование:['education','Bildung'],Досуг:['leisure','Freizeit'],
  Авто:['car services and parking lots','Autodienste und Parkplätze'],Финансы:['banks and ATMs','Banken und Geldautomaten'],
  Услуги:['services','Dienstleistungen'],Госучреждения:['government offices','Behörden'],Другое:['other','Sonstiges'],
}
const categoryName=(key:string,lang:Lang)=>lang==='ru' ? key==='Авто'?'автосервисы и парковки':key : categoryNames[key]?.[lang==='de'?1:0] ?? key
export function namedCategories(counts:Record<string,number>,lang:Lang):Record<string,number> {
  return Object.fromEntries(Object.entries(counts).map(([k,n])=>[categoryName(k,lang),n]))
}
export function withoutRussianLabels(text:string,lang:Lang):string {
  if(lang==='ru') return text
  const keys=Object.keys(categoryNames).join('|')
  return text.replace(new RegExp(`\\s*\\((?:${keys})(?:,\\s*(?:${keys}))*\\)`,'g'),'')
    .replace(new RegExp(`(?<!\\p{L})(${keys})(?!\\p{L})`,'gu'),k=>categoryName(k,lang))
}
