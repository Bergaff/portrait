(() => {
    const id = name => document.getElementById(name);
    const key = "cp_consent_v1";
    const banner = id("cp-consent"), dialog = id("cp-options");
    function load() {
        try {
            const value = JSON.parse(localStorage.getItem(key));
            if (value?.version === 1 && Date.now() < value.until) return value;
        } catch {}
        return null;
    }
    let choice = load();
    function enabled(group) {
        return choice?.[group] === true && Date.now() < choice.until;
    }
    const group = k => ["qp_theme","qp_map_pos"].includes(k) ? "theme" : "history";
    window.cpData = {
        enabled,
        getItem(k) { return enabled(group(k)) ? localStorage.getItem(k) : null; },
        allowHistory() { save(enabled("theme"),true); },
        setItem(k,v) { if (enabled(group(k))) localStorage.setItem(k,v); }
    };
    function sync() {
        banner.hidden = !!choice;
        id("search-results").replaceChildren();
        if (id("profile-modal").style.display === "flex") openProfile();
    }
    function save(theme,history) {
        const date = Date.now();
        choice = {version:1, theme, history, date, until:date+180*86400000};
        try {
            localStorage.setItem(key,JSON.stringify(choice));
            if (!theme) {
                localStorage.removeItem("qp_theme");
                localStorage.removeItem("qp_map_pos");
            }
        } catch {}
        if(dialog.open) dialog.close();
        sync();
    }
    function settings() {
        id("cp-theme").checked = enabled("theme");
        id("cp-history").checked = enabled("history");
        id("cp-status").textContent = "";
        dialog.showModal();
    }
    for (const b of document.querySelectorAll("[data-preferences]")) b.onclick = settings;
    for (const b of banner.querySelectorAll("[data-choice]")) b.onclick = () => {
        const all = b.dataset.choice === "yes";
        save(all,all);
    };
    id("cp-save").onclick = () => save(id("cp-theme").checked,id("cp-history").checked);
    id("cp-clear").onclick = () => {
        if (!confirm(tr("Удалить недавние места из этого браузера и историю анализов текущего аккаунта?"))) return;
        localStorage.removeItem("cp_recent_search");
        if(currentUser) {
            localStorage.removeItem(getHistoryKey());
            localStorage.removeItem("stats_"+currentUser.id);
            comparisons.length=0;
            localStorage.removeItem("cp_compare_"+currentUser.id);
            drawComparison();
            userStats = {requests:0};
        }
        id("cp-status").textContent = "Локальные записи удалены.";
        sync();
    };
    id("export-local").onclick = () => {
        if (!currentUser) return;
        const data = {
            account:currentUser.id,
            email:currentUser.email,
            preferences:choice,
            analyses:JSON.parse(window.cpData.getItem(getHistoryKey()) || "[]"),
            comparison:JSON.parse(window.cpData.getItem("cp_compare_"+currentUser.id) || "[]"),
            stats:JSON.parse(window.cpData.getItem("stats_"+currentUser.id) || "null")
        };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
        a.download = "city-portrait.json";
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    };
    window.addEventListener("storage",e=>{
        if(e.key===key || !e.key) { choice=load(); sync(); }
    });
    sync();
    if(location.hash==="#preferences") settings();
})();
