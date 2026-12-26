// Interface languages. Russian phrases are the keys because server messages, category names
// and stored history already use them. index.html ships in English, the default language.
// One phrase per line: Russian | English | German. {n} is a number, {} is any text,
// {1} and {2} change the order in a translation.
const PHRASES = String.raw`
City Portrait · Проверьте район перед арендой | City Portrait · Check the area before you rent or buy | City Portrait · Die Gegend vor Miete oder Kauf prüfen
Условия | Terms | Bedingungen
Выйти | Sign out | Abmelden
Войти | Sign in | Anmelden
Новый анализ | New analysis | Neue Analyse
Кварталы рядом | Neighbourhoods nearby | Viertel in der Nähe
Поделитесь местоположением, чтобы увидеть на карте район рядом с вами. | Share your location to see the area around you on the map. | Geben Sie Ihren Standort frei, um Ihre Umgebung auf der Karte zu sehen.
Поделиться | Share | Freigeben
Плотность мест | Place density | Dichte der Orte
Высокая | High | Hoch
Средняя | Medium | Mittel
Низкая | Low | Niedrig
Очень высокая | Very high | Sehr hoch
АРЕНДА ИЛИ ПОКУПКА | RENTING OR BUYING | MIETE ODER KAUF
Что рядом с домом? | What is around the home? | Was gibt es rund ums Haus?
Найдите адрес или нажмите на карту. | Find an address or tap the map. | Suchen Sie eine Adresse oder tippen Sie auf die Karte.
Сначала покажем заведения в самом доме, затем магазины, остановки, аптеки и парки рядом. Подходит и для аренды, и для покупки жилья. | First we show the businesses inside the building, then nearby shops, stops, pharmacies and parks. It works for renting and for buying. | Zuerst zeigen wir die Betriebe im Haus selbst, danach Geschäfte, Haltestellen, Apotheken und Parks in der Nähe. Für Miete und Kauf geeignet.
Обзор бесплатный. | The overview is free. | Der Überblick ist kostenlos.
Разбор с рейтингами и сводкой отзывов стоит от €5. | The full analysis with ratings and a review summary starts at €5. | Die Vollanalyse mit Bewertungen und Rezensionsübersicht kostet ab 5 €.
Все тарифы и сравнение цен ↗ | All plans and prices ↗ | Alle Tarife und Preise ↗
Радиус, м | Radius, m | Umkreis, m
В этом доме | In this building | In diesem Haus
Сравнить | Compare | Vergleichen
Обзор района | Area overview | Umgebungsüberblick
Бесплатно | Free | Kostenlos
Бесплатный обзор покажет, сколько рядом магазинов, кафе, аптек и других мест, как плотно они расположены и как далеко до ближайших. Расстояния считаем по прямой. Сведения о некоторых заведениях могут быть устаревшими. | The free overview shows how many shops, cafés, pharmacies and other places are nearby, how densely they are packed and how far the closest ones are. Distances are in a straight line. Some place details may be out of date. | Der kostenlose Überblick zeigt, wie viele Geschäfte, Cafés, Apotheken und andere Orte in der Nähe liegen, wie dicht sie verteilt sind und wie weit die nächsten entfernt sind. Entfernungen gelten als Luftlinie. Einzelne Angaben können veraltet sein.
Разбор района | Full analysis | Vollanalyse
от €5 | from €5 | ab 5 €
В платном разборе вы увидите рейтинги заведений и сводку отзывов без имён и фото. В стоимость входят PDF и 10 вопросов по отчёту в течение 24 часов. Один адрес — €5, три — €9,79, семь — €19,49. Для запуска войдите в аккаунт. | The paid analysis adds place ratings and a review summary without names or photos. The price includes a PDF and 10 questions about the report within 24 hours. One address costs €5, three cost €9.79, seven cost €19.49. Sign in to start. | Die kostenpflichtige Analyse enthält Bewertungen und eine Rezensionsübersicht ohne Namen und Fotos. Im Preis enthalten sind ein PDF und 10 Fragen zum Bericht innerhalb von 24 Stunden. Eine Adresse kostet 5 €, drei kosten 9,79 €, sieben 19,49 €. Zum Starten bitte anmelden.
Полный отчёт | Full report | Vollständiger Bericht
На просмотре | At the viewing | Bei der Besichtigung
Шум | Noise | Lärm
Для семьи? | For families? | Für Familien?
Чего нет? | What is missing? | Was fehlt?
Вопросы о районе | Questions about the area | Fragen zur Gegend
После платного разбора доступны 10 вопросов ИИ в течение 24 часов. | A paid analysis includes 10 AI questions within 24 hours. | Zur bezahlten Analyse gehören 10 KI-Fragen innerhalb von 24 Stunden.
Конфиденциальность | Privacy | Datenschutz
Оплата и возвраты | Payments and refunds | Zahlung und Erstattung
Настройки данных | Data settings | Dateneinstellungen
Тарифы | Plans | Tarife
Разовая оплата без подписки. Один анализ охватывает один адрес в радиусе до 1,2 км. | One-off payment, no subscription. One analysis covers one address within up to 1.2 km. | Einmalzahlung ohne Abo. Eine Analyse umfasst eine Adresse im Umkreis von bis zu 1,2 km.
Тариф | Plan | Tarif
Цена | Price | Preis
Анализов | Analyses | Analysen
Базовые | Basic | Basis
Цена за анализ | Price per analysis | Preis pro Analyse
Анализ отзывов | Review analysis | Rezensionsanalyse
Сравнение квартир | Home comparison | Wohnungsvergleich
Вопросов ИИ | AI questions | KI-Fragen
Чат по каждому адресу | Chat per address | Chat pro Adresse
24 часа | 24 hours | 24 Stunden
€5 | €5 | 5 €
€9,79 | €9.79 | 9,79 €
€19,49 | €19.49 | 19,49 €
€3,26 | €3.26 | 3,26 €
€2,78 | €2.78 | 2,78 €
На каждый адрес даём 10 вопросов. Отсчёт 24 часов начинается, когда готов отчёт по этому адресу. Сводка отзывов зависит от наличия данных. | Each address comes with 10 questions. The 24 hours start when the report for that address is ready. The review summary depends on available data. | Zu jeder Adresse gehören 10 Fragen. Die 24 Stunden beginnen, sobald der Bericht zur Adresse fertig ist. Die Rezensionsübersicht hängt von den verfügbaren Daten ab.
Перед оплатой войдите в аккаунт. Разборы зачисляются на баланс аккаунта. | Sign in before paying. Analyses are added to your account balance. | Melden Sie sich vor der Zahlung an. Die Analysen werden Ihrem Konto gutgeschrieben.
В отчёте используются ответы ИИ. Сверяйте важные сведения перед арендой. До оплаты ознакомьтесь с | The report uses AI-generated text. Check important facts before you commit. Before paying, read the | Der Bericht enthält KI-Texte. Prüfen Sie wichtige Angaben vor dem Vertragsabschluss. Lesen Sie vor der Zahlung die
условиями | terms | Nutzungsbedingungen
и | and | und die
правилами возврата | refund policy | Erstattungsregeln
Оформить покупку | Buy | Kaufen
Вход | Your account | Ihr Konto
Войдите для оплаты и доступа к истории анализов. Бесплатный обзор доступен без входа. | Sign in to pay and to see your analysis history. The free overview works without an account. | Melden Sie sich an, um zu bezahlen und Ihren Analyseverlauf zu sehen. Der kostenlose Überblick funktioniert ohne Konto.
Вход через бота | Sign in via bot | Anmeldung per Bot
Продолжая вход, вы принимаете | By continuing you accept the | Mit der Anmeldung akzeptieren Sie die
условия использования | terms of use | Nutzungsbedingungen
. Узнайте, | . Learn | . Erfahren Sie,
как мы обрабатываем данные | how we process data | wie wir Daten verarbeiten
. Сохранение истории можно | . History storage can be | . Die Speicherung des Verlaufs können Sie
настроить отдельно | set separately | gesondert einstellen
Профиль | Profile | Profil
Скачать данные из браузера | Download browser data | Browserdaten herunterladen
Запросить копию данных с сервера | Request a copy of server data | Kopie der Serverdaten anfordern
Запросить удаление аккаунта | Request account deletion | Löschung des Kontos beantragen
Написать в поддержку | Contact support | Support kontaktieren
Запрос в поддержку | Support request | Support-Anfrage
Запрос придёт нам в Telegram вместе с номером вашего аккаунта. Не указывайте пароли и данные карты. | We receive your request in Telegram together with your account number. Do not include passwords or card details. | Ihre Anfrage erreicht uns über Telegram zusammen mit Ihrer Kontonummer. Geben Sie keine Passwörter oder Kartendaten an.
Тема | Theme | Design
Тема запроса | Topic | Thema
Вопрос | Question | Frage
Копия моих данных | Copy of my data | Kopie meiner Daten
Удаление аккаунта | Account deletion | Löschung des Kontos
Покупка разборов | Buying analyses | Kauf von Analysen
Отказ от договора или возврат | Withdrawal or refund | Widerruf oder Erstattung
Куда ответить | Where to reply | Antwort an
Сообщение | Message | Nachricht
Отправить в Telegram | Send to Telegram | An Telegram senden
Выйти из аккаунта? | Sign out of your account? | Vom Konto abmelden?
Да, выйти | Yes, sign out | Ja, abmelden
Отмена | Cancel | Abbrechen
Закрыть | Close | Schließen
Тема PDF | PDF theme | PDF-Design
Классическая | Classic | Klassisch
Белая | White | Weiß
Тёмная | Dark | Dunkel
Как пользоваться | How to use | So funktioniert es
1. Выберите дом. | 1. Choose a home. | 1. Haus auswählen.
Найдите адрес или нажмите на дом на карте. Сначала увидите заведения в самом доме. Затем выберите радиус 400, 800 или 1200 м. Если границы известны, карта покажет районы, кварталы и ЖК в этом круге. Нажмите «Обзор района». После обзора нажимайте на метки, чтобы узнать больше о местах. Для смены дома нажмите «Новый анализ» и выберите точку. | Find an address or tap a building on the map. You first see the businesses inside it. Then choose a radius of 400, 800 or 1200 m. Where boundaries are known, the map shows districts, neighbourhoods and housing estates within the circle. Press “Area overview”. Then tap the markers to learn more about each place. To change the home, press “New analysis” and pick another point. | Suchen Sie eine Adresse oder tippen Sie auf ein Gebäude. Zuerst sehen Sie die Betriebe im Haus. Wählen Sie dann einen Radius von 400, 800 oder 1200 m. Sind Grenzen bekannt, zeigt die Karte Stadtteile, Viertel und Wohnanlagen im Kreis. Klicken Sie auf „Umgebungsüberblick“. Tippen Sie danach auf die Markierungen, um mehr über die Orte zu erfahren. Für ein anderes Haus klicken Sie auf „Neue Analyse“ und wählen einen Punkt.
2. Сравните варианты. | 2. Compare options. | 2. Angebote vergleichen.
После разбора нажмите «Сравнить». Compare позволяет сопоставить три квартиры, Relocation — семь. | After the analysis press “Compare”. The Compare plan covers three homes, Relocation covers seven. | Klicken Sie nach der Analyse auf „Vergleichen“. Der Tarif Compare umfasst drei Wohnungen, Relocation sieben.
Перед просмотром. | Before the viewing. | Vor der Besichtigung.
В разделе «Разбор района» можно дополнить отчёт рейтингами и сводкой отзывов о местах поблизости. Для этого войдите в аккаунт и приобретите разбор. | The full analysis adds ratings and a review summary for nearby places. Sign in and buy an analysis to use it. | Die Vollanalyse ergänzt Bewertungen und eine Rezensionsübersicht zu Orten in der Nähe. Melden Sie sich dafür an und kaufen Sie eine Analyse.
Район | Area | Gegend
← Назад к карте | ← Back to map | ← Zurück zur Karte
Данные в этом браузере | Data in this browser | Daten in diesem Browser
Для входа и защиты сервиса нужны cookies и локальное хранилище. С вашего разрешения запомним тему, положение карты, последние адреса и анализы. | Sign-in and security need cookies and local storage. With your permission we also remember the theme, map position, recent addresses and analyses. | Anmeldung und Sicherheit benötigen Cookies und lokalen Speicher. Mit Ihrer Erlaubnis merken wir uns auch Design, Kartenposition, letzte Adressen und Analysen.
Подробнее | Learn more | Mehr erfahren
Только необходимые | Necessary only | Nur notwendige
Принять все | Accept all | Alle akzeptieren
Настроить | Customise | Anpassen
Выбор действует в этом браузере. Вход, безопасность и запоминание выбора работают всегда. | Your choice applies to this browser. Sign-in, security and remembering this choice always work. | Ihre Auswahl gilt für diesen Browser. Anmeldung, Sicherheit und das Speichern dieser Auswahl funktionieren immer.
Запоминать тему, центр и масштаб карты | Remember the theme, map centre and zoom | Design, Kartenmitte und Zoom merken
Хранить историю поиска и анализов | Keep search and analysis history | Such- und Analyseverlauf speichern
Шесть недавних мест видны всем пользователям этого браузера. До 20 анализов хранятся отдельно для каждого аккаунта. При отключении истории прежние записи скрываются. Их можно удалить отдельно. | Six recent places are visible to everyone using this browser. Up to 20 analyses are kept per account. Turning history off hides earlier entries. You can delete them separately. | Sechs zuletzt gesuchte Orte sind für alle Nutzer dieses Browsers sichtbar. Bis zu 20 Analysen werden pro Konto gespeichert. Wenn Sie den Verlauf ausschalten, werden frühere Einträge ausgeblendet. Sie können sie separat löschen.
Удалить недавние места и мои анализы из браузера | Delete recent places and my analyses from this browser | Letzte Orte und meine Analysen aus dem Browser löschen
Сохранить выбор | Save choice | Auswahl speichern
О cookies | About cookies | Über Cookies
Выберите дом на карте, узнайте, какие заведения есть в самом доме и где ближайшие магазины, остановки и парки, и сравните до семи адресов. | Pick a home on the map, see which businesses are inside the building and where the nearest shops, stops and parks are, and compare up to seven addresses. | Wählen Sie ein Haus auf der Karte, sehen Sie, welche Betriebe im Gebäude sind und wo die nächsten Geschäfte, Haltestellen und Parks liegen, und vergleichen Sie bis zu sieben Adressen.
Разделы | Sections | Bereiche
Адрес квартиры | Home address | Wohnadresse
Город, улица или дом | City, street or building | Stadt, Straße oder Haus
Очистить поиск | Clear search | Suche löschen
Язык | Language | Sprache
Условия использования | Terms of use | Nutzungsbedingungen
Моё местоположение | My location | Mein Standort
Местоположение | Location | Standort
Закрыть уведомление | Close notice | Hinweis schließen
Инструменты карты | Map tools | Kartenwerkzeuge
Управление картой | Map controls | Kartensteuerung
Обзор для арендатора | Home overview | Überblick zur Wohnung
Что входит в «Обзор района» | What the area overview includes | Was der Umgebungsüberblick enthält
Что входит в «Разбор района» | What the full analysis includes | Was die Vollanalyse enthält
Что проверить на просмотре квартиры? | What should I check at the viewing? | Was sollte ich bei der Besichtigung prüfen?
Какие есть возможные источники шума? | What are the possible sources of noise? | Welche möglichen Lärmquellen gibt es?
Подходит для семьи? | Is the area suitable for a family? | Ist die Gegend für Familien geeignet?
Чего не хватает? | What is missing nearby? | Was fehlt in der Nähe?
Спросите про район... | Ask about the area... | Fragen Sie zur Gegend...
Отправить | Send | Senden
Закрыть тарифы | Close plans | Tarife schließen
@username или почта | @username or email | @username oder E-Mail
Закрыть настройки | Close settings | Einstellungen schließen
Продукты | Groceries | Lebensmittel
Транспорт | Transport | Verkehr
Аптеки | Pharmacies | Apotheken
Парки | Parks | Parks
Школы и сады | Schools and kindergartens | Schulen und Kitas
Бары и клубы | Bars and clubs | Bars und Clubs
Дом | Home | Haus
Выберите радиус и нажмите «Обзор района» или «Разбор района». | Choose a radius and press “Area overview” or “Full analysis”. | Wählen Sie einen Radius und klicken Sie auf „Umgebungsüberblick“ oder „Vollanalyse“.
Повторить | Retry | Wiederholen
Рядом есть ночные заведения. Проверьте шум вечером и уточните, куда выходят окна. | There are late-night venues nearby. Check the noise in the evening and ask which way the windows face. | In der Nähe gibt es Nachtlokale. Prüfen Sie den Lärm am Abend und fragen Sie, wohin die Fenster zeigen.
Демонстрационные данные. | Demo data. | Demodaten.
В каждой строке — число мест и расстояние по прямой до ближайшего. Прочерк означает, что данных нет. | Each row shows the number of places and the straight-line distance to the closest one. A dash means no data. | Jede Zeile zeigt die Anzahl der Orte und die Luftlinie zum nächsten. Ein Strich bedeutet, dass keine Daten vorliegen.
Список мест может быть неполным. | The list of places may be incomplete. | Die Liste der Orte ist möglicherweise unvollständig.
Использованы сохранённые данные за последние сутки. | Saved data from the last 24 hours was used. | Es wurden gespeicherte Daten der letzten 24 Stunden verwendet.
Можно сравнить до семи адресов. | You can compare up to seven addresses. | Sie können bis zu sieben Adressen vergleichen.
Уберите один адрес из сравнения, чтобы добавить новый. | Remove one address from the comparison to add a new one. | Entfernen Sie eine Adresse aus dem Vergleich, um eine neue hinzuzufügen.
Добавлено | Added | Hinzugefügt
Адреса | Addresses | Adressen
{n} м × | {} m × | {} m ×
Убрать из сравнения | Remove from comparison | Aus dem Vergleich entfernen
Рейтинг мест | Place rating | Bewertung der Orte
Мест в выборке рейтингов | Rated places | Bewertete Orte
Всего объектов | Total places | Orte insgesamt
Заведения в доме | Businesses in the building | Betriebe im Haus
Выбрать этот дом | Choose this home | Dieses Haus wählen
Парикмахерская | Hairdresser | Friseur
Салон красоты | Beauty salon | Kosmetiksalon
Массаж | Massage | Massage
Косметика | Cosmetics | Kosmetik
Супермаркет | Supermarket | Supermarkt
Пекарня | Bakery | Bäckerei
Мясной магазин | Butcher | Metzgerei
Овощи и фрукты | Greengrocer | Obst und Gemüse
Алкоголь | Off-licence | Spirituosen
Табак | Tobacco | Tabak
Цветы | Florist | Blumen
Одежда | Clothes | Kleidung
Обувь | Shoes | Schuhe
Украшения | Jewellery | Schmuck
Оптика | Optician | Optiker
Книги | Books | Bücher
Подарки | Gifts | Geschenke
Электроника | Electronics | Elektronik
Связь | Mobile phones | Mobilfunk
Мебель | Furniture | Möbel
Хозтовары | Hardware | Baumarkt
Прачечная | Laundry | Wäscherei
Химчистка | Dry cleaning | Reinigung
Ателье | Tailor | Schneiderei
Киоск | Kiosk | Kiosk
Ресторан | Restaurant | Restaurant
Кафе | Café | Café
Бар | Bar | Bar
Паб | Pub | Kneipe
Быстрое питание | Fast food | Schnellimbiss
Ночной клуб | Nightclub | Nachtclub
Мороженое | Ice cream | Eisdiele
Аптека | Pharmacy | Apotheke
Клиника | Clinic | Klinik
Врач | Doctor | Arztpraxis
Стоматология | Dentist | Zahnarzt
Больница | Hospital | Krankenhaus
Ветеринар | Vet | Tierarzt
Банк | Bank | Bank
Банкомат | ATM | Geldautomat
Почта | Post office | Post
Школа | School | Schule
Детский сад | Kindergarten | Kita
Библиотека | Library | Bibliothek
Театр | Theatre | Theater
Кинотеатр | Cinema | Kino
Постамат | Parcel locker | Paketstation
Фитнес | Fitness | Fitness
Спортзал | Gym | Fitnessstudio
Отель | Hotel | Hotel
Хостел | Hostel | Hostel
Апартаменты | Serviced apartments | Ferienwohnung
Гостевой дом | Guest house | Pension
Музей | Museum | Museum
Галерея | Gallery | Galerie
Юрист | Lawyer | Anwalt
Нотариус | Notary | Notar
Агентство недвижимости | Estate agent | Immobilienbüro
Офис компании | Company office | Firmenbüro
Госучреждение | Public office | Behörde
Страхование | Insurance | Versicherung
Бухгалтерия | Accountant | Buchhaltung
Турагентство | Travel agency | Reisebüro
Офис ИТ | IT office | IT-Büro
Заведение | Business | Betrieb
Без названия | Unnamed | Ohne Namen
Смотрим, что есть в самом доме | Checking what is inside the building | Wir prüfen, was sich im Haus befindet
Карта домов не ответила. | The building map did not respond. | Die Gebäudekarte hat nicht geantwortet.
В этой точке на карте нет здания. Нажмите на сам дом, чтобы увидеть заведения внутри. | There is no building at this point on the map. Tap the building itself to see the businesses inside. | An diesem Punkt ist kein Gebäude eingezeichnet. Tippen Sie auf das Haus selbst, um die Betriebe darin zu sehen.
этажей: {} | floors: {} | Stockwerke: {}
год постройки: {} | built in {} | Baujahr: {}
Заведений в доме: {n}. | Businesses in the building: {}. | Betriebe im Haus: {}.
Проверьте, не мешают ли они соседям. | Check whether they disturb the residents. | Prüfen Sie, ob sie die Bewohner stören.
На карте в этом доме нет заведений. Первый этаж всё равно осмотрите на месте. | The map shows no businesses in this building. Still, look at the ground floor on site. | Die Karte zeigt in diesem Haus keine Betriebe. Sehen Sie sich das Erdgeschoss trotzdem vor Ort an.
первый этаж | ground floor | Erdgeschoss
уровень {} | level {} | Ebene {}
Районы | Districts | Stadtteile
Микрорайоны и кварталы | Neighbourhoods | Viertel
ЖК | Housing estates | Wohnanlagen
Жилые территории | Residential areas | Wohngebiete
Выберите дом на карте, чтобы увидеть кварталы рядом. | Choose a home on the map to see the neighbourhoods nearby. | Wählen Sie ein Haus auf der Karte, um die Viertel in der Nähe zu sehen.
Ищем кварталы в радиусе {n} м… | Looking for neighbourhoods within {} m… | Wir suchen Viertel im Umkreis von {} m…
В радиусе {n} м нет данных о кварталах. | There is no neighbourhood data within {} m. | Im Umkreis von {} m liegen keine Daten zu Vierteln vor.
В радиусе {n} м от дома | Within {} m of the home | Im Umkreis von {} m um das Haus
Регион | Region | Region
Город | City | Stadt
Улица | Street | Straße
Место | Place | Ort
Очистить недавние | Clear recent | Letzte löschen
Проверьте широту и долготу | Check the latitude and longitude | Prüfen Sie Breiten- und Längengrad
Искать улицу или адрес → | Search for a street or address → | Straße oder Adresse suchen →
Искать адрес → | Search for the address → | Adresse suchen →
Адрес не найден. Уточните город или улицу. | Address not found. Add the city or street. | Adresse nicht gefunden. Ergänzen Sie Stadt oder Straße.
Поиск временно недоступен. Повторить | Search is temporarily unavailable. Retry | Die Suche ist vorübergehend nicht verfügbar. Wiederholen
Удалить недавние места из этого браузера и историю анализов текущего аккаунта? | Delete recent places from this browser and the analysis history of this account? | Letzte Orte aus diesem Browser und den Analyseverlauf dieses Kontos löschen?
Локальные записи удалены. | Local records deleted. | Lokale Einträge gelöscht.
Сервер перегружен или временно недоступен, попробуйте ещё раз | The server is overloaded or temporarily unavailable, please try again | Der Server ist überlastet oder vorübergehend nicht erreichbar, bitte versuchen Sie es erneut
Карта не загрузилась: {}. Проверьте блокировщик рекламы или сеть; анализ области работает и без подложки. | The map did not load: {}. Check your ad blocker or network. The analysis works without the base map. | Die Karte wurde nicht geladen: {}. Prüfen Sie Werbeblocker oder Netzwerk. Die Analyse funktioniert auch ohne Hintergrundkarte.
тайлы OpenStreetMap не загрузились | OpenStreetMap tiles are unavailable | OpenStreetMap-Kacheln sind nicht erreichbar
Сервис авторизации временно недоступен. Анализ работает без входа. | The sign-in service is temporarily unavailable. The overview works without signing in. | Der Anmeldedienst ist vorübergehend nicht verfügbar. Der Überblick funktioniert ohne Anmeldung.
Администратор Telegram · разбор без оплаты. До 7 разборов в сутки в пределах общего лимита. Расходы API учитываются в админке. | Telegram administrator · analysis without payment. Up to 7 analyses a day within the shared limit. API costs are recorded in the admin panel. | Telegram-Administrator · Analyse ohne Zahlung. Bis zu 7 Analysen pro Tag im gemeinsamen Limit. API-Kosten werden im Adminbereich erfasst.
Срок для вопросов истёк. | The time for questions has expired. | Die Frist für Fragen ist abgelaufen.
Все 10 вопросов использованы. | All 10 questions have been used. | Alle 10 Fragen wurden verwendet.
Вопросов осталось {n} из 10 | {} of 10 questions left | Noch {} von 10 Fragen
до {} | until {} | bis {}
Открываем {} | Opening {} | {} wird geöffnet
Вход через X пока не подключён. Выберите другой способ входа. | Sign-in with X is not available yet. Choose another method. | Die Anmeldung über X ist noch nicht verfügbar. Wählen Sie eine andere Methode.
Не удалось открыть вход. Повторите попытку. | Could not open the sign-in page. Please try again. | Die Anmeldung konnte nicht geöffnet werden. Bitte versuchen Sie es erneut.
Вход через Telegram недоступен. | Telegram sign-in is unavailable. | Die Anmeldung über Telegram ist nicht verfügbar.
Вход через Telegram отменён. | Telegram sign-in was cancelled. | Die Anmeldung über Telegram wurde abgebrochen.
Разрешите всплывающие окна для входа в Telegram. | Allow pop-ups to sign in with Telegram. | Erlauben Sie Pop-ups für die Anmeldung über Telegram.
Не удалось открыть Telegram. | Could not open Telegram. | Telegram konnte nicht geöffnet werden.
не настроен | not configured | nicht eingerichtet
недоступен | unavailable | nicht verfügbar
Подключаем… | Connecting… | Verbinden…
Ошибка: {} | Error: {} | Fehler: {}
Ошибка {n}: {} | Error {}: {} | Fehler {}: {}
Вход не удался: {} | Sign-in failed: {} | Anmeldung fehlgeschlagen: {}
{}, вход выполнен через {}. | {}, you are signed in with {}. | {}, Sie sind über {} angemeldet.
вход выполнен через {}. | You are signed in with {}. | Sie sind über {} angemeldet.
Вы уже вошли как {} | You are already signed in as {} | Sie sind bereits angemeldet als {}
Админ | Admin | Admin
не указан | not provided | nicht angegeben
Способ входа | Sign-in method | Anmeldemethode
Регистрация | Registered | Registriert
Запросов | Requests | Anfragen
Проверяем баланс… | Checking balance… | Guthaben wird geprüft…
Доступно разборов | Analyses available | Verfügbare Analysen
Баланс временно недоступен. | The balance is temporarily unavailable. | Das Guthaben ist vorübergehend nicht verfügbar.
Тариф «Админ» | Admin plan | Admin-Tarif
7 разборов в сутки на всех администраторов | 7 analyses a day shared by all administrators | 7 Analysen pro Tag für alle Administratoren zusammen
История в этом браузере ({n}) | History in this browser ({}) | Verlauf in diesem Browser ({})
Очистить всё | Clear all | Alles löschen
Пока нет сохранённых анализов | No saved analyses yet | Noch keine gespeicherten Analysen
радиус {} | radius {} | Radius {}
индекс: {n}/100 | score: {}/100 | Index: {}/100
мест: {n} | places: {} | Orte: {}
свой участок карты | custom area | eigener Kartenausschnitt
обзор | overview | Überblick
с отзывами | with reviews | mit Rezensionen
премиум | premium | Premium
Удалить запись | Delete entry | Eintrag löschen
Отправляем… | Sending… | Wird gesendet…
Запрос № {} отправлен. Ответим по указанному контакту. | Request no. {} sent. We will reply to the contact you gave. | Anfrage Nr. {} gesendet. Wir antworten an den angegebenen Kontakt.
В браузере нет места для сохранения истории. | The browser has no space left to save history. | Im Browser ist kein Platz mehr für den Verlauf.
Дом из истории | Home from history | Haus aus dem Verlauf
В истории сохранены только первые 100 мест. | History keeps only the first 100 places. | Im Verlauf sind nur die ersten 100 Orte gespeichert.
Загружено из истории: {} | Loaded from history: {} | Aus dem Verlauf geladen: {}
Удалить всю историю? | Delete all history? | Gesamten Verlauf löschen?
Выбрать область многоугольником | Select an area with a polygon | Bereich als Vieleck wählen
Выбрать область прямоугольником | Select an area with a rectangle | Bereich als Rechteck wählen
Кликайте, чтобы рисовать многоугольник | Click to draw a polygon | Klicken Sie, um ein Vieleck zu zeichnen
Кликайте, чтобы продолжить рисование | Click to continue drawing | Klicken Sie, um weiterzuzeichnen
Кликните первую точку, чтобы завершить | Click the first point to finish | Klicken Sie zum Abschließen auf den ersten Punkt
Кликните дважды: первая и вторая точка | Click twice: first and second corner | Klicken Sie zweimal: erste und zweite Ecke
Редактировать область | Edit area | Bereich bearbeiten
Нет областей для редактирования | No areas to edit | Keine Bereiche zum Bearbeiten
Удалить область | Delete area | Bereich löschen
Нет областей для удаления | No areas to delete | Keine Bereiche zum Löschen
Отменить рисование | Cancel drawing | Zeichnen abbrechen
Завершить рисование | Finish drawing | Zeichnen beenden
Готово | Done | Fertig
Удалить последнюю точку | Remove last point | Letzten Punkt entfernen
Скачать карту картинкой | Download the map as an image | Karte als Bild herunterladen
Скачать карту | Download map | Karte herunterladen
Приблизить | Zoom in | Vergrößern
Отдалить | Zoom out | Verkleinern
Область многоугольником | Polygon area | Bereich als Vieleck
Многоугольник | Polygon | Vieleck
Область рамкой | Rectangle area | Bereich als Rechteck
Рамка | Rectangle | Rechteck
Область кругом: центр, потом радиус | Circle area: centre, then radius | Kreis: Mittelpunkt, dann Radius
Круг | Circle | Kreis
Изменить границы области | Change area boundaries | Bereichsgrenzen ändern
Изменить область | Edit the area | Bereich ändern
Границы области ещё не заданы: сначала нарисуйте её | There is no area yet: draw one first | Noch kein Bereich vorhanden: Zeichnen Sie ihn zuerst
Правка уже включена | Editing is already on | Bearbeitung ist bereits aktiv
Круг меняют так: нажмите кнопку круга и задайте центр с радиусом заново. Вершин для правки у него нет. | To change a circle, press the circle button and set the centre and radius again. It has no vertices to edit. | Um einen Kreis zu ändern, klicken Sie auf die Kreisschaltfläche und legen Mittelpunkt und Radius neu fest. Er hat keine Eckpunkte.
Не удалось включить правку: {} | Could not start editing: {} | Bearbeitung konnte nicht gestartet werden: {}
Не удалось включить удаление: {} | Could not start deletion: {} | Löschen konnte nicht gestartet werden: {}
Инструмент не загрузился, обновите страницу | The tool did not load, please refresh the page | Das Werkzeug wurde nicht geladen, bitte laden Sie die Seite neu
Не удалось включить инструмент: {} | Could not start the tool: {} | Werkzeug konnte nicht gestartet werden: {}
Кликните центр круга | Click the centre of the circle | Klicken Sie auf den Kreismittelpunkt
Второй клик задаёт радиус | The second click sets the radius | Der zweite Klick legt den Radius fest
{n} м | {} m | {} m
{n} км | {} km | {} km
{n} км² | {} km² | {} km²
Радиус вышел почти нулевой: второй клик должен стоять дальше от центра. | The radius is almost zero: place the second click further from the centre. | Der Radius ist fast null: Setzen Sie den zweiten Klick weiter vom Mittelpunkt entfernt.
Круг больше {} не считается: данных будет слишком мало на такую площадь. Поставьте радиус поменьше. | Circles larger than {} are not supported: there would be too little data for the area. Choose a smaller radius. | Kreise über {} werden nicht unterstützt: Für die Fläche gäbe es zu wenig Daten. Wählen Sie einen kleineren Radius.
Область задана кругом: радиус {}. | Circle area set: radius {}. | Kreis festgelegt: Radius {}.
Круг отменён. Область не изменилась. | Circle cancelled. The area has not changed. | Kreis abgebrochen. Der Bereich ist unverändert.
Определяю район по OpenStreetMap... | Identifying the area with OpenStreetMap... | Gegend wird mit OpenStreetMap ermittelt...
Не удалось проверить область | Could not check the area | Bereich konnte nicht geprüft werden
Радиус {} | Radius {} | Radius {}
Город: {} | City: {} | Stadt: {}
Название места не определилось | The place name could not be determined | Der Ortsname konnte nicht ermittelt werden
Проверка области не ответила: {} | The area check did not respond: {} | Die Bereichsprüfung hat nicht geantwortet: {}
Проверить снова | Check again | Erneut prüfen
Удалить | Delete | Löschen
Применить | Apply | Übernehmen
Обзор | Overview | Überblick
Разбор | Analysis | Analyse
Область обновлена | Area updated | Bereich aktualisiert
Изменения отменены | Changes cancelled | Änderungen verworfen
Область удалена. Теперь можно выбрать новую. | Area deleted. You can now choose a new one. | Bereich gelöscht. Sie können jetzt einen neuen wählen.
Определяем местоположение… | Finding your location… | Standort wird ermittelt…
Не удалось определить местоположение. Проверьте разрешение браузера. | Could not find your location. Check the browser permission. | Der Standort konnte nicht ermittelt werden. Prüfen Sie die Browserberechtigung.
Для этого места пока нет данных. | There is no data for this place yet. | Für diesen Ort liegen noch keine Daten vor.
Из кеша. | From cache. | Aus dem Cache.
Готово. | Done. | Fertig.
карты | maps | Karten
Индекс: {n}/100 | Score: {}/100 | Index: {}/100
В выборке для рейтингов: {n} | Rated places in the sample: {} | Bewertete Orte in der Stichprobe: {}
Средний рейтинг: {} | Average rating: {} | Durchschnittsbewertung: {}
Топ мест: | Top places: | Beste Orte:
Разнообразие | Variety | Vielfalt
рейтинг {n} ({n} отз.) | rating {} ({} reviews) | Bewertung {} ({} Rezensionen)
закрыто навсегда | permanently closed | dauerhaft geschlossen
временно закрыто | temporarily closed | vorübergehend geschlossen
сейчас открыто | open now | jetzt geöffnet
сейчас закрыто | closed now | jetzt geschlossen
Еда | Food | Gastronomie
Здоровье | Health | Gesundheit
Спорт | Sport | Sport
Образование | Education | Bildung
Шопинг | Shopping | Einkaufen
Досуг | Leisure | Freizeit
Красота | Beauty | Schönheit
Авто | Car services | Auto
Финансы | Finance | Finanzen
Услуги | Services | Dienstleistungen
Госучреждения | Public services | Behörden
Другое | Other | Sonstiges
Точка интереса | Point of interest | Interessanter Ort
{n} м по прямой | {} m in a straight line | {} m Luftlinie
От дома | From home | Vom Haus
Яндекс.Карты | Yandex Maps | Yandex Maps
закрылось | closed | geschlossen
новое место | new place | neuer Ort
снова открылось | reopened | wieder geöffnet
пропало из карт | removed from maps | aus den Karten entfernt
{n} открылось | {} opened | {} eröffnet
{n} закрылось | {} closed | {} geschlossen
{n} пропало | {} removed | {} entfernt
{n} пропало из карт | {} removed from maps | {} aus den Karten entfernt
Первый слепок зоны, сравнивать пока не с чем. | First snapshot of the area, nothing to compare yet. | Erste Momentaufnahme der Gegend, noch kein Vergleich möglich.
Первый слепок района — сравнить пока не с чем. | First snapshot of the area, nothing to compare with yet. | Erste Momentaufnahme des Gebiets, ein Vergleich ist noch nicht möglich.
Следующий анализ этой же зоны покажет, что открылось и закрылось. | The next analysis of the same area will show what opened and closed. | Die nächste Analyse derselben Gegend zeigt, was geöffnet und geschlossen hat.
Слепок от {n} дн назад | Snapshot from {} days ago | Momentaufnahme von vor {} Tagen
Слепок от нет данных | Snapshot date unknown | Datum der Momentaufnahme unbekannt
было {n} мест, стало {n} | {} places before, {} now | vorher {} Orte, jetzt {}
нет данных | no data | keine Daten
Нет данных | No data | Keine Daten
Выберите дом, чтобы увидеть изменения рядом с ним. | Choose a home to see changes around it. | Wählen Sie ein Haus, um Änderungen in der Umgebung zu sehen.
Что важно знать | Good to know | Wichtig zu wissen
Что изменилось | What has changed | Was sich geändert hat
На что обратить внимание | What to watch for | Worauf Sie achten sollten
Индекс района | Area score | Gegendindex
{n} мест | {} places | {} Orte
мест/км² | places/km² | Orte/km²
Подробнее ▾ | Details ▾ | Details ▾
Средний рейтинг | Average rating | Durchschnittsbewertung
по данным карт | based on map data | laut Kartendaten
Средние оценки по категориям | Average ratings by category | Durchschnittsbewertungen nach Kategorie
Статус мест, проверенных в Google Maps | Status of places checked on Google Maps | Status der in Google Maps geprüften Orte
Работают: {n} | Operating: {} | In Betrieb: {}
История выключена в настройках данных, поэтому анализы не сохраняются. | History is off in the data settings, so analyses are not saved. | Der Verlauf ist in den Dateneinstellungen ausgeschaltet, daher werden Analysen nicht gespeichert.
Включить историю | Turn on history | Verlauf einschalten
Добавить адрес | Add an address | Adresse hinzufügen
Найдите следующий адрес и запустите разбор района. Адрес появится в сравнении сам. | Find the next address and run the full analysis. The address will appear in the comparison by itself. | Suchen Sie die nächste Adresse und starten Sie die vollständige Analyse. Die Adresse erscheint automatisch im Vergleich.
Открыто: {n} | Open: {} | Geöffnet: {}
⏸ Временно: {n} | ⏸ Temporarily closed: {} | ⏸ Vorübergehend geschlossen: {}
Закрыто навсегда: {n} | Permanently closed: {} | Dauerhaft geschlossen: {}
Метрики | Metrics | Kennzahlen
Один клик выделяет категорию на карте. Двойной клик возвращает все категории. | One click highlights a category on the map. A double click brings all categories back. | Ein Klick hebt eine Kategorie auf der Karte hervor. Ein Doppelklick zeigt wieder alle Kategorien.
Плотность по категориям | Density by category | Dichte nach Kategorie
{n}/км² | {}/km² | {}/km²
Генерация... | Generating... | Wird erstellt...
Пустой ответ | Empty response | Leere Antwort
Превышено время ожидания (>90 сек). AI перегружен, попробуйте ещё раз. | The request timed out. The AI is overloaded, please try again. | Zeitüberschreitung. Die KI ist überlastet, bitte versuchen Sie es erneut.
City Portrait · Отчёт о районе | City Portrait · Area report | City Portrait · Bericht zur Gegend
Анализ района | Area analysis | Analyse der Gegend
Индекс района: {} | Area score: {} | Gegendindex: {}
Мест: {n} | Places: {} | Orte: {}
Площадь: {n} км² | Area: {} km² | Fläche: {} km²
Метрики по категориям | Metrics by category | Kennzahlen nach Kategorie
Состав района | What the area consists of | Zusammensetzung der Gegend
Графики | Charts | Diagramme
Данные собраны скраперами карт и OpenStreetMap, могут устаревать. Проверяйте статус заведений. | Data comes from map services and OpenStreetMap and may be out of date. Check the status of places. | Die Daten stammen aus Kartendiensten und OpenStreetMap und können veraltet sein. Prüfen Sie den Status der Orte.
стр. {n} из {n} | page {} of {} | Seite {} von {}
Скачать PDF | Download PDF | PDF herunterladen
Готовлю файл | Preparing the file | Datei wird vorbereitet
Сначала сформируйте отчёт: кнопка «Полный отчёт». | Create the report first with the “Full report” button. | Erstellen Sie zuerst den Bericht über „Vollständiger Bericht“.
Не удалось нарисовать страницы отчёта: canvas вернул пустоту. Обновите страницу и сформируйте отчёт заново. | Could not draw the report pages. Refresh the page and create the report again. | Die Berichtsseiten konnten nicht gezeichnet werden. Laden Sie die Seite neu und erstellen Sie den Bericht erneut.
PDF готов: {} | PDF ready: {} | PDF fertig: {}
PDF не собрался: {} | The PDF could not be created: {} | Das PDF konnte nicht erstellt werden: {}
Проверяем аккаунт… | Checking your account… | Konto wird geprüft…
Хочу приобрести {}. Номер покупателя {}. Пришлите условия оплаты. | I would like to buy {}. Buyer number {}. Please send me the payment details. | Ich möchte {} kaufen. Käufernummer {}. Bitte senden Sie mir die Zahlungsinformationen.
Номер покупателя | Buyer number | Käufernummer
Оплатить {} · {} | Pay for {} · {} | {} bezahlen · {}
1 разбор | 1 analysis | 1 Analyse
3 разбора · по €3,26 | 3 analyses · €3.26 each | 3 Analysen · je 3,26 €
7 разборов · по €2,78 | 7 analyses · €2.78 each | 7 Analysen · je 2,78 €
Промокод, если есть | Promo code, if you have one | Aktionscode, falls vorhanden
Этот промокод уже использован для этой почты. | This promo code has already been used with this email. | Dieser Aktionscode wurde mit dieser E-Mail bereits verwendet.
В промокоде могут быть только латинские буквы, цифры, дефис и подчёркивание. | A promo code can only contain Latin letters, digits, hyphens and underscores. | Ein Aktionscode darf nur lateinische Buchstaben, Ziffern, Binde- und Unterstriche enthalten.
Промокод не подошёл. Проверьте код или оставьте поле пустым. | This promo code does not work. Check it or leave the field empty. | Dieser Aktionscode funktioniert nicht. Prüfen Sie ihn oder lassen Sie das Feld leer.
Оплата пройдёт на странице lava.top. Потом вы вернётесь сюда, и разборы появятся на балансе. | You pay on the lava.top page. Then you come back here and the analyses appear in your balance. | Sie zahlen auf der Seite von lava.top. Danach kehren Sie hierher zurück und die Analysen erscheinen in Ihrem Guthaben.
Запрос придёт нам в Telegram. После подтверждения оплаты разборы появятся в профиле. | We receive the request in Telegram. Analyses appear in your profile once the payment is confirmed. | Die Anfrage erreicht uns über Telegram. Nach Bestätigung der Zahlung erscheinen die Analysen in Ihrem Profil.
Почта для чека и связи по платежу | Email for the receipt and payment questions | E-Mail für den Beleg und Fragen zur Zahlung
Укажите почту. На неё придёт подтверждение оплаты. | Enter your email. The payment confirmation goes there. | Geben Sie Ihre E-Mail an. Dorthin geht die Zahlungsbestätigung.
Открываем оплату… | Opening the payment page… | Zahlungsseite wird geöffnet…
Проверяем оплату… | Checking your payment… | Zahlung wird geprüft…
Оплата прошла. Разборов зачислено: {}. | Payment received. Analyses added: {}. | Zahlung eingegangen. Gutgeschriebene Analysen: {}.
Оплата не завершена. Разборы не зачислены. Попробуйте ещё раз или выберите другой способ оплаты. | The payment was not completed, so no analyses were added. Try again or choose another payment method. | Die Zahlung wurde nicht abgeschlossen, es wurden keine Analysen gutgeschrieben. Versuchen Sie es erneut oder wählen Sie eine andere Zahlungsart.
Платёж ещё обрабатывается. Разборы появятся на балансе сами, повторно платить не нужно. Если их нет через сутки, напишите на support@cityportrait.app. Номер платежа {}. | The payment is still being processed. The analyses will appear in your balance by themselves, so do not pay again. If they are missing after a day, write to support@cityportrait.app. Payment number {}. | Die Zahlung wird noch verarbeitet. Die Analysen erscheinen automatisch in Ihrem Guthaben, bitte zahlen Sie nicht noch einmal. Fehlen sie nach einem Tag, schreiben Sie an support@cityportrait.app. Zahlungsnummer {}.
Платёж получен, но его нужно проверить вручную. Напишите на support@cityportrait.app и укажите номер платежа {}. | The payment arrived but needs a manual check. Write to support@cityportrait.app with the payment number {}. | Die Zahlung ist eingegangen, muss aber manuell geprüft werden. Schreiben Sie an support@cityportrait.app mit der Zahlungsnummer {}.
Этот платёж возвращён. Неиспользованные разборы сняты с баланса. | This payment was refunded. Unused analyses were removed from the balance. | Diese Zahlung wurde erstattet. Nicht genutzte Analysen wurden vom Guthaben abgezogen.
Не удалось проверить оплату. Войдите в тот аккаунт, с которого платили, или напишите на support@cityportrait.app. Номер платежа {}. | We could not check the payment. Sign in to the account you paid from or write to support@cityportrait.app. Payment number {}. | Die Zahlung konnte nicht geprüft werden. Melden Sie sich mit dem Konto an, mit dem Sie bezahlt haben, oder schreiben Sie an support@cityportrait.app. Zahlungsnummer {}.
Продажи временно остановлены. Деньги не списаны. | Sales are paused for now. You have not been charged. | Der Verkauf ist vorübergehend pausiert. Es wurde nichts abgebucht.
Не удалось открыть оплату. Деньги не списаны. Попробуйте позже или напишите на support@cityportrait.app. | The payment page could not be opened. You have not been charged. Try again later or write to support@cityportrait.app. | Die Zahlungsseite konnte nicht geöffnet werden. Es wurde nichts abgebucht. Versuchen Sie es später oder schreiben Sie an support@cityportrait.app.
Проверьте адрес почты. | Check the email address. | Prüfen Sie die E-Mail-Adresse.
Не удалось проверить аккаунт. Войдите заново перед оплатой. | Could not check the account. Sign in again before paying. | Das Konto konnte nicht geprüft werden. Melden Sie sich vor der Zahlung erneut an.
Войти для оплаты | Sign in to pay | Zum Bezahlen anmelden
Выбрать адрес | Choose an address | Adresse wählen
Разбор без оплаты | Analysis without payment | Analyse ohne Zahlung
Перейти к разбору | Go to the analysis | Zur Analyse
Сначала найдите адрес или нажмите на дом на карте. | First find an address or tap a building on the map. | Suchen Sie zuerst eine Adresse oder tippen Sie auf ein Haus.
Категории | Categories | Kategorien
Чем меньше категорий вы выберете, тем больше мест и отзывов попадёт в отчёт по каждой из них. | The fewer categories you choose, the more places and reviews the report includes for each of them. | Je weniger Kategorien Sie wählen, desto mehr Orte und Rezensionen enthält der Bericht zu jeder davon.
Запустить без оплаты | Start without payment | Ohne Zahlung starten
Использовать 1 разбор | Use 1 analysis | 1 Analyse verwenden
Купить разбор | Buy an analysis | Analyse kaufen
Открыть готовый разбор | Open a finished analysis | Fertige Analyse öffnen
Выберите хотя бы одну категорию | Choose at least one category | Wählen Sie mindestens eine Kategorie
Источник не ответил, повторяем запрос | The source did not respond, retrying | Die Quelle hat nicht geantwortet, neuer Versuch
Не удалось загрузить список мест. Адрес сохранён. | Could not load the list of places. The address is kept. | Die Liste der Orte konnte nicht geladen werden. Die Adresse bleibt erhalten.
Ищем магазины, аптеки и остановки | Looking for shops, pharmacies and stops | Wir suchen Geschäfte, Apotheken und Haltestellen
Анализ... | Analysing... | Analyse läuft...
Загружаю данные о заведениях | Loading place data | Daten zu Orten werden geladen
Ждём данные карты. Повторно нажимать не нужно | Waiting for map data. There is no need to press again | Wir warten auf Kartendaten. Sie müssen nicht erneut klicken
Слишком много запросов. Попробуйте позже. | Too many requests. Try again later. | Zu viele Anfragen. Versuchen Sie es später erneut.
Мест: {n} (скрыто {n} безымянных) | Places: {} ({} unnamed hidden) | Orte: {} ({} ohne Namen ausgeblendet)
Сеанс истёк. Войдите в аккаунт заново. | Your session has expired. Please sign in again. | Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.
Сервис авторизации временно недоступен. Повторите попытку. | The sign-in service is temporarily unavailable. Please try again. | Der Anmeldedienst ist vorübergehend nicht verfügbar. Bitte versuchen Sie es erneut.
Разбор района доступен после входа. | The full analysis is available after you sign in. | Die Vollanalyse ist nach der Anmeldung verfügbar.
Собираю... | Collecting... | Wird gesammelt...
Собираю рейтинги и отзывы. Отчёт появится здесь. Это может занять до шести минут | Collecting ratings and reviews. The report will appear here. It can take up to six minutes | Bewertungen und Rezensionen werden gesammelt. Der Bericht erscheint hier. Das kann bis zu sechs Minuten dauern
Откройте тот же разбор повторно, чтобы проверить готовность. | Open the same analysis again to check whether it is ready. | Öffnen Sie dieselbe Analyse erneut, um zu prüfen, ob sie fertig ist.
Собираю | Collecting | Wird gesammelt
{n} с | {} s | {} s
Не удалось получить данные | Could not get the data | Daten konnten nicht abgerufen werden
Отчёт готов. За отведённое время удалось проверить часть мест. | The report is ready. Only some of the places could be checked in time. | Der Bericht ist fertig. In der verfügbaren Zeit konnte nur ein Teil der Orte geprüft werden.
Полный отчёт готов. | The full report is ready. | Der vollständige Bericht ist fertig.
Скачайте PDF. | Download the PDF. | Laden Sie das PDF herunter.
На каждый адрес даём 10 вопросов на 24 часа. | Each address comes with 10 questions for 24 hours. | Zu jeder Adresse gehören 10 Fragen für 24 Stunden.
Выводы по отзывам добавлены в полный отчёт. | Review findings have been added to the full report. | Die Erkenntnisse aus den Rezensionen stehen im vollständigen Bericht.
Не удалось прочитать результат разбора. | Could not read the analysis result. | Das Analyseergebnis konnte nicht gelesen werden.
Собираю данные | Collecting data | Daten werden gesammelt
Школы | Schools | Schulen
Детские сады | Kindergartens | Kitas
Кафе и рестораны | Cafés and restaurants | Cafés und Restaurants
Парковка | Parking | Parken
в радиусе {n} м | within {} m | im Umkreis von {} m
Название не указано | Name not given | Name nicht angegeben
По данным карты | According to the map | Laut Karte
По вечерам сюда могут приходить гости баров и клубов. | In the evening, guests of bars and clubs may come here. | Abends kommen möglicherweise Gäste von Bars und Clubs hierher.
В учебные дни рядом могут быть студенты. | There may be students nearby on study days. | An Vorlesungstagen können Studierende in der Nähe sein.
Утром и после занятий здесь могут встречаться родители с детьми. | You may see parents with children in the morning and after school. | Morgens und nach dem Unterricht sind hier möglicherweise Eltern mit Kindern unterwegs.
В обед здесь могут собираться посетители кафе и ресторанов. | Café and restaurant guests may gather here at lunchtime. | Mittags können sich hier Gäste von Cafés und Restaurants sammeln.
Часть прохожих днём, вероятно, приходит за покупками. | Some passers-by during the day are probably shoppers. | Ein Teil der Passanten kommt tagsüber vermutlich zum Einkaufen.
Рядом — {}. | Nearby: {}. | In der Nähe: {}.
Кто живёт в самом доме, по заведениям определить нельзя. Загляните во двор в будний вечер, когда соседи возвращаются домой. | Places nearby do not tell you who lives in the building. Visit the courtyard on a weekday evening when neighbours come home. | Aus den Orten lässt sich nicht ableiten, wer im Haus wohnt. Schauen Sie an einem Werktagabend im Hof vorbei, wenn die Nachbarn nach Hause kommen.
Жители | Residents | Bewohner
Пробелы | Gaps | Lücken
Нет данных по категориям: {}. | No data for these categories: {}. | Keine Daten zu diesen Kategorien: {}.
В выборке есть места всех шести основных категорий. | The sample includes places from all six main categories. | Die Stichprobe enthält Orte aus allen sechs Hauptkategorien.
Что видно по карте в радиусе {n} м | What the map shows within {} m | Was die Karte im Umkreis von {} m zeigt
Найдено: {n}. | Found: {}. | Gefunden: {}.
Расстояния по прямой от дома. | Straight-line distances from the home. | Luftlinie vom Haus.
Показаны пять ближайших мест. | The five closest places are shown. | Die fünf nächsten Orte werden angezeigt.
В выборке нет таких мест. Это не исключает их наличия рядом. | The sample has no such places. They may still exist nearby. | Die Stichprobe enthält keine solchen Orte. Es kann sie trotzdem in der Nähe geben.
В общей строке образования учтены детские сады. | The education row includes kindergartens. | Die Zeile Bildung enthält auch Kitas.
Ближайший — {}. | The closest is {}. | Am nächsten liegt {}.
⏱ Таймаут AI | ⏱ AI timeout | ⏱ KI-Zeitüberschreitung
Найдите адрес или нажмите на дом на карте, укажите радиус и запустите обзор. | Find an address or tap a building on the map, choose a radius and start the overview. | Suchen Sie eine Adresse oder tippen Sie auf ein Haus, wählen Sie einen Radius und starten Sie den Überblick.
Сохранённые данные за последние сутки. | Saved data from the last 24 hours. | Gespeicherte Daten der letzten 24 Stunden.
Сохранённые данные за последние 20 минут. | Saved data from the last 20 minutes. | Gespeicherte Daten der letzten 20 Minuten.
Демо-данные (DEMO_ANALYSIS=true): сеть недоступна, показан образец района Убуд. | Demo data: the network is unavailable, a sample of Ubud is shown. | Demodaten: Das Netzwerk ist nicht erreichbar, gezeigt wird ein Beispiel aus Ubud.
OpenStreetMap (бесплатно). | OpenStreetMap (free). | OpenStreetMap (kostenlos).
{n} объектов; рейтинги и статусы недоступны — для них нужен ключ Google Places. | {} places; ratings and statuses are not available. | {} Orte; Bewertungen und Status sind nicht verfügbar.
Для сверенных типов заведений показана выборка Google Maps. Остальные объекты взяты из OpenStreetMap. | For verified place types a Google Maps sample is shown. Other places come from OpenStreetMap. | Für geprüfte Ortstypen wird eine Google-Maps-Stichprobe gezeigt. Die übrigen Orte stammen aus OpenStreetMap.
Внутри круга {n} мест из {n} найденных по рамке. | {} of the {} places found are inside the circle. | {} von {} gefundenen Orten liegen im Kreis.
Слишком много запросов, подождите минуту | Too many requests, please wait a minute | Zu viele Anfragen, bitte warten Sie eine Minute
Слишком много запросов | Too many requests | Zu viele Anfragen
Подождите минуту | Please wait a minute | Bitte warten Sie eine Minute
Область слишком большая ({n} км²). | The area is too large ({} km²). | Der Bereich ist zu groß ({} km²).
Выделите квартал до ~60 км², иначе данные будут выборочными и дорогими. | Select up to about 60 km². | Wählen Sie höchstens etwa 60 km².
Не удалось загрузить обзор. Попробуйте ещё раз. | Could not load the overview. Please try again. | Der Überblick konnte nicht geladen werden. Bitte versuchen Sie es erneut.
Вход временно не настроен на сервере. Обратитесь в поддержку. | Sign-in is temporarily not configured on the server. Please contact support. | Die Anmeldung ist auf dem Server vorübergehend nicht eingerichtet. Bitte kontaktieren Sie den Support.
Для глубокого анализа требуется KV | The full analysis is not configured on the server | Die Vollanalyse ist auf dem Server nicht eingerichtet
Сбор Google Maps пока не подключён | Google Maps data collection is not connected yet | Die Google-Maps-Abfrage ist noch nicht verbunden
Ожидается JSON | JSON expected | JSON erwartet
Укажите область | Specify an area | Geben Sie einen Bereich an
Выберите радиус до 1200 м | Choose a radius of up to 1200 m | Wählen Sie einen Radius bis 1200 m
Слишком большая область. Выберите один адрес или уменьшите выделение до 4,53 км² и 2,4 км по каждой стороне. | The area is too large. Choose one address or reduce the selection to 4.53 km² and 2.4 km per side. | Der Bereich ist zu groß. Wählen Sie eine Adresse oder verkleinern Sie die Auswahl auf 4,53 km² und 2,4 km pro Seite.
Учёт расходов не подключён. Платный сбор заблокирован. | Cost tracking is not connected. Paid collection is blocked. | Die Kostenerfassung ist nicht verbunden. Die kostenpflichtige Abfrage ist gesperrt.
Выберите категорию | Choose a category | Wählen Sie eine Kategorie
Недопустимый источник запроса. | The request origin is not allowed. | Die Herkunft der Anfrage ist nicht zulässig.
Тестовый разбор недоступен для этого аккаунта. | Test analysis is not available for this account. | Die Testanalyse ist für dieses Konto nicht verfügbar.
Лимит запросов исчерпан. Попробуйте позже. | Request limit reached. Try again later. | Anfragelimit erreicht. Versuchen Sie es später erneut.
Предыдущий разбор прервался. Новый сбор не запущен. Обратитесь в поддержку. | The previous analysis was interrupted. No new collection was started. Please contact support. | Die vorherige Analyse wurde unterbrochen. Es wurde keine neue Abfrage gestartet. Bitte kontaktieren Sie den Support.
Сбор прерван. Повторного запуска не было. | Collection was interrupted. It was not restarted. | Die Abfrage wurde unterbrochen. Sie wurde nicht neu gestartet.
Разбор уже запущен или выдача временно недоступна. Новый разбор не списан. | An analysis is already running or temporarily unavailable. No new analysis was charged. | Eine Analyse läuft bereits oder ist vorübergehend nicht verfügbar. Es wurde keine neue Analyse abgezogen.
Суточный бюджет сбора исчерпан или запуск приостановлен. Разбор не списан. Лимит обновится в 03:00 UTC+3. | The daily collection budget is used up or launches are paused. No analysis was charged. The limit resets at 03:00 UTC+3. | Das Tagesbudget ist aufgebraucht oder Starts sind pausiert. Es wurde keine Analyse abgezogen. Das Limit wird um 03:00 UTC+3 zurückgesetzt.
Не удалось завершить этап «{}». | Could not finish the step “{}”. | Der Schritt „{}“ konnte nicht abgeschlossen werden.
Этап «{}». | Step “{}”. | Schritt „{}“.
Получен некорректный ответ. | The response was invalid. | Die Antwort war ungültig.
Истекло время ожидания. | The request timed out. | Zeitüberschreitung.
Не удалось соединиться с Apify. | Could not connect to Apify. | Keine Verbindung zu Apify.
Этап не завершён. Подробности в журнале Worker. | The step did not finish. Details are in the Worker log. | Der Schritt wurde nicht beendet. Details stehen im Worker-Protokoll.
сбор данных Apify | Apify data collection | Apify-Datenabfrage
резервирование бюджета Apify в D1 | reserving the Apify budget in D1 | Reservierung des Apify-Budgets in D1
запись запуска Apify в D1 | saving the Apify run to D1 | Speichern des Apify-Laufs in D1
запись результатов сбора в D1 | saving the collected data to D1 | Speichern der Ergebnisse in D1
проверка мест в радиусе | checking places within the radius | Prüfung der Orte im Radius
подготовка отчёта | preparing the report | Vorbereitung des Berichts
запись расхода DeepSeek в D1 | saving the DeepSeek cost to D1 | Speichern der DeepSeek-Kosten in D1
сохранение отчёта в KV | saving the report to KV | Speichern des Berichts in KV
запись готового отчёта в D1 | saving the finished report to D1 | Speichern des fertigen Berichts in D1
В выбранном радиусе не получено подходящих мест. | No suitable places were received within the selected radius. | Im gewählten Radius wurden keine passenden Orte gefunden.
Проверьте запуск в админке. | Check the run in the admin panel. | Prüfen Sie den Lauf im Adminbereich.
Обратитесь в поддержку. | Please contact support. | Bitte kontaktieren Sie den Support.
Автоматического перезапуска не было. | It was not restarted automatically. | Es gab keinen automatischen Neustart.
Срок хранения отчёта истёк или результат ещё недоступен. | The report has expired or is not available yet. | Der Bericht ist abgelaufen oder noch nicht verfügbar.
Чат доступен после платного разбора. | The chat is available after a paid analysis. | Der Chat ist nach einer bezahlten Analyse verfügbar.
Лимит вопросов исчерпан. Попробуйте позже. | Question limit reached. Try again later. | Fragenlimit erreicht. Versuchen Sie es später erneut.
Обсуждаю только выбранный район. Спросите про шум, транспорт, магазины, парки, школы или просмотр квартиры. | I only discuss the selected area. Ask about noise, transport, shops, parks, schools or the viewing. | Ich spreche nur über die gewählte Gegend. Fragen Sie nach Lärm, Verkehr, Geschäften, Parks, Schulen oder der Besichtigung.
Проверьте доступ к отчёту. На один разбор доступны 10 вопросов в течение 24 часов. | Check your access to the report. Each analysis includes 10 questions within 24 hours. | Prüfen Sie Ihren Zugriff auf den Bericht. Jede Analyse enthält 10 Fragen innerhalb von 24 Stunden.
Проверьте координаты | Check the coordinates | Prüfen Sie die Koordinaten
Карта домов временно недоступна. | The building map is temporarily unavailable. | Die Gebäudekarte ist vorübergehend nicht verfügbar.
вход отменён: {} | sign-in cancelled: {} | Anmeldung abgebrochen: {}
провайдер не вернул код | the provider did not return a code | der Anbieter hat keinen Code zurückgegeben
ссылка входа устарела, попробуйте ещё раз | the sign-in link has expired, please try again | der Anmeldelink ist abgelaufen, bitte versuchen Sie es erneut
провайдер не ответил, попробуйте ещё раз | the provider did not respond, please try again | der Anbieter hat nicht geantwortet, bitte versuchen Sie es erneut
не удалось получить профиль у провайдера | could not get the profile from the provider | das Profil konnte nicht vom Anbieter abgerufen werden
Вход Telegram пока не настроен | Telegram sign-in is not configured yet | Die Telegram-Anmeldung ist noch nicht eingerichtet
Недопустимый источник входа | The sign-in origin is not allowed | Die Herkunft der Anmeldung ist nicht zulässig
Подтвердите вход в Telegram заново | Confirm the Telegram sign-in again | Bestätigen Sie die Telegram-Anmeldung erneut
подпись Telegram не совпала, попробуйте ещё раз | the Telegram signature did not match, please try again | die Telegram-Signatur stimmt nicht überein, bitte versuchen Sie es erneut
Выберите тип запроса. | Choose a request type. | Wählen Sie eine Art der Anfrage.
Опишите вопрос. | Describe your question. | Beschreiben Sie Ihre Frage.
Отправка в Telegram пока не настроена. Напишите на support@cityportrait.app. | Sending to Telegram is not configured yet. Email support@cityportrait.app. | Das Senden an Telegram ist noch nicht eingerichtet. Schreiben Sie an support@cityportrait.app.
Вы уже отправили несколько запросов сегодня. Мы ответим на них. | You have already sent several requests today. We will reply to them. | Sie haben heute bereits mehrere Anfragen gesendet. Wir werden sie beantworten.
Не удалось отправить запрос. Напишите на support@cityportrait.app. | Could not send the request. Email support@cityportrait.app. | Die Anfrage konnte nicht gesendet werden. Schreiben Sie an support@cityportrait.app.
Войдите перед оплатой. | Sign in before paying. | Melden Sie sich vor der Zahlung an.
Оформление временно недоступно. | Purchases are temporarily unavailable. | Käufe sind vorübergehend nicht möglich.
Тест | Test | Test
Не настроены лимиты расходов. | Spending limits are not configured. | Ausgabenlimits sind nicht eingerichtet.
Этот разбор уже запущен. Дождитесь результата. | This analysis is already running. Please wait for the result. | Diese Analyse läuft bereits. Bitte warten Sie auf das Ergebnis.
Использованы все 7 разборов администратора. Лимит обновится в 03:00 UTC+3. | All 7 administrator analyses have been used. The limit resets at 03:00 UTC+3. | Alle 7 Administratoranalysen wurden verwendet. Das Limit wird um 03:00 UTC+3 zurückgesetzt.
Общий дневной лимит исчерпан ({n} из {n}). | The shared daily limit is reached ({} of {}). | Das gemeinsame Tageslimit ist erreicht ({} von {}).
Обновление в 03:00 UTC+3. | It resets at 03:00 UTC+3. | Zurücksetzung um 03:00 UTC+3.
За последние 30 дней нет готового разбора с такими параметрами. | There is no finished analysis with these settings from the last 30 days. | Aus den letzten 30 Tagen gibt es keine fertige Analyse mit diesen Einstellungen.
Нет доступных разборов. Выберите тариф. | No analyses available. Choose a plan. | Keine Analysen verfügbar. Wählen Sie einen Tarif.
Ответы ИИ по этому отчёту приостановлены после повторных сбоев. | AI answers for this report are paused after repeated failures. | KI-Antworten zu diesem Bericht sind nach wiederholten Fehlern pausiert.
Вопрос не списан. | No question was charged. | Es wurde keine Frage abgezogen.
ИИ временно недоступен. | The AI is temporarily unavailable. | Die KI ist vorübergehend nicht verfügbar.
AI недоступен — отчёт собран по данным анализа | The AI is unavailable, the report was built from the analysis data | Die KI ist nicht verfügbar, der Bericht basiert auf den Analysedaten
Круг слишком большой: {n} км радиуса. | The circle is too large: {} km radius. | Der Kreis ist zu groß: {} km Radius.
Уменьшите до 4 км, иначе данные будут выборочными. | Reduce it to 4 km. | Verkleinern Sie ihn auf 4 km.
Похоже, область — открытая вода или пустыня. Выделите жилой квартал. | The area looks like open water or desert. Select a residential area. | Der Bereich scheint offenes Wasser oder Wüste zu sein. Wählen Sie ein Wohngebiet.
Зона определена: {} | Area identified: {} | Gegend erkannt: {}
{n} мест в зоне | {} places in the area | {} Orte in der Gegend
{}: заведений по выбранным категориям не нашлось. | {}: no places in the selected categories. | {}: keine Orte in den gewählten Kategorien.
Попробуйте расширить область или сменить категории. | Try a larger area or other categories. | Versuchen Sie einen größeren Bereich oder andere Kategorien.
Заведений не нашлось, и место не опознано. | No places were found and the location was not recognised. | Es wurden keine Orte gefunden und die Lage wurde nicht erkannt.
Проверьте, что это не вода/пустыня. | Check that it is not water or desert. | Prüfen Sie, dass es nicht Wasser oder Wüste ist.
Неизвестный маршрут: {} | Unknown route: {} | Unbekannte Route: {}
OpenStreetMap временно недоступен | OpenStreetMap is temporarily unavailable | OpenStreetMap ist vorübergehend nicht verfügbar
С прошлого слепка ({n} дн назад) статусы не менялись. | No status changes since the last snapshot ({} days ago). | Keine Statusänderungen seit der letzten Momentaufnahme (vor {} Tagen).
С прошлого слепка ({n} дн назад): {}. | Since the last snapshot ({} days ago): {}. | Seit der letzten Momentaufnahme (vor {} Tagen): {}.
Не тратьте дорогу: эти точки помечены закрытыми в картах. | These places are marked as closed on maps. | Diese Orte sind in Karten als geschlossen markiert.
Закрыто навсегда | Permanently closed | Dauerhaft geschlossen
Временно не работают | Temporarily closed | Vorübergehend geschlossen
Может быть ремонт или сезонность — лучше уточнить перед визитом. | It may be renovation or the season. Check before you go. | Grund kann eine Renovierung oder die Saison sein. Fragen Sie vor dem Besuch nach.
Сейчас закрыто: {n} | Closed now: {} | Jetzt geschlossen: {}
Часы работы проверены на момент анализа. | Opening hours were checked at the time of the analysis. | Die Öffnungszeiten wurden zum Zeitpunkt der Analyse geprüft.
Высокий рейтинг без толпы | High rating without the crowds | Hohe Bewertung ohne Andrang
Отличные оценки при небольшом числе отзывов — часто это локальные места. | Excellent ratings from relatively few reviews, often local favourites. | Hervorragende Bewertungen bei wenigen Rezensionen, oft Geheimtipps der Nachbarschaft.
Много отзывов, низкий рейтинг | Many reviews, low rating | Viele Rezensionen, niedrige Bewertung
Толпа есть, а качество хромает — чаще всего это туристические точки. | Busy places with weak ratings, often aimed at tourists. | Gut besucht, aber schwach bewertet, oft Touristenlokale.
Изменения с прошлого слепка | Changes since the last snapshot | Änderungen seit der letzten Momentaufnahme
аптека/клиника в пешей доступности | a pharmacy or clinic within walking distance | Apotheke oder Klinik in Gehweite
школы и садики для семей с детьми | schools and kindergartens for families | Schulen und Kitas für Familien
спортзалы, йога, бассейны | gyms, yoga, pools | Fitnessstudios, Yoga, Schwimmbäder
бытовые сервисы: прачечная, почта, химчистка | everyday services: laundry, post, dry cleaning | Alltagsdienste: Wäscherei, Post, Reinigung
банкоматы и отделения банков | ATMs and bank branches | Geldautomaten und Bankfilialen
места, куда сходить вечером | places to go in the evening | Orte für den Abend
в выборке не найдено — {} | none found in the sample: {} | nicht in der Stichprobe gefunden: {}
мало ({n}) — {} | few ({}): {} | wenige ({}): {}
Баланс | Balance | Ausgewogenheit
сильный перекос в еду — для жителей не хватает сервисов не-еда | mostly food places, few other services for residents | überwiegend Gastronomie, wenige andere Dienste für Bewohner
Плотность | Density | Dichte
низкая плотность POI — район больше «проездной», чем «жилой» | few places on the map | wenige Orte auf der Karte
сильный | strong | stark
средний | average | durchschnittlich
слабый | weak | schwach
очень слабый | very weak | sehr schwach
Индекс {n}/100 — {} городской профиль ({n} мест на {n} км²). | Score {}/100: {} urban profile ({} places in {} km²). | Index {}/100: {} ausgeprägtes städtisches Profil ({} Orte auf {} km²).
Ядро инфраструктуры: {}. | Main infrastructure: {}. | Wichtigste Infrastruktur: {}.
Средний рейтинг ★{n} по картам. | Average map rating ★{}. | Durchschnittliche Kartenbewertung ★{}.
{n} точек закрыто навсегда — уже не в счёт. | Permanently closed and not counted: {}. | Dauerhaft geschlossen und nicht mitgezählt: {}.
{n} временно не работают. | Temporarily closed: {}. | Vorübergehend geschlossen: {}.
На карте отмечено мало мест. Проверьте пеший путь до магазина и остановки. | The map shows few places. Check the walk to a shop and a stop. | Die Karte zeigt nur wenige Orte. Prüfen Sie den Fußweg zu Geschäft und Haltestelle.
Мало мест в выборке: {} | Few places in the sample: {} | Wenige Orte in der Stichprobe: {}
Проверьте пеший маршрут от дома до нужных мест. | Check the walking route from the home to the places you need. | Prüfen Sie den Fußweg vom Haus zu den Orten, die Sie brauchen.
Что есть рядом | What is nearby | Was es in der Nähe gibt
Места с рейтингом | Rated places nearby | Bewertete Orte in der Nähe
★{n} ({n} отзывов) | ★{} ({} reviews) | ★{} ({} Rezensionen)
{} ★{n} {n} отз. | {} ★{} · {} reviews | {} ★{} · {} Rezensionen
{n} отз. | {} reviews | {} Rezensionen
{} {n} отз. | {} · {} reviews | {} · {} Rezensionen
ЗАКРЫТО НАВСЕГДА | PERMANENTLY CLOSED | DAUERHAFT GESCHLOSSEN
{} ({n} м) | {} ({} m) | {} ({} m)
бытовые сервисы | everyday services | Alltagsdienste
Закрытые места | Closed places | Geschlossene Orte
Чего может не хватать рядом | What may be missing nearby | Was in der Nähe fehlen könnte
★ {n} из 5 | ★ {} out of 5 | ★ {} von 5
Что есть вокруг дома | What is around the home | Was es rund ums Haus gibt
На карте отмечено {n} объектов. | The map shows {} places. | Die Karte zeigt {} Orte.
Плотность — {n} на км². | The density is {} per km². | Die Dichte beträgt {} pro km².
Что проверить перед арендой | What to check before you commit | Was Sie vor dem Vertrag prüfen sollten
остановки | a stop | Haltestelle
продуктового магазина | a grocery shop | Lebensmittelgeschäft
аптеки | pharmacies | Apotheken
бара или клуба | a bar or club | Bar oder Club
школы | schools | Schulen
кафе или ресторана | a café or restaurant | Café oder Restaurant
От дома до аптеки около {n} м по прямой. | It is about {} m in a straight line to a pharmacy. | Bis zur nächsten Apotheke sind es etwa {} m Luftlinie.
От дома до школы около {n} м по прямой. | It is about {} m in a straight line to a school. | Bis zur nächsten Schule sind es etwa {} m Luftlinie.
От дома до {} около {n} м по прямой. | It is about {2} m in a straight line to {1}. | Entfernung vom Haus ({1}): etwa {2} m Luftlinie.
Пройдите этот путь пешком, чтобы понять, сколько времени займут переходы и обходы дворов. | Walk this route to see how long crossings and detours take. | Gehen Sie diesen Weg zu Fuß, um zu sehen, wie lange Übergänge und Umwege dauern.
Назначьте просмотр на время, когда вы обычно возвращаетесь с работы. | Book the viewing for the time you usually come home. | Vereinbaren Sie die Besichtigung zu der Zeit, zu der Sie gewöhnlich nach Hause kommen.
По пути от остановки посмотрите, хорошо ли освещены переходы и двор. | On the way from the stop, check whether the crossings and courtyard are well lit. | Achten Sie auf dem Weg von der Haltestelle darauf, ob Übergänge und Hof gut beleuchtet sind.
В спальне откройте окно на минуту, а затем закройте. Так вы услышите, насколько окна приглушают уличный шум. | Open the bedroom window for a minute, then close it. You will hear how well it blocks street noise. | Öffnen Sie das Schlafzimmerfenster eine Minute lang und schließen Sie es wieder. So hören Sie, wie gut es Straßenlärm dämpft.
Неполная выборка. | Incomplete sample. | Unvollständige Stichprobe.
Сбор не завершился. Показаны только полученные места в выбранном радиусе. | Collection did not finish. Only the places received within the selected radius are shown. | Die Abfrage wurde nicht abgeschlossen. Es werden nur die erhaltenen Orte im gewählten Radius angezeigt.
Заведения в самом доме | Businesses inside the building | Betriebe im Haus selbst
Лучшие места рядом по отзывам | Best-reviewed places nearby | Am besten bewertete Orte in der Nähe
Места в выборке Google Maps | Places in the Google Maps sample | Orte in der Google-Maps-Stichprobe
Что отмечают посетители рядом | What visitors nearby mention | Was Besucher in der Nähe erwähnen
Шум и музыка | Noise and music | Lärm und Musik
На просмотре попросите минуту тишины и откройте окно в спальне. Если рядом есть бары, вернитесь к дому в пятницу после десяти, когда гости выходят на улицу. | At the viewing, ask for a minute of silence and open the bedroom window. If there are bars nearby, come back on a Friday after ten, when guests step outside. | Bitten Sie bei der Besichtigung um eine Minute Stille und öffnen Sie das Schlafzimmerfenster. Gibt es Bars in der Nähe, kommen Sie an einem Freitag nach zehn Uhr wieder, wenn die Gäste nach draußen gehen.
Если вы за рулём, попробуйте припарковаться у подъезда в то время, когда обычно возвращаетесь с работы. Спросите у хозяина, входит ли место во дворе в аренду и нужен ли пропуск. | If you drive, try parking near the entrance at the time you usually come home. Ask the owner whether a parking space is included and whether you need a permit. | Wenn Sie Auto fahren, versuchen Sie, zu Ihrer üblichen Heimkehrzeit in der Nähe des Eingangs zu parken. Fragen Sie den Eigentümer, ob ein Stellplatz dazugehört und ob ein Ausweis nötig ist.
По дороге на просмотр засеките, сколько займёт путь от остановки до подъезда с учётом светофоров. Если часто возвращаетесь поздно, посмотрите, когда уходит последний рейс. | On the way to the viewing, time the walk from the stop to the entrance, including traffic lights. If you often come home late, check when the last service leaves. | Stoppen Sie auf dem Weg zur Besichtigung, wie lange Sie von der Haltestelle bis zum Eingang brauchen, Ampeln eingeschlossen. Wenn Sie oft spät heimkommen, prüfen Sie die letzte Abfahrt.
Запахи | Smells | Gerüche
Загляните во двор со стороны спальни. Если под окнами вытяжка кафе, лучше открыть окно во время обеда, когда кухня работает в полную силу. | Look at the courtyard on the bedroom side. If a café vent is below the windows, open them at lunchtime when the kitchen is busiest. | Sehen Sie sich den Hof auf der Schlafzimmerseite an. Liegt der Abzug eines Cafés unter den Fenstern, öffnen Sie sie zur Mittagszeit, wenn die Küche voll läuft.
Стройка и ремонт | Construction and repairs | Bau und Renovierung
Если вы работаете из дома, зайдите в квартиру ещё и в будний день до обеда. Так будет проще понять, слышны ли работы за закрытыми окнами. | If you work from home, also visit on a weekday before noon. You will hear whether the works are audible through closed windows. | Wenn Sie zu Hause arbeiten, besuchen Sie die Wohnung auch an einem Werktagvormittag. So merken Sie, ob die Arbeiten bei geschlossenen Fenstern zu hören sind.
Зелёные зоны | Green spaces | Grünflächen
Попробуйте дойти до зелёной зоны от подъезда. Вход в парк может оказаться на другой стороне квартала. | Try walking to the green space from the entrance. The park gate may be on the other side of the block. | Gehen Sie vom Eingang zur Grünfläche. Der Parkeingang kann auf der anderen Seite des Blocks liegen.
В отзывах о заведениях рядом есть жалобы на то, что трудно найти свободное место. Уточните, есть ли у жильцов свой въезд во двор и закреплено ли за квартирой место. | Reviews of nearby places complain that it is hard to find a free space. Ask whether residents have their own courtyard entrance and whether the home has an assigned space. | In Rezensionen zu Orten in der Nähe wird beklagt, dass freie Parkplätze schwer zu finden sind. Fragen Sie, ob Bewohner eine eigene Hofeinfahrt haben und ob zur Wohnung ein fester Stellplatz gehört.
Об этом пишут посетители разных заведений поблизости. | Visitors to several nearby places mention this. | Besucher mehrerer Orte in der Nähe erwähnen das.
В отзывах об одном из соседних заведений эту тему поднимают не раз. | Reviews of one nearby place mention this more than once. | In Rezensionen zu einem Ort in der Nähe wird das mehrfach erwähnt.
{n} ч {n} мин | {} h {} min | {} Std. {} Min.
{n} ч | {} h | {} Std.
В день летнего солнцестояния светло около {}, а в день зимнего — {}. | On the summer solstice daylight lasts about {}, on the winter solstice {}. | Zur Sommersonnenwende ist es etwa {} hell, zur Wintersonnenwende {}.
В равноденствие день длится около {}, высота солнца в полдень — {n}°. | At the equinox the day lasts about {} and the noon sun stands at {}°. | Zur Tagundnachtgleiche dauert der Tag etwa {}, die Mittagssonne steht bei {}°.
В самый длинный день года здесь светло около {}, в самый короткий — {}, а в дни равноденствия весной и осенью — {}. | The longest day of the year has about {} of daylight here, the shortest {}, and the spring and autumn equinoxes {}. | Am längsten Tag des Jahres ist es hier etwa {} hell, am kürzesten {}, zur Tagundnachtgleiche im Frühling und Herbst {}.
В полдень у летнего солнцестояния солнце поднимается на {n}°, в равноденствие — на {n}°, у зимнего солнцестояния — всего на {n}°. | At noon the sun rises to {}° around the summer solstice, {}° at the equinox and only {}° around the winter solstice. | Mittags steht die Sonne zur Sommersonnenwende bei {}°, zur Tagundnachtgleiche bei {}° und zur Wintersonnenwende nur bei {}°.
Если напротив стоит другой дом, зимой он может закрывать свет даже в середине дня. | A building opposite may block the light in winter even at midday. | Ein Gebäude gegenüber kann im Winter selbst mittags das Licht nehmen.
Обратите внимание, затеняют ли окна соседние дома и деревья. | Check whether nearby buildings and trees shade the windows. | Achten Sie darauf, ob Nachbargebäude und Bäume die Fenster beschatten.
Солнце | Sunlight | Sonne
Солнце. | Sunlight. | Sonne.
Для утреннего света выбирайте восточные окна, для вечернего — западные. | Choose east-facing windows for morning light and west-facing ones for the evening. | Wählen Sie Ostfenster für Morgenlicht und Westfenster für Abendlicht.
Ближайший адрес относится к району {}. | The nearest address belongs to the {} district. | Die nächste Adresse gehört zum Stadtteil {}.
На карте эта часть района обозначена как {}. | The map calls this part {}. | Die Karte bezeichnet diesen Teil als {}.
Ближайший к дому адрес находится в районе {}. | The nearest address is in {}. | Die nächste Adresse liegt in {}.
Районы и жилые комплексы рядом | Districts and housing estates nearby | Stadtteile und Wohnanlagen in der Nähe
Расстояния до меток или центров объектов указаны по прямой в радиусе 2 км. | Straight-line distances to labels or centres within 2 km. | Luftlinie zu Beschriftungen oder Mittelpunkten im Umkreis von 2 km.
До бара 176 м | Bar 176 m away | Bar in 176 m Entfernung
В отзывах упоминают громкую музыку. В пятницу после 22 часов откройте окно в спальне и послушайте, что слышно с улицы. | Visitors mention loud music. On Friday after 10 pm, open the bedroom window and listen. | Gäste erwähnen laute Musik. Öffnen Sie am Freitag nach 22 Uhr das Schlafzimmerfenster und achten Sie auf den Straßenlärm.
Характер района | Character of the area | Charakter der Gegend
{n} м от дома | {} m from the home | {} m vom Haus
Творческий район. Здесь обычно много кофеен, небольших студий и магазинов, а по вечерам на улицах людно. Уточните, не выходят ли окна на бары и летние веранды. | A creative area. It usually has many coffee shops, small studios and shops, and busy streets in the evening. Check whether the windows face bars or outdoor terraces. | Eine kreative Gegend. Meist gibt es viele Cafés, kleine Studios und Läden, und abends sind die Straßen belebt. Prüfen Sie, ob die Fenster zu Bars oder Außenterrassen zeigen.
Студенческий район. Обычно это недорогие кафе, оживлённые вечера и частая смена соседей. В учебный год здесь шумнее, летом заметно тише. Уточните, сколько квартир в подъезде сдаётся. | A student area. This usually means affordable cafés, lively evenings and neighbours who change often. It is louder during term and much quieter in summer. Ask how many flats in the building are rented out. | Eine studentisch geprägte Gegend. Das bedeutet meist günstige Cafés, belebte Abende und häufig wechselnde Nachbarn. Im Semester ist es lauter, im Sommer deutlich ruhiger. Fragen Sie, wie viele Wohnungen im Haus vermietet sind.
Деловой район. В будни днём много офисных сотрудников, утром и вечером загружены дороги, а в выходные становится тихо. Проверьте, какие магазины работают в субботу и воскресенье. | A business area. Office workers fill it on weekdays, roads are busy in the morning and evening, and weekends are quiet. Check which shops open on Saturday and Sunday. | Ein Geschäftsviertel. Werktags sind viele Büroangestellte unterwegs, morgens und abends ist viel Verkehr, am Wochenende wird es ruhig. Prüfen Sie, welche Läden samstags und sonntags öffnen.
Туристический район. Людно круглый год, особенно в сезон, а цены в кафе обычно выше. Спросите, есть ли в доме квартиры посуточно. | A tourist area. It is crowded all year, especially in season, and cafés usually cost more. Ask whether the building has short-stay flats. | Ein touristisches Viertel. Es ist ganzjährig belebt, besonders in der Saison, und Cafés sind meist teurer. Fragen Sie, ob es im Haus Ferienwohnungen gibt.
Спокойный жилой район. Обычно здесь повседневные магазины, школы и меньше ночной жизни. Проверьте, как добираться домой поздно вечером. | A calm residential area. It usually has everyday shops, schools and less nightlife. Check how you would get home late in the evening. | Eine ruhige Wohngegend. Meist gibt es Läden für den Alltag, Schulen und weniger Nachtleben. Prüfen Sie, wie Sie spätabends nach Hause kommen.
Район считается дорогим. Обычно это ухоженные дома и более высокие цены на жильё и услуги. Сравните стоимость с соседними кварталами и уточните платежи за обслуживание дома. | The area is considered expensive. This usually means well-kept buildings and higher prices for housing and services. Compare prices with nearby neighbourhoods and ask about building charges. | Die Gegend gilt als teuer. Das bedeutet meist gepflegte Häuser und höhere Preise für Wohnen und Dienstleistungen. Vergleichen Sie die Preise mit Nachbarvierteln und fragen Sie nach den Nebenkosten.
Это общее впечатление о районе, а не данные о жителях дома. | This is a general impression of the area, not data about the residents of the building. | Das ist ein allgemeiner Eindruck der Gegend, keine Angabe über die Bewohner des Hauses.
Один клик | One click | Ein Klick
Двойной клик | Double click | Doppelklick
выделяет категорию на карте | highlights a category on the map | hebt eine Kategorie auf der Karte hervor
возвращает все категории | brings all categories back | zeigt wieder alle Kategorien
Коротко о месте | The place in brief | Der Ort in Kürze
Плюсы | Advantages | Vorteile
Кому подойдёт | Who it suits | Für wen es passt
Продукты рядом: до ближайшего магазина {n} м. | Groceries close by: the nearest shop is {} m away. | Lebensmittel in der Nähe: Der nächste Laden ist {} m entfernt.
Остановка рядом: до неё {n} м. | Public transport close by: the stop is {} m away. | Haltestelle in der Nähe: Sie ist {} m entfernt.
Есть где гулять: до ближайшего парка {n} м. | Somewhere to walk: the nearest park is {} m away. | Platz zum Spazieren: Der nächste Park ist {} m entfernt.
Аптека рядом: до неё {n} м. | Pharmacy close by: it is {} m away. | Apotheke in der Nähe: Sie ist {} m entfernt.
Большой выбор кафе и ресторанов: {n} в пределах 500 м. | Plenty of cafés and restaurants: {} within 500 m. | Viele Cafés und Restaurants: {} im Umkreis von 500 m.
Школа или детский сад недалеко: до ближайшего {n} м. | School or kindergarten not far: the nearest is {} m away. | Schule oder Kindergarten nicht weit: {} m bis zur nächsten Einrichtung.
Возможен шум вечером: ближайший бар или клуб в {n} м. | Possible evening noise: the nearest bar or club is {} m away. | Abends möglicherweise laut: Die nächste Bar oder der nächste Club ist {} m entfernt.
Возможен шум вечером: баров и клубов в пределах 500 м — {n}. | Possible evening noise: {} bars and clubs within 500 m. | Abends möglicherweise laut: {} Bars und Clubs im Umkreis von 500 m.
Посетители мест рядом упоминают шум или музыку. | Visitors to nearby places mention noise or music. | Besucher von Orten in der Nähe erwähnen Lärm oder Musik.
Посетители мест рядом упоминают стройку или ремонт. | Visitors to nearby places mention construction or renovation. | Besucher von Orten in der Nähe erwähnen Baustellen oder Renovierungen.
Посетители мест рядом жалуются на парковку. | Visitors to nearby places complain about parking. | Besucher von Orten in der Nähe beklagen die Parksituation.
Посетители мест рядом упоминают запахи. | Visitors to nearby places mention smells. | Besucher von Orten in der Nähe erwähnen Gerüche.
Далеко за продуктами: ближайший вариант в {n} м. | Groceries are far: the nearest option is {} m away. | Weiter Weg zum Einkaufen: Die nächste Möglichkeit ist {} m entfernt.
Далеко до остановки: ближайший вариант в {n} м. | The stop is far: the nearest option is {} m away. | Weiter Weg zur Haltestelle: Die nächste Möglichkeit ist {} m entfernt.
Далеко до аптеки: ближайший вариант в {n} м. | The pharmacy is far: the nearest option is {} m away. | Weiter Weg zur Apotheke: Die nächste Möglichkeit ist {} m entfernt.
Продуктовые магазины в радиусе {n} м на карте не отмечены. | No grocery shops are marked on the map within {} m. | Im Umkreis von {} m sind auf der Karte keine Lebensmittelläden verzeichnet.
Остановки в радиусе {n} м на карте не отмечены. | No stops are marked on the map within {} m. | Im Umkreis von {} m sind auf der Karte keine Haltestellen verzeichnet.
Аптеки в радиусе {n} м на карте не отмечены. | No pharmacies are marked on the map within {} m. | Im Umkreis von {} m sind auf der Karte keine Apotheken verzeichnet.
В самом доме работают заведения: {n}. | Businesses in the building itself: {}. | Betriebe im Haus selbst: {}.
Возможны шум, запахи и доставка. | Noise, smells and deliveries are possible. | Lärm, Gerüche und Lieferverkehr sind möglich.
Тем, кто живёт без машины: остановка и продукты рядом. | People without a car: a stop and groceries are close by. | Menschen ohne Auto: Haltestelle und Lebensmittel sind in der Nähe.
Семье с детьми: рядом учёба и место для прогулок. | Families with children: a school or kindergarten and somewhere to walk are close by. | Familien mit Kindern: Schule oder Kindergarten und Platz zum Spazieren sind in der Nähe.
Тем, кто часто ест вне дома. | People who often eat out. | Menschen, die oft auswärts essen.
Владельцам собак и тем, кто любит гулять. | Dog owners and people who like walking. | Hundebesitzer und alle, die gern spazieren gehen.
Обычный день пешком | An ordinary day on foot | Ein normaler Tag zu Fuß
Остановка, продукты и аптека — всё в пределах {n} м от дома. | A stop, groceries and a pharmacy are all within {} m of the home. | Haltestelle, Lebensmittel und Apotheke liegen alle höchstens {} m vom Haus entfernt.
Расстояния по прямой, реальный путь длиннее. | Distances are in a straight line, the real walk is longer. | Entfernungen in Luftlinie, der tatsächliche Weg ist länger.
Утро | Morning | Morgens
День | Daytime | Tagsüber
Вечер | Evening | Abends
Кофе и выпечка | Coffee and pastries | Kaffee und Gebäck
Остановка | Stop | Haltestelle
Школа или сад | School or kindergarten | Schule oder Kindergarten
Ужин | Dinner | Abendessen
Прогулка | Walk | Spaziergang
Чек-лист для просмотра | Viewing checklist | Checkliste für die Besichtigung
Вернитесь к дому в пятницу после 22:00: бар или клуб в {n} м. | Come back on a Friday after 10 pm: there is a bar or club {} m away. | Kommen Sie an einem Freitag nach 22 Uhr wieder: Eine Bar oder ein Club ist {} m entfernt.
Вернитесь к дому вечером, когда соседи уже дома. | Come back in the evening when the neighbours are home. | Kommen Sie abends wieder, wenn die Nachbarn zu Hause sind.
Спросите, до какого часа работают заведения в доме, где у них вытяжка и куда приезжает доставка. | Ask how late the businesses in the building stay open, where their extractor vents out and where deliveries arrive. | Fragen Sie, wie lange die Betriebe im Haus geöffnet sind, wo ihre Abluft austritt und wo Lieferungen ankommen.
Пройдите от остановки до подъезда с часами в руках. | Walk from the stop to the entrance and time it. | Gehen Sie von der Haltestelle zum Eingang und stoppen Sie die Zeit.
Закройте окна в спальне и минуту послушайте. | Close the bedroom windows and listen for a minute. | Schließen Sie die Schlafzimmerfenster und hören Sie eine Minute hin.
Определите по компасу, куда выходят окна. | Use a compass to see which way the windows face. | Prüfen Sie mit einem Kompass, in welche Richtung die Fenster zeigen.
Включите воду на кухне и в ванной: проверьте напор и как быстро идёт горячая. | Run the kitchen and bathroom taps: check the pressure and how quickly hot water comes. | Drehen Sie das Wasser in Küche und Bad auf: Prüfen Sie den Druck und wie schnell es warm wird.
Осмотрите углы, откосы и потолок в ванной: нет ли плесени и следов протечек. | Look at the corners, window reveals and bathroom ceiling for mould and leak marks. | Sehen Sie sich Ecken, Fensterlaibungen und die Badezimmerdecke auf Schimmel und Wasserflecken an.
Проверьте мобильную связь в каждой комнате. | Check the mobile signal in every room. | Prüfen Sie den Handyempfang in jedem Zimmer.
Попросите счета за отопление и коммунальные услуги за зимний месяц. | Ask for the heating and utility bills for a winter month. | Lassen Sie sich die Heiz- und Nebenkosten für einen Wintermonat zeigen.
Уточните, где можно парковаться и сколько это стоит. | Ask where you can park and what it costs. | Fragen Sie, wo Sie parken können und was es kostet.
Сфотографируйте счётчики и дефекты до подписания договора. | Photograph the meters and any defects before you sign. | Fotografieren Sie Zähler und Mängel vor der Unterschrift.
Пример отчёта | Example report | Beispielbericht
Какой адрес лучше | Which address is better | Welche Adresse besser ist
Ссылка на отчёт | Link to the report | Link zum Bericht
Выбираете между квартирами? Compare покажет, какой адрес лучше по тому, что для вас важно: тишина, транспорт, магазины, парки или школы. | Choosing between homes? Compare shows which address is better by what matters to you: quiet, transport, shops, parks or schools. | Sie wählen zwischen Wohnungen? Compare zeigt, welche Adresse nach Ihren Kriterien besser ist: Ruhe, Verkehrsanbindung, Läden, Parks oder Schulen.
Поделиться ссылкой | Share link | Link teilen
Копировать | Copy | Kopieren
Отключить ссылку | Turn off link | Link deaktivieren
Создаём ссылку… | Creating the link… | Link wird erstellt…
Отчёт и адрес увидит каждый, у кого есть ссылка. Она действует 30 дней. | Anyone with the link can see the report and the address. It works for 30 days. | Jeder mit dem Link sieht den Bericht und die Adresse. Er gilt 30 Tage.
Ссылка скопирована. | Link copied. | Link kopiert.
Скопируйте выделенную ссылку. | Copy the selected link. | Kopieren Sie den markierten Link.
Ссылка отключена. У тех, кто открыл её недавно, она может проработать ещё минуту. | The link is off. It may work for another minute for those who opened it recently. | Der Link ist deaktiviert. Wer ihn kürzlich geöffnet hat, kann ihn eventuell noch eine Minute nutzen.
Не удалось создать ссылку. Попробуйте позже. | Could not create the link. Please try later. | Der Link konnte nicht erstellt werden. Bitte versuchen Sie es später.
Отчёт не найден. | Report not found. | Bericht nicht gefunden.
Срок хранения отчёта истёк. Ссылку можно создать в течение 30 дней после разбора. | The report is no longer stored. A link can be created within 30 days of the analysis. | Der Bericht ist nicht mehr gespeichert. Ein Link lässt sich innerhalb von 30 Tagen nach der Analyse erstellen.
Ссылка больше не работает: срок истёк или владелец её отключил. | This link no longer works: it has expired or the owner turned it off. | Dieser Link funktioniert nicht mehr: Er ist abgelaufen oder wurde deaktiviert.
Этим отчётом с вами поделились по ссылке. | This report was shared with you by link. | Dieser Bericht wurde per Link mit Ihnen geteilt.
Проверить свой адрес | Check your own address | Eigene Adresse prüfen
Пример отчёта. Адрес и заведения вымышлены, структура та же, что в платном разборе. | Example report. The address and businesses are invented, the structure is the same as in the paid analysis. | Beispielbericht. Adresse und Betriebe sind erfunden, der Aufbau entspricht der bezahlten Analyse.
Не удалось открыть пример отчёта. Попробуйте позже. | Could not open the example report. Please try later. | Der Beispielbericht konnte nicht geöffnet werden. Bitte versuchen Sie es später.
Ещё выводов об этом адресе в разборе: {n}. | More findings about this address in the full analysis: {}. | Weitere Erkenntnisse zu dieser Adresse in der Vollanalyse: {}.
Сравнение адресов | Address comparison | Adressvergleich
Добавьте ещё один адрес, чтобы увидеть, какой лучше. | Add another address to see which one is better. | Fügen Sie eine weitere Adresse hinzu, um zu sehen, welche besser ist.
Что для вас важно? | What matters to you? | Was ist Ihnen wichtig?
Меньше баров рядом | Fewer bars nearby | Weniger Bars in der Nähe
Ближе остановка | Closer stop | Nähere Haltestelle
Ближе продукты | Closer groceries | Näherer Lebensmittelladen
Ближе парк | Closer park | Näherer Park
Ближе школа или сад | Closer school or kindergarten | Nähere Schule oder Kita
Выше рейтинг мест | Better-rated places | Besser bewertete Orte
Меньше заведений в доме | Fewer businesses in the building | Weniger Betriebe im Haus
{n} в пределах 300 м | {} within 300 m | {} im Umkreis von 300 m
не хватает данных | not enough data | nicht genug Daten
почти одинаково | about the same | etwa gleich
По этим критериям адреса почти одинаковы. | The addresses are about equal by these criteria. | Nach diesen Kriterien sind die Adressen etwa gleich.
Явного лидера нет. | There is no clear leader. | Es gibt keinen klaren Favoriten.
По вашим критериям лучше | Better by your criteria | Nach Ihren Kriterien besser
Впереди по {n} из {n} критериев, где есть разница. | Ahead on {} of the {} criteria that differ. | Vorn bei {} von {} Kriterien mit Unterschied.
Скачать сравнение | Download comparison | Vergleich herunterladen
Вывод | Verdict | Fazit
По критериям | By criterion | Nach Kriterien
Радиус | Radius | Umkreis
Вывод зависит от выбранных критериев. Окончательное решение принимайте после просмотра. | The verdict depends on the chosen criteria. Make the final decision after a viewing. | Das Fazit hängt von den gewählten Kriterien ab. Entscheiden Sie endgültig erst nach der Besichtigung.
Адрес добавлен в сравнение. | The address was added to the comparison. | Die Adresse wurde zum Vergleich hinzugefügt.
Парк | Park | Park
Подготовка отчёта | Each report ready in | Jeder Bericht fertig in
мало оценок | too few ratings | zu wenige Bewertungen
меньше минуты | under 1 minute | unter 1 Minute
3–6 минут | 3–6 minutes | 3–6 Minuten
Адресов в одном сравнении | Addresses in one comparison | Adressen in einem Vergleich
до 3 | up to 3 | bis zu 3
до 7 | up to 7 | bis zu 7
Отчёт за 3–6 минут | Report in 3–6 minutes | Bericht in 3–6 Minuten
Каждый отчёт за 3–6 минут | Each report in 3–6 minutes | Jeder Bericht in 3–6 Minuten
Отчёт готовится 3–6 минут. Страницу лучше не закрывать. | The report takes 3–6 minutes. It is best to keep this page open. | Der Bericht dauert 3–6 Minuten. Lassen Sie die Seite am besten geöffnet.
Сравниваю | Comparing | Vergleich läuft
Сравниваем адреса | Comparing the addresses | Adressen werden verglichen
Добавить второй адрес | Add a second address | Zweite Adresse hinzufügen
Добавить следующий адрес | Add the next address | Nächste Adresse hinzufügen
Выбрать второй адрес | Choose the second address | Zweite Adresse wählen
Выбрать следующий адрес | Choose the next address | Nächste Adresse wählen
Выберите второй адрес | Choose the second address | Wählen Sie die zweite Adresse
Выберите следующий адрес | Choose the next address | Wählen Sie die nächste Adresse
Найдите адрес в поиске или нажмите на дом на карте. Радиус и категории останутся такими же, как в первом разборе. | Search for an address or tap a building on the map. The radius and categories stay the same as in the first analysis. | Suchen Sie eine Adresse oder tippen Sie auf ein Haus auf der Karte. Umkreis und Kategorien bleiben wie in der ersten Analyse.
Адрес выбран. Теперь сравните его с уже разобранным. Обычный разбор без сравнения запускается ниже кнопкой «Разбор района». | Address chosen. Now compare it with the one you have already analysed. For a plain analysis, use “Full analysis” below. | Adresse gewählt. Vergleichen Sie sie jetzt mit der bereits analysierten. Für eine einfache Analyse nutzen Sie unten „Vollanalyse“.
Сравнить оба адреса | Compare both addresses | Beide Adressen vergleichen
Сравнить адреса: {n} | Compare {} addresses | {} Adressen vergleichen
Категории из первого разбора | Categories from the first analysis | Kategorien aus der ersten Analyse
Спишется 1 разбор. | This uses 1 analysis. | Dafür wird 1 Analyse verwendet.
Сравнение будет готово через 3–6 минут. | The comparison will be ready in 3–6 minutes. | Der Vergleich ist in 3–6 Minuten fertig.
Адресов в сравнении: {n}. | Addresses in the comparison: {}. | Adressen im Vergleich: {}.
Открыть отчёт-сравнение | Open the comparison report | Vergleichsbericht öffnen
Сравнение адресов готово. Отчёт по этому адресу тоже сохранён, вопросы можно задать ниже. | The address comparison is ready. The report for this address is available too, and you can ask questions below. | Der Adressvergleich ist fertig. Der Bericht zu dieser Adresse ist ebenfalls verfügbar, Fragen können Sie unten stellen.
Выше оценки | Better ratings | Bessere Bewertungen
дальше {n} м | more than {} m away | mehr als {} m entfernt
Чем отличаются адреса | How the addresses differ | Worin sich die Adressen unterscheiden
Лучше остальных | Better than the rest | Besser als die anderen
Уступает | Falls behind | Schwächer
нет явных | nothing clear | nichts Eindeutiges
Лучше | Better | Besser
Итог | Result | Ergebnis
О чём пишут в отзывах | What reviews mention | Themen in Rezensionen
Лучшие места рядом | Best places nearby | Beste Orte in der Nähe
Бесплатный | Free | Kostenlos
Платный | Paid | Bezahlt
Хранение отчёта в профиле | Report kept in the profile | Bericht im Profil gespeichert
30 дней | 30 days | 30 Tage
Отчёт хранится в профиле 30 дней. | The report stays in your profile for 30 days. | Der Bericht bleibt 30 Tage in Ihrem Profil.
Отчёт временно недоступен. Повторите попытку. | The report is unavailable right now. Please try again. | Der Bericht ist gerade nicht verfügbar. Bitte versuchen Sie es erneut.
Не удалось загрузить оплаченные отчёты. Откройте профиль ещё раз. | Could not load your paid reports. Open the profile again. | Ihre bezahlten Berichte konnten nicht geladen werden. Öffnen Sie das Profil erneut.
Оплаченные отчёты: {n} | Paid reports: {} | Bezahlte Berichte: {}
Хранятся 30 дней и открываются на любом устройстве после входа. | Kept for 30 days. Sign in on any device to open them. | 30 Tage gespeichert. Nach der Anmeldung auf jedem Gerät abrufbar.
хранится до {} | kept until {} | gespeichert bis {}
Открываем отчёт | Opening the report | Bericht wird geöffnet
Удалить оплаченный отчёт на всех устройствах? Вернуть его не получится. | Delete this paid report on all devices? It cannot be restored. | Diesen bezahlten Bericht auf allen Geräten löschen? Er lässt sich nicht wiederherstellen.
Дождитесь готовности текущего отчёта. | Wait until the current report is ready. | Warten Sie, bis der aktuelle Bericht fertig ist.
`;

const LANGS = ["en","ru","de"];
let LANG = (() => {
    const asked = new URLSearchParams(location.search).get("lang");
    let saved = null;
    try {
        if (LANGS.includes(asked)) localStorage.setItem("cp_lang",asked);
        saved = localStorage.getItem("cp_lang");
    } catch { /* storage is optional */ }
    return [asked,saved].find(l=>LANGS.includes(l)) || "en";
})();
const uiLocale = () => ({en:"en-GB",ru:"ru-RU",de:"de-DE"})[LANG];

const phraseBook = new Map(), englishBook = new Map(), templates = [];
const sentences = text => text.split(/(?<=[.!?…])\s+/);
for (const line of PHRASES.split("\n")) {
    const row = line.split(" | ");
    if (row.length !== 3) continue;
    const [ru,en] = row;
    if (!englishBook.has(en)) englishBook.set(en,row);
    if (/\{n?\}/.test(ru)) {
        const source = ru.replace(/[.*+?^$()|[\]\\]/g,"\\$&").replace(/\{n\}/g,"([-+−]?\\d[\\d.,\u00a0\u202f]*)").replace(/\{\}/g,"(.+?)");
        // Specific templates win over the ones made mostly of free text.
        templates.push({re:new RegExp("^"+source+"$"),row,weight:ru.replace(/\{n?\}/g,"").length,kinds:ru.match(/\{n?\}/g)});
        continue;
    }
    phraseBook.set(ru,row);
    // Messages are often joined from complete sentences, so each one is known on its own too.
    const parts = row.map(sentences);
    if (parts[0].length > 1 && parts.every(p=>p.length===parts[0].length))
        parts[0].forEach((part,i)=>{ if (!phraseBook.has(part)) phraseBook.set(part,parts.map(p=>p[i])); });
}
templates.sort((a,b)=>b.weight-a.weight);

const CYRILLIC = /[А-Яа-яЁё]/;
const localNumber = value => LANG==="en" ? value.replace(/^(-?\d+),(\d{1,2})$/,"$1.$2") : value;
function lookup(text) {
    const column = LANG==="de" ? 2 : 1;
    const known = phraseBook.get(text);
    if (known) return known[column];
    // Category names inside a sentence start with a small letter.
    const upper = phraseBook.get(text.charAt(0).toUpperCase()+text.slice(1));
    if (upper) return LANG==="de" ? upper[column] : upper[column].charAt(0).toLowerCase()+upper[column].slice(1);
    for (const {re,row,kinds} of templates) {
        const found = text.match(re);
        if (!found) continue;
        let next = 0;
        // A placeholder is one value. Text with several sentences is translated sentence by sentence.
        if (found.slice(1).some(v=>/[.!?] +[А-ЯЁ]|·$/.test(v))) continue;
        const values = found.slice(1).map((v,i)=>kinds[i]==="{n}" ? localNumber(v) : tr(v));
        return row[column].replace(/\{(\d?)\}/g,(_,n)=>values[n ? n-1 : next++]);
    }
    return null;
}

/** Translate one phrase. Unknown text, such as a place name, is returned unchanged. */
function tr(text) {
    const result = translate(text);
    if (result!==text) {
        if (origins.size > 6000) origins.clear();
        origins.set(result.trim(),text.trim());
    }
    return result;
}
/** The same in a fixed language: a chat answer follows the question, not the interface. */
function inLanguage(lang,run) {
    const current = LANG;
    LANG = LANGS.includes(lang) ? lang : current;
    try { return run(); } finally { LANG = current; }
}
// Translation -> Russian source, for text that scripts insert already translated.
const origins = new Map();
function translate(text) {
    if (LANG==="ru" || typeof text!=="string" || !CYRILLIC.test(text)) return text;
    const [,before,body,after] = text.match(/^(\s*(?:#{1,3} |[-—·] )?)([\s\S]*?)(\s*)$/);
    const normal = body.replace(/[ \n\t]+/g," ");
    let whole = lookup(normal);
    if (whole==null && /[^.][.:,]$/.test(normal)) {
        whole = lookup(normal.slice(0,-1));
        if (whole!=null) whole += normal.slice(-1);
    }
    if (whole==null && /[^.]$/.test(normal)) {
        whole = lookup(normal+".");
        if (whole!=null) whole = whole.replace(/\.$/,"");
    }
    if (whole!=null) return before+whole+after;
    const lines = sentences(body);
    if (lines.length > 1) return before+lines.map(tr).join(" ")+after;
    for (const separator of ["\n"," · ","; ",", "]) {
        const pieces = body.split(separator);
        if (pieces.length < 2) continue;
        const done = pieces.map(tr);
        // A comma may be part of an address or a name: translate only a fully known list.
        if (separator!==", " || done.every((p,i)=>p!==pieces[i] || !CYRILLIC.test(p))) return before+done.join(separator)+after;
    }
    const pair = body.match(/^(.+?)(: | — )(.+)$/);
    return pair ? before+tr(pair[1])+pair[2]+tr(pair[3])+after : text;
}
/** Markdown reports: keep the bold markers and translate the text between them. */
function trText(markdown) {
    if (LANG==="ru" || typeof markdown!=="string") return markdown;
    return markdown.split("\n").map(line=>line.split("**").map(tr).join("**")).join("\n");
}

// ---------- Page text ----------
// Every translated text node and attribute remembers its Russian source, so the language can change
// without a reload: results, the map and the chat stay as they are.
const TEXT_ATTRIBUTES = ["title","aria-label","placeholder","data-label"];
const ALL_ATTRIBUTES = [...TEXT_ATTRIBUTES,"content","data-standard"];
const sources = new WeakMap();
const RAW = "[data-raw],script,style,textarea";
const column = () => ({ru:0,en:1,de:2})[LANG];

function slots(root,visit,names) {
    const nodes = root.nodeType===3 ? [root] : [];
    if (root.nodeType!==3) {
        const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const element of [...(root.nodeType===1 ? [root] : []),...root.querySelectorAll("*")])
            for (const name of names) if (element.hasAttribute(name)) visit(element,name,element.getAttribute(name));
    }
    for (const node of nodes) if (node.data.trim() && !node.parentElement?.closest(RAW)) visit(node,"",node.data);
}
function put(target,name,source,value) {
    const known = sources.get(target) || {};
    known[name] = {source,value};
    sources.set(target,known);
    if (name) { if (target.getAttribute(name)!==value) target.setAttribute(name,value); }
    else if (target.data!==value) target.data = value;
}
const framed = (text,change) => {
    const [,before,body,after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return before+change(body)+after;
};

// Text added by scripts is Russian. Names of places and what the user typed are marked data-raw.
function translateSlot(target,name,text) {
    if (LANG==="ru" || sources.get(target)?.[name]?.value===text) return;
    const next = tr(text);
    if (next!==text) put(target,name,text,next);
}

function legalLinks() {
    // Legal pages exist in Russian and English only.
    for (const link of document.querySelectorAll("a[href]")) {
        const page = link.getAttribute("href").match(/^\/(terms|privacy|refunds|cookies)(?:-en)?\.html$/);
        if (page) link.setAttribute("href","/"+page[1]+(LANG==="ru" ? "" : "-en")+".html");
    }
}

// The markup is English. Turn it into the chosen language once, before other scripts read it.
function translateMarkup() {
    document.documentElement.lang = LANG;
    slots(document.documentElement,(target,name,text)=>{
        const row = englishBook.get(text.trim().replace(/\s+/g," "));
        if (row) put(target,name,{row},framed(text,()=>row[column()]));
    },ALL_ATTRIBUTES);
    legalLinks();
}
translateMarkup();

new MutationObserver(records=>{
    for (const r of records) {
        if (r.type==="childList") r.addedNodes.forEach(node=>{ if (node.nodeType===1 || node.nodeType===3) slots(node,translateSlot,TEXT_ATTRIBUTES); });
        else if (r.type==="characterData") slots(r.target,translateSlot,TEXT_ATTRIBUTES);
        else translateSlot(r.target,r.attributeName,r.target.getAttribute(r.attributeName)||"");
    }
}).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:TEXT_ATTRIBUTES});

/** Change the language in place. Scripts redraw canvases and dates on "languagechange". */
function setLanguage(lang) {
    if (!LANGS.includes(lang) || lang===LANG) return;
    const found = [];
    slots(document.documentElement,(target,name,text)=>{
        const known = sources.get(target)?.[name];
        let source = known?.value===text ? known.source : null;
        if (!source && CYRILLIC.test(text)) source = text;
        if (!source) {
            const body = text.trim().replace(/\s+/g," ");
            if (origins.has(body)) source = framed(text,()=>origins.get(body));
            else if (englishBook.has(body)) source = {row:englishBook.get(body)};
        }
        if (source) found.push([target,name,text,source]);
    },ALL_ATTRIBUTES);
    LANG = lang;
    document.documentElement.lang = lang;
    for (const [target,name,text,source] of found)
        put(target,name,source,source.row ? framed(text,()=>source.row[column()]) : tr(source));
    legalLinks();
    try { localStorage.setItem("cp_lang",lang); } catch { /* storage is optional */ }
    const url = new URL(location.href);
    if (url.searchParams.has("lang")) {
        url.searchParams.set("lang",lang);
        history.replaceState(history.state,"",url);
    }
    document.dispatchEvent(new CustomEvent("cp-language"));
}

// The Worker searches and writes reports in the same language.
{
    const send = window.fetch;
    if (send) window.fetch = (url,options) => typeof url==="string" && url.startsWith("/api/")
        ? send.call(window,url,{...options,headers:{...options?.headers,"x-lang":LANG}}) : send.call(window,url,options);

    const select = document.getElementById("lang-select");
    if (select) {
        select.value = LANG;
        select.onchange = () => {
            setLanguage(select.value);
            // Anonymous counters for the admin page: language only.
            window.fetch?.("/api/visit?switch=1",{method:"POST",keepalive:true})?.catch?.(()=>{});
        };
        window.fetch?.("/api/visit",{method:"POST",keepalive:true})?.catch?.(()=>{});
    }
}
