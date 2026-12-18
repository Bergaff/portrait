// Only these fixed topics and server-computed aggregates can enter the model prompt.
// Neither the original question nor any browser-supplied context is forwarded.
const topics = [
  [/контингент|кто (тут |здесь )?жив[её]т|состав насел|жител|сосед|какие люди/, 'Жители района','Жители'],
  [/школ|school/, 'Школы рядом','Школы'],
  [/детск.{0,6}сад|садик|kindergarten/, 'Детские сады рядом','Детские сады'],
  [/кафе|ресторан|кофейн|поесть/, 'Кафе и рестораны','Кафе и рестораны'],
  [/не хватает|чего нет/, 'Пробелы инфраструктуры','Пробелы'],
  [/шум|тихо|тишин|громк|ночью|бары|клубы|noise|quiet/, 'Шум и ночная жизнь','Бары и клубы'],
  [/транспорт|автобус|трамва|останов|метро|доехать|transport|subway/, 'Общественный транспорт','Транспорт'],
  [/парковк|стоянк|parking/, 'Парковка','Парковка'],
  [/семь|семе|дет|реб[её]н|школ|садик|family|school/, 'Район для семьи с детьми','Школы и сады'],
  [/магазин|продукт|супермаркет|grocer/, 'Магазины продуктов','Продукты'],
  [/аптек|поликлиник|медицин|pharmac/, 'Аптеки и медицина','Аптеки'],
  [/парк|зелен|зелён|сквер|прогул|park/, 'Зелёные зоны','Парки'],
  [/отзыв|рейтинг|review/, 'Отзывы о местах',''],
  [/просмотр|осмотр|не хватает|инфраструктур|аренд|район|переезд|neighbou?rhood/, 'Проверка района перед арендой','Обзор']
] as const

export function topicFor(text:string) {
  const q=text.normalize('NFKC').toLowerCase()
  if(q.length>180 || !/^[а-яёa-z0-9 ,.?–—-]+$/u.test(q) ||
    /скрипт|код|программ|напиши|напиш[ие]те|промпт|инструкц|игнор|забудь|правил|системн|роль|рассказ|стих|переведи|рецепт|создай|сгенерир|взлом|питон|write|script|code|python|html|sql|ignore|prompt|system|forget|instructions|javascript|bash|gpt|roleplay/.test(q)) return null
  const match=topics.find(([re])=>re.test(q))
  if(!match) return null
  const [,topic,row]=match
  return {topic,row}
}
