// Reports opened without an analysis: the sample, a shared link and the comparison PDF.
const viewEl = key => document.getElementById(key);

/** Buttons of the report window for the current mode. */
function reportMode() {
    const own = !viewing && !!currentPaidRun();
    viewEl("share-btn").hidden = !own;
    viewEl("share-box").hidden = true;
    viewEl("view-note").hidden = !viewing;
    viewEl("report-export-area").classList.toggle("plain",!!viewing?.plain);
}
function renderView() {
    if (viewing.pick) viewing.state.reportCache = viewing.pick();
    // The title goes into the PDF, so an example is marked as one there too.
    viewing.state.areaName = tr(viewing.title);
    viewEl("report-text").innerHTML = markdownToHtml(trText(viewing.state.reportCache));
}
function openView(view) {
    viewing = view;
    reportMode();
    viewEl("view-note").replaceChildren();
    const line = (tag,text,raw) => {
        const el = document.createElement(tag);
        if (raw) el.dataset.raw = "";
        el.textContent = text;
        viewEl("view-note").append(el);
        return el;
    };
    line("b",view.home?.name || view.title,!!view.home?.name);
    line("span",view.note);
    if (view.invite) line("button","Проверить свой адрес").onclick = () => {
        closeReport();
        if (isMobile()) closeMobileChat();
        viewEl("search-input").focus();
    };
    viewEl("pdf-style").hidden = false;
    viewEl("pdf-btn").style.display = "inline-flex";
    renderView();
    viewEl("report-changes").replaceChildren();
    if (view.plain) {
        viewEl("report-modal").style.display = "flex";
        viewEl("report-export-area").scrollTop = 0;
    } else withView(displayReport);
}
const viewState = d => ({reportCache:d.report,scores:d.scores||{},categories:d.categories||{},areaName:"",changes:null});

async function openSample() {
    try {
        const r = await fetch("/sample.json");
        if (!r.ok) throw Error();
        const d = await r.json();
        // Everything but the AI part is translated by the same dictionary as a real report.
        const pick = () => d.report.replace("{{AI}}",()=>d.ai[LANG]);
        openView({title:"Пример отчёта",state:viewState(d),pick,home:{name:d.name,radius:d.radius},file:"sample",
            note:"Пример отчёта. Адрес и заведения вымышлены, структура та же, что в платном разборе.",invite:true});
    } catch { addBotMessage("Не удалось открыть пример отчёта. Попробуйте позже."); }
}

async function openShared(id) {
    try {
        const r = await fetch("/api/share/"+id), d = await safeJson(r);
        if (!r.ok || !d.report) throw Error(d.error || "Ссылка больше не работает: срок истёк или владелец её отключил.");
        openView({title:"Анализ района",state:viewState(d),home:d.name ? {name:d.name,radius:d.radius} : null,
            note:"Этим отчётом с вами поделились по ссылке.",invite:true});
    } catch (e) {
        addBotMessage(e.message);
        if (isMobile()) openMobileChat();
        history.replaceState(null,"",location.pathname+location.search);
    }
}

/** The comparison in the PDF: the answer first, then every address. */
function openComparison(result) {
    const plain = t => String(t).replace(/[*#\n]/g," ");
    let md = "## Вывод\n"+verdict(result).map(plain).join("\n");
    // What each home wins and loses, before the numbers.
    md += "\n\n## Чем отличаются адреса";
    for (const p of comparisons) {
        const names = list => list.map(l=>l.name).join("; ") || "нет явных";
        md += "\n\n**"+plain(shortName(p))+"**\n- Лучше остальных: "+names(result.lines.filter(l=>l.home===p))+
            "\n- Уступает: "+names(result.lines.filter(l=>l.home && l.home!==p));
    }
    md += "\n\n## По критериям";
    for (const l of result.lines) md += "\n\n**"+l.name+"**\n"+comparisons.map((p,i)=>"- "+plain(shortName(p))+" — "+l.all[i]).join("\n")+
        "\n"+(l.winner ? "Лучше: "+plain(l.winner) : "Итог: "+l.text);
    for (const p of comparisons) md += "\n\n## "+plain(shortName(p))+"\n"+
        [["Радиус",p.radius+" м"],["Индекс района",p.paid?.overall ? p.paid.overall+"/100" : "—"],
            ...["Рейтинг мест",...Object.keys(needs)].map(k=>[k,p.rows[k] ?? "—"]),
            ...(p.paid?.categories || []).map(k=>[k,categoryScore(p,k)]),["Заведения в доме",houseCount(p) ?? "—"],
            ...(p.paid?.topics?.length ? [["О чём пишут в отзывах",p.paid.topics.join(", ")]] : []),
            ...(p.paid?.top?.length ? [["Лучшие места рядом",p.paid.top.map(plain).join(", ")]] : [])]
            .map(([k,v])=>"- "+k+": "+v).join("\n");
    md += "\n\nВ каждой строке — число мест и расстояние по прямой до ближайшего. Прочерк означает, что данных нет.";
    openView({plain:true,title:"Сравнение адресов",file:"comparison",home:null,note:"Вывод зависит от выбранных критериев. Окончательное решение принимайте после просмотра.",
        state:{reportCache:md,areaName:"",scores:{},categories:{},changes:null}});
}

// ---------- Link to the owner's report ----------
async function shareRequest(extra={}) {
    const r = await fetch("/api/share",{method:"POST",headers:await atlasAuthHeaders(),body:JSON.stringify({run_id:currentPaidRun(),...extra})});
    const d = await safeJson(r);
    if (!r.ok) throw Error(d.error || "Не удалось создать ссылку. Попробуйте позже.");
    return d;
}
viewEl("share-btn").onclick = async () => {
    const box = viewEl("share-box"), note = viewEl("share-note"), field = viewEl("share-url"), run = currentPaidRun();
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    field.value = "";
    viewEl("share-copy").disabled = viewEl("share-off").disabled = true;
    note.textContent = "Создаём ссылку…";
    try {
        const home = rental?.bbox === state.bbox ? rental : null;
        const link = await shareRequest({name:home?.name || state.areaName || "",radius:home?.radius});
        if (run !== currentPaidRun()) return;
        // The language goes along: the AI part of the report is written in it.
        field.value = location.origin+"/?lang="+LANG+"#report="+link.id;
        viewEl("share-copy").disabled = viewEl("share-off").disabled = false;
        note.textContent = "Отчёт и адрес увидит каждый, у кого есть ссылка. Она действует 30 дней.";
    } catch (e) { note.textContent = e.message; }
};
viewEl("share-copy").onclick = async () => {
    const field = viewEl("share-url");
    try {
        await navigator.clipboard.writeText(field.value);
        viewEl("share-note").textContent = "Ссылка скопирована.";
    } catch {
        field.select();
        viewEl("share-note").textContent = "Скопируйте выделенную ссылку.";
    }
};
viewEl("share-off").onclick = async () => {
    try {
        await shareRequest({off:true});
        viewEl("share-url").value = "";
        viewEl("share-copy").disabled = viewEl("share-off").disabled = true;
        viewEl("share-note").textContent = "Ссылка отключена. У тех, кто открыл её недавно, она может проработать ещё минуту.";
    } catch (e) { viewEl("share-note").textContent = e.message; }
};

function openLink() {
    const id = location.hash.match(/^#report=([a-f0-9-]{36})$/)?.[1];
    if (id) openShared(id);
    else if (location.hash === "#sample") openSample();
}
window.addEventListener("hashchange",openLink);
openLink();
