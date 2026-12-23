// Address selection shares the existing circle, report and district workflows.
const rentEl = key => document.getElementById(key);
if (new URLSearchParams(location.search).get("tools") === "1") rentEl("map-tools").classList.add("tools-enabled");
let rental, housePin;
const comparisons = [];
const initialNote = rentEl("rent-note").innerHTML;
const needs = {
    "Продукты": ["supermarket","convenience","greengrocer"],
    "Транспорт": ["bus_stop","station","subway_entrance","tram_stop"],
    "Аптеки": ["pharmacy"],
    "Парки": ["park","garden"],
    "Школы и сады": ["school","kindergarten"],
    "Бары и клубы": ["bar","nightclub","pub"]
};

function resetRental() {
    clearOutlines();
    clearHouse();
    rental = null;
    savePlace();
    drawComparison();
    if (housePin) map.removeLayer(housePin);
    rentEl("rent-controls").hidden = true;
    rentEl("rent-title").textContent = "Что рядом с домом?";
    rentEl("rent-note").innerHTML = initialNote;
}

function resetAnalysis() {
    resetRental();
    for (const layer of [state.markersLayer,state.heatLayer,state.scrapedMarkersLayer]) layer?.remove();
    Object.assign(state,{bbox:null,areaName:"",changes:null,brief:null,alerts:[],reportCache:null,
        paidReport:null,chatHistory:[],scrapeRunId:null,scores:null,organizations:[],scrapedData:[],orgText:"",
        freshness:null,gaps:[],apify:null,dataSource:"",scrapeEnriched:false,
        lastCategories:null,categories:{},activeFilter:null,markersLayer:null,heatLayer:null,scrapedMarkersLayer:null});
    for (const id of ["scores-panel","report-btn","quick-questions"]) rentEl(id).style.display="none";
    for (const id of ["rent-list","chat-messages","report-text"]) rentEl(id).replaceChildren();
    rentEl("new-analysis").hidden = true;
    rentEl("search-input").value = rentEl("chat-input").value = "";
    updateChatInputState();
    renderChangesBlock();
    ensureChatIntro();
}
rentEl("new-analysis").onclick = clearDrawnArea;
const desktopLayout = matchMedia("(min-width:921px)");
function placeResetButton() {
    const button=rentEl("new-analysis");
    if (desktopLayout.matches) document.querySelector("#rent .rent-label").after(button);
    else rentEl("map-actions").append(button);
}
desktopLayout.addEventListener("change",placeResetButton);
placeResetButton();

const radiusInputs = document.querySelectorAll('#rent-radius input');
function getRadius() { return Number([...radiusInputs].find(i=>i.checked)?.value) || 800; }
function setRadius(meters) { for (const i of radiusInputs) i.checked = Number(i.value)===meters; }

// The fragment never reaches the server, so the address stays in this browser.
function savePlace() {
    if (!history.replaceState || (location.hash && !/^#(home|map)=/.test(location.hash))) return;
    const hash = rental ? "#home="+[rental.lat,rental.lon,rental.radius,encodeURIComponent(rental.name)].join(",") : "";
    history.replaceState(null,"",location.pathname+location.search+hash);
    if (!rental) saveMapPosition();
}
function restorePlace() {
    let hash = location.hash;
    try {
        if (!hash) hash = sessionStorage.getItem("cp_return") || "";
        sessionStorage.removeItem("cp_return");
    } catch {}
    const view = hash.match(/^#map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)$/);
    if (view && !location.hash) return map.setView([+view[2],+view[3]],+view[1],{animate:false});
    const home = hash.match(/^#home=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+),(.*)$/);
    if (!home) return;
    const lat=+home[1], lon=+home[2], radius=+home[3];
    if (Math.abs(lat)>90 || Math.abs(lon)>180 || ![400,800,1200].includes(radius)) return;
    let name;
    try { name=decodeURIComponent(home[4]).slice(0,220); } catch { /* damaged link */ }
    setRadius(radius);
    selectRental(lat,lon,name || lat.toFixed(5)+" / "+lon.toFixed(5),true);
    rentEl("search-input").value=rental?.name || "";
}

function selectRental(lat,lon,name,quiet=false) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    previewRequest?.abort();
    clearAreaLayers();
    const radius = getRadius();
    const center = L.latLng(lat,lon);
    const layer = L.circle(center,{radius,color:"#cd815d",weight:2,interactive:false,fillOpacity:.07});
    drawnItems.addLayer(layer);
    const b = layer.getBounds();
    Object.assign(state,{drawnLayer:layer,areaShape:"circle",circle:{lat,lon,radius},
        bbox:[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()].join(","),
        areaName:"",changes:null,brief:null,alerts:[],reportCache:null,scores:null,organizations:[],scrapedData:[],orgText:"",lastCategories:null});
    for (const l of [state.markersLayer,state.heatLayer,state.scrapedMarkersLayer]) if(l) map.removeLayer(l);
    for (const id of ["scores-panel","report-btn","quick-questions"]) rentEl(id).style.display="none";
    rental = {lat,lon,name,radius,center,bbox:state.bbox};
    rentEl("new-analysis").hidden = false;
    requestOutlines(rental);
    requestHouse(rental);
    savePlace();
    housePin = L.circleMarker(center,{radius:7,color:"#fff",fillColor:"#b75532",fillOpacity:1}).addTo(map);
    housePin.bindTooltip("Дом",{permanent:true,direction:"top"});
    drawComparison();
    map.fitBounds(b,{padding:[22,22]});
    rentEl("rent-title").textContent = name.split(",").slice(0,2).join(",");
    rentEl("rent-list").replaceChildren();
    rentEl("rent-controls").hidden = false;
    rentEl("rent-save").hidden = true;
    updateChatInputState();
    rentEl("actions-panel").style.display = "flex";
    if (isMobile()) { showAnalyzeToolbar(); if (!quiet) openMobileChat(); }
    else rentEl("sidebar").scrollTop = 0;
    rentEl("rent-note").textContent = "Выберите радиус и нажмите «Обзор района» или «Разбор района».";
    renderChangesBlock();
}

function previewUnavailable(message) {
    if (!rental || rental.bbox !== state.bbox) return addBotMessage(message);
    const retry = document.createElement("button");
    retry.textContent = "Повторить";
    retry.onclick = () => runFreeAnalysis(state.lastCategories || []);
    rentEl("rent-note").replaceChildren(message + " ", retry);
}

function showRental(places,data) {
    if (!rental || rental.bbox !== state.bbox) return;
    const rows = {};
    let nightlife = Infinity;
    rentEl("rent-list").replaceChildren();
    for (const [label,tags] of Object.entries(needs)) {
        const distances = places.filter(p=>p.status!=="CLOSED_PERMANENTLY" && p.types?.some(t=>tags.includes(t)))
            .map(p=>Math.round(rental.center.distanceTo([p.lat,p.lon])));
        const nearest = Math.min(...distances);
        if (tags.includes("bar")) nightlife = nearest;
        rows[label] = distances.length ? distances.length+" · "+nearest+" м" : "—";
        const line = document.createElement("div");
        line.append(label, Object.assign(document.createElement("b"),{textContent:rows[label]}));
        rentEl("rent-list").append(line);
    }
    rentEl("rent-note").textContent = (nightlife < 250 ?
        "Рядом есть ночные заведения. Проверьте шум вечером и уточните, куда выходят окна. " : "") +
        (data.demo ? "Демонстрационные данные. " : "") +
        "В каждой строке — число мест и расстояние по прямой до ближайшего. Прочерк означает, что данных нет.";
    if (data.synced) rentEl("rent-note").append(" Список мест может быть неполным.");
    if (data.fallback) rentEl("rent-note").append(" Использованы сохранённые данные за последние сутки.");
    if (data.area?.locality && /^-?[0-9.]+ \/ -?[0-9.]+$/.test(rental.name)) {
        rentEl("rent-title").textContent=data.area.locality;
    } else if (data.area?.locality) {
        const name = document.createElement("strong");
        name.textContent = data.area.locality;
        rentEl("rent-note").prepend(name, document.createElement("br"));
    }
    rental.rows = rows;
    rental.nearby = places.filter(p=>p.status!=="CLOSED_PERMANENTLY" && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .map(p=>({...p,meters:Math.round(rental.center.distanceTo([p.lat,p.lon]))}))
        .filter(p=>p.meters<=rental.radius).sort((a,b)=>a.meters-b.meters);
    renderHouse();
    updateChatInputState();
    const save = rentEl("rent-save");
    save.hidden = !comparisonLimit();
    save.disabled = false;
    save.textContent = "Сравнить";
    if (testerOverview() && !currentPaidRun()) rentEl("rent-note").append(" Можно сравнить до семи адресов.");
}

function comparisonLimit() {
    if(testerOverview()) return 7;
    return currentPaidRun() && state.paidReport.capacity > 1 ? state.paidReport.capacity : 0;
}

rentEl("rent-save").onclick = () => {
    if (!rental?.rows || !comparisonLimit() || comparisons.includes(rental)) return;
    if (comparisons.length >= comparisonLimit()) {
        addBotMessage("Уберите один адрес из сравнения, чтобы добавить новый.");
        return;
    }
    if(comparisons.length && comparisons[0].owner!==currentUser.id) comparisons.length=0;
    rental.owner = currentUser.id;
    comparisons.push(rental);
    rentEl("rent-save").textContent="Добавлено";
    rentEl("rent-save").disabled=true;
    drawComparison();
};
function drawComparison() {
    const box = rentEl("rent-compare");
    box.replaceChildren();
    if (!comparisons.length || comparisons[0].owner !== currentUser?.id) return;
    const table = document.createElement("table");
    const header = table.insertRow();
    header.insertCell().textContent = "Адреса";
    comparisons.forEach((p,i)=>{
        const btn = document.createElement("button");
        btn.textContent = p.name.split(",").slice(0,2).join(",")+" · "+p.radius+" м ×";
        btn.title = "Убрать из сравнения";
        btn.onclick = () => { if(p===rental) {rentEl("rent-save").disabled=false;rentEl("rent-save").textContent="Сравнить";} comparisons.splice(i,1); drawComparison(); };
        header.insertCell().append(btn);
    });
    for (const key of ["Рейтинг мест","Мест в выборке рейтингов",...Object.keys(needs)]) {
        const row = table.insertRow();
        row.insertCell().textContent = key;
        comparisons.forEach(p=>row.insertCell().textContent=p.rows[key] ?? "—");
    }
    const inside = table.insertRow();
    inside.insertCell().textContent = "Заведения в доме";
    comparisons.forEach(p=>inside.insertCell().textContent=p.house?.building ? String(houseVenues(p).length) : "—");
    box.append(table);
}
rentEl("rent-radius").onchange = () => {
    if (paidPending) return setRadius(rental?.radius || 800);
    if (rental) selectRental(rental.lat,rental.lon,rental.name);
};
drawnItems.on("layerremove",e=>{ if (rental && e.layer === state.drawnLayer) resetRental(); });
map.on("draw:edited",resetRental);
function choosePoint(lat,lon,name,search=false) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const pick = () => {
        map.closePopup();
        rentEl("search-input").value=name;
        selectRental(lat,lon,name);
    };
    // A search result is already an explicit choice. A tap on the map can be accidental.
    if (search) return pick();
    const box = document.createElement("div");
    box.className = "point-choice";
    const title = document.createElement("strong");
    title.textContent = name;
    const button = document.createElement("button");
    button.textContent = "Выбрать этот дом";
    button.onclick = pick;
    box.append(title,button);
    L.popup({maxWidth:245,autoPanPaddingTopLeft:[32,110]}).setLatLng([lat,lon]).setContent(box).openOn(map);
}
map.on("click",e=>{
    if ((state.bbox && state.scores) || previewRequest || paidPending || activeTool || circleState || (state.drawnLayer && !rental)) return;
    if (e.originalEvent?.target?.closest?.(".leaflet-popup, .leaflet-control, button, a")) return;
    const {lat,lng} = e.latlng;
    choosePoint(lat,lng,lat.toFixed(5)+" / "+lng.toFixed(5));
});
rentEl("mobile-handle").onkeydown = e=>{ if (e.key==="Enter") openMobileChat(); };

// ---------- Venues inside the selected building ----------
const houseLayer=L.layerGroup().addTo(map);
const houseCache=new Map();
const venueTypes={hairdresser:"Парикмахерская",beauty:"Салон красоты",massage:"Массаж",cosmetics:"Косметика",convenience:"Продукты",
    supermarket:"Супермаркет",bakery:"Пекарня",butcher:"Мясной магазин",greengrocer:"Овощи и фрукты",alcohol:"Алкоголь",tobacco:"Табак",
    florist:"Цветы",clothes:"Одежда",shoes:"Обувь",jewelry:"Украшения",optician:"Оптика",books:"Книги",gift:"Подарки",electronics:"Электроника",
    mobile_phone:"Связь",furniture:"Мебель",hardware:"Хозтовары",laundry:"Прачечная",dry_cleaning:"Химчистка",tailor:"Ателье",kiosk:"Киоск",
    restaurant:"Ресторан",cafe:"Кафе",bar:"Бар",pub:"Паб",fast_food:"Быстрое питание",nightclub:"Ночной клуб",ice_cream:"Мороженое",
    pharmacy:"Аптека",clinic:"Клиника",doctors:"Врач",doctor:"Врач",dentist:"Стоматология",hospital:"Больница",veterinary:"Ветеринар",
    bank:"Банк",atm:"Банкомат",post_office:"Почта",school:"Школа",kindergarten:"Детский сад",library:"Библиотека",theatre:"Театр",cinema:"Кинотеатр",
    parcel_locker:"Постамат",fitness_centre:"Фитнес",gym:"Спортзал",hotel:"Отель",hostel:"Хостел",apartment:"Апартаменты",guest_house:"Гостевой дом",
    museum:"Музей",gallery:"Галерея",lawyer:"Юрист",notary:"Нотариус",estate_agent:"Агентство недвижимости",company:"Офис компании",
    government:"Госучреждение",insurance:"Страхование",accountant:"Бухгалтерия",travel_agency:"Турагентство",it:"Офис ИТ",yes:"Заведение"};
const plainName=s=>String(s||"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");

function houseNumber(name) {
    // "Brīvības iela 40, Rīga" or "40, Brīvības iela, Rīga": the number is short and near the street.
    for(const part of String(name||"").split(",").slice(0,2)) {
        const found=part.trim().match(/(?:^|\s)(\d{1,4}\s?[\p{L}]?(?:[/-]\d{1,4}[\p{L}]?)?)$/u);
        if(found) return found[1].trim();
    }
    return "";
}
function clearHouse() {
    houseLayer.clearLayers();
    rentEl("house").hidden=true;
}
function isInHouse(building,p) {
    return containsLabel(building.rings,{lat:p.lat,lng:p.lon});
}
// The map inventory of the building plus rated places that fall inside the same outline.
function houseVenues(home) {
    const report=home?.house;
    if(!report?.building) return [];
    const venues=report.places.map(p=>({...p}));
    for(const p of home.nearby || []) {
        if(!p.name || p.name==="Без названия" || !isInHouse(report.building,p)) continue;
        const known=venues.find(v=>plainName(v.name)===plainName(p.name));
        if(known) { known.rating=p.rating; continue; }
        venues.push({name:p.name,type:p.types?.[0]||p.amenity||"",category:p.category_ui||"",floor:"",hours:"",lat:p.lat,lon:p.lon,rating:p.rating});
    }
    return venues;
}
function venueLabel(p) {
    if(venueTypes[p.type]) return venueTypes[p.type];
    if(p.category && !/^другое$/i.test(p.category)) return p.category;
    return p.type.replace(/_/g," ").replace(/^./,c=>c.toUpperCase());
}
async function requestHouse(home) {
    clearHouse();
    const box=rentEl("house"),note=rentEl("house-note");
    rentEl("house-list").replaceChildren();
    box.hidden=false;
    loadingText(note,"Смотрим, что есть в самом доме");
    const number=houseNumber(home.name),key=[home.lat,home.lon,number].join();
    if(!houseCache.has(key)) houseCache.set(key,fetch("/api/building?"+new URLSearchParams({lat:home.lat,lon:home.lon,house:number}))
        .then(r=>r.ok?r.json():null).then(d=>Array.isArray(d?.places)?d:null).catch(()=>null));
    const report=await houseCache.get(key);
    if(!report) houseCache.delete(key);
    if(home!==rental) return;
    if(!report) {
        const retry=document.createElement("button");
        retry.textContent="Повторить";
        retry.onclick=()=>{ if(home===rental) requestHouse(home); };
        return note.replaceChildren("Карта домов не ответила. ",retry);
    }
    home.house=report;
    renderHouse();
    drawComparison();
}
function renderHouse() {
    const report=rental?.house;
    if(!report) return;
    const list=rentEl("house-list"),note=rentEl("house-note"),building=report.building;
    list.replaceChildren();
    houseLayer.clearLayers();
    if(!building) {
        note.textContent="В этой точке на карте нет здания. Нажмите на сам дом, чтобы увидеть заведения внутри.";
        return;
    }
    L.polygon(building.rings,{interactive:false,color:"#b75532",weight:3,fillOpacity:.22}).addTo(houseLayer);
    if(building.address && /^-?[0-9.]+ \/ -?[0-9.]+$/.test(rental.name)) rentEl("rent-title").textContent=building.address;
    const venues=houseVenues(rental);
    const facts=[building.address,building.levels&&"этажей: "+building.levels,building.year&&"год постройки: "+building.year].filter(Boolean);
    note.replaceChildren();
    if(facts.length) {
        facts.forEach((fact,i)=>{ if(i) note.append(" · "); note.append(document.createTextNode(fact)); });
        note.append(document.createElement("br"));
    }
    note.append(venues.length ? "Заведений в доме: "+venues.length+". Проверьте, не мешают ли они соседям." :
        "На карте в этом доме нет заведений. Первый этаж всё равно осмотрите на месте.");
    for(const p of venues) {
        const item=document.createElement("li"),button=document.createElement("button"),title=document.createElement("b"),details=document.createElement("span");
        title.textContent=p.name || venueLabel(p);
        if(p.name) title.dataset.raw="";
        const parts=[p.name && venueLabel(p),p.floor && (p.floor==="0"?"первый этаж":"уровень "+p.floor),Number(p.rating)>0 && "★ "+p.rating,p.hours].filter(Boolean);
        parts.forEach((part,i)=>{ if(i) details.append(" · "); details.append(document.createTextNode(part)); });
        button.append(title,details);
        const pin=L.circleMarker([p.lat,p.lon],{radius:6,color:"#fff",weight:2,fillColor:"#b75532",fillOpacity:1,bubblingMouseEvents:false}).addTo(houseLayer);
        pin.bindPopup("<b>"+atlasEscape(title.textContent)+"</b><br>"+atlasEscape(venueLabel(p)),{maxWidth:220});
        button.onclick=()=>{
            if(isMobile()) closeMobileChat();
            map.setView([p.lat,p.lon],Math.max(18,map.getZoom()),{animate:false});
            pin.openPopup();
        };
        item.append(button);
        list.append(item);
    }
}

// Outlines are independent of both report types. Changing radius reuses
// the same 1.2 km inventory and never starts a paid or free analysis.
const outlines=L.layerGroup().addTo(map);
const areaLabels=L.layerGroup().addTo(map);
const areaColors={"Районы":"#953f23","Микрорайоны и кварталы":"#146863","ЖК":"#71439f"};
let outlineQuery,outlineTimer,visibleAreas=[];
map.createPane("areaNames");
function clearOutlines() {
    clearTimeout(outlineTimer);
    outlines.clearLayers();
    areaLabels.clearLayers();
    visibleAreas=[];
    rentEl("area-names").replaceChildren();
    rentEl("area-names").hidden=true;
}
function requestOutlines(home) {
    clearOutlines();
    home.areasLoading=true;
    const key=home.lat+","+home.lon;
    if(outlineQuery && outlineQuery.key!==key) {
        outlineQuery.controller.abort();
        outlineQuery=null;
    }
    outlineTimer=setTimeout(async()=>{
        if(home!==rental) return;
        if(!outlineQuery) {
            const controller=new AbortController();
            const promise=fetch("/api/areas?lat="+home.lat+"&lon="+home.lon,{signal:controller.signal})
                .then(r=>r.ok?r.json():null).then(d=>Array.isArray(d?.items)?d.items:[]).catch(()=>[]);
            outlineQuery={key,controller,promise};
        }
        const items=await outlineQuery.promise;
        if(home!==rental) return;
        home.areasLoading=false;
        if(!items.length) outlineQuery=null;
        const list=rentEl("area-names");
        visibleAreas=items.filter(a=>a.meters<=home.radius);
        for(const kind of Object.keys(areaColors)) {
            const group=visibleAreas.filter(a=>a.kind===kind);
            if(!group.length) continue;
            const row=document.createElement("div");
            const heading=document.createElement("b");
            heading.textContent=kind;
            heading.style.borderColor=areaColors[kind];
            row.append(heading,[...new Set(group.map(a=>a.name))].join(" · "));
            list.append(row);
            for(const a of group) {
                if(!a.rings.length) continue;
                L.polygon(a.rings,{interactive:false,color:areaColors[kind],weight:kind==="Районы"?3:2,
                    dashArray:kind==="Районы"?"9 5":kind==="ЖК"?null:"4 3",
                    fillOpacity:kind==="ЖК" ? .17 : kind==="Районы" ? .025 : .065}).addTo(outlines);
            }
        }
        list.hidden=!list.childElementCount;
        if(rentEl("nearby-dialog").open) renderNearby();
        positionAreaLabels();
    },250);
}

function containsLabel(rings,p) {
    let inside=false;
    for(const ring of rings) {
        for(let i=1;i<ring.length;i++) {
            const [y,x]=ring[i-1],[v,u]=ring[i];
            if((y>p.lat)!==(v>p.lat) && p.lng<(u-x)*(p.lat-y)/(v-y)+x) inside=!inside;
        }
    }
    return inside;
}

function positionAreaLabels() {
    areaLabels.clearLayers();
    if(!rental || !visibleAreas.length) return;
    const size=map.getSize(),center=map.latLngToContainerPoint(rental.center);
    const occupied=[{x:center.x,y:center.y-14,width:65}];
    const shown=new Set();
    const radius=map.latLngToContainerPoint([rental.lat+rental.radius/111195,rental.lon]).distanceTo(center);
    if(radius<38) return;
    const step=Math.min(radius,Math.max(size.x,size.y))/6;
    for(const a of visibleAreas) {
        if(shown.has(a.name) || shown.size>=10) continue;
        const width=Math.min(195,22+a.name.length*7);
        const candidates=[];
        if(a.point) candidates.push(map.latLngToContainerPoint(a.point));
        else {
            // Search the visible part of each polygon, prioritising the interior.
            const bounds=L.latLngBounds(a.rings.flat());
            const target=a.kind==="Районы"?center.subtract([0,radius*.74]):map.latLngToContainerPoint(bounds.getCenter());
            const left=Math.max(0,center.x-radius),top=Math.max(0,center.y-radius);
            for(let x=left;x<Math.min(size.x,center.x+radius);x+=step) {
                for(let y=top;y<Math.min(size.y,center.y+radius);y+=step) {
                    const p=L.point(x,y);
                    if(p.distanceTo(center)<=radius && bounds.contains(map.containerPointToLatLng(p))) candidates.push(p);
                }
            }
            candidates.sort((x,y)=>x.distanceTo(target)-y.distanceTo(target));
        }
        const p=candidates.find(p=>p.x>width/2 && p.x<size.x-width/2 && p.y>20 && p.y<size.y-22 &&
            !occupied.some(b=>Math.abs(p.x-b.x)<(width+b.width)/2+4 && Math.abs(p.y-b.y)<31) &&
            (a.point || containsLabel(a.rings,map.containerPointToLatLng(p))));
        if(!p) continue;
        occupied.push({x:p.x,y:p.y,width});
        shown.add(a.name);
        const label=document.createElement("span");
        label.textContent=a.name;
        label.style.backgroundColor=areaColors[a.kind];
        const icon=L.divIcon({className:"area-label",html:label,iconSize:[width,24]});
        L.marker(map.containerPointToLatLng(p),{icon,pane:"areaNames",interactive:false,keyboard:false}).addTo(areaLabels);
    }
}
map.on("moveend resize",positionAreaLabels);

// The dialog and the map share the same filtered inventory, including point-only names.
function renderNearby() {
    const body=rentEl("nearby-content");
    body.replaceChildren();
    body.scrollTop=0;
    if(!rental) return body.append("Выберите дом на карте, чтобы увидеть кварталы рядом.");
    if(rental.areasLoading) return body.append("Ищем кварталы в радиусе "+rental.radius+" м…");
    if(!visibleAreas.length) return body.append("В радиусе "+rental.radius+" м нет данных о кварталах.");
    body.append("В радиусе "+rental.radius+" м от дома");
    for(const row of rentEl("area-names").children) body.append(row.cloneNode(true));
}

function openDistricts() {
    map.closePopup();
    renderNearby();
    rentEl("nearby-dialog").showModal();
}
rentEl("nearby-dialog").onclick = e => {
    if(e.target===e.currentTarget) e.currentTarget.close();
};

restorePlace();
