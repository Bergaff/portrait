/**
 * Демо-данные для локального предпросмотра и скриншотов.
 *
 * Включаются только при DEMO_ANALYSIS=true (есть в wrangler.local.toml) и
 * только если не задан ключ Google Places. В проде переменной нет —
 * никакого «фейкового Бали» в реальном ответе не появится.
 *
 * Полезно ещё и как фикстура для тестов: статусы закрытых мест, рейтинги,
 * «высокий рейтинг без толпы» и туристические ловушки.
 */

import type { NormalizedPlace } from './places'

const UBUD = { lat: -8.5069, lon: 115.2625 }

/**
 * Демо-данные появляются только когда область накрывает Убуд. Раньше они
 * подставлялись при любом выделении, и проверка «считаются ли районы»
 * врала: человек выделял Минск и видел «Убуд» с балiйскими кафе.
 */
function nearUbud(lat: number, lon: number): boolean {
  return Math.abs(lat - UBUD.lat) < 0.08 && Math.abs(lon - UBUD.lon) < 0.08
}

const FIXTURE: {
  name: string
  type: string
  category: string
  rating: number
  reviews: number
  status: NormalizedPlace['status']
  open?: boolean
}[] = [
  { name: 'Warung Babi Guling Ibu Oka', type: 'restaurant', category: 'Ресторан', rating: 4.3, reviews: 1840, status: 'OPERATIONAL', open: true },
  { name: 'Locavore NXT', type: 'restaurant', category: 'Ресторан', rating: 4.8, reviews: 620, status: 'OPERATIONAL', open: true },
  { name: 'Ubud Coffee Roastery', type: 'coffee_shop', category: 'Кофейня', rating: 4.6, reviews: 210, status: 'OPERATIONAL', open: true },
  { name: 'Seniman Coffee Studio', type: 'coffee_shop', category: 'Кофейня', rating: 4.5, reviews: 980, status: 'OPERATIONAL', open: true },
  { name: 'Clear Café', type: 'cafe', category: 'Кафе', rating: 4.4, reviews: 2400, status: 'OPERATIONAL', open: true },
  { name: 'Bali Buda', type: 'health_food_store', category: 'Магазин', rating: 4.5, reviews: 720, status: 'OPERATIONAL', open: true },
  { name: 'Monkey Forest Cafe', type: 'cafe', category: 'Кафе', rating: 3.6, reviews: 4100, status: 'OPERATIONAL', open: false },
  { name: 'Warung Bu Mangku', type: 'restaurant', category: 'Ресторан', rating: 4.9, reviews: 140, status: 'OPERATIONAL', open: true },
  { name: 'Sunrise Yoga Shala', type: 'yoga_studio', category: 'Йога', rating: 4.8, reviews: 96, status: 'OPERATIONAL', open: true },
  { name: 'Radiantly Alive Yoga', type: 'yoga_studio', category: 'Йога', rating: 4.7, reviews: 540, status: 'OPERATIONAL', open: true },
  { name: 'Taksu Spa', type: 'spa', category: 'Спа', rating: 4.6, reviews: 310, status: 'CLOSED_TEMPORARILY', open: false },
  { name: 'Karsa Spa', type: 'spa', category: 'Спа', rating: 4.9, reviews: 270, status: 'OPERATIONAL', open: true },
  { name: 'Sacred Rice Spa', type: 'spa', category: 'Спа', rating: 4.2, reviews: 88, status: 'CLOSED_PERMANENTLY', open: false },
  { name: 'Studio Perancangan Bali', type: 'coworking_space', category: 'Коворкинг', rating: 4.4, reviews: 62, status: 'OPERATIONAL', open: true },
  { name: 'Guardian Pharmacy Ubud', type: 'pharmacy', category: 'Аптека', rating: 4.0, reviews: 190, status: 'OPERATIONAL', open: true },
  { name: 'Ubud Clinic', type: 'medical_clinic', category: 'Клиника', rating: 4.1, reviews: 240, status: 'OPERATIONAL', open: true },
  { name: 'Bintang Supermarket Ubud', type: 'supermarket', category: 'Супермаркет', rating: 4.2, reviews: 3100, status: 'OPERATIONAL', open: true },
  { name: 'Coco Mart Ubud', type: 'convenience_store', category: 'Магазин у дома', rating: 4.0, reviews: 860, status: 'OPERATIONAL', open: true },
  { name: 'Ubud Market', type: 'tourist_attraction', category: 'Рынок', rating: 4.1, reviews: 12000, status: 'OPERATIONAL', open: true },
  { name: 'Museum Puri Lukisan', type: 'museum', category: 'Музей', rating: 4.4, reviews: 960, status: 'OPERATIONAL', open: true },
  { name: 'Bali Treasures Drum Factory', type: 'gift_shop', category: 'Сувениры', rating: 4.6, reviews: 130, status: 'OPERATIONAL', open: true },
  { name: 'Pondok Pekak Library', type: 'library', category: 'Библиотека', rating: 5.0, reviews: 42, status: 'OPERATIONAL', open: true },
  { name: 'Ubud Fitness Center', type: 'gym', category: 'Фитнес', rating: 4.3, reviews: 75, status: 'OPERATIONAL', open: true },
  { name: 'Bali Eco Deli', type: 'cafe', category: 'Кафе', rating: 4.5, reviews: 340, status: 'CLOSED_PERMANENTLY', open: false },
  { name: 'Alchemy Ubud', type: 'restaurant', category: 'Вегетарианский', rating: 4.6, reviews: 1250, status: 'OPERATIONAL', open: true },
  { name: 'Downshift Coffee', type: 'coffee_shop', category: 'Кофейня', rating: 4.6, reviews: 180, status: 'OPERATIONAL', open: true },
  { name: 'Murni’s Warung', type: 'restaurant', category: 'Ресторан', rating: 4.4, reviews: 2200, status: 'OPERATIONAL', open: true },
  { name: 'Bridges Bali', type: 'restaurant', category: 'Ресторан', rating: 4.7, reviews: 780, status: 'OPERATIONAL', open: true },
  { name: 'Threads of Life', type: 'clothing_store', category: 'Магазин одежды', rating: 4.5, reviews: 210, status: 'OPERATIONAL', open: true },
  { name: 'Kou Cuisine', type: 'gift_shop', category: 'Сувениры', rating: 4.7, reviews: 140, status: 'OPERATIONAL', open: true },
  { name: 'Nomad Ubud', type: 'cafe', category: 'Кафе', rating: 4.2, reviews: 900, status: 'OPERATIONAL', open: true },
  { name: 'The Yoga Barn', type: 'yoga_studio', category: 'Йога', rating: 4.5, reviews: 2100, status: 'OPERATIONAL', open: true },
  { name: 'Bali Botanica Day Spa', type: 'spa', category: 'Спа', rating: 4.8, reviews: 620, status: 'OPERATIONAL', open: true },
  { name: 'Ubud Sari Health Resort', type: 'spa', category: 'Спа', rating: 4.4, reviews: 430, status: 'OPERATIONAL', open: true },
  { name: 'Gianyar Police Station', type: 'police', category: 'Полиция', rating: 4.0, reviews: 120, status: 'OPERATIONAL', open: true },
  { name: 'Ubud Post Office', type: 'post_office', category: 'Почта', rating: 4.1, reviews: 260, status: 'OPERATIONAL', open: false },
  { name: 'Scooter Rental Ubud', type: 'car_rental', category: 'Прокат', rating: 4.4, reviews: 180, status: 'OPERATIONAL', open: true },
  { name: 'Bemo Corner Cafe', type: 'cafe', category: 'Кафе', rating: 3.8, reviews: 540, status: 'CLOSED_TEMPORARILY', open: false },
  { name: 'Ubud Palace', type: 'tourist_attraction', category: 'Достопримечательность', rating: 4.3, reviews: 6800, status: 'OPERATIONAL', open: true },
]

export function demoPlaces(seedOffset = 0): NormalizedPlace[] {
  return FIXTURE.map((f, i) => {
    const angle = (i / FIXTURE.length) * Math.PI * 2
    const r = 0.0012 + ((i * 37) % 90) / 100000
    return {
      id: `demo:${(i + seedOffset) % FIXTURE.length}:${f.name}`,
      name: f.name,
      lat: UBUD.lat + Math.sin(angle) * r,
      lon: UBUD.lon + Math.cos(angle) * r,
      category: f.category,
      types: [f.type],
      rating: f.rating,
      reviews_count: f.reviews,
      status: f.status,
      open_now: f.open ?? null,
      price_level: null,
      address: 'Ubud, Gianyar, Bali',
      source: 'google',
      fetched_at: Date.now(),
    }
  })
}

/** Есть ли демо-данные для этой области. Используется в analyzeCore. */
export { nearUbud }
