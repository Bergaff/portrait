// Address selection shares the existing circle, report and district workflows.
const rentEl = key => document.getElementById(key);
if (new URLSearchParams(location.search).get("tools") === "1") rentEl("map-tools").classList.add("tools-enabled");
let rental, housePin, workplace, workPin, commuteLine;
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
    rental = null;
    updateCommute();
    if (housePin) map.removeLayer(housePin);
    rentEl("rent-controls").hidden = true;
    rentEl("rent-title").textContent = "Что рядом с домом?";
    rentEl("rent-note").innerHTML = initialNote;
}

function selectRental(lat,lon,name) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    previewRequest?.abort();
    clearAreaLayers();
    const radius = Number(rentEl("rent-radius").value);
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
    housePin = L.circleMarker(center,{radius:7,color:"#fff",fillColor:"#b75532",fillOpacity:1}).addTo(map);
    housePin.bindTooltip("Дом",{permanent:true,direction:"top"});
    updateCommute();
    map.fitBounds(b,{padding:[22,22]});
    rentEl("rent-title").textContent = name.split(",").slice(0,2).join(",");
    rentEl("rent-list").replaceChildren();
    rentEl("rent-controls").hidden = false;
    rentEl("rent-save").hidden = true;
    updateChatInputState();
    rentEl("actions-panel").style.display = "flex";
    rentEl("sun").open = false;
    if (isMobile()) { showAnalyzeToolbar(); openMobileChat(); }
    else rentEl("sidebar").scrollTop = 0;
    rentEl("rent-note").textContent = "Выберите радиус и нажмите «Обзор района» или «Разбор района».";
    rentEl("rail-districts").classList.remove("nav-ready");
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
    if (data.synced) rentEl("rent-note").append(" Для сверенных типов заведений показаны только места из выборки Google Maps. Она может быть неполной.");
    if (data.fallback) rentEl("rent-note").append(" Использованы сохранённые данные за последние сутки.");
    if (data.area?.locality) {
        const name = document.createElement("strong");
        name.textContent = data.area.locality;
        rentEl("rent-note").prepend(name, document.createElement("br"));
    }
    rental.rows = rows;
    rentEl("rent-save").hidden = !currentPaidRun() || !(state.paidReport.capacity > 1);
}

rentEl("rent-save").onclick = () => {
    if (!rental?.rows || !currentPaidRun() || !(state.paidReport.capacity > 1) || comparisons.includes(rental)) return;
    if (comparisons.length >= state.paidReport.capacity) {
        addBotMessage("Уберите один адрес из сравнения, чтобы добавить новый.");
        return;
    }
    rental.owner = currentUser.id;
    comparisons.push(rental);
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
        btn.onclick = () => { comparisons.splice(i,1); drawComparison(); };
        header.insertCell().append(btn);
    });
    for (const key of ["Рейтинг мест","Мест в разборе",...Object.keys(needs)]) {
        const row = table.insertRow();
        row.insertCell().textContent = key;
        comparisons.forEach(p=>row.insertCell().textContent=p.rows[key]);
    }
    if (workplace) {
        const row = table.insertRow();
        row.insertCell().textContent="До работы по прямой";
        comparisons.forEach(p=>row.insertCell().textContent=distanceToWork(p));
    }
    box.append(table);
}
rentEl("rent-radius").onchange = () => {
    if (rental) selectRental(rental.lat,rental.lon,rental.name);
};
drawnItems.on("layerremove",e=>{ if (rental && e.layer === state.drawnLayer) resetRental(); });
map.on("draw:edited",resetRental);
function distanceToWork(home) {
    const meters = home.center.distanceTo(workplace.center);
    return meters < 1000 ? Math.round(meters)+" м" : (meters/1000).toLocaleString("ru",{maximumFractionDigits:1})+" км";
}

function updateCommute() {
    if (commuteLine) map.removeLayer(commuteLine);
    const info = rentEl("work-info");
    info.replaceChildren();
    if (workplace) {
        const clear = document.createElement("button");
        clear.textContent = "Убрать работу";
        clear.onclick = () => {
            map.removeLayer(workPin);
            workplace = null;
            updateCommute();
        };
        info.append("Работа · "+workplace.name, document.createElement("br"));
        if (rental) {
            commuteLine = L.polyline([rental.center,workplace.center],{
                color:"#94bcb2",weight:2,dashArray:"5 7",interactive:false
            }).addTo(map);
            info.append("До работы по прямой · "+distanceToWork(rental),document.createElement("br"));
        } else info.append("Теперь выберите дом.", document.createElement("br"));
        info.append(clear);
    }
    drawComparison();
}

function choosePoint(lat,lon,name,search=false) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const center = L.latLng(lat,lon);
    if (search) map.setView(center,16,{animate:false});
    const box = document.createElement("div");
    box.className = "point-choice";
    const title = document.createElement("strong");
    title.textContent = name;
    box.append(title);
    for(const role of ["Дом","Работа"]) {
        const button = document.createElement("button");
        button.textContent = role;
        button.onclick = () => {
            map.closePopup();
            if (role==="Дом") {
                rentEl("search-input").value=name;
                selectRental(lat,lon,name);
            } else {
                if (workPin) map.removeLayer(workPin);
                workplace = {name,center};
                workPin = L.circleMarker(center,{radius:7,color:"#fff",fillColor:"#39786c",fillOpacity:1})
                    .bindTooltip("Работа",{permanent:true,direction:"top"}).addTo(map);
                rentEl("search-input").value=rental?.name || "";
                updateCommute();
                if (rental) map.fitBounds(L.latLngBounds([rental.center,center]),{padding:[50,96],maxZoom:16});
                if (isMobile()) openMobileChat();
            }
        };
        box.append(button);
    }
    L.popup({maxWidth:245,autoPanPaddingTopLeft:[32,110]}).setLatLng(center).setContent(box).openOn(map);
}
map.on("click",e=>{
    if (activeTool || circleState || (state.drawnLayer && !rental) || e.originalEvent?.target !== map.getContainer()) return;
    const {lat,lng} = e.latlng;
    choosePoint(lat,lng,lat.toFixed(5)+" / "+lng.toFixed(5));
});
rentEl("mobile-handle").onkeydown = e=>{ if (e.key==="Enter") openMobileChat(); };

// NOAA fractional-year approximation. UTC prevents the browser's timezone
// from being mistaken for the property's timezone.
function updateSun() {
    rentEl("sun-result").textContent = "";
    const date = rentEl("sun-date").valueAsDate;
    if (!rental || !date || !rentEl("sun").open) return;
    const hour = +rentEl("sun-hour").value;
    const D = Math.PI/180, {sin,cos} = Math;
    const year = date.getUTCFullYear(), start = Date.UTC(year,0,1);
    const g = 2*Math.PI*(date-start+(hour-12)*3600000)/(Date.UTC(year+1,0,1)-start);
    const eq = 229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g));
    const dec = .006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)-.002697*cos(3*g)+.00148*sin(3*g);
    const h = (hour*15+eq/4+rental.lon-180)*D, lat = rental.lat*D;
    const elevation = Math.asin(sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(h))/D;
    const az = Math.atan2(-sin(h),Math.tan(dec)*cos(lat)-sin(lat)*cos(h));
    const degrees = Math.round((az/D+360)%360)%360;
    const direction = ["север","северо-восток","восток","юго-восток","юг","юго-запад","запад","северо-запад"][Math.round(degrees/45)%8];
    const result = rentEl("sun-result");
    result.textContent = hour+":00 UTC · "+(elevation<=0 ? "Солнце за горизонтом" :
        direction+", азимут "+degrees+"°, высота "+Math.round(elevation)+"°");
    if (elevation>0) {
        const arrow=document.createElement("span");
        arrow.setAttribute("aria-hidden","true");
        arrow.textContent="↑";
        arrow.style.transform="rotate("+degrees+"deg)";
        result.prepend(arrow);
    }
}
rentEl("sun-date").valueAsDate = new Date();
rentEl("sun").ontoggle = rentEl("sun-hour").oninput = rentEl("sun-date").oninput = updateSun;
