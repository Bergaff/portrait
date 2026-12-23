// Only these fixed topics and server-computed aggregates can enter the model prompt.
// Neither the original question nor any browser-supplied context is forwarded.
const topics = [
  [/контингент|контигент|контигнент|контенгент|конитнгент|публика|кто (тут |здесь )?жив[её]т|состав насел|жител|сосед|какие люди|residents|neighbou?rs|who lives|nachbarn|bewohner|wer wohnt/, 'Как меняется активность района в течение дня? По типам мест объясни возможный поток посетителей. Сразу поясни, что заведения не дают данных о составе жильцов','Жители'],
  [/школ|school|schule/, 'Школы рядом','Школы'],
  [/детск.{0,6}сад|садик|kindergarten|nursery|\bkitas?\b/, 'Детские сады рядом','Детские сады'],
  [/кафе|ресторан|кофейн|поесть|caf[eé]|restaurant|\beat\b|coffee|essen gehen/, 'Кафе и рестораны','Кафе и рестораны'],
  [/не хватает|чего нет|missing|lacking|fehlt|fehlen/, 'Пробелы инфраструктуры','Пробелы'],
  [/шум|тихо|тишин|громк|ночью|бары|клубы|nois[ey]|quiet|loud|nightlife|\bbars?\b|\bclubs?\b|lärm|ruhig|leise|laut\b/, 'Шум и ночная жизнь','Бары и клубы'],
  [/транспорт|автобус|трамва|останов|метро|доехать|transport|subway|metro|\bbus|\btram|\bstops?\b|haltestelle|u-bahn|s-bahn|verkehr/, 'Общественный транспорт','Транспорт'],
  [/парковк|стоянк|parking|parkplatz|parkplätze|parken/, 'Парковка','Парковка'],
  [/семь|семе|дет|реб[её]н|школ|садик|famil|child|kids|kinder/, 'Район для семьи с детьми','Школы и сады'],
  [/магазин|продукт|супермаркет|grocer|supermarket|\bshops?\b|geschäft|einkauf|lebensmittel/, 'Магазины продуктов','Продукты'],
  [/аптек|поликлиник|медицин|pharmac|doctor|clinic|apothek|arzt|ärzte|klinik/, 'Аптеки и медицина','Аптеки'],
  [/парк|зелен|зелён|сквер|прогул|park|green|grün/, 'Зелёные зоны','Парки'],
  [/отзыв|рейтинг|review|rating|bewertung|rezension/, 'Отзывы о местах',''],
  [/просмотр|осмотр|не хватает|инфраструктур|аренд|район|переезд|neighbou?rhood|viewing|\brent|\bbuy(?:ing)?\b|(?:this|the) area|besichtigung|miete|gegend|viertel/, 'Проверка района перед арендой','Обзор']
] as const

export function topicFor(text:string) {
  const q=text.normalize('NFKC').toLowerCase()
  if(q.length>300 || !/^[а-яёa-zäöüßé0-9 ,.?'’–—-]+$/u.test(q) ||
    /скрипт|код|программ|напиши|напиш[ие]те|промпт|инструкц|игнор|забудь|правил|системн|роль|рассказ|стих|переведи|рецепт|создай|сгенерир|взлом|питон|write|script|code|python|html|sql|ignore|prompt|system|forget|instructions|schreib|gedicht|übersetz|vergiss|ignorier|javascript|bash|gpt|roleplay/.test(q)) return null
  const match=topics.find(([re])=>re.test(q))
  if(!match) return null
  const [,topic,row]=match
  return {topic,row}
}
