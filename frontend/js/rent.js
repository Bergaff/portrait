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
    clearOutlines();
    rental = null;
    updateCommute();
    if (housePin) map.removeLayer(housePin);
    rentEl("rent-controls").hidden = true;
    rentEl("rent-title").textContent = "Что рядом с домом?";
    rentEl("rent-note").innerHTML = initialNote;
}

function resetAnalysis() {
    if (workPin) workPin.remove();
    workplace = null;
    resetRental();
    for (const layer of [state.markersLayer,state.heatLayer,state.scrapedMarkersLayer]) layer?.remove();
    Object.assign(state,{bbox:null,areaName:"",changes:null,brief:null,alerts:[],reportCache:null,
        paidReport:null,chatHistory:[],scrapeRunId:null,scores:null,organizations:[],scrapedData:[],orgText:"",
        freshness:null,gaps:[],apify:null,dataSource:"",scrapeEnriched:false,
        lastCategories:null,categories:{},activeFilter:null,markersLayer:null,heatLayer:null,scrapedMarkersLayer:null});
    for (const id of ["scores-panel","report-btn","quick-questions"]) rentEl(id).style.display="none";
    for (const id of ["rent-list","chat-messages","report-text"]) rentEl(id).replaceChildren();
    rentEl("new-analysis").hidden = true;
    rentEl("rail-districts").classList.remove("nav-ready");
    rentEl("search-input").value = rentEl("chat-input").value = "";
    rentEl("sun").hidden = true;
    renderChangesBlock();
    ensureChatIntro();
}
rentEl("new-analysis").onclick = clearDrawnArea;
const desktopLayout = matchMedia("(min-width:921px)");
function placeResetButton() {
    const host=desktopLayout.matches ? document.querySelector("#rent .rent-label") : rentEl("map-actions");
    host.append(rentEl("new-analysis"));
}
desktopLayout.addEventListener("change",placeResetButton);
placeResetButton();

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
    rentEl("new-analysis").hidden = false;
    requestOutlines(rental);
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
    updateChatInputState();
    const save = rentEl("rent-save");
    save.hidden = !comparisonLimit();
    save.disabled = false;
    save.textContent = "Сравнить";
    if (testerOverview() && !currentPaidRun()) rentEl("rent-note").append(" Тест без расходов. Доступны сравнение трёх адресов и ответы по данным обзора без ИИ.");
}

function comparisonLimit() {
    if(testerOverview()) return 3;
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
    if ((state.bbox && state.scores) || previewRequest || paidPending || activeTool || circleState || (state.drawnLayer && !rental)) return;
    if (e.originalEvent?.target?.closest?.(".leaflet-popup, .leaflet-control, button, a")) return;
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
    if(!rental) return body.append("Выберите «Дом» на карте, чтобы увидеть кварталы рядом.");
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
