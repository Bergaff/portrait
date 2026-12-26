// Address selection shares the existing circle, report and district workflows.
const rentEl = key => document.getElementById(key);
if (new URLSearchParams(location.search).get("tools") === "1") rentEl("map-tools").classList.add("tools-enabled");
let rental, housePin;
const comparisons = [];
// Set while the owner of a comparison is picking one more address for it.
let addingAddress = false;
const initialNote = rentEl("rent-note").innerHTML;
// The sidebar is collapsed on phones. Reuse its example until a home is selected.
const mapPreview = rentEl("rent").querySelector(".report-preview").cloneNode(true);
const dismissPreview = document.createElement("button");
dismissPreview.type = "button";
dismissPreview.setAttribute("aria-label", "Close notice");
dismissPreview.textContent = "×";
dismissPreview.onclick = () => mapPreview.remove();
mapPreview.append(dismissPreview);
rentEl("map-section").append(mapPreview);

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
    addingAddress = false;
    resetRental();
    for (const layer of [state.markersLayer,state.heatLayer,state.scrapedMarkersLayer]) layer?.remove();
    Object.assign(state,{bbox:null,areaName:"",changes:null,brief:null,alerts:[],reportCache:null,
        paidReport:null,chatHistory:[],scrapeRunId:null,scores:null,organizations:[],scrapedData:[],orgText:"",
        freshness:null,gaps:[],apify:null,dataSource:"",scrapeEnriched:false,
        lastCategories:null,categories:{},activeFilter:null,markersLayer:null,heatLayer:null,scrapedMarkersLayer:null});
    for (const id of ["scores-panel","report-btn","quick-questions"]) rentEl(id).style.display="none";
    showTeaser(null);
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
/* A copy stays on top while the original is scrolled out of view. In the mobile sheet the
   original is behind the sheet, so the copy appears after the first scroll. */
const resetDock=rentEl("reset-dock"), resetCopy=resetDock.firstElementChild;
resetCopy.onclick=()=>rentEl("new-analysis").click();
function syncResetDock() {
    const button=rentEl("new-analysis"), panel=resetDock.parentElement;
    const gone=panel.contains(button) ? button.getBoundingClientRect().bottom<panel.getBoundingClientRect().top+4 : panel.scrollTop>60;
    resetDock.hidden=button.hidden || !gone;
    resetCopy.disabled=button.disabled;
}
document.addEventListener("scroll",syncResetDock,{capture:true,passive:true});
new MutationObserver(syncResetDock).observe(rentEl("new-analysis"),{attributes:true,attributeFilter:["hidden","disabled"]});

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
    showTeaser(null);
    rentEl("rent-list").replaceChildren();
    rentEl("rent-controls").hidden = false;
    rentEl("rent-save").hidden = true;
    updateChatInputState();
    rentEl("actions-panel").style.display = "flex";
    if (isMobile()) { showAnalyzeToolbar(); if (!quiet) openMobileChat(); }
    else rentEl("sidebar").scrollTop = 0;
    rentEl("rent-note").textContent = offersComparison() ?
        "Адрес выбран. Теперь сравните его с уже разобранным. Обычный разбор без сравнения запускается ниже кнопкой «Разбор района»." :
        "Выберите радиус и нажмите «Обзор района» или «Разбор района».";
    // The mobile sheet has its own scroll and may still stand at the end of the previous report.
    if (offersComparison()) rentEl("reset-dock").parentElement.scrollTop=0;
    renderChangesBlock();
}

function previewUnavailable(message) {
    if (!rental || rental.bbox !== state.bbox) return addBotMessage(message);
    const retry = document.createElement("button");
    retry.textContent = "Повторить";
    retry.onclick = () => runFreeAnalysis(state.lastCategories || []);
    rentEl("rent-note").replaceChildren(message + " ", retry);
}

const FAR = 99999;
function showRental(places,data) {
    if (!rental || rental.bbox !== state.bbox) return;
    const rows = {}, near = {};
    let nightlife = Infinity, bars = 0;
    rentEl("rent-list").replaceChildren();
    for (const [label,tags] of Object.entries(needs)) {
        const distances = places.filter(p=>p.status!=="CLOSED_PERMANENTLY" && p.types?.some(t=>tags.includes(t)))
            .map(p=>Math.round(rental.center.distanceTo([p.lat,p.lon])));
        const nearest = Math.min(...distances);
        // Nothing found means "further than the radius", but only if the wider map answered.
        near[label] = distances.length ? nearest : data.infrastructure && !data.infrastructure.length ? undefined : FAR;
        if (tags.includes("bar")) { nightlife = nearest; bars = distances.filter(m=>m<=300).length; }
        rows[label] = distances.length ? distances.length+" · "+nearest+" м" : "—";
        const line = document.createElement("div");
        line.append(label, Object.assign(document.createElement("b"),{textContent:rows[label]}));
        rentEl("rent-list").append(line);
    }
    rentEl("rent-note").textContent = (nightlife < 250 && !data.teaser ?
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
    rental.facts = places.length ? {near,bars} : null;
    showTeaser(currentPaidRun() ? null : data.teaser);
    rental.nearby = places.filter(p=>p.status!=="CLOSED_PERMANENTLY" && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .map(p=>({...p,meters:Math.round(rental.center.distanceTo([p.lat,p.lon]))}))
        .filter(p=>p.meters<=rental.radius).sort((a,b)=>a.meters-b.meters);
    renderHouse();
    updateChatInputState();
    const save = rentEl("rent-save");
    save.hidden = !comparisonLimit() || offersComparison();
    save.disabled = false;
    save.textContent = "Сравнить";
    if (testerOverview() && !currentPaidRun()) rentEl("rent-note").append(" Можно сравнить до семи адресов.");
}

/** One real finding is open, the rest is only counted. */
function showTeaser(data) {
    const box=rentEl("rent-teaser");
    box.replaceChildren();
    box.hidden=!data;
    if (!data) return;
    const line=(tag,text)=>box.appendChild(Object.assign(document.createElement(tag),{textContent:text}));
    line("b",data.risk ? "На что обратить внимание" : "Плюсы");
    line("p",data.open);
    if (data.more>0) line("p","Ещё выводов об этом адресе в разборе: "+data.more+".").className="teaser-more";
    const sample=line("button","Пример отчёта");
    sample.className="plans-link";
    sample.onclick=openSample;
}

function comparisonLimit() {
    if(testerOverview()) return 7;
    // Every address costs an analysis, so packages can be combined up to the common maximum.
    return currentPaidRun() && (state.paidReport.capacity > 1 || ownComparison()) ? MAX_ADDRESSES : 0;
}
const MAX_ADDRESSES = 7;
const ownComparison = () => comparisons.length > 0 && comparisons[0].owner === currentUser?.id;
const sameHome = p => p.lat===rental?.lat && p.lon===rental?.lon;
/** A new home is chosen while other homes already wait in the comparison. */
const offersComparison = () => !!rental && ownComparison() && !currentPaidRun() &&
    comparisons.length < MAX_ADDRESSES && !comparisons.some(sameHome);

function addToComparison() {
    if (!rental?.rows || !comparisonLimit()) return;
    if(comparisons.length && comparisons[0].owner!==currentUser.id) comparisons.length=0;
    // A new analysis of a saved address replaces the old numbers.
    const same = comparisons.findIndex(sameHome);
    if (same<0 && comparisons.length >= comparisonLimit()) {
        addBotMessage("Уберите один адрес из сравнения, чтобы добавить новый.");
        return;
    }
    rental.owner = currentUser.id;
    rental.paid = currentPaidRun() ? state.paidReport.compare : undefined;
    addingAddress = false;
    if (same<0) comparisons.push(rental); else comparisons[same]=rental;
    rentEl("rent-save").textContent="Добавлено";
    rentEl("rent-save").disabled=true;
    drawComparison();
}
rentEl("rent-save").onclick = addToComparison;

// ---------- Which address is better ----------
// A lead smaller than the gap is noise: such a line says the addresses are about equal.
const criteria = [
    {name:"Меньше баров рядом",value:p=>p.facts?.bars,gap:1,unit:v=>v+" в пределах 300 м"},
    {name:"Ближе остановка",value:p=>p.facts?.near["Транспорт"],gap:50},
    {name:"Ближе продукты",value:p=>p.facts?.near["Продукты"],gap:50},
    {name:"Ближе парк",value:p=>p.facts?.near["Парки"],gap:100},
    {name:"Ближе школа или сад",value:p=>p.facts?.near["Школы и сады"],gap:100},
    {name:"Выше рейтинг мест",value:p=>Number(p.rows["Рейтинг мест"])||undefined,gap:.2,high:true,unit:v=>"★ "+v},
    {name:"Меньше заведений в доме",value:p=>houseCount(p) ?? undefined,gap:1,unit:v=>String(v)}
];
/** Venue types picked for the first analysis are compared by the ratings of their places. */
function criteriaFor(list) {
    const names=[...new Set(list.flatMap(p=>p.paid?.categories || []))].filter(k=>list.some(p=>p.paid?.ratings?.[k]));
    return [...criteria,...names.map(k=>({name:"Выше оценки: "+k,gap:.2,high:true,unit:v=>"★ "+v,
        // One or two places do not describe a whole category.
        few:p=>p.paid?.ratings?.[k]?.count>0,
        value:p=>p.paid?.ratings?.[k]?.count>=3 ? p.paid.ratings[k].average : undefined}))];
}
const ignored = new Set();
const shortName = p => p.name.split(",").slice(0,2).join(",").trim();
const houseCount = p => p.house ? (p.house.building ? houseVenues(p).length : null) : p.houseCount ?? null;
function compareAddresses(list) {
    const lines=[], wins=new Map(list.map(p=>[p,0]));
    let judged=0;
    for (const c of criteriaFor(list)) {
        if (ignored.has(c.name)) continue;
        const values=list.map(c.value);
        const all=values.map((v,i)=>v===undefined ? (c.few?.(list[i]) ? "мало оценок" : "нет данных") : v===FAR ? "дальше "+list[i].radius+" м" : c.unit ? c.unit(v) : v+" м");
        // Unknown is not zero: without data for every address there is no winner.
        if (values.some(v=>v===undefined)) { lines.push({name:c.name,all,text:"не хватает данных"}); continue; }
        const order=list.map((p,i)=>({p,v:values[i]})).sort((a,b)=>c.high ? b.v-a.v : a.v-b.v);
        const [first,second]=order;
        // Nothing within 400 m does not prove that the other home's 600 m is closer.
        if (order.some(o=>o.v===FAR && o.p.radius<first.v && first.v!==FAR)) { lines.push({name:c.name,all,text:"не хватает данных"}); continue; }
        if (first.v===second.v || Math.abs(first.v-second.v)<c.gap-1e-9) { lines.push({name:c.name,all,text:"почти одинаково"}); continue; }
        judged++;
        wins.set(first.p,wins.get(first.p)+1);
        lines.push({name:c.name,all,home:first.p,winner:shortName(first.p),text:c.unit ? c.unit(first.v) : first.v+" м"});
    }
    const best=Math.max(0,...wins.values());
    return {lines,judged,best,leaders:best ? list.filter(p=>wins.get(p)===best) : []};
}
function verdict(result) {
    if (!result.leaders.length) return ["По этим критериям адреса почти одинаковы."];
    if (result.leaders.length>1) return ["Явного лидера нет.",result.leaders.map(shortName).join(" / ")];
    return ["По вашим критериям лучше",shortName(result.leaders[0]),"Впереди по "+result.best+" из "+result.judged+" критериев, где есть разница."];
}

function addAddressButton(box,style) {
    const button=box.appendChild(Object.assign(document.createElement("button"),{className:style}));
    button.textContent=(addingAddress ? "Выбрать " : "Добавить ")+(comparisons.length===1 ? "второй адрес" : "следующий адрес");
    button.onclick=()=>{
        clearDrawnArea();
        if (rental) return; // an analysis is still running
        if (isMobile()) closeMobileChat();
        else rentEl("sidebar").scrollTop=0;
        addingAddress=true;
        setRadius(comparisons[0].radius);
        rentEl("rent-title").textContent=comparisons.length===1 ? "Выберите второй адрес" : "Выберите следующий адрес";
        rentEl("rent-note").textContent="Найдите адрес в поиске или нажмите на дом на карте. Радиус и категории останутся такими же, как в первом разборе.";
        drawComparison();
        rentEl("search-input").focus();
    };
}

/** The chosen home next to the analysed ones: this button is not a plain analysis. */
function offerComparison(top,add) {
    const total=comparisons.length+1, categories=comparisons[0].paid?.categories || [], test=telegramTester();
    const homes=add(top,"ol","");
    homes.className="compare-homes";
    for (const p of [...comparisons,rental]) add(homes,"li",shortName(p),true);
    const button=add(top,"button",paidPending ? "Сравниваем адреса" : total===2 ? "Сравнить оба адреса" : "Сравнить адреса: "+total);
    button.className="btn-primary";
    button.id="compare-run";
    button.disabled=paidPending;
    // Old saved comparisons have no categories, so the usual choice opens instead.
    button.onclick=()=>categories.length ? runProAnalysis(categories,test,false,true) : openAnalyzeModal("pro",true);
    if (categories.length) add(top,"p","Категории из первого разбора: "+categories.join(", "));
    add(top,"p",(test ? "" : "Спишется 1 разбор. ")+"Сравнение будет готово через 3–6 минут.");
}

function drawComparison() {
    const box = rentEl("rent-compare"), offer = offersComparison();
    // The offer stands right under the chosen address, the finished comparison under its details.
    if (offer) rentEl("rent-note").after(box); else rentEl("rent-controls").after(box);
    box.replaceChildren();
    if (!comparisons.length || comparisons[0].owner !== currentUser?.id) return;
    saveComparisons();
    const add = (parent,tag,text,raw) => {
        const el=document.createElement(tag);
        if (raw) el.dataset.raw="";
        el.textContent=text;
        parent.append(el);
        return el;
    };
    const top = add(box,"section","");
    top.className="compare-verdict";
    add(top,"h3","Сравнение адресов");
    if (offer) offerComparison(top,add);
    if (comparisons.length<2 && !offer) {
        add(top,"p","Добавьте ещё один адрес, чтобы увидеть, какой лучше.");
        addAddressButton(top,"btn-primary");
    }
    else if (comparisons.length>1) {
        const chips=add(top,"fieldset","");
        add(chips,"legend","Что для вас важно?");
        const known=criteriaFor(comparisons);
        for (const c of known) {
            const label=document.createElement("label"),input=document.createElement("input");
            input.type="checkbox";
            input.checked=!ignored.has(c.name);
            input.onchange=()=>{
                input.checked ? ignored.delete(c.name) : ignored.add(c.name);
                drawComparison();
                box.querySelectorAll("input")[known.indexOf(c)]?.focus();
            };
            label.append(input);
            add(label,"span",c.name);
            chips.append(label);
        }
        const result=compareAddresses(comparisons), [title,who,why]=verdict(result);
        const answer=add(top,"div","");
        answer.className="compare-answer";
        answer.setAttribute("role","status");
        add(answer,"span",title);
        if (who) add(answer,"b",who,true);
        if (why) add(answer,"small",why);
        const list=add(top,"ul","");
        for (const line of result.lines) {
            const li=add(list,"li","");
            add(li,"span",line.name);
            const value=add(li,"span","");
            if (line.winner) { add(value,"b",line.winner,true); value.append(" · "); }
            value.append(line.text);
        }
        const pdf=add(top,"button","Открыть отчёт-сравнение");
        pdf.className=offer ? "btn-outline" : "btn-primary";
        pdf.onclick=()=>openComparison(result);
        if (!offer && comparisons.length<MAX_ADDRESSES) {
            addAddressButton(top,"btn-outline");
            add(top,"p","Адресов в сравнении: "+comparisons.length+". Можно сравнить до семи адресов.");
        }
    }
    // One column of numbers compares nothing while the second home is waiting for the button.
    if (offer && comparisons.length<2) return;
    const scroll=add(box,"div","");
    scroll.className="compare-table";
    const table = document.createElement("table");
    const header = table.insertRow();
    header.insertCell().textContent = "Адреса";
    comparisons.forEach((p,i)=>{
        const btn = document.createElement("button");
        btn.textContent = shortName(p)+" · "+p.radius+" м ×";
        btn.title = "Убрать из сравнения";
        btn.onclick = () => {
            if(p===rental) {rentEl("rent-save").disabled=false;rentEl("rent-save").textContent="Сравнить";}
            comparisons.splice(i,1);
            if (!comparisons.length) saveComparisons();
            drawComparison();
        };
        header.insertCell().append(btn);
    });
    for (const key of ["Рейтинг мест","Мест в выборке рейтингов",...Object.keys(needs)]) {
        const row = table.insertRow();
        row.insertCell().textContent = key;
        comparisons.forEach(p=>row.insertCell().textContent=p.rows[key] ?? "—");
    }
    for (const key of new Set(comparisons.flatMap(p=>p.paid?.categories || []))) {
        const row = table.insertRow();
        row.insertCell().textContent = key;
        comparisons.forEach(p=>row.insertCell().textContent=categoryScore(p,key));
    }
    const inside = table.insertRow();
    inside.insertCell().textContent = "Заведения в доме";
    comparisons.forEach(p=>inside.insertCell().textContent=houseCount(p) ?? "—");
    scroll.append(table);
}

const categoryScore = (p,key) => {
    const r=p.paid?.ratings?.[key];
    return r ? "★ "+r.average+" · Мест: "+r.count : "—";
};

/* Homes are viewed over days, so a paid comparison survives a reload. It needs the same
   permission as the analysis history and stays in this browser for 30 days. */
const comparisonKey = () => "cp_compare_"+currentUser.id;
function saveComparisons() {
    if (!currentUser) return;
    const list = comparisons.map(p=>({lat:p.lat,lon:p.lon,name:p.name,radius:p.radius,rows:p.rows,facts:p.facts,paid:p.paid,
        houseCount:houseCount(p),at:p.at ??= Date.now()}));
    try {
        if (list.length) window.cpData.setItem(comparisonKey(),JSON.stringify(list));
        else localStorage.removeItem(comparisonKey());
    } catch { /* storage is optional */ }
}
function loadComparisons() {
    if (!currentUser || comparisons[0]?.owner===currentUser.id) return;
    comparisons.length=0;
    try {
        for (const p of JSON.parse(window.cpData.getItem(comparisonKey()) || "[]"))
            if (typeof p?.name==="string" && p.rows && p.at>Date.now()-30*86400000) comparisons.push({...p,owner:currentUser.id});
    } catch { comparisons.length=0; }
    drawComparison();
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
    button.textContent = !addingAddress ? "Выбрать этот дом" : comparisons.length===1 ? "Выбрать второй адрес" : "Выбрать следующий адрес";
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
