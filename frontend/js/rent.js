// Address selection shares the existing circle, report and district workflows.
const rentEl = key => document.getElementById(key);
let rental, sunRay, housePin;
const comparisons = [];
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
    [housePin,sunRay].forEach(layer => { if (layer) map.removeLayer(layer); });
    rentEl("rent-controls").hidden = true;
    rentEl("rent-title").textContent = "Как здесь живётся?";
    rentEl("rent-note").textContent = "Введите адрес квартиры или выберите точку на карте.";
}

function selectRental(lat,lon,name) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    clearAreaLayers();
    const radius = Number(rentEl("rent-radius").value);
    const center = L.latLng(lat,lon);
    const layer = L.circle(center,{radius,color:"#cd815d",weight:2,fillOpacity:.07});
    drawnItems.addLayer(layer);
    const b = layer.getBounds();
    Object.assign(state,{drawnLayer:layer,areaShape:"circle",circle:{lat,lon,radius},
        bbox:[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()].join(","),
        reportCache:null,scores:null,organizations:[],scrapedData:[],orgText:"",lastCategories:null});
    for (const l of [state.markersLayer,state.heatLayer,state.scrapedMarkersLayer]) if(l) map.removeLayer(l);
    for (const id of ["scores-panel","report-btn","quick-questions"]) rentEl(id).style.display="none";
    rental = {lat,lon,name,radius,center,bbox:state.bbox};
    housePin = L.circleMarker(center,{radius:7,color:"#fff",fillColor:"#b75532",fillOpacity:1}).addTo(map);
    map.fitBounds(b,{padding:[22,22]});
    rentEl("rent-title").textContent = name.split(",").slice(0,2).join(",");
    rentEl("rent-note").textContent = "Ищем места рядом с домом…";
    rentEl("rent-list").replaceChildren();
    rentEl("rent-controls").hidden = false;
    rentEl("rent-save").disabled = true;
    rentEl("actions-panel").style.display = "flex";
    updateSun();
    if (isMobile()) { showAnalyzeToolbar(); openMobileChat(); }
    else rentEl("sidebar").scrollTop = 0;
    const target = rental;
    runFreeAnalysis([]).finally(()=>{
        if (target === rental && !target.rows) rentEl("rent-note").textContent = "Данные недоступны. Повторите анализ позже.";
    });
}

function showRental(places,data) {
    if (!rental || rental.bbox !== state.bbox) return;
    const rows = {};
    let nightlife = Infinity;
    rentEl("rent-list").replaceChildren();
    for (const [label,tags] of Object.entries(needs)) {
        const distances = places.filter(p=>p.types?.some(t=>tags.includes(t)))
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
        (data.demo ? "Демонстрационные данные. " : "OpenStreetMap. ") +
        "Количество и расстояние по прямой до ближайшей точки. Прочерк означает, что данных нет.";
    rental.rows = rows;
    rentEl("rent-save").disabled = !places.length;
}

rentEl("rent-save").onclick = () => {
    if (!rental?.rows || comparisons.includes(rental)) return;
    if (comparisons.length === 3) comparisons.shift();
    comparisons.push(rental);
    drawComparison();
};
function drawComparison() {
    const box = rentEl("rent-compare");
    box.replaceChildren();
    if (!comparisons.length) return;
    const table = document.createElement("table");
    const header = table.insertRow();
    header.insertCell().textContent = "До 3 адресов";
    comparisons.forEach((p,i)=>{
        const btn = document.createElement("button");
        btn.textContent = p.name.split(",").slice(0,2).join(",")+" · "+p.radius+" м ×";
        btn.title = "Убрать из сравнения";
        btn.onclick = () => { comparisons.splice(i,1); drawComparison(); };
        header.insertCell().append(btn);
    });
    for (const key of Object.keys(needs)) {
        const row = table.insertRow();
        row.insertCell().textContent = key;
        comparisons.forEach(p=>row.insertCell().textContent=p.rows[key]);
    }
    box.append(table);
}
rentEl("rent-radius").onchange = () => {
    if (rental) selectRental(rental.lat,rental.lon,rental.name);
};
drawnItems.on("layerremove",e=>{ if (rental && e.layer === state.drawnLayer) resetRental(); });
map.on("draw:edited",resetRental);
map.on("click",e=>{
    if (activeTool || circleState || state.drawnLayer || e.originalEvent?.target !== map.getContainer()) return;
    const {lat,lng} = e.latlng;
    selectRental(lat,lng,lat.toFixed(5)+" / "+lng.toFixed(5));
});
rentEl("mobile-handle").onkeydown = e=>{ if (e.key==="Enter") openMobileChat(); };

// NOAA fractional-year approximation. UTC prevents the browser's timezone
// from being mistaken for the property's timezone.
function updateSun() {
    if (sunRay) map.removeLayer(sunRay);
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
    rentEl("sun-result").textContent = hour+":00 UTC · "+(elevation<=0 ? "Солнце за горизонтом" :
        "азимут "+Math.round((az/D+360)%360)+"°, высота "+Math.round(elevation)+"°");
    if (elevation>0) {
        const delta = rental.radius/111320;
        sunRay = L.polyline([rental.center,[rental.lat+delta*cos(az),rental.lon+delta*sin(az)/cos(lat)]],
            {color:"#ffbf57",weight:4,interactive:false}).addTo(map);
    }
}
rentEl("sun-date").valueAsDate = new Date();
rentEl("sun").ontoggle = rentEl("sun-hour").oninput = rentEl("sun-date").oninput = updateSun;
