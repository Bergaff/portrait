// app.js - ИСПРАВЛЕННАЯ ВЕРСИЯ

const APP_VERSION = "1.0";



async function safeJson(response) {
    const text = await response.text();
    try {
        return JSON.parse(text);
    } catch (e) {
        console.error("Non-JSON response:", text.substring(0, 300));
        throw new Error("Сервер перегружен или временно недоступен, попробуйте ещё раз");
    }
}



/* zoomControl: false — зум у нас в общем блоке инструментов, иначе кнопки
   Leaflet и кнопки рисования стоят в одном углу друг на друге. */
const map = L.map("map", { zoomControl: false, zoomSnap: 0.25 });
map.attributionControl?.setPrefix(false);
map.fitBounds([[35, -11], [71, 33]], { padding: [10, 10], animate: false });
const initTheme = document.body.getAttribute("data-theme") || "dark";
window.currentTileLayer = makeTileLayer(initTheme).addTo(map);
window.map = map;

/**
 * Подложка карты: обычные тайлы OpenStreetMap, без ключей и без сторонних CDN.
 * Тёмная тема получается фильтром в CSS (инверсия яркости), а не вторым
 * провайдером, поэтому карта не зависит от доступности CARTO/Mapbox.
 */
/* ==================== ИКОНКИ ====================
   Раньше иконки подтягивал Lucide с CDN: лишняя зависимость, лишний вес и
   чужие иконки. Здесь свой небольшой набор контурных SVG. Разметка читает
   data-icon="имя", поэтому и менять их можно прямо в HTML без библиотеки. */

const ICON_PATHS = {
    compass: 'M12 3v2M12 19v2M3 12h2M19 12h2M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4M17.7 17.7l-1.4-1.4M7.7 7.7L6.3 6.3M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    chart: 'M4 20V9M10 20V4M16 20v-7M22 20H2',
    layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
    activity: 'M2 12h4l3-8 4 16 3-8h6',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    bell: 'M6 9a6 6 0 1 1 12 0v5l2 3H4l2-3V9zM10 20a2 2 0 0 0 4 0',
    gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.1 1-1.1 1.7M12 16.5h.01',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    close: 'M6 6l12 12M18 6L6 18',
    menu: 'M4 7h16M4 12h16M4 17h16',
    chevron: 'M8 10l4 4 4-4',
    back: 'M14 6l-6 6 6 6',
    pdf: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h5M10 17h5',
    lock: 'M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3',
    key: 'M14 7a4 4 0 1 0-3.5 4L4 17.5V21h3.5L14 14.5',
    eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'eye-off': 'M2 12s3.5-6 10-6c2 0 3.6.6 5 1.4M22 12s-3.5 6-10 6c-2 0-3.6-.6-5-1.4M4 4l16 16',
    refresh: 'M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5',
    download: 'M12 4v10M8 11l4 4 4-4M4 20h16',
    send: 'M4 12l16-8-6 16-3-6-7-2z',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.5 16.5L21 21',
    sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
    check: 'M4 12l5 5L20 6',
    alert: 'M12 4l9 16H3l9-16zM12 10v4M12 17h.01',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    dot: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    square: 'M4 4h16v16H4z',
    polygon: 'M12 3l8 6-3 10H7L4 9l8-6z',
    circle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 6v6h6',
    pencil: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
    download: 'M12 4v11M7 12l5 5 5-5M4 20h16'
};

function iconSvg(name, size) {
    const d = ICON_PATHS[name] || ICON_PATHS.dot;
    const s = size || 16;
    return '<svg class="ic" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" ' +
        'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ' +
        'aria-hidden="true"><path d="' + d + '"/></svg>';
}

/* Ставит SVG в каждый [data-icon]: и в статической разметке, и в динамической. */
function paintSvgIcons(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-icon]').forEach(function(el) {
        const name = el.getAttribute('data-icon');
        if (!name) return;
        if (el.getAttribute('data-icon-done') === name) return;
        const label = el.getAttribute('title') || el.getAttribute('aria-label') || '';
        el.innerHTML = iconSvg(name, Number(el.getAttribute('data-icon-size') || 16));
        el.setAttribute('data-icon-done', name);
        if (!el.getAttribute('role')) el.setAttribute('role', 'img');
        if (label) el.setAttribute('aria-label', label);
    });
}

/* Иконки в HTML рисуются сразу после вставки новых узлов. */
window.paintIconsSoon = function() { paintSvgIcons(document); };

function tileUrlFor(theme) {
    return "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
}

function makeTileLayer(theme) {
    const layer = L.tileLayer(tileUrlFor(theme), {
        attribution: '<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a> · <a href="/terms.html" target="_blank" rel="noopener">© GeoNames</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
        crossOrigin: true
    });
    let errors = 0, shown = false;
    layer.on("tileerror", function() {
        errors += 1;
        if (errors === 4 && !shown) { shown = true; showMapProblem("тайлы OpenStreetMap не загрузились"); }
    });
    return layer;
}

function showMapProblem(text) {
    let box = document.getElementById("map-problem");
    if (!box) {
        box = document.createElement("div");
        box.id = "map-problem";
        const host = document.getElementById("map-section") || document.body;
        host.appendChild(box);
    }
    box.textContent = "Карта не загрузилась: " + text + ". Проверьте блокировщик рекламы или сеть; анализ области работает и без подложки.";
    box.style.display = "block";
}




// ========== ТЕМА ==========
function toggleTheme() {
    const cur = document.body.getAttribute("data-theme") || "dark";
    const newTheme = cur === "dark" ? "light" : "dark";
    document.body.setAttribute("data-theme", newTheme);
    window.cpData.setItem("qp_theme", newTheme);
    if (window.currentTileLayer) map.removeLayer(window.currentTileLayer);
    window.currentTileLayer = makeTileLayer(newTheme).addTo(map);
    paintSvgIcons();
}
const savedTheme = window.cpData.getItem("qp_theme") || "dark";
document.body.setAttribute("data-theme", savedTheme);

// ========== SUPABASE ==========
const { createClient } = supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { detectSessionInUrl: true, flowType: 'pkce', persistSession: true, autoRefreshToken: true }
});
let currentUser = null;
let telegramAccount = null;
let userStats = { requests: 0 };

async function initAuth() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (session && !telegramTester()) { currentUser = session.user; updateAuthUI(); loadUserStats(); }
        else if (!currentUser) { updateAuthUILoggedOut(); }
    } catch (e) {
        console.warn("Supabase недоступен:", e);
        updateAuthUILoggedOut();
        if (!localStorage.getItem("qp_supabase_warned")) {
            setTimeout(() => addBotMessage("Сервис авторизации временно недоступен. Анализ работает без входа."), 1500);
            localStorage.setItem("qp_supabase_warned", "1");
        }
    }
}
supabaseClient.auth.onAuthStateChange((event, session) => {
    if (session && session.user && !telegramTester()) {
        currentUser = session.user; updateAuthUI();
        document.getElementById("auth-modal").style.display = "none";
        loadUserStats();
    } else if (!currentUser?.serverSession) { currentUser = null; updateAuthUILoggedOut(); }
});
initAuth();

function isUserPro() {
    return currentUser && (localStorage.getItem("is_pro_" + currentUser.id) === "1");
}

function updateAuthUI() {
    const label = document.getElementById("user-provider");
    const provider = currentUser.app_metadata?.provider;
    if (label) label.textContent = currentUser.name || ({google:"Google",x:"X",telegram:"Telegram",mailru:"Mail.ru"})[provider] || "Профиль";
    document.getElementById("auth-btn").style.display = "none";
    document.getElementById("user-info").style.display = "flex";
    updateReportAccess();
    updateChatInputState();
    if (typeof loadComparisons === "function") loadComparisons();
}

function updateAuthUILoggedOut() {
    document.getElementById("auth-btn").style.display = "inline-flex";
    document.getElementById("user-info").style.display = "none";
    updateReportAccess();
    updateChatInputState();
}

function telegramTester() {
    return !!(currentUser?.serverSession && currentUser.can_test_reports);
}
function testerOverview() {
    return telegramTester() && typeof rental !== "undefined" && rental?.rows && rental.bbox===state.bbox;
}
function updateReportAccess() {
    document.getElementById("report-btn").classList.toggle("ready",!!currentPaidRun());
    const admin=telegramTester();
    document.querySelectorAll(".btn-tag.tag-pro").forEach(tag=>tag.textContent=admin?"Бесплатно":"от €5");
    const details=document.getElementById("details-pro");
    if (details) {
        details.dataset.standard ??= details.textContent;
        details.textContent=admin?"Администратор Telegram · разбор без оплаты. До 7 разборов в сутки в пределах общего лимита. Расходы API учитываются в админке.":details.dataset.standard;
    }
}
function updateChatInputState() {
    const chatInput = document.getElementById("chat-input");
    const sendBtn = document.getElementById("send-btn");
    if (!chatInput) return;

    const paid = currentPaidRun() && state.paidReport;
    const expired = paid && paid.expires <= Date.now();
    const open = !!paid && !expired && paid.left > 0;
    chatInput.disabled = !open || !!state.chatBusy;
    if (sendBtn) sendBtn.disabled = chatInput.disabled;
    chatInput.parentElement.hidden = !open;
    document.getElementById("quick-questions").style.display = open ? "grid" : "none";
    document.getElementById("chat-access").textContent = !paid
        ? "После платного разбора доступны 10 вопросов ИИ в течение 24 часов."
        : expired ? "Срок для вопросов истёк." : !open ? "Все 10 вопросов использованы."
        : "Вопросов осталось " + paid.left + " из 10" + (paid.expires ? " · до " + new Date(paid.expires).toLocaleString(uiLocale(),{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}) : "");
    clearTimeout(updateChatInputState.timer);
    if(open && paid.expires) updateChatInputState.timer=setTimeout(updateChatInputState,paid.expires-Date.now()+1);
}
// Signing in leaves the page. Keep the chosen place for the return trip only.
function rememberPlace() {
    try { sessionStorage.setItem("cp_return",location.hash); } catch {}
}
async function socialLogin(provider) {
    showAuthError("Открываем " + provider + "...");
    if (!["google","x"].includes(provider)) return;
    try {
        if (provider==="x") {
            // A disabled provider returns JSON instead of redirecting to X.
            const probe=await fetch(SUPABASE_URL+"/auth/v1/authorize?provider=x",{
                redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(3500)
            }).catch(()=>null);
            if (probe?.status===400 && (await probe.text()).includes("provider is not enabled"))
                return showAuthError("Вход через X пока не подключён. Выберите другой способ входа.");
        }
        rememberPlace();
        const {error}=await supabaseClient.auth.signInWithOAuth({
            provider,options:{redirectTo:window.location.origin+"/"}
        });
        if (error) showAuthError(error.message);
    } catch { showAuthError("Не удалось открыть вход. Повторите попытку."); }
}

// ========== ВХОД: TELEGRAM, GOOGLE, X ==========
/* Секреты провайдеров лежат только на сервере, поэтому браузер не собирает
   адреса авторизации сам: он спрашивает конфиг у /api/auth/config и уходит
   на серверный адрес. После возврата сервер ставит HttpOnly cookie, а
   страница получает профиль через /api/auth/me. */
let authConfig = null;

async function loadAuthConfig() {
    if (authConfig) return authConfig;
    try {
        const r = await fetch("/api/auth/config");
        authConfig = await r.json();
    } catch (e) {
        authConfig = { telegram: { ready: false }, mailru: { ready: false } };
    }
    return authConfig;
}

function loginOAuth(provider) {
    // Сервер сам соберёт адрес провайдера и проверит state при возврате.
    window.location.href = "/api/auth/" + provider + "/start";
}

let telegramScript;
function loginTelegram() {
    const botId=authConfig?.telegram?.botId;
    if (!botId || !window.Telegram?.Login?.auth) return showAuthError("Вход через Telegram недоступен.");
    showAuthError("");
    try {
        // Called synchronously in the click handler so browsers allow the popup.
        window.Telegram.Login.auth({bot_id:botId,lang:LANG}, data=>{
            if (!data?.hash) return showAuthError("Вход через Telegram отменён.");
            const form=document.createElement("form");
            form.method="post";
            form.action="/api/auth/telegram/callback";
            for(const [name,value] of Object.entries(data)) {
                if(value!=null) form.append(Object.assign(document.createElement("input"),{type:"hidden",name,value}));
            }
            document.body.append(form);
            rememberPlace();
            form.submit();
        });
        if (window.Telegram.Login.popups?.[botId]?.window===null)
            showAuthError("Разрешите всплывающие окна для входа в Telegram.");
    } catch { showAuthError("Не удалось открыть Telegram."); }
}

async function renderAuthProviders() {
    const btn=document.getElementById("auth-telegram");
    const note=document.getElementById("auth-telegram-note");
    const cfg=await loadAuthConfig();
    if (!cfg.telegram?.ready || !cfg.telegram.botId) {
        note.textContent="не настроен";
        btn.disabled=true;
        return;
    }
    if (document.getElementById("auth-modal").style.display==="none") return;
    function ready() {
        btn.disabled=!window.Telegram?.Login?.auth;
        note.textContent=btn.disabled ? "недоступен" : "";
    }
    if (window.Telegram?.Login?.auth) return ready();
    if (telegramScript) return;
    note.textContent="Подключаем…";
    telegramScript=document.createElement("script");
    telegramScript.src="https://telegram.org/js/telegram-widget.js?22";
    telegramScript.onload=ready;
    telegramScript.onerror=()=>{telegramScript.remove();telegramScript=null;ready();};
    document.head.append(telegramScript);
}

/** Кто вошёл: профиль берём у сервера, он же знает тариф из токена. */
async function loadServerAccount() {
    try {
        const r = await fetch("/api/auth/me");
        const d = await r.json();
        if (!d || !d.signed_in) { telegramAccount = null; return null; }
        telegramAccount = d;
        if (d.id && (d.can_test_reports || !currentUser || currentUser.serverSession)) {
            const changed = currentUser?.id !== d.id;
            currentUser = {...d, serverSession:true, app_metadata:{provider:d.provider}};
            updateAuthUI();
            if (changed) loadUserStats();
        }
        return d;
    } catch (e) {
        return null;
    }
}

function processOAuthCallback() {
    var sp = new URLSearchParams(window.location.search);
    var error = sp.get("error");

    if (error) {
        document.getElementById("auth-modal").style.display = "flex";
        showAuthError("Ошибка: " + error);
        window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
        return;
    }

    /* Вход через Mail.ru и Telegram завершает сервер: он проверяет
       подпись и ставит cookie, а сюда возвращает только результат в адресе.
       Поэтому клиенту остаётся показать сообщение или приветствие. */
    var authError = sp.get("auth_error");
    if (authError) {
        document.getElementById("auth-modal").style.display = "flex";
        showAuthError("Вход не удался: " + authError);
        window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
        return;
    }

    if (sp.get("welcome") === "1") {
        window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
        loadServerAccount().then(function (acc) {
            if (!acc) return;
            addBotMessage((acc.name ? acc.name + ", " : "") + "вход выполнен через " +
                (acc.provider === "telegram" ? "Telegram" : "Mail.ru") +
                ".");
        });
    }
}

function saveMapPosition() {
    try {
        const free = typeof rental !== "undefined" && !rental && (!location.hash || location.hash.startsWith("#map="));
        if (free && typeof map.getCenter === "function" && history.replaceState) {
            const c = map.getCenter();
            history.replaceState(null, "", "#map=" + [map.getZoom(),c.lat.toFixed(5),(((c.lng+180)%360+360)%360-180).toFixed(5)].join("/"));
        }
        if (window.cpData.enabled("theme") && window.map && typeof window.map.getCenter === 'function') {
            const c = window.map.getCenter();
            const z = window.map.getZoom();
            window.cpData.setItem("qp_map_pos", JSON.stringify({ lat: c.lat, lon: ((c.lng+180)%360+360)%360-180, zoom: z }));
        }
    } catch (e) {
        console.warn("Map position not saved:", e.message);
    }
}
// OAuth callback запускаем ПОСЛЕ инициализации карты
window.addEventListener("hashchange", processOAuthCallback);

function confirmSignOut() { document.getElementById("confirm-modal").style.display = "flex"; }
function closeConfirm() { document.getElementById("confirm-modal").style.display = "none"; }
async function doSignOut() {
    closeConfirm();
    /* Cookie сессии HttpOnly, поэтому снять её может только сервер. */
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch (e) {}
    try { await supabaseClient.auth.signOut(); } catch (e) {}
    telegramAccount = null;
    window.location.reload();
}
function showAuthError(m) { const e = document.getElementById("auth-error"); if (e) e.textContent = m; }
function toggleAuth() {
    const m = document.getElementById("auth-modal");
    const opening = m.style.display === "none";
    m.style.display = opening ? "flex" : "none";
    showAuthError("");
    if (opening) {
        if (!authConfig?.telegram?.ready) authConfig=null;
        renderAuthProviders();
        loadServerAccount().then((acc) => {
            if (!acc) return;
            showAuthError("Вы уже вошли как " + (acc.name || acc.email || acc.provider));
        });
    }
}

// ========== PROFILE ==========
function loadUserStats() {
    const s = window.cpData.getItem("stats_" + currentUser?.id);
    userStats = s ? JSON.parse(s) : {requests:0};
    fetchUserPlan();
}

async function fetchUserPlan() {
    if (!currentUser) return;
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const token = session?.access_token || "";

        const r = await fetch("/api/auth/status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                access_token: token,
                email: currentUser.email || ""
            })
        });

        const d = await r.json();

        if (d.is_vip) {
            localStorage.setItem("is_pro_" + currentUser.id, "1");
            localStorage.setItem("plan_" + currentUser.id, "vip");
        } else if (d.is_pro) {
            localStorage.setItem("is_pro_" + currentUser.id, "1");
            localStorage.setItem("plan_" + currentUser.id, "pro");
        } else {
            localStorage.removeItem("is_pro_" + currentUser.id);
            localStorage.setItem("plan_" + currentUser.id, "free");
        }

        updateChatInputState();
    } catch (e) {
        console.warn("Не удалось получить статус VIP/PRO:", e);
    }
}
function saveStats() { if (currentUser) window.cpData.setItem("stats_" + currentUser.id, JSON.stringify(userStats)); }
function trackRequest() { userStats.requests++; saveStats(); }
function openProfile() {
    if (!currentUser) { toggleAuth(); return; }
    const d = !currentUser.created_at ? "—" : new Date(currentUser.created_at).toLocaleDateString(uiLocale());
    const p = currentUser.app_metadata?.provider || "email";
    const container = document.getElementById("profile-content");
    container.innerHTML = "";
    const info = document.createElement("div");
    const plan = localStorage.getItem("plan_" + currentUser.id) || "free";
    let planBadge = "Explorer";
    if (telegramTester()) planBadge = "Админ";
    else if (currentPaidRun()) planBadge = atlasEscape(state.paidReport.plan);
    else if (plan === "vip") planBadge = '<span class="plan-badge plan-vip">VIP</span>';
    else if (plan === "pro") planBadge = '<span class="plan-badge plan-pro">PRO</span>';

    info.innerHTML =
        '<div class="profile-row"><span class="profile-label">Тариф</span><span>' + planBadge + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Email</span><span>' + atlasEscape(currentUser.email || "не указан") + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Способ входа</span><span style="text-transform:capitalize">' + atlasEscape(p) + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Регистрация</span><span>' + d + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Запросов</span><span>' + userStats.requests + '</span></div>';
    container.appendChild(info);
    if(!telegramTester()) {
        const balance=document.createElement("p");
        container.appendChild(balance);
        balance.textContent="Проверяем баланс…";
        accountBalance().then(data=>{balance.textContent="Доступно разборов · "+data.credits;})
            .catch(()=>{balance.textContent="Баланс временно недоступен.";});
    }
    if(currentUser.serverSession && currentUser.app_metadata?.provider==="telegram") {
        const tg=document.createElement("p");
        tg.textContent="Telegram ID · "+currentUser.id.replace(/^telegram_/,"")+(currentUser.can_test_reports?" · Тариф «Админ» · 7 разборов в сутки на всех администраторов":"");
        container.appendChild(tg);
    }
    const stored = document.createElement("section");
    container.appendChild(stored);
    const history = JSON.parse(window.cpData.getItem(getHistoryKey()) || "[]");
    const histHeader = document.createElement("div");
    histHeader.style.cssText = "margin-top:16px;display:flex;justify-content:space-between;align-items:center;margin-bottom:8px";
    histHeader.innerHTML = '<span class="profile-label" style="font-weight:600">История в этом браузере (' + history.length + ')</span>';
    if (history.length > 0) {
        const clearBtn = document.createElement("button");
        clearBtn.className = "btn-ghost";
        clearBtn.style.cssText = "font-size:11px;padding:3px 8px";
        clearBtn.textContent = "Очистить всё";
        clearBtn.onclick = clearHistory;
        histHeader.appendChild(clearBtn);
    }
    container.appendChild(histHeader);
    if (history.length === 0) {
        const empty = document.createElement("div");
        empty.className = "history-empty";
        const allowed = window.cpData.enabled("history");
        empty.textContent = allowed ? "Пока нет сохранённых анализов" : "История выключена в настройках данных, поэтому анализы не сохраняются.";
        container.appendChild(empty);
        if (!allowed) {
            const allow = document.createElement("button");
            allow.className = "btn-primary";
            allow.textContent = "Включить историю";
            allow.onclick = () => {
                window.cpData.allowHistory();
                if (state.bbox && state.scores) saveToHistory(currentPaidRun() ? "pro+ai" : "free",state.organizations.length,state.scores.overall);
                saveComparisons();
                openProfile();
            };
            container.appendChild(allow);
        }
    } else {
        const list = document.createElement("div");
        list.className = "history-list";
        history.forEach((item, idx) => {
            const dt = new Date(item.date);
            const dtStr = dt.toLocaleDateString(uiLocale()) + " " + dt.toLocaleTimeString(uiLocale(), {hour:'2-digit', minute:'2-digit'});
            const modeLabel = item.mode === "free" ? "обзор" : item.mode === "pro+ai" ? "с отзывами" : "премиум";
            const shapeLabel = item.circle?.radius ? "радиус " + formatRadius(Number(item.circle.radius)) : "свой участок карты";
            const paid = !!item.paid || /^pro/.test(item.mode || "");
            const histItem = document.createElement("div");
            histItem.className = "history-item " + (paid ? "is-paid" : "is-free");
            if (item.paid?.id) histItem.dataset.run = item.paid.id;
            const itemContent = document.createElement("div");
            itemContent.className = "history-item-content";
            itemContent.style.cssText = "flex:1;cursor:pointer;min-width:0";
            itemContent.innerHTML =
                '<div class="history-item-title">' + modeLabel + ', ' + shapeLabel + ', индекс: ' + (item.score || "?") + '/100, мест: ' + (item.places || 0) + '</div>' +
                '<div class="history-item-meta"><span>' + dtStr + '</span><span class="history-tag">' + (paid ? "Платный" : "Бесплатный") + '</span></div>';
            if (item.address) {
                const address=document.createElement("strong");
                address.textContent=item.address;
                itemContent.prepend(address);
            }
            itemContent.onclick = function() { loadFromHistory(idx); };
            const delBtn = document.createElement("button");
            delBtn.className = "history-item-del";
            delBtn.title = "Удалить запись";
            delBtn.innerHTML = "×";
            delBtn.onclick = function(e) { deleteHistoryItem(idx, e); };
            histItem.appendChild(itemContent);
            histItem.appendChild(delBtn);
            list.appendChild(histItem);
        });
        container.appendChild(list);
    }
    showStoredReports(stored,container,histHeader.firstChild);
    document.getElementById("profile-modal").style.display = "flex";
}

// ---------- Paid reports kept on the server for 30 days, for any device of the account ----------
async function reportRequest(path,body) {
    const r = await fetch(path,{method:body ? "POST" : "GET",headers:await atlasAuthHeaders(),...(body ? {body:JSON.stringify(body)} : {})});
    const d = await safeJson(r);
    if (!r.ok) throw Error(d.error || d.detail || "Отчёт временно недоступен. Повторите попытку.");
    return d;
}
async function showStoredReports(box,container,historyTitle) {
    const line = (parent,tag,text,name) => parent.appendChild(Object.assign(document.createElement(tag),{textContent:text,className:name||""}));
    const user = currentUser.id;
    let reports;
    try { ({reports} = await reportRequest("/api/reports")); }
    catch {
        if (box.isConnected) line(box,"p","Не удалось загрузить оплаченные отчёты. Откройте профиль ещё раз.","history-empty");
        return;
    }
    if (!box.isConnected || user !== currentUser?.id || !Array.isArray(reports) || !reports.length) return;
    line(box,"p","Оплаченные отчёты: "+reports.length,"profile-label stored-title");
    line(box,"p","Хранятся 30 дней и открываются на любом устройстве после входа.","stored-note");
    const list = line(box,"div","","history-list");
    for (const item of reports) {
        const row = line(list,"div","","history-item is-paid"), open = line(row,"button","","history-item-content");
        const title = line(open,"strong",item.name || "Дом из истории");
        if (item.name) title.dataset.raw = "";
        line(open,"span",(item.radius ? "радиус "+formatRadius(item.radius) : "свой участок карты")+", индекс: "+item.score+"/100, мест: "+item.places,"history-item-title");
        const meta = line(open,"span","","history-item-meta"), day = at => new Date(at).toLocaleDateString(uiLocale());
        line(meta,"span",day(item.at)+" · хранится до "+day(item.until));
        line(meta,"span",item.plan === "Тест" ? "Тест" : "Платный","history-tag");
        const status = line(open,"span","","stored-status");
        status.setAttribute("role","status");
        open.onclick = async () => {
            open.disabled = true;
            loadingText(status,"Открываем отчёт");
            try { await openStoredReport(item); }
            catch (e) { status.textContent = e.message; open.disabled = false; }
        };
        const remove = line(row,"button","×","history-item-del");
        remove.title = "Удалить запись";
        remove.setAttribute("aria-label","Удалить запись");
        remove.onclick = async () => {
            if (!confirm(tr("Удалить оплаченный отчёт на всех устройствах? Вернуть его не получится."))) return;
            remove.disabled = true;
            try {
                await reportRequest("/api/reports",{run_id:item.run_id,off:true});
                forgetReport(item.run_id);
                // The storage list may lag for a minute, so the row goes away here.
                row.remove();
                box.firstChild.textContent = "Оплаченные отчёты: "+list.childElementCount;
                if (!list.childElementCount) box.replaceChildren();
            } catch (e) { status.textContent = e.message; remove.disabled = false; }
        };
        // The same report in the browser history would be shown twice.
        container.querySelector('.history-item[data-run="'+item.run_id+'"]')?.remove();
    }
    const left = container.querySelectorAll(".history-item").length - reports.length;
    historyTitle.textContent = "История в этом браузере ("+left+")";
}
function forgetReport(run) {
    try {
        const key = getHistoryKey(), history = JSON.parse(window.cpData.getItem(key) || "[]");
        window.cpData.setItem(key,JSON.stringify(history.filter(h=>h.paid?.id !== run)));
    } catch { /* storage is optional */ }
}
async function openStoredReport(item) {
    if (paidPending) throw Error("Дождитесь готовности текущего отчёта.");
    const user = currentUser.id, d = await reportRequest("/api/scrape/status/"+item.run_id);
    if (user !== currentUser?.id || paidPending) return;
    const circle = d.area?.circle;
    restoreAnalysis({
        address:d.name, bbox:d.area.bbox, areaShape:circle ? "circle" : "rectangle", circle, mode:"pro+ai", date:d.created,
        places:d.data.length, scores:{...d.scores,ratingsByCategory:d.ratingsByCategory}, categories:d.categories,
        organizations:d.data.concat(d.infrastructure || []), scrapedData:d.data, report:d.report,
        paid:{plan:d.plan,capacity:d.capacity,id:d.run_id,left:d.questions_left,expires:d.expires,user,compare:comparisonFacts(d,d.selected || [])}
    });
}
// Requests about the account are delivered to the owner's Telegram by the Worker.
function openSupport(kind="other",text="") {
    if (!currentUser) return toggleAuth();
    const dialog=document.getElementById("support-dialog"), form=document.getElementById("support-form");
    const status=document.getElementById("support-status");
    closeProfile();
    form.kind.value=kind;
    form.text.value=text;
    form.contact.value=currentUser.email || (currentUser.username ? "@"+currentUser.username : "");
    status.textContent="";
    form.send.disabled=false;
    form.kind.onchange=()=>{form.text.required=form.kind.value==="other";};
    form.kind.onchange();
    form.onsubmit=async e=>{
        e.preventDefault();
        form.send.disabled=true;
        status.textContent="Отправляем…";
        try {
            const r=await fetch("/api/support",{method:"POST",headers:await atlasAuthHeaders(),
                body:JSON.stringify({kind:form.kind.value,text:form.text.value,contact:form.contact.value})});
            const d=await safeJson(r);
            if(!r.ok) throw Error(d.error);
            status.textContent="Запрос № "+d.id+" отправлен. Ответим по указанному контакту.";
        } catch(error) { status.textContent=error.message; form.send.disabled=false; }
    };
    dialog.showModal();
}
function closeProfile() { document.getElementById("profile-modal").style.display = "none"; }

// ========== ИСТОРИЯ ЗАПРОСОВ ==========
function getHistoryKey() {
    return "qp_history_" + currentUser.id;
}

function saveToHistory(mode, placesCount, score) {
    if (!window.cpData.enabled("history")) return;
    if (!currentUser) return;
    if (!state.bbox) return;
    const key = getHistoryKey();
    let history = [];
    try {
        history = JSON.parse(window.cpData.getItem(key) || "[]");
    } catch (e) {}
    const center = state.drawnLayer ? state.drawnLayer.getBounds().getCenter() : null;
    let shapeData = null;
    if (state.drawnLayer && !state.circle) {
        try {
            const isRectangle = state.drawnLayer instanceof L.Rectangle;
            const latlngs = state.drawnLayer.getLatLngs();
            const points = (latlngs[0] || latlngs).map(p => ({ lat: p.lat, lng: p.lng }));
            shapeData = {
                type: state.areaShape === "circle" ? "circle"
                    : isRectangle ? "rectangle"
                    : state.areaShape === "polygon" ? "polygon" : "polygon",
                points: points
            };
        } catch (e) {
            console.warn("Cant save shape", e);
        }
    }
    history.unshift({
        address: rental?.bbox === state.bbox ? rental.name : state.areaName,
        bbox: state.bbox,
        areaShape: state.areaShape,
        circle: state.circle,
        center: center ? [center.lat, center.lng] : null,
        shape: shapeData,
        mode: mode,
        places: placesCount,
        score: score,
        scores: state.scores,
        organizations: state.organizations.slice(0, 100),
        scrapedData: state.scrapedData.slice(0, 100),
        orgText: state.orgText.substring(0, 5000),
        categories: state.categories,
        report: currentPaidRun() ? state.reportCache : null,
        paid: currentPaidRun() ? {...state.paidReport,report:undefined} : null,
        date: new Date().toISOString()
    });
    history = history.slice(0, 20);
    try {
        // The browser keeps about 5 MB. Drop the oldest entries instead of losing the new one.
        for (;;) {
            try { window.cpData.setItem(key, JSON.stringify(history)); break; }
            catch (e) { if (history.length < 2) throw e; history.pop(); }
        }
    } catch { addBotMessage("В браузере нет места для сохранения истории."); }
}

function loadFromHistory(idx) {
    if (!currentUser) return;
    const key = getHistoryKey();
    const history = JSON.parse(window.cpData.getItem(key) || "[]");
    if (history[idx]) restoreAnalysis(history[idx]);
}
/** Puts a finished analysis back on the page: from this browser or from the account. */
function restoreAnalysis(h) {
    previewRequest?.abort();
    clearAreaLayers();
    if (h.circle && [400,800,1200].includes(h.circle.radius)) {
        setRadius(h.circle.radius);
        selectRental(h.circle.lat,h.circle.lon,h.address || "Дом из истории");
    }
    state.areaName=h.address || "";
    state.paidReport=null;
    state.activeFilter=null;
    state.bbox = h.bbox;
    state.areaShape = h.areaShape || (h.shape && h.shape.type === "polygon" ? "polygon" : "rectangle");
    state.circle = h.circle || null;
    state.scores = h.scores || {};
    state.organizations = h.organizations || [];
    state.scrapedData = h.scrapedData || [];
    state.orgText = h.orgText || "";
    state.categories = h.categories || {};
    state.reportCache = h.report || null;
    state.paidReport = h.paid && h.report ? {...h.paid,area:h.bbox,report:h.report} : null;
    let shape = null;
    if (rental) {
        rental.bbox=state.bbox;
        showRental(state.organizations,{});
        if (rental.rows && h.paid) rental.rows["Рейтинг мест"] = state.scores.avg_rating || "—";
        if (h.places>state.organizations.length) rentEl("rent-note").append(" В истории сохранены только первые 100 мест.");
    } else if (h.shape && h.shape.points && h.shape.points.length >= 2) {
        const latlngs = h.shape.points.map(p => [p.lat, p.lng]);
        const style = { color: "#b07a5a", fillOpacity: 0.15, weight: 2 };
        if (h.shape.type === "polygon") {
            shape = L.polygon(latlngs, style);
        } else {
            const bounds = L.latLngBounds(latlngs);
            shape = L.rectangle(bounds, style);
        }
    } else if (h.circle && h.areaShape === "circle") {
        /* Круг восстанавливаем кругом, а не рамкой вокруг него: иначе после
           возврата к истории область на карте выглядела бы другой. */
        shape = L.circle([h.circle.lat, h.circle.lon], {
            radius: h.circle.radius, color: "#b07a5a", fillOpacity: 0.15, weight: 2
        });
    } else if (h.bbox) {
        const parts = h.bbox.split(",").map(parseFloat);
        shape = L.rectangle([[parts[0], parts[1]], [parts[2], parts[3]]], {
            color: "#b07a5a", fillOpacity: 0.15, weight: 2
        });
    }
    if (shape) {
        drawnItems.addLayer(shape);
        state.drawnLayer = shape;
        map.fitBounds(shape.getBounds());
    }
    if (state.heatLayer) { map.removeLayer(state.heatLayer); }
    if (state.markersLayer) { map.removeLayer(state.markersLayer); }
    if (state.scrapedMarkersLayer) { map.removeLayer(state.scrapedMarkersLayer); }
    if (state.organizations.length > 0) {
        state.heatLayer = L.heatLayer(
            state.organizations.filter(o => o.lat && o.lon).map(o => [o.lat, o.lon, 1]),
            { radius: 22, blur: 20, gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" } }
        ).addTo(map);
    }
    if (h.mode && h.mode.startsWith("pro")) renderApifyMarkers();
    else renderFilteredMarkers();
    showScores(state.scores);
    document.getElementById("actions-panel").style.display = "flex";
    document.getElementById("report-btn").style.display = "inline-flex";
    updateChatInputState();
    closeProfile();
    addBotMessage("Загружено из истории: " + new Date(h.date).toLocaleString(uiLocale()));
}

function clearHistory() {
    if (!currentUser) return;
    if (!confirm(tr("Удалить всю историю?"))) return;
    localStorage.removeItem(getHistoryKey());
    openProfile();
}

function deleteHistoryItem(idx, event) {
    if (!currentUser) return;
    if (event) event.stopPropagation();
    const key = getHistoryKey();
    let history = JSON.parse(window.cpData.getItem(key) || "[]");
    if (!history[idx]) return;
    history.splice(idx, 1);
    try { window.cpData.setItem(key, JSON.stringify(history)); } catch { addBotMessage("В браузере нет места для сохранения истории."); }
    openProfile();
}

// ========== STATE ==========
let state = {
    bbox: null,
    /* Как выделена область: рамка, многоугольник или круг. Для круга bbox
       это описанная рамка, а центр и радиус лежат в state.circle. */
    areaShape: null, circle: null, areaCheck: null,
    organizations: [], scores: {}, categories: {}, orgText: "",
    // --- актуальность данных («за час всё поменялось») ---
    freshness: null, changes: null, alerts: [], gaps: [], brief: null, apify: null,
    areaName: "", dataSource: "", lastCategories: null,
    chatHistory: [], heatLayer: null, markersLayer: null, scrapedMarkersLayer: null,
    pieChart: null, barChart: null, radarChart: null,
    activeFilter: null, reportCache: null, chatBusy: false,
    scrapedData: [], scrapeRunId: null, scrapeEnriched: false, drawnLayer: null
};


// ========== RESIZER ==========
let isResizing = false;
const resizer = document.getElementById("resizer");
const sidebar = document.getElementById("sidebar");
if (resizer && sidebar) {
    resizer.addEventListener("mousedown", e => {
        isResizing = true;
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        e.preventDefault();
        resizer.classList.add("active");
    });
    document.addEventListener("mousemove", e => {
        if (!isResizing) return;
        const w = document.getElementById("app").offsetWidth;
        let nw = w - e.clientX;
        nw = Math.max(360, Math.min(760, nw));
        sidebar.style.width = nw + "px";
        if (window.map && window.map.invalidateSize) window.map.invalidateSize();
    });
    document.addEventListener("mouseup", () => {
        if (isResizing) {
            isResizing = false;
            document.body.style.cursor = "";
            document.body.style.userSelect = "";
            resizer.classList.remove("active");
            if (window.map && window.map.invalidateSize) window.map.invalidateSize();
        }
    });
}

// ========== MAP ==========

// The address bar keeps the view across a refresh without storing anything on the device.
const hashView = location.hash.match(/^#map=(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
const savedPos = hashView ? JSON.stringify({zoom:+hashView[1],lat:+hashView[2],lon:+hashView[3]})
    : window.cpData.getItem("qp_map_pos") || (location.hash.startsWith("#home=") ? "null" : null);
if (savedPos) {
    try {
        const p = JSON.parse(savedPos);
        if (p && [p.lat,p.lon,p.zoom].every(Number.isFinite) && Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180 && p.zoom>=0 && p.zoom<=22)
            map.setView([p.lat,p.lon],p.zoom,{animate:false});
    } catch (e) {}
}

map.on("moveend",saveMapPosition);
window.addEventListener("pagehide",saveMapPosition);

L.drawLocal.draw.toolbar.buttons.polygon = "Выбрать область многоугольником";
L.drawLocal.draw.toolbar.buttons.rectangle = "Выбрать область прямоугольником";
L.drawLocal.draw.handlers.polygon.tooltip.start = "Кликайте, чтобы рисовать многоугольник";
L.drawLocal.draw.handlers.polygon.tooltip.cont = "Кликайте, чтобы продолжить рисование";
L.drawLocal.draw.handlers.polygon.tooltip.end = "Кликните первую точку, чтобы завершить";
L.drawLocal.draw.handlers.rectangle.tooltip.start = "Кликните дважды: первая и вторая точка";
L.drawLocal.edit.toolbar.buttons.edit = "Редактировать область";
L.drawLocal.edit.toolbar.buttons.editDisabled = "Нет областей для редактирования";
L.drawLocal.edit.toolbar.buttons.remove = "Удалить область";
L.drawLocal.edit.toolbar.buttons.removeDisabled = "Нет областей для удаления";
L.drawLocal.draw.toolbar.actions.title = "Отменить рисование";
L.drawLocal.draw.toolbar.actions.text = "Отмена";
L.drawLocal.draw.toolbar.finish.title = "Завершить рисование";
L.drawLocal.draw.toolbar.finish.text = "Готово";
L.drawLocal.draw.toolbar.undo.title = "Удалить последнюю точку";
L.drawLocal.draw.toolbar.undo.text = "Удалить последнюю точку";
const drawnItems = new L.FeatureGroup();
map.addLayer(drawnItems);
const drawControl = new L.Control.Draw({
    draw: {
        polyline: false, circle: false, circlemarker: false, marker: false,
        polygon: {
            shapeOptions: { color: "#b07a5a", fillOpacity: 0.15, weight: 2 },
            allowIntersection: true,
            showArea: false,
            drawError: {
                color: 'transparent',
                timeout: 1,
                message: ''
            }
        },
        rectangle: { shapeOptions: { color: "#b07a5a", fillOpacity: 0.15, weight: 2 } }
    },
    edit: { featureGroup: drawnItems }
});
map.addControl(drawControl);


// ==================== ДОРАБОТКА РИСОВАНИЯ (ФИНАЛЬНАЯ ИСПРАВЛЕННАЯ ВЕРСИЯ) ====================
const MAX_POINTS = 10;
let drawToolbar = null;
let analyzeToolbar = null;
let currentHandler = null;
let currentMode = "";
let pointCount = 0;
let uiUpdater = null;
let autoFinished = false;
let editMode = false;
let editBackupLatLngs = null;

function updatePointCount() {
    if (!currentHandler) { pointCount = 0; return; }

    if (currentMode === "polygon") {
        // Для многоугольника: считаем из _markers
        if (currentHandler._markers && Array.isArray(currentHandler._markers)) {
            pointCount = currentHandler._markers.length;
        } else if (currentHandler._markerLayer) {
            try {
                pointCount = currentHandler._markerLayer.getLayers().length;
            } catch (e) {
                pointCount = 0;
            }
        } else {
            pointCount = 0;
        }
    } else if (currentMode === "rectangle") {
        // Для прямоугольника: ровно 2 точки после второго клика
        pointCount = (currentHandler._secondClickDone) ? 2 : (currentHandler._qpStart ? 1 : 0);
    } else {
        pointCount = 0;
    }

    if (pointCount > MAX_POINTS) pointCount = MAX_POINTS;
}

function updateToolbarUI() {
    if (currentMode === "edit") return; // Отключаем счетчик для редактирования

    updatePointCount();

    const counter = document.getElementById("point-counter");
    if (counter) {
        const maxPts = (currentMode === "rectangle") ? 2 : MAX_POINTS;
        counter.textContent = pointCount + "/" + maxPts;
    }

    const finishBtn = document.getElementById("btn-finish");
    if (finishBtn) {
        const canFinish = pointCount >= (currentMode === "rectangle" ? 2 : 3);
        finishBtn.style.opacity = canFinish ? "1" : "0.5";
        finishBtn.style.pointerEvents = canFinish ? "auto" : "none";
        finishBtn.style.cursor = canFinish ? "pointer" : "not-allowed";
    }

    const undoBtn = document.getElementById("btn-undo");
    if (undoBtn) {
        undoBtn.style.display = (currentMode === "rectangle") ? "none" : "inline-flex";
    }

    // Авто-завершение полигона при лимите
    if (currentMode === "polygon" && !autoFinished && pointCount >= MAX_POINTS) {
        if (currentHandler && typeof currentHandler.completeShape === "function") {
            autoFinished = true;
            setTimeout(function() {
                try {
                    if (currentHandler && typeof currentHandler.completeShape === "function") {
                        currentHandler.completeShape();
                    }
                } catch (e) {
                    console.warn("Auto-complete failed:", e);
                }
            }, 100);
        }
    }
}

function startUIUpdater() {
    if (uiUpdater) clearInterval(uiUpdater);
    uiUpdater = setInterval(updateToolbarUI, 100); // Увеличиваем частоту проверки
}

function stopUIUpdater() {
    if (uiUpdater) {
        clearInterval(uiUpdater);
        uiUpdater = null;
    }
}

/**
 * Панель управления картой. Один вертикальный блок вместо трёх: зум,
 * рисование области, правка и удаление. Раньше зум Leaflet и стандартный
 * тулбар рисования стояли в том же углу и перекрывали друг друга.
 */
function buildMapControls() {
    const host = document.getElementById("map-controls");
    if (!host) return;
    const exportBtn = document.getElementById("export-png")
        ? '<button class="map-tool-btn" id="tool-export" title="Скачать карту картинкой" aria-label="Скачать карту" data-icon="download" onclick="exportMapPng()"></button>'
        : '';
    const tools = document.getElementById("map-tools");
    if (tools) tools.addEventListener("keydown", event => {
        if (event.key === "Escape") { tools.open = false; tools.querySelector("summary").focus(); }
    });
    host.innerHTML =
        '<div class="mc-group">' +
            '<button class="map-tool-btn" id="tool-zoom-in" title="Приблизить" aria-label="Приблизить" onclick="mapZoom(1)">+</button>' +
            '<button class="map-tool-btn" id="tool-zoom-out" title="Отдалить" aria-label="Отдалить" onclick="mapZoom(-1)">−</button>' +
        '</div>' +
        '<div class="mc-group">' +
            '<button class="map-tool-btn" id="tool-polygon" title="Область многоугольником" aria-label="Многоугольник" data-icon="polygon" onclick="startDrawTool(\'polygon\')"></button>' +
            '<button class="map-tool-btn" id="tool-rectangle" title="Область рамкой" aria-label="Рамка" data-icon="square" onclick="startDrawTool(\'rectangle\')"></button>' +
            '<button class="map-tool-btn" id="tool-circle" title="Область кругом: центр, потом радиус" aria-label="Круг" data-icon="circle" onclick="startCircleTool()"></button>' +
        '</div>' +
        '<div class="mc-group">' +
            '<button class="map-tool-btn" id="tool-edit" title="Изменить границы области" aria-label="Изменить область" data-icon="pencil" onclick="startEditTool()"></button>' +
            '<button class="map-tool-btn" id="tool-delete" title="Удалить область" aria-label="Удалить область" data-icon="trash" onclick="startDeleteTool()"></button>' +
        '</div>' +
        exportBtn;
    paintSvgIcons();
}

function mapZoom(delta) {
    if (delta > 0) map.zoomIn(); else map.zoomOut();
}

/* Правка и удаление области: те же инструменты Leaflet.Draw, но включённые
   нашей кнопкой. Если области нет, говорим об этом, а не молчим. */
function drawMode(mode) {
    const modes = drawControl && drawControl._toolbars && drawControl._toolbars.edit
        ? drawControl._toolbars.edit._modes
        : null;
    if (!modes || !modes[mode] || !modes[mode].handler) {
        addBotMessage("Границы области ещё не заданы: сначала нарисуйте её");
        return null;
    }
    return modes[mode].handler;
}

function startEditTool() {
    if (editMode) { addBotMessage("Правка уже включена"); return; }
    /* Leaflet.Draw умеет тянуть вершины только у рамки и многоугольника.
       Круг задаётся центром и радиусом, вершин у него нет, поэтому вместо
       молчаливого «ничего не произошло» предлагаем перерисовать. */
    if (state.areaShape === "circle") {
        addBotMessage("Круг меняют так: нажмите кнопку круга и задайте центр с радиусом заново. Вершин для правки у него нет.");
        return;
    }
    const handler = drawMode("edit");
    if (!handler) return;
    try {
        handler.enable();
        setActiveTool("edit");
    } catch (e) {
        addBotMessage("Не удалось включить правку: " + e.message);
    }
}

function startDeleteTool() {
    const handler = drawMode("remove");
    if (!handler) return;
    try {
        handler.enable();
        setActiveTool("delete");
    } catch (e) {
        addBotMessage("Не удалось включить удаление: " + e.message);
    }
}

/* Кнопки инструментов на карте: держат подсветку, пока идёт рисование.
   activeTool это id кнопки, которую человек нажал последней. */
let activeTool = "";

function startDrawTool(kind) {
    if (circleState) cancelCircleTool(true);
    const handler = drawControl._toolbars && drawControl._toolbars.draw && drawControl._toolbars.draw._modes
        ? drawControl._toolbars.draw._modes[kind]
        : null;
    if (!handler || !handler.handler) {
        addBotMessage("Инструмент не загрузился, обновите страницу");
        return;
    }
    try {
        handler.handler.enable();
        setActiveTool(kind);
    } catch (e) {
        addBotMessage("Не удалось включить инструмент: " + e.message);
    }
}

/* ==================== ОБЛАСТЬ КРУГОМ ====================
   Два клика, как у рамки: первый ставит центр, второй задаёт радиус.
   Отдельный инструмент, а не L.Draw.Circle, потому что штатный круг тянется
   мышью через mousedown: на тачпаде и на телефоне это неудобно, а человек
   просил именно «первая кнопка центр, вторая радиус».

   Круг это не украшение: он честнее рамки для вопроса «что в 700 метрах
   от меня». Рамка на том же радиусе захватывает углы, где уже другой район,
   и средние цифры смешиваются. */
let circleState = null;

/** Предел радиуса: совпадает с MAX_CIRCLE_RADIUS_M на сервере. */
const CIRCLE_MAX_M = 4400;

function startCircleTool() {
    const host = document.getElementById("map-section");
    if (!host) return;
    cancelCircleTool();
    /* Начинаем с чистого листа: новая область заменяет старую, как у рамки. */
    clearAreaLayers();

    const mapEl = document.getElementById("map");
    if (mapEl) mapEl.style.cursor = "crosshair";
    if (map.dragging) map.dragging.disable();

    const centerMarker = L.circleMarker([0, 0], {
        radius: 6, color: "#b07a5a", weight: 2, fillColor: "#b07a5a", fillOpacity: 1
    });
    const ring = L.circle([0, 0], {
        radius: 10, color: "#b07a5a", weight: 2, fillColor: "#b07a5a", fillOpacity: 0.12, dashArray: "4,4"
    });

    circleState = { phase: "center", center: null, radius: 0, centerMarker: centerMarker, ring: ring };

    const status = document.createElement("div");
    status.id = "circle-status";
    status.className = "map-status";
    status.innerHTML = '<span class="map-status-step">1</span> Кликните центр круга';
    host.appendChild(status);

    const onClick = (e) => {
        if (!circleState) return;
        if (circleState.phase === "center") {
            /* Первый клик: центр. Маркер показываем сразу, чтобы было видно,
               куда попали, иначе на светлой карте клик неотличим от промаха. */
            circleState.center = e.latlng;
            centerMarker.setLatLng(e.latlng).addTo(map);
            ring.setLatLng(e.latlng).setRadius(30).addTo(map);
            circleState.phase = "radius";
            status.innerHTML = '<span class="map-status-step">2</span> Второй клик задаёт радиус · <b>0 м</b>';
            map.on("mousemove", onMove);
        } else {
            /* Радиус берём по месту второго клика, а не по последнему
               движению мыши: на тачпаде mousemove может не прийти вовсе,
               и круг получался нулевым. */
            finishCircle(e.latlng);
        }
    };

    const onMove = (e) => {
        if (!circleState || circleState.phase !== "radius") return;
        const r = Math.round(map.distance(circleState.center, e.latlng));
        circleState.radius = r;
        ring.setRadius(Math.max(10, r));
        const b = status.querySelector("b");
        if (b) b.textContent = r + " м";
    };

    const onKey = (e) => {
        if (e.key === "Escape") cancelCircleTool();
    };

    const finishCircle = (at) => {
        if (!circleState || !circleState.center) return;
        const target = at || circleState.center;
        const r = Math.max(30, Math.round(map.distance(circleState.center, target) || circleState.radius));
        if (r < 50) {
            addBotMessage("Радиус вышел почти нулевой: второй клик должен стоять дальше от центра.");
            return;
        }
        /* Предел тот же, что на сервере: если дать нарисовать больше,
           область пройдёт, а анализ откажет уже после запуска. */
        if (r > CIRCLE_MAX_M) {
            addBotMessage("Круг больше " + formatRadius(CIRCLE_MAX_M) + " не считается: данных будет слишком мало на такую площадь. Поставьте радиус поменьше.");
            return;
        }
        const center = circleState.center;
        detach();
        const layer = L.circle(center, {
            radius: r, color: "#b07a5a", weight: 2, fillColor: "#b07a5a", fillOpacity: 0.15
        });
        drawnItems.clearLayers();
        drawnItems.addLayer(layer);
        state.drawnLayer = layer;
        state.areaShape = "circle";
        state.circle = { lat: center.lat, lon: center.lng, radius: r };
        const b = layer.getBounds();
        state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();
        state.reportCache = null;
        setActiveTool("");
        if (window.innerWidth <= 920) showAnalyzeToolbar();
        else document.getElementById("actions-panel").style.display = "flex";
        addBotMessage("Область задана кругом: радиус " + formatRadius(r) + ".");
        /* Проверяем сразу место и границы. Вторую строку про кварталы
           подтягиваем, только если область уже считалась: иначе там нечего
           называть, и пустая строка только путает. */
        checkAreaShape();
    };

    circleState.detach = function () {
        map.off("click", onClick);
        map.off("mousemove", onMove);
        document.removeEventListener("keydown", onKey);
        if (map.dragging) map.dragging.enable();
        if (mapEl) mapEl.style.cursor = "";
        const s = document.getElementById("circle-status");
        if (s) s.remove();
    };
    const detach = () => {
        if (!circleState) return;
        circleState.detach();
        circleState = null;
        setActiveTool("");
    };

    window.__cancelCircleTool = function (quiet) {
        if (!circleState) return;
        detach();
        if (!quiet) addBotMessage("Круг отменён. Область не изменилась.");
    };

    map.on("click", onClick);
    document.addEventListener("keydown", onKey);
    setActiveTool("circle");
}

function cancelCircleTool(quiet) {
    /* Тихая отмена нужна, когда инструмент просто переключают: сообщение
       «круг отменён» в этот момент было бы шумом. */
    if (typeof window.__cancelCircleTool === "function" && circleState) window.__cancelCircleTool(quiet);
    const status = document.getElementById("circle-status");
    if (status) status.remove();
    circleState = null;
    setActiveTool("");
}

/* Параметры запроса для текущей области: сервер понимает и рамку, и круг.
   Держим в одном месте, чтобы анализ, кварталы и проверка не разъехались. */
function areaQuery() {
    if (state.areaShape === "circle" && state.circle) {
        return "circle=" + [state.circle.lat, state.circle.lon, state.circle.radius].join(",") + "&shape=circle";
    }
    return "bbox=" + encodeURIComponent(state.bbox || "");
}

function areaBody() {
    if (state.areaShape === "circle" && state.circle) {
        return { bbox: state.bbox, circle: state.circle, shape: "circle" };
    }
    return { bbox: state.bbox, shape: state.areaShape || "bbox" };
}

function formatRadius(m) {
    return m >= 1000 ? (m / 1000).toFixed(1).replace(".0", "") + " км" : m + " м";
}

/* Убирает всё, что относится к прошлой области: круг, рамку, подсветку
   кварталов. Нужно перед новым выделением, чтобы старая область не
   считалась вместе с новой. */
function clearAreaLayers() {
    if (circleState) cancelCircleTool(true);
    drawnItems.clearLayers();
    state.drawnLayer = null;
    state.areaShape = null;
    state.circle = null;
    state.areaCheck = null;
    hideAreaCheck();
}

/* ==================== ПРОВЕРКА ОБЛАСТИ ====================
   После выделения спрашиваем сервер: какой это город, есть ли тут районы
   и кварталы по OpenStreetMap, не попала ли в воду. Раньше человек узнавал
   об этом только из отчёта, и было неясно, «считалось ли» вообще.

   Ответ показываем короткой строкой на карте, с переходом в кварталы и
   кнопкой повторить. Если сервер молчит (нет сети, Overpass лёг), честно
   пишем, что имена не подтянулись, но область работает. */
let areaCheckBusy = false;

async function checkAreaShape() {
    if (!state.bbox) return;
    if (areaCheckBusy) return;
    areaCheckBusy = true;
    showAreaCheck("Определяю район по OpenStreetMap...", "busy");
    try {
        const r = await fetch("/api/area/shape?" + areaQuery());
        const d = await safeJson(r);
        if (!r.ok) { showAreaCheck(d.detail || d.error || "Не удалось проверить область", "warn"); return; }
        state.areaCheck = d;
        const radiusText = state.circle ? "Радиус " + formatRadius(state.circle.radius) + " · " : "";
        if (!d.ok) {
            /* Вода или слишком большой круг: говорим прямо, до анализа. */
            showAreaCheck(radiusText + d.message, "warn");
            return;
        }
        const place = d.place ? "Город: " + d.place : "Название места не определилось";
        const size = d.area_km2 ? " · " + d.area_km2 + " км²" : "";
        showAreaCheck(radiusText + place + size, "ok");
    } catch (e) {
        showAreaCheck("Проверка области не ответила: " + e.message, "warn");
    } finally {
        areaCheckBusy = false;
    }
}

function showAreaCheck(text, tone, opts) {
    const o = opts || {};
    const host = document.getElementById("map-section");
    if (!host) return;
    let el = document.getElementById("area-check");
    if (!el) {
        el = document.createElement("div");
        el.id = "area-check";
        el.className = "map-status area-check";
        host.appendChild(el);
    }
    const actions = tone === "busy" ? "" :
        '<span class="area-check-actions">' +
            '<button type="button" class="area-check-btn" onclick="checkAreaShape()">Проверить снова</button>' +
        '</span>';
    el.className = "map-status area-check tone-" + (tone || "ok");
    el.innerHTML = '<span class="area-check-text">' + text + '</span>' +
        (o.line ? '<span class="area-check-line">' + o.line + '</span>' : '') + actions;
    el.style.display = "flex";
}

function hideAreaCheck() {
    const el = document.getElementById("area-check");
    if (el) el.remove();
}

window.checkAreaShape = checkAreaShape;
window.startCircleTool = startCircleTool;

function setActiveTool(kind) {
    activeTool = kind || "";
    /* Правка и удаление живут в тех же кнопках, поэтому подсветка общая:
       человек видит, какой режим сейчас включён. */
    ["polygon", "rectangle", "circle", "edit", "delete"].forEach((k) => {
        const btn = document.getElementById("tool-" + k);
        if (btn) btn.classList.toggle("active", k === activeTool);
    });
}

function createToolbar() {
    const mapSection = document.getElementById("map-section");
    if (!mapSection) return;

    if (drawToolbar) {
        drawToolbar.remove();
        drawToolbar = null;
    }

    drawToolbar = document.createElement("div");
    drawToolbar.id = "custom-draw-toolbar";
    drawToolbar.className = "draw-toolbar";
    drawToolbar.addEventListener("click", e => e.stopPropagation());
    drawToolbar.addEventListener("mousedown", e => e.stopPropagation());

    // === КНОПКА ОТМЕНА ===
    const btnCancel = document.createElement("button");
    btnCancel.id = "btn-cancel";
    btnCancel.className = "btn-finish";
    btnCancel.style.background = "#333";
    btnCancel.style.color = "#fff";
    btnCancel.innerHTML = "Отмена";
    btnCancel.onclick = function(e) {
        e.stopPropagation();
        if (currentMode === "edit") {
            cancelEdit();
        } else {
            if (currentHandler) {
                try { currentHandler.disable(); } catch (ex) {}
            }
            killDrawing();
        }
    };
    drawToolbar.appendChild(btnCancel);

    // === КНОПКА "УДАЛИТЬ ТОЧКУ". только для рисования полигона ===
    if (currentMode === "polygon") {
        const btnUndo = document.createElement("button");
        btnUndo.id = "btn-undo";
        btnUndo.className = "btn-finish";
        btnUndo.style.background = "#333";
        btnUndo.style.color = "#fff";
        btnUndo.innerHTML = "Удалить";
        btnUndo.onclick = function(e) {
            e.stopPropagation();
            if (currentHandler && typeof currentHandler.deleteLastVertex === "function") {
                currentHandler.deleteLastVertex();
                updatePointCount();
                updateToolbarUI();
            }
        };
        drawToolbar.appendChild(btnUndo);
    }

    // === КНОПКА "ГОТОВО" ===
    const btnFinish = document.createElement("button");
    btnFinish.id = "btn-finish";
    btnFinish.className = "btn-finish";
    btnFinish.style.background = "var(--primary)";
    btnFinish.style.color = "#fff";

    if (currentMode === "edit") {
        btnFinish.innerHTML = "Применить";
    } else {
        const maxPts = (currentMode === "rectangle") ? 2 : MAX_POINTS;
        btnFinish.innerHTML = "Готово <span id='point-counter'>0/" + maxPts + "</span>";
    }

    btnFinish.onclick = function(e) {
        e.stopPropagation();
        if (currentMode === "edit") {
            acceptEdit();
            return;
        }
        updatePointCount();
        const minPts = (currentMode === "rectangle") ? 2 : 3;
        if (pointCount < minPts) return;

        if (currentMode === "rectangle" && currentHandler) {
            if (typeof currentHandler._completeFromClick === "function") {
                currentHandler._completeFromClick();
            } else {
                currentHandler.disable();
            }
        } else if (currentHandler) {
            if (typeof currentHandler.completeShape === "function") {
                currentHandler.completeShape();
            } else {
                currentHandler.disable();
            }
        }
    };
    drawToolbar.appendChild(btnFinish);

    mapSection.appendChild(drawToolbar);

    startUIUpdater();
    updateToolbarUI();
}

function killDrawing() {
    stopUIUpdater();
    if (drawToolbar) {
        drawToolbar.style.display = "none";
    }
    currentHandler = null;
    currentMode = "";
    pointCount = 0;
    autoFinished = false;
    editMode = false;
}

function showAnalyzeToolbar() {
    if (window.innerWidth > 920) return;
    console.log("showAnalyzeToolbar called, width =", window.innerWidth, "bbox =", state.bbox);

    hideAnalyzeToolbar();

    const mapSection = document.getElementById("map-section");
    if (!mapSection || !state.bbox) return;

    analyzeToolbar = document.createElement("div");
    analyzeToolbar.id = "custom-analyze-toolbar";
    analyzeToolbar.className = "analyze-toolbar";

    analyzeToolbar.innerHTML = `
        <button class="btn-primary" onclick="openAnalyzeModal('free')">
            <span data-icon="activity"></span>
            Обзор
            <span class="btn-tag tag-free">Бесплатно</span>
        </button>

        <button class="btn-outline" onclick="openAnalyzeModal('pro')">
            <span data-icon="chart"></span>
            Разбор
            <span class="btn-tag tag-pro">от €5</span>
        </button>

        <button class="btn-ghost analyze-close-btn" onclick="clearDrawnArea()" aria-label="Закрыть"><span data-icon="close"></span></button>
    `;

    analyzeToolbar.querySelector(".tag-pro").textContent=telegramTester()?"Бесплатно":"от €5";
    analyzeToolbar.addEventListener("click", function(e) { e.stopPropagation(); });
    analyzeToolbar.addEventListener("mousedown", function(e) { e.stopPropagation(); });

    mapSection.appendChild(analyzeToolbar);

    paintSvgIcons();
}

function hideAnalyzeToolbar() {
    if (analyzeToolbar) {
        analyzeToolbar.remove();
        analyzeToolbar = null;
    }
}

function clearDrawnArea() {
    if (paidPending || state.chatBusy) return;
    previewRequest?.abort();
    map.closePopup();
    clearAreaLayers();
    resetAnalysis();
    hideAnalyzeToolbar();
    document.getElementById("actions-panel").style.display = "none";
    updateChatInputState();
}
// ==================== ПАТЧ ПРЯМОУГОЛЬНИКА (ИСПРАВЛЕННЫЙ) ====================
function patchRectangleTool() {
    if (L.Draw.Rectangle.prototype._patched) return;
    L.Draw.Rectangle.prototype._patched = true;

    L.Draw.Rectangle.prototype.addHooks = function() {
        if (!this._map) return;

        this._map.dragging.disable();
        this._map.doubleClickZoom.disable();
        this._map.getContainer().style.cursor = "crosshair";

        this._qpStart = null;
        this._qpTempLayer = null;
        this._qpLast = null;
        this._secondClickDone = false;

        // ПЕРВЫЙ КЛИК
        this._onClickFixed = function(e) {
            if (e.originalEvent && e.originalEvent.button !== 0) return;

            // Если уже завершено - игнорируем клики
            if (this._secondClickDone) return;

            if (!this._qpStart) {
                // Первый клик
                this._qpStart = e.latlng;
                this._qpTempLayer = L.rectangle([e.latlng, e.latlng], this.options.shapeOptions).addTo(this._map);

                currentMode = "rectangle";
                currentHandler = this;
                pointCount = 1;
                autoFinished = false;

                createToolbar();
                updateToolbarUI();
                console.log("Rectangle: first click at", e.latlng);
                return;
            }

            // ВТОРОЙ КЛИК - жёсткое автозавершение
            this._qpLast = e.latlng;
            this._secondClickDone = true;
            pointCount = 2;

            // Фиксируем финальные границы СРАЗУ
            if (this._qpTempLayer) {
                this._qpTempLayer.setBounds(L.latLngBounds(this._qpStart, this._qpLast));
            }

            // Отключаем mousemove, чтобы не съезжало
            if (this._onMoveFixed) {
                this._map.off("mousemove", this._onMoveFixed);
            }

            updateToolbarUI();
            console.log("Rectangle: second click at", e.latlng, "- auto completing");

            // Немедленно завершаем
            const self = this;
            setTimeout(function() {
                if (self._completeFromClick) {
                    self._completeFromClick();
                }
            }, 10);
        }.bind(this);

        // ДВИЖЕНИЕ МЫШИ (обновляем визуал, но НЕ считаем как точки)
        this._onMoveFixed = function(e) {
            if (this._qpStart && this._qpTempLayer) {
                this._qpTempLayer.setBounds(L.latLngBounds(this._qpStart, e.latlng));
            }
        }.bind(this);

        // ЗАВЕРШИТЬ ИЗ КЛИКА
        this._completeFromClick = function() {
            if (!this._qpTempLayer || !this._qpStart || !this._qpLast) {
                console.warn("Rectangle incomplete");
                return;
            }

            const bounds = L.latLngBounds(this._qpStart, this._qpLast);
            this._map.removeLayer(this._qpTempLayer);
            this._qpTempLayer = null;

            const finalRect = L.rectangle(bounds, this.options.shapeOptions);
            this._map.fire(L.Draw.Event.CREATED, { layer: finalRect, layerType: "rectangle" });
            this.disable();
        }.bind(this);

        this._map.on("click", this._onClickFixed);
        this._map.on("mousemove", this._onMoveFixed);
    };

    L.Draw.Rectangle.prototype.removeHooks = function() {
        if (!this._map) return;

        this._map.dragging.enable();
        this._map.doubleClickZoom.enable();
        this._map.off("click", this._onClickFixed);
        this._map.off("mousemove", this._onMoveFixed);

        if (this._qpTempLayer) {
            this._map.removeLayer(this._qpTempLayer);
        }

        this._map.getContainer().style.cursor = "";
        this._qpStart = null;
        this._qpTempLayer = null;
        this._qpLast = null;
        this._secondClickDone = false;
    };
}
patchRectangleTool();

// ==================== СОБЫТИЯ РИСОВАНИЯ ====================
map.on('draw:drawstart', function(e) {
    
    console.log("DRAW:DRAWSTART", e.layerType);

    if (e.layerType !== "polygon" && e.layerType !== "rectangle") return;

    // Чистим старые области
    drawnItems.eachLayer(function(layer) {
        map.removeLayer(layer);
    });
    drawnItems.clearLayers();
    state.drawnLayer = null;
    state.bbox = null;
    state.areaShape = null;
    state.circle = null;
    hideAreaCheck();
    document.getElementById("actions-panel").style.display = "none";

    autoFinished = false;
    currentMode = e.layerType;
    pointCount = 0;

    // Получаем handler из события или из контрола
    currentHandler = e.handler || null;
    if (!currentHandler) {
        try {
            const toolbar = drawControl._toolbars?.draw;
            if (toolbar && toolbar._modes) {
                const mode = toolbar._modes[e.layerType];
                currentHandler = mode?.handler || null;
            }
        } catch (err) {
            console.warn("Could not get handler:", err);
        }
    }

    createToolbar();
    updateToolbarUI();
    hideAnalyzeToolbar();
});


// ==================== РЕДАКТИРОВАНИЕ ОБЛАСТИ ====================


map.on('draw:editstart', function(e) {
    editMode = true;
    setActiveTool("edit");
    currentMode = "edit";

    const layer = drawnItems.getLayers()[0];
    if (layer) {
        // сохраняем оригинал ДО редактирования
        try {
            editBackupLatLngs = JSON.parse(JSON.stringify(layer.getLatLngs()));
        } catch (err) {
            editBackupLatLngs = null;
        }
        // визуально помечаем что редактируется
        layer.setStyle({ dashArray: '8,8' });
    }
    hideAnalyzeToolbar();
    createToolbar();
    updateToolbarUI();
});

function acceptEdit() {
    if (!editMode) return;

    try {
        const editHandler = drawControl._toolbars.edit._modes.edit.handler;
        if (editHandler) {
            editHandler.save();
            editHandler.disable();
        }
    } catch (err) {
        console.warn("acceptEdit save error:", err);
    }

    // Возвращаем исходный стиль
    const layer = drawnItems.getLayers()[0];
    if (layer) {
        layer.setStyle({
            color: "#b07a5a",
            fillColor: "#b07a5a",
            fillOpacity: 0.15,
            weight: 2,
            dashArray: null
        });
        state.drawnLayer = layer;
        const b = layer.getBounds();
        state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();
        if (!state.areaShape) state.areaShape = layer instanceof L.Rectangle ? "rectangle" : "polygon";
        if (state.areaShape === "rectangle" || state.areaShape === "polygon") state.circle = null;
    }

    document.getElementById("actions-panel").style.display = "flex";
    state.reportCache = null;
    checkAreaShape();

    cleanupEditMarkers();
    killDrawing();
    editMode = false;
    editBackupLatLngs = null;
    addBotMessage("Область обновлена");
}

function cancelEdit() {
    if (!editMode) return;

    try {
        const editHandler = drawControl._toolbars.edit._modes.edit.handler;
        if (editHandler) {
            editHandler.revertLayers();
            editHandler.disable();
        }
    } catch (err) {
        console.warn("cancelEdit revert error:", err);
    }

    const layer = drawnItems.getLayers()[0];
    if (layer && editBackupLatLngs) {
        try {
            layer.setLatLngs(editBackupLatLngs);
        } catch (err) {}
    }
    if (layer) {
        layer.setStyle({
            color: "#b07a5a",
            fillColor: "#b07a5a",
            fillOpacity: 0.15,
            weight: 2,
            dashArray: null
        });
    }

    cleanupEditMarkers();
    killDrawing();
    editMode = false;
    editBackupLatLngs = null;
    addBotMessage("Изменения отменены");
}

function cleanupEditMarkers() {
    // Убираем оставшиеся handle-маркеры редактирования, если они зависли
    document.querySelectorAll('.leaflet-editing-icon').forEach(m => m.remove());
}

map.on('draw:edited', function(e) {
    console.log("DRAW:EDITED");
    const layers = e.layers ? e.layers.getLayers() : drawnItems.getLayers();
    if (layers.length === 0) return;

    const layer = layers[0];
    state.drawnLayer = layer;

    const b = layer.getBounds();
    state.bbox = `${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()}`;

    document.getElementById("actions-panel").style.display = "flex";
    state.reportCache = null;
});





// События для многоугольника (при добавлении вершины)
map.on('draw:drawvertex', function(e) {
    console.log("DRAW:DRAWVERTEX");
    if (currentMode === "polygon") {
        updatePointCount();
        updateToolbarUI();
    }
});

map.on('draw:drawstop', function(e) {
    console.log("DRAW:DRAWSTOP");
    killDrawing();
    setActiveTool("");
});

map.on("draw:created", function(e) {
    drawnItems.clearLayers();
    drawnItems.addLayer(e.layer);
    state.drawnLayer = e.layer;
    /* Форма области нужна серверу: круг считается по радиусу, а не по углам
       описанной рамки. */
    state.areaShape = e.layerType === "rectangle" ? "rectangle" : "polygon";
    state.circle = null;
    var b = e.layer.getBounds();
    state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();
    state.reportCache = null;
    killDrawing();
    if (window.innerWidth <= 920) {
        showAnalyzeToolbar();
    } else {
        document.getElementById("actions-panel").style.display = "flex";
    }
    /* Сразу после выделения объясняем, где это и считаются ли здесь
       районы с кварталами. */
    checkAreaShape();
});

map.on("draw:deleted", function(e) {
    console.log("DRAW:DELETED");
    setActiveTool("");
    drawnItems.eachLayer(function(layer) {
        map.removeLayer(layer);
    });
    drawnItems.clearLayers();
    state.bbox = null;
    state.drawnLayer = null;
    state.areaShape = null;
    state.circle = null;
    state.areaCheck = null;
    hideAreaCheck();
    document.getElementById("actions-panel").style.display = "none";
    addBotMessage("Область удалена. Теперь можно выбрать новую.");
    hideAnalyzeToolbar();
});

map.on("draw:edited", function(e) {
    console.log("DRAW:EDITED");
    setActiveTool("");
    const layers = e.layers && e.layers.getLayers ? e.layers.getLayers() : [];
    if (!layers.length) return;

    const layer = layers[0];
    state.drawnLayer = layer;

    const b = layer.getBounds();
    state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();

    document.getElementById("actions-panel").style.display = "flex";
    state.reportCache = null;
});

function initLocationNotice() {
    const notice = document.getElementById("geo-notice");
    const share = document.getElementById("geo-share");
    const locate = document.getElementById("locate");
    let dot, zooming=false;
    map.on("zoomstart", () => { zooming=true; });
    map.on("zoomend", () => { zooming=false; });
    notice.hidden = !!(savedPos || !navigator.geolocation || localStorage.getItem("qp_geo_dismissed"));
    function dismiss() {
        map.off("click", dismiss);
        notice.hidden = true;
        localStorage.setItem("qp_geo_dismissed", "1");
    }
    document.getElementById("geo-close").onclick = dismiss;
    map.on("click", dismiss);
    document.getElementById("search-input").addEventListener("input", dismiss, {once:true});
    locate.onclick = share.onclick = () => {
        notice.hidden = share.hidden = false;
        locate.disabled = share.disabled = true;
        notice.querySelector("p").textContent = "Определяем местоположение…";
        function finish() {
            locate.disabled = share.disabled = false;
            return !notice.hidden;
        }
        function unavailable() {
            if (!finish()) return;
            notice.querySelector("p").textContent = "Не удалось определить местоположение. Проверьте разрешение браузера.";
            share.hidden = true;
        }
        if (!navigator.geolocation) return unavailable();
        navigator.geolocation.getCurrentPosition(({coords}) => {
            if (!finish()) return;
            dismiss();
            const here = [coords.latitude, coords.longitude];
            map.closePopup();
            // Leaflet completes a double-tap zoom even after map.stop().
            const centerHere = () => map.setView(here, Math.max(15, map.getZoom()), {animate:false});
            if (zooming) map.once("zoomend", centerHere);
            else centerHere();
            if (dot) dot.remove();
            dot = L.circleMarker(here, {interactive:false, radius:7, color:"white", weight:3,
                fillColor:"#2580ed", fillOpacity:1, pane:"markerPane", className:"my-location"}).addTo(map);
        }, unavailable, {timeout:10000, enableHighAccuracy:true});
    };
}

document.querySelectorAll(".info-tooltip-trigger").forEach(button => {
    button.onclick = () => {
        const panel = document.getElementById(button.getAttribute("aria-controls"));
        panel.hidden = !panel.hidden;
        button.setAttribute("aria-expanded", String(!panel.hidden));
        if (!panel.hidden) panel.scrollIntoView({block:"nearest"});
    };
});

// ========== SEARCH ==========
function processApifyResults(items, fromCache, freshness, changes, alerts, ratingsByCategory=[], report={}) {
    const filtered = items.filter(o => Number.isFinite(o.lat) && Number.isFinite(o.lon) && isInsideDrawn(o.lat, o.lon));
    if (filtered.length === 0) {
        addBotMessage("Для этого места пока нет данных.");
        return;
    }
    state.organizations = filtered.concat(report.infrastructure||[]);
    state.reportCache = null;
    state.scrapedData = filtered;
    state.scores = report.scores || calculateApifyScores(filtered);
    state.scores.ratingsByCategory=ratingsByCategory;
    state.categories = report.categories || countApifyCategories(filtered);
    state.orgText = filtered.slice(0, 30).map(x =>
        "- " + x.name + " [" + (x.category || "?") + "] " + (x.rating || "?")
    ).join("\n");
    state.activeFilter = null;
    applyFreshness({ freshness: freshness || null, changes: changes || null, alerts: alerts || [], source: (freshness && freshness.source) || "apify" });
    if (state.heatLayer) map.removeLayer(state.heatLayer);
    state.heatLayer = L.heatLayer(state.organizations.map(o => [o.lat, o.lon, 1]), {
        radius: 22, blur: 18,
        gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" }
    }).addTo(map);
    renderApifyMarkers();
    showScores(state.scores);
    const topPlaces = filtered
        .filter(x => x.rating >= 4.5 && x.reviews_count >= 10 && x.status !== "CLOSED_PERMANENTLY")
        .sort((a, b) => (b.reviews_count || 0) - (a.reviews_count || 0))
        .slice(0, 3);
    let msg = (fromCache ? "Из кеша. " : "") + "Готово. " + (SOURCE_LABELS[state.dataSource] || "карты") + "\nИндекс: " + state.scores.overall + "/100\nВ выборке для рейтингов: " + filtered.length;
    if (state.scores.avg_rating) msg += "\nСредний рейтинг: " + state.scores.avg_rating;
    if (topPlaces.length > 0) {
        msg += "\n\nТоп мест:";
        topPlaces.forEach(p => { msg += "\n- " + p.name + " (" + p.rating + ")"; });
    }
    addBotMessage(msg);
    document.getElementById("report-btn").style.display = "inline-flex";
    const scrapeBtn = document.getElementById("scrape-btn");
    if (scrapeBtn) scrapeBtn.style.display = "inline-flex";
    updateChatInputState();
}

function renderApifyMarkers() {
    if (state.markersLayer) map.removeLayer(state.markersLayer);
    state.markersLayer = L.layerGroup();
    state.organizations.forEach(o => {
        if (!isInsideDrawn(o.lat, o.lon)) return;
        if (state.activeFilter && state.activeFilter !== "Разнообразие") {
            if (o.category_ui ? o.category_ui!==state.activeFilter : !(CAT_MAP[state.activeFilter] || []).includes(o.amenity)) return;
        }
        /* Один тон на все точки: смысл несёт заливка, а не «радуга рейтингов».
           Закрытые заведения и текущая точка области отличаются рамкой. */
        let color = "#b07a5a";
        const isClosed = o.status === "CLOSED_PERMANENTLY" || o.status === "CLOSED_TEMPORARILY";
        if (isClosed) color = "#6f6a63";
        const radius = Math.min(11, 4 + Math.log10((o.reviews_count || 1) + 1) * 3);
        let tt = "<b>" + atlasEscape(o.name) + "</b>";
        if (o.rating) tt += "<br>рейтинг " + o.rating + " (" + (o.reviews_count || 0) + " отз.)";
        if (o.category_raw || o.category) tt += "<br><i>" + atlasEscape(o.category_raw || o.category) + "</i>";
        if (o.status === "CLOSED_PERMANENTLY") tt += "<br>закрыто навсегда";
        else if (o.status === "CLOSED_TEMPORARILY") tt += "<br>временно закрыто";
        else if (o.open_now === true) tt += "<br>сейчас открыто";
        else if (o.open_now === false) tt += "<br>сейчас закрыто";
        addPlace([o.lat, o.lon], {
            radius: radius, color: "#fff", weight: 1.5,
            fillColor: color, fillOpacity: 0.85
        }, tt, state.markersLayer);
    });
    state.markersLayer.addTo(map);
}

function mapApifyCategory(yandexCat) {
    const c = (yandexCat || "").toLowerCase();
    if (c.includes("ресторан") || c.includes("кафе") || c.includes("бар") || c.includes("кофейн")) return "cafe";
    if (c.includes("аптек")) return "pharmacy";
    if (c.includes("клиник") || c.includes("больниц")) return "clinic";
    if (c.includes("стомат")) return "dentist";
    if (c.includes("супермаркет") || c.includes("продукт")) return "supermarket";
    if (c.includes("магаз") || c.includes("одежд")) return "clothes";
    if (c.includes("салон") || c.includes("парикмахер")) return "beauty";
    if (c.includes("фитнес") || c.includes("спортзал")) return "gym";
    if (c.includes("школ")) return "school";
    if (c.includes("банк")) return "bank";
    if (c.includes("автосерв") || c.includes("автомойк")) return "car_repair";
    if (c.includes("кино") || c.includes("театр")) return "cinema";
    if (c.includes("админист") || c.includes("мфц") || c.includes("полиц")) return "townhall";
    return "другое";
}

function countApifyCategories(items) {
    const result = {};
    items.forEach(x => {
        const a = mapApifyCategory(x.category);
        for (const [catName, list] of Object.entries(CAT_MAP)) {
            if (list.includes(a)) {
                result[catName] = (result[catName] || 0) + 1;
                break;
            }
        }
    });
    return result;
}

function calculateApifyScores(items) {
    // Закрытые навсегда не раздувают плотность и индекс
    const aliveItems = items.filter(x => x.status !== "CLOSED_PERMANENTLY");
    /* Площадь считаем по площади области, а не по описанной рамке: для круга
       рамка всегда больше, и плотность занижалась бы в полтора раза. */
    const parts = state.bbox.split(",").map(parseFloat);
    const boxArea = Math.max((parts[2]-parts[0])*111*(parts[3]-parts[1])*111*0.6, 0.01);
    const area = state.areaShape === "circle" && state.circle
        ? Math.max(Math.PI * Math.pow(state.circle.radius / 1000, 2), 0.01)
        : boxArea;
    const total = Math.max(aliveItems.length, 1);
    const cats = countApifyCategories(aliveItems);
    const ratings = aliveItems.filter(x => x.rating > 0 && x.rating<=5).map(x => Number(x.rating));
    const avgRating = ratings.length ? Math.round(ratings.reduce((a,b)=>a+b,0)/ratings.length * 10) / 10 : 0;
    const food = Math.min(100, Math.round((cats["Еда"]||0)/area/30*100));
    const health = Math.min(100, Math.round((cats["Здоровье"]||0)/area/5*100));
    const sport = Math.min(100, Math.round((cats["Спорт"]||0)/area/3*100));
    const edu = Math.min(100, Math.round((cats["Образование"]||0)/area/2*100));
    const shop = Math.min(100, Math.round((cats["Шопинг"]||0)/area/20*100));
    const fun = Math.min(100, Math.round((cats["Досуг"]||0)/area/3*100));
    const density = Math.min(100, Math.round(total/area/150*100));
    const div = Math.min(100, Math.round(Object.keys(cats).length/10*100));
    const ratingBonus = avgRating > 3 ? Math.round((avgRating - 3) * 5) : 0;
    const overall = Math.min(100, Math.round(density*0.15+food*0.15+health*0.15+sport*0.1+edu*0.1+shop*0.15+div*0.15+ratingBonus));
    return {
        overall, density, food, health, sport, education: edu,
        shopping: shop, entertainment: fun, diversity: div,
        area_km2: Math.round(area*1000)/1000,
        total_places: items.length,
        avg_rating: avgRating,
        poi_density: Math.round(items.length / area * 10) / 10,
        open_now: items.filter(x => x.open_now === true).length,
        closed_permanently: items.filter(x => x.status === "CLOSED_PERMANENTLY").length,
        closed_temporarily: items.filter(x => x.status === "CLOSED_TEMPORARILY").length
    };
}

// ========== FILTERS ==========
const CAT_MAP = {
    "Еда": ["cafe", "restaurant", "fast_food", "bar", "pub", "ice_cream"],
    "Здоровье": ["pharmacy", "clinic", "dentist", "hospital", "doctors", "veterinary", "optician"],
    "Шопинг": ["clothes", "supermarket", "convenience", "electronics", "mobile_phone", "shoes", "books", "gift", "florist", "jewelry", "kiosk"],
    "Красота": ["beauty", "hairdresser", "massage", "nail_salon"],
    "Спорт": ["gym", "fitness_centre", "sports_centre", "swimming_pool", "yoga"],
    "Образование": ["school", "kindergarten", "university", "library", "language_school"],
    "Досуг": ["cinema", "theatre", "museum", "playground", "nightclub", "park"],
    "Авто": ["car_repair", "car_wash", "fuel", "parking"],
    "Финансы": ["bank", "atm"],
    "Услуги": ["laundry", "dry_cleaning", "tailor", "post_office"]
};
/* Категории различаются светлотой одного тёплого тона, а не цветами радуги.
   Это читается на карте и не спорит с интерфейсом. */
const CAT_TONES = {
    "Еда": "#c08a63", "Здоровье": "#a9795a", "Шопинг": "#d3a17a",
    "Красота": "#b98a6e", "Спорт": "#9d7156", "Образование": "#c9a184",
    "Досуг": "#a67c5c", "Авто": "#8f6a52", "Финансы": "#d0b39a",
    "Услуги": "#a89484", "Разнообразие": "#b07a5a"
};
const CAT_COLORS = CAT_TONES;

/* Графики: та же шкала, чтобы отчёт не пестрел */
const CHART_TONES = ["#c08a63", "#a9795a", "#d3a17a", "#b98a6e", "#9d7156",
    "#c9a184", "#a67c5c", "#8f6a52", "#d0b39a", "#a89484"];

function toggleFilter(c) {
    state.activeFilter = c==="Разнообразие" ? null : c;
    document.querySelectorAll(".metric-row").forEach(row=>{
        const active=row.dataset.category===state.activeFilter;
        row.classList.toggle("active",active);
        row.setAttribute("aria-pressed",String(active));
    });
    if (state.heatLayer) {
        if(state.activeFilter) map.removeLayer(state.heatLayer);
        else if(!map.hasLayer(state.heatLayer)) state.heatLayer.addTo(map);
    }
    if(state.scrapedData?.length) renderApifyMarkers();
    else renderFilteredMarkers();
}

function getAmenityCategoryName(amenity) {
    for (const [catName, list] of Object.entries(CAT_MAP)) {
        if (list.includes(amenity)) return catName;
    }
    return "Другое";
}

function renderFilteredMarkers() {
    if (state.markersLayer) map.removeLayer(state.markersLayer);
    state.markersLayer = L.layerGroup();
    state.organizations.forEach(o => {
        if (!isInsideDrawn(o.lat, o.lon)) return;

        const poiCategory = getAmenityCategoryName(o.amenity);

        if (state.activeFilter && state.activeFilter !== "Разнообразие") {
            if (o.category_ui ? o.category_ui!==state.activeFilter : !(CAT_MAP[state.activeFilter] || []).includes(o.amenity)) return;
        }

        let name = o.name || o.amenity || "";
        if (!name || name === "Без названия" || name === "Другое") {
            name = o.amenity ? o.amenity.charAt(0).toUpperCase() + o.amenity.slice(1) : "Точка интереса";
        }

        // Каждая категория окрашивается в свой цвет из CAT_COLORS
        const color = CAT_COLORS[poiCategory] || "#b07a5a";

        addPlace([o.lat, o.lon], {
            radius: 5,
            color: "#3a332e",
            fillColor: color,
            fillOpacity: 0.9,
            weight: 1
        }, "<b>" + atlasEscape(name) + "</b><br>" + atlasEscape(poiCategory || "Другое"), state.markersLayer);
    });
    state.markersLayer.addTo(map);
}

function addPlace(point, style, html, group) {
    const marker = L.circleMarker(point, {...style, bubblingMouseEvents:false});
    if (!isMobile()) marker.bindTooltip(html, {direction:"top"});
    if (state.circle) {
        const meters = map.distance(point, [state.circle.lat,state.circle.lon]);
        html += "<br>От дома · " + Math.round(meters) + " м по прямой";
    }
    marker.bindPopup(html, {maxWidth:220, autoPanPaddingTopLeft:[16,84],
        autoPanPaddingBottomRight:[16,100]}).addTo(group);
}

function isInsideDrawn(lat, lon) {
    if (!state.drawnLayer) return true;
    /* Круг: считаем по расстоянию, а не по описанной рамке, иначе в подсветку
       попадут места из-за края круга. */
    if (state.areaShape === "circle" && state.circle) {
        const R = 6371000;
        const toRad = (d) => (d * Math.PI) / 180;
        const dLat = toRad(lat - state.circle.lat);
        const dLon = toRad(lon - state.circle.lon);
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(state.circle.lat)) * Math.cos(toRad(lat)) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) <= state.circle.radius;
    }
    const pt = L.latLng(lat, lon);
    if (state.drawnLayer instanceof L.Rectangle) {
        return state.drawnLayer.getBounds().contains(pt);
    }
    const raw = state.drawnLayer.getLatLngs();
    const latlngs = Array.isArray(raw[0]) ? raw[0] : raw;
    if (!latlngs || latlngs.length < 3) {
        return state.drawnLayer.getBounds().contains(pt);
    }
    let inside = false;
    for (let i = 0, j = latlngs.length - 1; i < latlngs.length; j = i++) {
        const xi = latlngs[i].lat, yi = latlngs[i].lng;
        const xj = latlngs[j].lat, yj = latlngs[j].lng;
        const intersect = ((yi > lon) !== (yj > lon)) &&
            (lat < (xj - xi) * (lon - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

// ========== АКТУАЛЬНОСТЬ ДАННЫХ ==========
const SOURCE_LABELS = {
    apify: "Разбор района",
    ya: "Яндекс.Карты",
    google: "Google Places",
    google_places: "Google Places",
    osm: "OpenStreetMap"
};
function applyFreshness(data) {
    if (!data) return;
    state.freshness = data.freshness || null;
    if ("apify" in data) state.apify = data.apify || null;
    state.changes = data.changes || null;
    state.alerts = data.alerts || [];
    state.gaps = data.gaps || [];
    state.brief = data.brief || null;
    state.dataSource = data.source || (data.freshness && data.freshness.source) || "";
    if (data.area && data.area.name) state.areaName = data.area.name;
    renderChangesBlock();
    if (Array.isArray(data.organizations) && data.organizations.length) renderAlertsInScores();
}

function changesTypeLabel(t) {
    if (t === "closed") return { icon: "minus", cls: "closed", text: "закрылось" };
    if (t === "new") return { icon: "plus", cls: "new", text: "новое место" };
    if (t === "reopened") return { icon: "refresh", cls: "new", text: "снова открылось" };
    if (t === "vanished") return { icon: "minus", cls: "vanished", text: "пропало из карт" };
    return { icon: "•", cls: "new", text: "" };
}

function changesHtml(changes) {
    if (!changes) return "";
    if (!changes.available) {
        return '<div class="changes-empty">' + (changes.headline || "Первый слепок зоны, сравнивать пока не с чем.") +
            '<div class="changes-hint">Следующий анализ этой же зоны покажет, что открылось и закрылось.</div></div>';
    }
    let html = '<div class="changes-head">';
    html += '<span class="changes-stat new">' + (changes.opened || 0) + ' открылось</span>';
    html += '<span class="changes-stat closed">−' + (changes.closed || 0) + ' закрылось</span>';
    if (changes.vanished) html += '<span class="changes-stat vanished">' + changes.vanished + ' пропало</span>';
    html += '</div>';
    html += '<div class="changes-sub">Слепок от ' + (changes.baseline_age_days != null ? changes.baseline_age_days + " дн назад" : "нет данных") +
        ' · было ' + (changes.total_before || 0) + ' мест, стало ' + (changes.total_after || 0) + '</div>';
    const items = (changes.items || []).slice(0, 8);
    if (items.length) {
        html += '<ul class="changes-list">';
        items.forEach(it => {
            const l = changesTypeLabel(it.type);
            html += '<li><span class="changes-icon ' + l.cls + '">' + (ICON_PATHS[l.icon] ? iconSvg(l.icon, 12) : l.icon) + '</span>' +
                '<span class="changes-name">' + (it.name || "без названия") + '</span>' +
                '<span class="changes-tag">' + l.text + '</span></li>';
        });
        html += '</ul>';
    }
    return html;
}

function renderChangesBlock() {
    const block = document.getElementById("report-changes");
    if (block) {
        const html = state.changes?.available ? changesHtml(state.changes) : "";
        block.innerHTML = html ? '<div class="changes-card">' + html + '</div>' : "";
    }
    const panel = document.getElementById("changes-modal-body");
    if (panel) panel.innerHTML = changesHtml(state.changes) || '<div class="changes-empty">Выберите дом, чтобы увидеть изменения рядом с ним.</div>';
    if (Array.isArray(state.alerts) && state.alerts.length) {
        const alertsEl = document.getElementById("changes-modal-alerts");
        if (alertsEl) alertsEl.innerHTML = alertsHtml(state.alerts);
    }
}

function alertsHtml(alerts) {
    if (!alerts || !alerts.length) return "";
    let html = '<div class="alerts-grid">';
    alerts.forEach(a => {
        html += '<div class="alert-card alert-' + a.kind + '">';
        html += '<div class="alert-title">' + a.title + '</div>';
        html += '<div class="alert-detail">' + a.detail + '</div>';
        if (a.names && a.names.length) {
            html += '<div class="alert-names">' + a.names.map(n => '<span>' + n + '</span>').join("") + '</div>';
        }
        html += '</div>';
    });
    html += '</div>';
    return html;
}

// Плашка алертов внутри панели метрик (дизайн тот же. score-card)
function renderAlertsInScores() {
    const panel = document.getElementById("scores-panel");
    if (!panel || !state.alerts || !state.alerts.length) return;
    const old = document.getElementById("score-alerts");
    if (old) old.remove();
    const div = document.createElement("div");
    div.id = "score-alerts";
    div.className = "score-card score-alerts";
    div.innerHTML = '<div class="score-label">Что важно знать</div>' + alertsHtml(state.alerts.slice(0, 3));
    panel.appendChild(div);
}

// ========== ЧТО ИЗМЕНИЛОСЬ / МОИ ЗОНЫ ==========
function openChanges() {
    openDrawer("changes-modal", "Что изменилось",
        '<div id="changes-modal-body"></div>' +
        '<div class="drawer-section-title">На что обратить внимание</div>' +
        '<div id="changes-modal-alerts"></div>' +
        '<div class="drawer-hint">Сравнение идёт с прошлым слепком этой же зоны. Дешевле всего. открыть дайджест по своим зонам раз в неделю.</div>');
    renderChangesBlock();
}

/**
 * Скачать текущий вид карты картинкой.
 * Тайлы OSM приходят с чужого домена, поэтому canvas с ними «грязный» и
 * toDataURL на нём падает. Без внешних библиотек надёжно работает только
 * печать в PDF средствами браузера, это и предлагаем: файл получается
 * векторным, а не скриншотом.
 */
function exportMapPng() {
    addBotMessage(
        "Снимок карты: нажмите ⌘P или Ctrl+P и выберите «Сохранить как PDF». " +
        "Так картинка выходит без потерь, а тайлы OSM остаются в исходном качестве."
    );
}

async function openWatchlist() {
    openDrawer("watch-modal", "Мои зоны",
        '<div id="watch-body"><div class="changes-empty">Загружаю…</div></div>' +
        '<div class="drawer-actions"><button class="btn-outline" onclick="loadDigest()">Дайджест за неделю</button></div>');
    try {
        const r = await fetch("/api/watchlist");
        const d = await safeJson(r);
        const body = document.getElementById("watch-body");
        if (!body) return;
        const zones = d.zones || [];
        if (!zones.length) {
            body.innerHTML = '<div class="changes-empty">Пока пусто. Сделайте анализ квартала. зона попадёт в наблюдение автоматически.' +
                '<div class="changes-hint">Раз в неделю сервер сам обновляет слепок и считает, что открылось/закрылось.</div></div>';
            return;
        }
        let html = '<div class="watch-list">';
        zones.forEach(z => {
            const when = z.snapshot_as_of ? new Date(z.snapshot_as_of).toLocaleString(uiLocale()) : "нет данных";
            html += '<div class="watch-item"><div class="watch-city">' + (z.city || z.key) + '</div>' +
                '<div class="watch-meta">' + (z.places || 0) + ' мест · слепок ' + when + '</div></div>';
        });
        html += '</div>';
        body.innerHTML = html;
    } catch (e) {
        const body = document.getElementById("watch-body");
        if (body) body.innerHTML = '<div class="changes-empty">Не удалось загрузить: ' + e.message + '</div>';
    }
}

async function loadDigest() {
    const body = document.getElementById("watch-body");
    if (body) body.innerHTML = '<div class="changes-empty">Собираю дайджест…</div>';
    try {
        const r = await fetch("/api/digest?days=7");
        const d = await safeJson(r);
        if (!body) return;
        const items = d.items || [];
        if (!items.length) {
            body.innerHTML = '<div class="changes-empty">За неделю изменений нет или зоны ещё не наблюдались.</div>';
            return;
        }
        let html = "";
        items.forEach(zone => {
            html += '<div class="digest-zone"><div class="watch-city">' + (zone.city || zone.key) + '</div>';
            (zone.history || []).slice(0, 4).forEach(h => {
                const dt = new Date(h.as_of).toLocaleDateString(uiLocale());
                html += '<div class="digest-row"><span class="digest-date">' + dt + '</span><span>' + (h.headline || "") + '</span></div>';
            });
            html += '</div>';
        });
        body.innerHTML = html;
    } catch (e) {
        if (body) body.innerHTML = '<div class="changes-empty">Ошибка: ' + e.message + '</div>';
    }
}

// Универсальная шторка в стиле существующих модалок
function openDrawer(id, title, bodyHtml) {
    let el = document.getElementById(id);
    if (!el) {
        el = document.createElement("div");
        el.id = id;
        el.className = "modal-overlay drawer-overlay";
        el.innerHTML = '<div class="modal-bg" onclick="closeDrawer(\'' + id + '\')"></div>' +
            '<div class="drawer"><div class="drawer-head"><h2>' + title + '</h2>' +
            '<button class="modal-close" onclick="closeDrawer(\'' + id + '\')">×</button></div>' +
            '<div class="drawer-body"></div></div>';
        document.getElementById("app").appendChild(el);
    } else {
        el.querySelector(".drawer-head h2").textContent = title;
    }
    el.querySelector(".drawer-body").innerHTML = bodyHtml;
    el.style.display = "flex";
    paintSvgIcons();
}

function closeDrawer(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
}

// ========== SCORES ==========
function showScores(s) {
    document.getElementById("new-analysis").hidden = false;
    const panel = document.getElementById("scores-panel");
    panel.style.display = "flex";

    const dLevel = (s.poi_density || 0);
    let dLabel = "Низкая";
    if (dLevel > 150) dLabel = "Очень высокая";
    else if (dLevel > 80) dLabel = "Высокая";
    else if (dLevel > 30) dLabel = "Средняя";

    let html = '<div class="score-card score-overall combined-card">';
    html += '<div class="combined-grid">';

    html += '<div class="combined-col">';
    html += '<div class="score-label">Индекс района</div>';
    html += '<div class="score-big">' + s.overall + '<span class="score-of">/100</span></div>';
    html += '<div class="score-sub">' + s.total_places + ' мест · ' + s.area_km2 + ' км²</div>';
    html += '</div>';

    html += '<div class="combined-divider"></div>';

    html += '<div class="combined-col">';
    html += '<div class="score-label">Плотность мест</div>';
    html += '<div class="score-big">' + dLevel + '</div>';
    html += '<div class="score-sub">мест/км² · ' + dLabel + '</div>';
    html += '<button class="btn-density-details" onclick="toggleDensityDetails(event)">Подробнее ▾</button>';
    html += '<div id="density-details-popup" class="density-details-popup"></div>';
    html += '</div>';

    html += '</div></div>';

    if (s.avg_rating) {
        html += '<div class="score-card">';
        html += '<div class="score-label">Средний рейтинг</div>';
        html += '<div class="score-big" style="font-size:24px">' + s.avg_rating + '</div>';
        html += '<div class="score-sub">' + (SOURCE_LABELS[state.dataSource] || "по данным карт") + '</div>';
        html += '</div>';
    }
    if (s.ratingsByCategory?.length) {
        html += '<section class="category-stars"><div class="score-label">Средние оценки по категориям</div>';
        for(const g of s.ratingsByCategory) {
            html += '<div><span>'+atlasEscape(g.category)+'</span><b>★ '+Number(g.average).toLocaleString(uiLocale(),{minimumFractionDigits:1})+'</b></div>';
        }
        html += '</section>';
    }
    if (s.closed_permanently || s.closed_temporarily || s.open_now || s.working) {
        html += '<div class="score-card score-status-card">';
        html += '<div class="score-label">Статус мест, проверенных в Google Maps</div>';
        html += '<div class="status-row">' +
            (s.working ? '<span class="status-chip open">Работают: ' + s.working + '</span>' :
                s.open_now ? '<span class="status-chip open">Открыто: ' + s.open_now + '</span>' : '') +
            '<span class="status-chip temp">⏸ Временно: ' + (s.closed_temporarily || 0) + '</span>' +
            '<span class="status-chip closed">Закрыто навсегда: ' + (s.closed_permanently || 0) + '</span></div>';
        html += '</div>';
    }

    const metrics = [
        { label: "Еда", value: s.food }, { label: "Здоровье", value: s.health },
        { label: "Шопинг", value: s.shopping }, { label: "Красота", value: s.beauty }, { label: "Спорт", value: s.sport },
        { label: "Образование", value: s.education }, { label: "Досуг", value: s.entertainment },
        { label: "Разнообразие", value: s.diversity }
    ];
    html += '<div class="score-card"><div class="score-label">Метрики</div><p class="metric-hint"><b>Один клик</b> <span>выделяет категорию на карте</span><br><b>Двойной клик</b> <span>возвращает все категории</span></p><div class="metrics-grid">';
    metrics.forEach(m => {
        const score=Number.isFinite(m.value) ? m.value : null;
        const color = m.value >= 60 ? "var(--success)" : m.value >= 30 ? "var(--warning)" : "var(--destructive)";
        const active = state.activeFilter === m.label ? "active" : "";
        html += '<div role="button" tabindex="0" data-category="'+m.label+'" aria-pressed="'+!!active+'" class="metric-row '+active+'">';

        html += '<span class="metric-dot" style="background:' + (CAT_COLORS[m.label] || "#b07a5a") + '"></span>';
        html += '<span class="metric-label">' + m.label + '</span>';
        html += '<div class="metric-bar-bg"><div class="metric-bar-fill" style="width:' + (score ?? 0) + '%;background:' + color + '"></div></div>';
        html += '<span class="metric-value">' + (score ?? '—') + '</span></div>';
    });
    html += '</div></div>';
    panel.innerHTML = html;
    panel.querySelectorAll(".metric-row").forEach(row=>{
        row.onclick=e=>toggleFilter(e.detail>=2 ? null : row.dataset.category);
        row.ondblclick=()=>toggleFilter(null);
        row.onkeydown=e=>{
            if(["Enter"," ","Escape"].includes(e.key)) {
                e.preventDefault();
                toggleFilter(e.key==="Escape"||state.activeFilter===row.dataset.category ? null : row.dataset.category);
            }
        };
    });
    renderAlertsInScores();
}

function toggleDensityDetails(event) {
    if (event) event.stopPropagation();
    const popup = document.getElementById("density-details-popup");
    if (!popup) return;

    if (popup.style.display === "block") {
        popup.style.display = "none";
        return;
    }

    const area = (state.scores && state.scores.area_km2) || 1;
    const cats = state.categories || {};
    const entries = Object.entries(cats).sort((a, b) => b[1] - a[1]);

    let html = '<div class="density-popup-title">Плотность по категориям</div>';
    if (entries.length === 0) {
        html += '<div class="density-popup-empty">Нет данных</div>';
    } else {
        entries.forEach(([name, count]) => {
            const density = Math.round((count / area) * 10) / 10;
            html += '<div class="density-popup-row"><span>' + name + '</span>' +
                '<span class="density-popup-value">' + density + '/км² <small>(' + count + ')</small></span></div>';
        });
    }
    popup.innerHTML = html;
    popup.style.display = "block";
}

document.addEventListener("click", (e) => {
    const popup = document.getElementById("density-details-popup");
    if (popup && popup.style.display === "block" &&
        !e.target.closest("#density-details-popup") && !e.target.closest(".btn-density-details")) {
        popup.style.display = "none";
    }
});

// ========== REPORT ==========
/* A report that is not the current analysis: the sample, a shared link or a comparison.
   It uses the same window, charts and PDF; the analysis in progress stays untouched. */
let viewing = null;
function withView(run) {
    if (!viewing) return run();
    const kept = {};
    for (const key of Object.keys(viewing.state)) kept[key] = state[key];
    Object.assign(state,viewing.state);
    try { return run(); } finally { Object.assign(state,kept); }
}
function displayReport() {
    document.getElementById("report-modal").style.display = "flex";
    document.getElementById("report-export-area").scrollTop = 0;
    renderCharts();
    renderChartLegend();
}

async function generateReport() {
    viewing = null;
    reportMode();
    document.getElementById("pdf-style").hidden = !currentPaidRun();
    document.getElementById("pdf-btn").style.display = currentPaidRun() ? "inline-flex" : "none";
    const snapshot = state.organizations;
    const area = state.bbox;
    const btn = document.getElementById("report-btn");
    if (state.reportCache) {
        document.getElementById("report-text").innerHTML = markdownToHtml(trText(state.reportCache));
        displayReport();
        return;
    }
    btn.disabled = true;
    btn.innerHTML = '<span data-icon="refresh" class="spinning"></span> Генерация...';
    paintSvgIcons();
    trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const r = await fetch("/api/report", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                org_text: state.orgText || "",
                scores: state.scores || {},
                bbox: area,
                circle: state.areaShape==="circle" && state.circle ? [state.circle.lat,state.circle.lon,state.circle.radius].join(",") : undefined,
                scraped_data: state.scrapedData || [],
                city: state.areaName || "",
                categories: state.categories || {},
                changes: state.changes || null
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!r.ok) {
            const txt = await r.text();
            addBotMessage("Ошибка " + r.status + ": " + txt.substring(0, 200));
            return;
        }
        let data;
        try { data = await safeJson(r); }
        catch (jsonErr) { addBotMessage("Ошибка: " + jsonErr.message); return; }
        if (!data.report) { addBotMessage("Пустой ответ"); return; }
        if (area !== state.bbox || snapshot !== state.organizations) return;
        state.reportCache = data.report;
        document.getElementById("report-text").innerHTML = markdownToHtml(trText(data.report));
        displayReport();
    } catch (e) {
        if (e.name === 'AbortError') {
            addBotMessage("Превышено время ожидания (>90 сек). AI перегружен, попробуйте ещё раз.");
        } else {
            addBotMessage("Ошибка: " + e.message);
        }
    }
    finally {
        btn.disabled = false;
        btn.innerHTML = '<span data-icon="pdf"></span> Полный отчёт';
        paintSvgIcons();
    }
}

/* Одна палитра на все графики отчёта: категория красится одинаково в круге,
   в полосах и в подписях. Раньше цвет брался из общей очереди CHART_TONES,
   поэтому в круге «Еда» была одного цвета, а в полосах та же «Еда» — другого. */
const ALL_REPORT_CATS = [
    { key: "food", label: "Еда", color: "#c08a63" },
    { key: "health", label: "Здоровье", color: "#a9795a" },
    { key: "shopping", label: "Шопинг", color: "#d3a17a" },
    { key: "beauty", label: "Красота", color: "#b98a6e" },
    { key: "sport", label: "Спорт", color: "#9d7156" },
    { key: "education", label: "Образование", color: "#c9a184" },
    { key: "entertainment", label: "Досуг", color: "#a67c5c" },
    { key: "diversity", label: "Разнообразие", color: "#8f6a52" }
];

// A metric without data is left out: zero would read as "none nearby".
const reportCats = () => ALL_REPORT_CATS.filter(c=>c.key!=="beauty" || Number.isFinite(state.scores?.beauty));

function reportShares() {
    /* Доли категорий считаем из того же источника, что и полосы: state.categories
       содержит число мест по категориям, пришедшее с сервера. */
    const cats = state.categories || {};
    const names = Object.keys(cats);
    const total = names.reduce((acc, n) => acc + (Number(cats[n]) || 0), 0);
    return names.map((name) => {
        const meta = ALL_REPORT_CATS.find((c) => c.label === name);
        return {
            name: name,
            value: Number(cats[name]) || 0,
            share: !total || !Number(cats[name]) ? 0 : Math.round(cats[name] / total * 100) || "<1",
            color: meta ? meta.color : "#a89484"
        };
    });
}

// Use the very same repeating tile for a slice, both legends and PDF export.
function hatchTile(row,index) {
    const tile=document.createElement("canvas");
    const size=index<6 ? 9 : 13;
    tile.width=tile.height=size;
    const ctx=tile.getContext("2d");
    ctx.fillStyle=row.color;
    ctx.fillRect(0,0,size,size);
    ctx.strokeStyle=index%2 ? "#fff4dfba" : "#39231999";
    ctx.lineWidth=1.5;
    const kind=index%6;
    if(index>=6) ctx.setLineDash([4,2]);
    ctx.beginPath();
    if(kind===0 || kind===4){ctx.moveTo(-1,size+1);ctx.lineTo(size+1,-1)}
    if(kind===1 || kind===4){ctx.moveTo(-1,-1);ctx.lineTo(size+1,size+1)}
    if(kind===2 || kind===5){ctx.moveTo(0,size/2);ctx.lineTo(size,size/2)}
    if(kind===3 || kind===5){ctx.moveTo(size/2,0);ctx.lineTo(size/2,size)}
    ctx.stroke();
    return tile;
}

function renderCharts(pdfInk) {
    if (typeof Chart === "undefined") return;
    const printing=typeof pdfInk==="string";
    const target=printing ? {} : state;
    const surface=id=>printing ? Object.assign(document.createElement("canvas"),{width:499,height:200}) : document.getElementById(id);
    const layout=printing ? {devicePixelRatio:3,responsive:false,animation:false} : {responsive:true};
    const s = state.scores || {};
    const rows = reportShares();

    const ink=typeof pdfInk==="string" ? pdfInk : getComputedStyle(document.getElementById("report-text")).color;
    if (target.pieChart) { target.pieChart.destroy(); target.pieChart = null; }
    const pieEl = surface("pieChart");
    if (pieEl && rows.length) {
        target.pieChart = new Chart(pieEl, {
            type: "doughnut",
            data: {
                labels: rows.map((r) => tr(r.name) + " · " + r.value),
                datasets: [{
                    data: rows.map((r) => r.value),
                    backgroundColor: rows.map((r,i) => pieEl.getContext("2d").createPattern(hatchTile(r,i),"repeat") || r.color),
                    borderColor: "#2b2724",
                    borderWidth: 1
                }]
            },
            options: {
                animation:false, ...layout, maintainAspectRatio: false, cutout: "54%",
                plugins: {
                    legend: {
                        position: "right",
                        labels: { color: ink, font: { size: 10 }, boxWidth: 16, boxHeight: 12, padding: 8 }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const row = rows[ctx.dataIndex];
                                return " " + tr(row.name) + ": " + row.value + " · " + row.share + "%";
                            }
                        }
                    }
                }
            }
        });
    }

    /* Горизонтальные полосы: цвет тот же, что у сектора и подписи. */
    if (target.barChart) { target.barChart.destroy(); target.barChart = null; }
    const barEl = surface("barChart");
    if (barEl) {
        const bars = reportCats().map((c) => ({
            label: tr(c.label),
            value: Number(s[c.key] || 0),
            color: c.color
        }));
        target.barChart = new Chart(barEl, {
            type: "bar",
            data: {
                labels: bars.map((b) => b.label),
                datasets: [{
                    data: bars.map((b) => b.value),
                    backgroundColor: bars.map((b) => b.color),
                    borderWidth: 0,
                    barThickness: 14
                }]
            },
            options: {
                indexAxis: "y", ...layout, maintainAspectRatio: false,
                scales: {
                    x: { max: 100, grid: { color: typeof pdfInk==="string" ? ink+"20" : "rgba(128,128,128,0.2)" }, ticks: { color: ink } },
                    y: { grid: { display: false }, ticks: { color: ink, font: { size: 11 } } }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => " " + ctx.parsed.x + " / 100"
                        }
                    }
                }
            }
        });
    }

    /* Радар оставляем как второй взгляд на те же метрики, но в тех же цветах. */
    if (target.radarChart) { target.radarChart.destroy(); target.radarChart = null; }
    const radarEl = surface("radarChart");
    if (radarEl) {
        target.radarChart = new Chart(radarEl, {
            type: "radar",
            data: {
                labels: reportCats().map((c) => tr(c.label)),
                datasets: [{
                    label: tr("Район"),
                    data: reportCats().map((c) => Number(s[c.key] || 0)),
                    backgroundColor: "rgba(176,122,90,0.16)",
                    borderColor: "#b07a5a",
                    borderWidth: 2,
                    pointBackgroundColor: reportCats().map((c) => c.color),
                    pointBorderColor: "#2b2724",
                    pointRadius: 3
                }]
            },
            options: {
                ...layout, maintainAspectRatio: false,
                scales: {
                    r: {
                        min: 0, max: 100,
                        grid: { color: "rgba(128,128,128,0.32)" },
                        angleLines: { color: "rgba(128,128,128,0.32)" },
                        pointLabels: { color: ink, font: { size: 10 } },
                        ticks: { display: false, stepSize: 25 }
                    }
                },
                plugins: { legend: { display: false } }
            }
        });
    }
    return target;
}

/* Подписи под графиками: без цвета значение категории не прочитать */
function renderChartLegend() {
    const box = document.getElementById("chart-legend");
    if (!box) return;
    const rows = reportShares();
    if (!rows.length) { box.innerHTML = ""; return; }
    box.replaceChildren(...rows.map((r,i)=>{
        const item=document.createElement("span");
        item.className="legend-item";
        const swatch=hatchTile(r,i);
        swatch.className="legend-swatch";
        swatch.setAttribute("aria-hidden","true");
        item.append(swatch,r.name+" · "+r.value+" ("+r.share+"%)");
        return item;
    }));
}

function closeReport() {
    document.getElementById("report-modal").style.display = "none";
    if (viewing) { viewing = null; reportMode(); }
    // The link stays in the address bar only while the report is open.
    if (/^#(sample|report=)/.test(location.hash)) history.replaceState(null,"",location.pathname+location.search);
}

// ========== PDF ==========
/*
  Раньше PDF собирался html2canvas + jsPDF: два внешних скрипта с CDN, тяжёлый
  рендер всей модалки и падение без сети. Теперь PDF собирается вручную:
  текст верстается по страницам, графики вставляются как картинки из canvas,
  которые уже нарисовал Chart.js. Внешних зависимостей нет, поэтому кнопка
  работает и без интернета к CDN.
*/

const PDF_PAGE = { w: 595, h: 842, margin: 48 };  // A4 в точках, 72 dpi
const PDF_FONT = { title: 20, h2: 12, body: 10, small: 8.5 };

function pdfEscape(text) {
    return String(text)
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)");
}

/* Кириллица в PDF: базовые 14 шрифтов её не содержат, поэтому рисуем текст
   как кривые нецелесообразно, но и без шрифта нельзя. Решение: встраиваем
   единственный текстовый блок через WinAnsi не получится, поэтому страницы
   рисуем в canvas (родной шрифт браузера) и складываем картинками в PDF.
   Так кириллица и графики выглядят ровно так же, как на экране. */
function pdfCanvasPage(width, height, draw) {
    const canvas = document.createElement("canvas");
    const scale = 3;  // 216 dpi
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    draw(ctx, width, height);
    return canvas;
}

function wrapTextLines(ctx, text, maxWidth) {
    const lines = [];
    text.split("\n").forEach((paragraph) => {
        if (!paragraph.trim()) { lines.push(""); return; }
        let line = "";
        paragraph.split(/\s+/).forEach((word) => {
            const test = line ? line + " " + word : word;
            if (ctx.measureText(test).width > maxWidth && line) {
                lines.push(line);
                line = word;
            } else {
                line = test;
            }
        });
        if (line) lines.push(line);
    });
    return lines;
}

function buildReportPages(theme="classic",printCharts=null) {
    const dark = theme==="dark";
    const paper = dark ? "#232220" : theme==="white" ? "#ffffff" : "#f6f2ec";
    const ink = dark ? "#fff7ee" : "#2b2724";
    const muted = dark ? "#cbc3ba" : "#6b635b";
    const W = PDF_PAGE.w, H = PDF_PAGE.h, M = PDF_PAGE.margin;
    const pages = [];
    const reportText = trText(state.reportCache || "");
    const rows = reportShares();

    let page = null, y = 0;

    const startPage = (withHeader) => {
        page = pdfCanvasPage(W, H, (ctx) => {
            ctx.fillStyle = paper;
            ctx.fillRect(0, 0, W, H);
            if (withHeader) {
                ctx.fillStyle = dark ? "#151413" : "#2b2724";
                ctx.fillRect(0, 0, W, 64);
                ctx.fillStyle = "#f6f2ec";
                ctx.font = "600 13px Helvetica, Arial, sans-serif";
                ctx.fillText(tr("City Portrait · Отчёт о районе"), M, 30);
                ctx.font = "9px Helvetica, Arial, sans-serif";
                ctx.fillStyle = "#c9bfb4";
                ctx.fillText(new Date().toLocaleString(uiLocale()), M, 46);
            }
            ctx.fillStyle = ink;
            ctx.font = `${PDF_FONT.body}px Helvetica, Arial, sans-serif`;
        });
        pages.push(page);
        y = withHeader ? 92 : 60;
        return page;
    };

    const ensure = (need) => {
        if (!page || y + need > H - M) startPage(false);
    };

    startPage(true);

    /* Заголовок и сводка */
    const s = state.scores || {};
    const ctx0 = page.getContext("2d");
    ctx0.font = `600 ${PDF_FONT.title}px Helvetica, Arial, sans-serif`;
    ctx0.fillStyle = ink;
    const title = state.areaName || tr("Анализ района");
    ctx0.fillText(title, M, y + 16);
    y += 34;
    const home = viewing ? viewing.home : typeof rental!=="undefined" && rental?.bbox===state.bbox ? rental : null;
    if (home?.name && home.name!==title) {
        ctx0.font = `${PDF_FONT.body}px Helvetica, Arial, sans-serif`;
        const lines = wrapTextLines(ctx0,home.name + (home.radius ? " · " + tr("Радиус " + home.radius + " м") : ""),W - M * 2);
        lines.forEach(line=>{ ctx0.fillText(line,M,y); y += 14; });
        y += 4;
    }

    if (viewing?.plain) y += 6; else {
    ctx0.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
    ctx0.fillStyle = muted;
    const meta = [
        tr("Индекс района: " + (s.overall != null ? s.overall + " / 100" : "нет данных")),
        tr("Мест: " + (s.total_places || 0)),
        tr("Площадь: " + (s.area_km2 || 0) + " км²"),
        tr("Средний рейтинг: " + (s.avg_rating || "нет данных"))
    ].join("   ·   ");
    ctx0.fillText(meta, M, y);
    y += 26;

    /* Полосы категорий с цветовой легендой */
    ctx0.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
    ctx0.fillStyle = ink;
    ctx0.fillText(tr("Метрики по категориям"), M, y);
    y += 12;
    reportCats().forEach((cat) => {
        ensure(20);
        const ctx = page.getContext("2d");
        const value = Number(s[cat.key] || 0);
        const barW = W - M * 2 - 150;
        ctx.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
        ctx.fillStyle = ink;
        ctx.fillText(tr(cat.label), M, y + 9);
        ctx.fillStyle = dark ? "#514c46" : "#e2d9ce";
        ctx.fillRect(M + 78, y + 2, barW, 8);
        ctx.fillStyle = cat.color;
        ctx.fillRect(M + 78, y + 2, Math.max(2, barW * Math.min(100, value) / 100), 8);
        ctx.fillStyle = ink;
        ctx.fillText(String(value), M + 78 + barW + 8, y + 9);
        y += 16;
    });
    y += 10;
    }

    /* Как читается круг: доли мест */
    if (rows.length) {
        ensure(22);
        const ctx = page.getContext("2d");
        ctx.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
        ctx.fillStyle = ink;
        y += 12;
        ctx.fillText(tr("Состав района"), M, y);
        y += 14;
        ctx.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
        let x = M;
        rows.forEach((r) => {
            const label = tr(r.name) + " " + r.share + "%";
            const w = ctx.measureText(label).width + 22;
            if (x + w > W - M) { x = M; y += 16; ensure(16); }
            const c = page.getContext("2d");
            c.fillStyle = r.color;
            c.fillRect(x, y - 7, 8, 8);
            c.fillStyle = ink;
            c.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
            c.fillText(label, x + 12, y);
            x += w;
        });
        y += 18;
    }

    /* Текст отчёта, постранично */
    ensure(60);
    let ctx = page.getContext("2d");
    ctx.fillStyle = ink;
    ctx.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
    y += 12;
    if (!viewing?.plain) ctx.fillText(tr("Разбор"), M, y);
    y += viewing?.plain ? 0 : 16;

    const paragraphs = String(reportText).split("\n");
    paragraphs.forEach((raw) => {
        if (!raw.trim() && y < 70) return;
        const line = raw.trim().replace(/\*\*/g,"");
        const isHeading = /^#{1,3}\s/.test(line);
        const isLabel = /^\*\*[^*]+\*\*$/.test(raw.trim());
        const text = isHeading ? line.replace(/^#{1,3}\s*/, "") : line;
        const font = isHeading
            ? `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`
            : `${isLabel ? "600 " : ""}${PDF_FONT.body}px Helvetica, Arial, sans-serif`;
        ctx = page.getContext("2d");
        ctx.font = font;
        const lineHeight = isHeading ? 18 : 14;
        const wrapped = text ? wrapTextLines(ctx, text, W - M * 2) : [""];
        wrapped.forEach((w) => {
            // A heading never stays alone at the bottom of a page.
            const need = isHeading ? 54 : isLabel ? 30 : lineHeight;
            if (y + need > H - M) {
                startPage(false);
                ctx = page.getContext("2d");
                ctx.font = font;
            }
            if (isHeading && y > M + 40) y += 6;
            ctx.fillStyle = isHeading ? ink : dark ? "#e9e5df" : "#3a342f";
            ctx.font = font;
            ctx.fillText(w, M, y);
            y += lineHeight;
        });
    });

    /* Export at a fixed print resolution independent of viewport and device pixel ratio. */
    // The bars already open the report, so the file does not repeat them.
    const chartIds = ["pieChart", "radarChart"];
    const charts = printCharts ? chartIds.map(id=>printCharts[id]?.canvas).filter(Boolean) : chartIds
        .map((id) => document.getElementById(id))
        .filter((el) => el && el.width > 0 && el.height > 0 && state[el.id]);

    if (charts.length) {
        y += 14;
        ensure(230);
        const ctx2 = page.getContext("2d");
        ctx2.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
        ctx2.fillStyle = ink;
        ctx2.fillText(tr("Графики"), M, y + 6);
        y += 24;
        charts.forEach((el) => {
            const imgW = Math.min(W - M * 2, 200 * el.width / el.height);
            const imgH = imgW * el.height / el.width;
            if (y + imgH > H - M) { startPage(false); y += 10; }
            const c = page.getContext("2d");
            c.drawImage(el, (W-imgW)/2, y, imgW, imgH);
            c.strokeStyle = dark ? "#514c46" : "#d8cfc4";
            c.strokeRect(M, y, W - M*2, imgH);
            y += imgH + 18;
        });
    }

    /* Подвал на каждой странице: номер и оговорка о данных */
    pages.forEach((p, i) => {
        const c = p.getContext("2d");
        c.fillStyle = muted;
        c.font = `8px Helvetica, Arial, sans-serif`;
        c.fillText(tr("Данные собраны скраперами карт и OpenStreetMap, могут устаревать. Проверяйте статус заведений."), M, H - 24);
        c.textAlign = "right";
        c.fillText(tr("стр. " + (i + 1) + " из " + pages.length), W - M, H - 24);
        c.textAlign = "left";
    });

    return pages;
}

/* Минимальный JPEG/PNG внутри PDF: используем JPEG из canvas */
/**
 * Сборка PDF из готовых canvases. Формат: PDF 1.4, каждая страница это
 * одна JPEG-картинка (базовые шрифты PDF не умеют кириллицу, поэтому текст
 * рисуется на canvas и упаковывается как изображение).
 *
 * Устройство файла: объекты идут подряд, номера считаются заранее.
 *   1            каталог
 *   2            дерево страниц (/Kids)
 *   3 + i*3      страница i
 *   4 + i*3      её содержимое (q /Im0 Do Q)
 *   5 + i*3      картинка страницы
 *
 * Раньше номера считались «на глаз», и страница ссылалась на себя вместо
 * своего содержимого, а /Kids указывал на картинки. Просмотрщики показывали
 * три белых листа. Теперь номера выводятся из индекса страницы, а тест
 * scripts/test-pdf.mjs проверяет ссылки в готовом файле.
 */
function pagesToPdf(pages /*, title */) {
    const encoder = new TextEncoder();
    const chunks = [];
    let offset = 0;
    const offsets = [];
    const push = (str) => {
        const bytes = typeof str === "string" ? encoder.encode(str) : str;
        chunks.push(bytes);
        offset += bytes.length;
    };

    push("%PDF-1.4\n");
    /* Двоичный маркер: по нему программы понимают, что файл не текстовый. */
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const catalogId = 1;
    const pagesId = 2;
    const pageId = (i) => 3 + i * 3;
    const contentId = (i) => 4 + i * 3;
    const imageId = (i) => 5 + i * 3;
    const W = PDF_PAGE.w, H = PDF_PAGE.h;

    const pageIds = [];
    pages.forEach((canvas, i) => {
        pageIds.push(pageId(i));

        /* Страница: ссылки на своё содержимое и свою картинку. */
        offsets[pageId(i)] = offset;
        push(`${pageId(i)} 0 obj\n<< /Type /Page /Parent ${pagesId} 0 R ` +
             `/MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imageId(i)} 0 R >> >> ` +
             `/Contents ${contentId(i)} 0 R >>\nendobj\n`);

        const content = `q\n${W} 0 0 ${H} 0 0 cm\n/Im0 Do\nQ\n`;
        offsets[contentId(i)] = offset;
        push(`${contentId(i)} 0 obj\n<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`);

        const imgData = canvas.toDataURL("image/jpeg", 0.98).split(",")[1];
        const imgBytes = Uint8Array.from(atob(imgData), (ch) => ch.charCodeAt(0));
        offsets[imageId(i)] = offset;
        push(`${imageId(i)} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} ` +
             `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`);
        push(imgBytes);
        push("\nendstream\nendobj\n");
    });

    offsets[pagesId] = offset;
    push(`${pagesId} 0 obj\n<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((p) => p + " 0 R").join(" ")}] >>\nendobj\n`);

    offsets[catalogId] = offset;
    push(`${catalogId} 0 obj\n<< /Type /Catalog /Pages ${pagesId} 0 R >>\nendobj\n`);

    const total = offsets.length;
    const xrefPos = offset;
    let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++) {
        xref += String(offsets[i] || 0).padStart(10, "0") + " 00000 n \n";
    }
    push(xref);
    push(`trailer\n<< /Size ${total} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

    const length = chunks.reduce((a, c) => a + c.length, 0);
    const out = new Uint8Array(length);
    let pos = 0;
    chunks.forEach((c) => { out.set(c, pos); pos += c.length; });
    return out;
}

/**
 * Проверка страницы перед сохранением: живая она или пустая.
 * Пустой лист это ошибка сборки, а не «нормальный» результат: если canvas
 * вернул только фон, файл сохранять нельзя, иначе человек получит белые
 * страницы и решит, что сломан сайт.
 *
 * Считаем долю тёмных пикселей (текст) и долю непустых (графика, полосы).
 * Один прогон по каждому 37-му пикселю: дешево и достаточно.
 */
function inspectPage(canvas) {
    try {
        const ctx = canvas.getContext("2d");
        const w = canvas.width, h = canvas.height;
        const data = ctx.getImageData(0, 0, w, h).data;
        if (!data || data.length < 4) return { checked: false, ok: true };
        let ink = 0, colored = 0, total = 0;
        for (let i = 0; i < data.length; i += 4 * 37) {  // каждый 37-й пиксель
            const r = data[i], g = data[i + 1], b = data[i + 2];
            total++;
            if (r < 140 && g < 130 && b < 120) ink++;
            const paper = r > 225 && g > 215 && b > 200;
            if (!paper) colored++;
        }
        const paintedShare = total ? colored / total : 0;
        /* Страница считается живой, если на ней есть текст или заметная графика. */
        return { checked: true, ok: ink / Math.max(1, total) > 0.0005 || paintedShare > 0.02, paintedShare };
    } catch (e) {
        return { checked: false, ok: true };
    }
}

async function exportPDF() {
    if (!viewing && !currentPaidRun()) return showPlans();
    const btn = document.getElementById("pdf-btn");
    if (btn) { btn.disabled = true; btn.innerHTML = "Готовлю файл"; }
    try {
        if (!viewing && !state.reportCache) {
            addBotMessage("Сначала сформируйте отчёт: кнопка «Полный отчёт».");
            return;
        }
        const theme=document.getElementById("pdf-theme").value;
        const printCharts=viewing?.plain ? {} : withView(()=>renderCharts(theme==="dark" ? "#fff7ee" : "#2b2724"));
        let pages;
        try {
            pages=withView(()=>buildReportPages(theme,printCharts));
        } finally {
            for (const chart of Object.values(printCharts||{})) chart.destroy();
        }
        /* Пустые страницы не сохраняем: лучше сказать об этом, чем отдать
           файл из белых листов. */
        const inspected = pages.map(inspectPage);
        const blank = inspected.filter((x) => x.checked && !x.ok).length;
        if (pages.length && blank === pages.length) {
            addBotMessage("Не удалось нарисовать страницы отчёта: canvas вернул пустоту. " +
                "Обновите страницу и сформируйте отчёт заново.");
            return;
        }
        const bytes = pagesToPdf(pages);
        const blob = new Blob([bytes], { type: "application/pdf" });
        const name = "city-portrait-" + (viewing?.file || state.areaName || "report").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase() + ".pdf";
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        addBotMessage("PDF готов: " + name);
    } catch (e) {
        addBotMessage("PDF не собрался: " + e.message);
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<span data-icon="download"></span> Скачать PDF'; paintSvgIcons(); }
    }
}

// ========== ЕДИНОЕ ОКНО НАСТРОЕК АНАЛИЗА ==========
async function accountBalance() {
    const user=currentUser?.id;
    const r=await fetch("/api/buyer",{method:"POST",headers:await atlasAuthHeaders(),body:"{}"});
    const data=await safeJson(r);
    if (!r.ok || !user || user!==currentUser?.id || !Number.isInteger(data.credits)) throw Error();
    return data;
}
const PLAN_CARDS={
    Single:{price:"5",text:"1 разбор",wait:"Отчёт за 3–6 минут"},
    Compare:{price:"9,79",text:"3 разбора · по €3,26",wait:"Каждый отчёт за 3–6 минут"},
    Relocation:{price:"19,49",text:"7 разборов · по €2,78",wait:"Каждый отчёт за 3–6 минут"}
};
let chosenPlan="Compare";
const euro=price=>LANG==="en" ? "€"+price.replace(",",".") : LANG==="de" ? price+" €" : "€"+price;
/* `paid` hides the packages: right after a payment the next step is the analysis. */
function showPlans(paid=false) {
    const dialog=document.getElementById("plans"),next=document.getElementById("plan-next"),buy=document.getElementById("plan-buy");
    const status=document.getElementById("buyer-status"),note=document.getElementById("plan-note");
    const admin=telegramTester(),selling=!admin && !paid,user=currentUser?.id;
    status.hidden=true;
    note.textContent="";
    next.disabled=false;
    document.getElementById("purchase-note").hidden=!selling || !!currentUser;
    const start=()=>{
        dialog.close();
        if (!currentUser) return toggleAuth();
        if (!state.bbox) {
            if (isMobile()) closeMobileChat();
            document.getElementById("search-input").focus();
        } else openAnalyzeModal("pro");
    };
    const startText=!state.bbox ? "Выбрать адрес" : admin ? "Разбор без оплаты" : "Перейти к разбору";
    buy.replaceChildren();
    if (!selling) { next.textContent=startText; next.onclick=start; }
    else {
        const cards=document.createElement("div");
        cards.className="plan-cards";
        cards.setAttribute("role","radiogroup");
        cards.setAttribute("aria-label","Тарифы");
        const title=()=>{ next.textContent=currentUser ? "Оплатить "+chosenPlan+" · "+euro(PLAN_CARDS[chosenPlan].price) : "Войти для оплаты"; };
        for (const [plan,{price,text,wait}] of Object.entries(PLAN_CARDS)) {
            const card=document.createElement("label"),radio=document.createElement("input"),name=document.createElement("strong"),sum=document.createElement("b"),about=document.createElement("small"),time=document.createElement("small");
            Object.assign(radio,{type:"radio",name:"plan-choice",value:plan,checked:plan===chosenPlan});
            radio.onchange=()=>{ chosenPlan=plan; title(); };
            name.textContent=plan;
            sum.textContent=euro(price);
            about.textContent=text;
            time.textContent=wait;
            card.append(radio,name,sum,about,time);
            cards.append(card);
        }
        buy.append(cards);
        title();
        next.onclick=start;
        if (currentUser) {
            // Opens the connection early, so the payment page itself appears sooner.
            if (!document.getElementById("pay-host")) document.head.append(Object.assign(document.createElement("link"),{id:"pay-host",rel:"preconnect",href:"https://app.lava.top"}));
            const field=(text,options)=>{
                const label=document.createElement("label"),input=document.createElement("input");
                label.textContent=text;
                Object.assign(input,options);
                label.append(input);
                return [label,input];
            };
            const fields=document.createElement("div"),help=document.createElement("p");
            const [mailLabel,email]=field("Почта для чека и связи по платежу",{type:"email",id:"pay-email",autocomplete:"email",maxLength:120,required:true,value:currentUser.email||""});
            const [promoLabel,promo]=field("Промокод, если есть",{type:"text",id:"pay-promo",autocomplete:"off",maxLength:36,spellcheck:false});
            fields.className="pay-fields";
            fields.append(mailLabel,promoLabel);
            help.textContent="Оплата пройдёт на странице lava.top. Потом вы вернётесь сюда, и разборы появятся на балансе.";
            buy.append(fields,help);
            next.onclick=()=>pay(email,promo.value.trim(),next,note);
            accountBalance().then(data=>{
                if (user!==currentUser?.id || !fields.isConnected) return;
                if (data.credits) {
                    const line=document.createElement("p"),link=document.createElement("button");
                    line.className="plan-balance";
                    link.className="plans-link";
                    link.textContent=startText;
                    link.onclick=start;
                    line.append("Доступно разборов · "+data.credits," ",link);
                    buy.prepend(line);
                }
                if (data.checkout) return;
                fields.remove();
                help.textContent="Запрос придёт нам в Telegram. После подтверждения оплаты разборы появятся в профиле.";
                next.onclick=()=>{dialog.close();openSupport("purchase",tr("Хочу приобрести "+chosenPlan+". Номер покупателя "+data.buyer+". Пришлите условия оплаты."));};
            }).catch(()=>{ note.textContent="Не удалось проверить аккаунт. Войдите заново перед оплатой."; });
        }
    }
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
}

async function pay(email,promo,button,note) {
    if (!email.value.trim() || !email.checkValidity()) {
        note.textContent="Укажите почту. На неё придёт подтверждение оплаты.";
        return email.focus();
    }
    button.disabled=true;
    note.textContent="Открываем оплату…";
    try {
        const r=await fetch("/api/checkout",{method:"POST",headers:await atlasAuthHeaders(),body:JSON.stringify({plan:chosenPlan,email:email.value.trim(),promo})});
        const data=await safeJson(r);
        if (!r.ok || !/^https:/.test(data.url||"")) throw Error(data.error||"Не удалось открыть оплату. Деньги не списаны. Попробуйте позже или напишите на support@cityportrait.app.");
        // The selected home comes back after the payment and is never sent to lava.top.
        try { sessionStorage.setItem("cp_return",location.hash); } catch { /* optional */ }
        location.href=data.url;
    } catch(e) { note.textContent=e.message; button.disabled=false; }
}

// The address says only which payment to check. The Worker asks lava.top about the result.
(async()=>{
    const url=new URL(location.href),result=url.searchParams.get("payment"),invoice=url.searchParams.get("invoiceId");
    if (!result) return;
    for (const key of ["payment","invoiceId","status"]) url.searchParams.delete(key);
    history.replaceState(null,"",url.pathname+url.search+url.hash);
    const show=(text,retry=false)=>{
        showPlans(!retry);
        const status=document.getElementById("buyer-status");
        status.hidden=false;
        status.textContent=text;
    };
    const pause=ms=>new Promise(done=>setTimeout(done,ms));
    if (!/^[a-f0-9-]{36}$/.test(invoice||"")) return;
    for (let i=0;i<20 && !currentUser;i++) await pause(300);
    show("Проверяем оплату…");
    let data=null;
    for (let i=0;i<20;i++) {
        try {
            const r=await fetch("/api/checkout/status",{method:"POST",headers:await atlasAuthHeaders(),body:JSON.stringify({invoice})});
            if (r.ok) data=await safeJson(r);
            else if ([401,404].includes(r.status) && i>1) break;
        } catch { /* try again */ }
        if (data && data.status!=="pending" && !(data.status==="failed" && result==="done")) break;
        if (result!=="done" && i>1) break;
        await pause(3000);
    }
    const texts={
        paid:"Оплата прошла. Разборов зачислено: "+data?.count+".",
        refunded:"Этот платёж возвращён. Неиспользованные разборы сняты с баланса.",
        review:"Платёж получен, но его нужно проверить вручную. Напишите на support@cityportrait.app и укажите номер платежа "+invoice+".",
        failed:"Оплата не завершена. Разборы не зачислены. Попробуйте ещё раз или выберите другой способ оплаты.",
        pending:"Платёж ещё обрабатывается. Разборы появятся на балансе сами, повторно платить не нужно. Если их нет через сутки, напишите на support@cityportrait.app. Номер платежа "+invoice+"."
    };
    const state=data?.status==="pending" && result!=="done" ? "failed" : data?.status;
    show(texts[state] || "Не удалось проверить оплату. Войдите в тот аккаунт, с которого платили, или напишите на support@cityportrait.app. Номер платежа "+invoice+".",state==="failed");
    if (state==="paid") loadUserStats();
})();

function openAnalyzeModal(mode,comparing=false) {
    if (mode === "pro" && !currentUser) return toggleAuth();
    if (!state.bbox) {
        addBotMessage("Сначала найдите адрес или нажмите на дом на карте.");
        return;
    }
    if ((previewRequest && !previewRequest.signal.aborted) || paidPending) {
        if (isMobile()) openMobileChat();
        return;
    }
    if (mode === "free") {
        if (isMobile() && !mobileOverlay.classList.contains("active")) openMobileChat();
        try { trackRequest(); } catch { /* browser storage is optional */ }
        return runFreeAnalysis([]);
    }
    const cats = ["Еда", "Здоровье", "Шопинг", "Красота", "Спорт", "Образование", "Досуг", "Авто", "Финансы", "Услуги"];
    const container = document.getElementById("analyze-modal-content");
    container.innerHTML = "";
    const closeBtn = document.createElement("button");
    closeBtn.className = "modal-close";
    closeBtn.textContent = "×";
    closeBtn.onclick = closeAnalyzeModal;
    container.appendChild(closeBtn);
    const h2 = document.createElement("h2");
    h2.textContent = "Разбор района";
    container.appendChild(h2);
    const catSection = document.createElement("div");
    catSection.className = "opt-section";
    catSection.innerHTML = '<h3>Категории</h3>';
    const grid = document.createElement("div");
    grid.className = "opt-cat-grid";
    cats.forEach((c, i) => {
        const label = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.name = "cat-opt";
        cb.value = c;
        cb.checked = i < 5;
        label.appendChild(cb);
        label.appendChild(document.createTextNode(" " + c));
        grid.appendChild(label);
    });
    catSection.appendChild(grid);
    const focus = document.createElement("p");
    focus.className = "opt-hint";
    focus.textContent = "Чем меньше категорий вы выберете, тем больше мест и отзывов попадёт в отчёт по каждой из них.";
    catSection.appendChild(focus);
    const wait = document.createElement("p");
    wait.className = "opt-hint";
    wait.textContent = "Отчёт готовится 3–6 минут. Страницу лучше не закрывать.";
    catSection.appendChild(wait);
    container.appendChild(catSection);
    const runBtn = document.createElement("button");
    runBtn.className = "btn-primary";
    runBtn.textContent = telegramTester() ? "Запустить без оплаты" : "Использовать 1 разбор";
    const accountAtOpen=currentUser.id;
    runBtn.onclick = function() { if(currentUser?.id===accountAtOpen) runAnalysis(false,comparing); else closeAnalyzeModal(); };
    if(!telegramTester()){
        const balance=document.createElement("p");
        container.appendChild(balance);
        runBtn.disabled=true;
        accountBalance().then(data=>{
            runBtn.disabled=false;
            // Zero says nothing here: the button below already offers to buy.
            balance.hidden=!data.credits;
            balance.textContent="Доступно разборов · "+data.credits;
            if(!data.credits) {
                runBtn.textContent="Купить разбор";
                runBtn.onclick=()=>{closeAnalyzeModal();showPlans();};
                const reopen=document.createElement("button");
                reopen.className="btn-outline";
                reopen.textContent="Открыть готовый разбор";
                reopen.onclick=()=>runAnalysis(true);
                runBtn.after(reopen);
            }
        }).catch(()=>{balance.textContent="Баланс временно недоступен.";runBtn.textContent="Повторить";runBtn.disabled=false;runBtn.onclick=()=>openAnalyzeModal("pro",comparing);});
    }
    container.appendChild(runBtn);
    document.getElementById("analyze-modal").style.display = "flex";
}

function closeAnalyzeModal() {
    document.getElementById("analyze-modal").style.display = "none";
}

async function runAnalysis(reopen=false,comparing=false) {
    const checked = Array.from(document.querySelectorAll('input[name="cat-opt"]:checked')).map(x => x.value);
    if (checked.length === 0) { alert(tr("Выберите хотя бы одну категорию")); return; }
    const test=telegramTester();
    closeAnalyzeModal();
    return runProAnalysis(checked, test, reopen, comparing);
}

// Only the free read is safe to retry. Paid launches always require confirmation.
async function fetchPreview(body, signal) {
    for(let attempt=0;attempt<2;attempt++) {
        const controller=new AbortController();
        const abort=()=>controller.abort();
        if(signal.aborted) abort();
        signal.addEventListener("abort",abort,{once:true});
        const timer=setTimeout(abort,32000);
        try {
            const response=await fetch("/api/analyze",{
                signal:controller.signal,method:"POST",headers:{"Content-Type":"application/json"},body
            });
            const data=await response.json().catch(()=>null);
            const temporary=[408,500,502,503,504,520,522,524].includes(response.status);
            const valid=data?.scores && Array.isArray(data.organizations);
            if(!temporary && (!response.ok || valid)) return {r:response,data:data||{}};
            if(attempt) return {r:response,data:valid?data:{error:true,locality:data?.locality}};
        } catch(error) {
            if(attempt || signal.aborted) throw error;
        } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort",abort);
        }
        if(signal.aborted) throw Error("cancelled");
        if(rental?.bbox===state.bbox) loadingText(rentEl("rent-note"),"Источник не ответил, повторяем запрос");
        await new Promise(resolve=>setTimeout(resolve,900));
    }
}

let previewRequest;
async function runFreeAnalysis(categories) {
    if(paidPending) return;
    previewRequest?.abort();
    const request = previewRequest = new AbortController();
    const requestedArea = state.bbox;
    const unavailable = "Не удалось загрузить список мест. Адрес сохранён.";
    if (typeof rental !== "undefined" && rental?.bbox === requestedArea) {
        loadingText(rentEl("rent-note"), "Ищем магазины, аптеки и остановки");
    }
    const btn = document.getElementById("analyze-btn");
    const runBtn = document.getElementById("analyze-pro-btn");
    state.lastCategories = categories && categories.length ? categories : state.lastCategories;
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span data-icon="clock" class="spinning"></span> Анализ...';
        paintSvgIcons();
    }
    if (runBtn) runBtn.disabled = true;
    const loading = addLoading("Загружаю данные о заведениях");
    const progress=setTimeout(()=>{
        if(request===previewRequest && !request.signal.aborted && rental?.bbox===requestedArea)
            loadingText(rentEl("rent-note"),"Ждём данные карты. Повторно нажимать не нужно");
    },5500);
    try {
        const {r,data} = await fetchPreview(JSON.stringify(areaBody()),request.signal);
        if (request.signal.aborted || request !== previewRequest || requestedArea !== state.bbox) return;
        loading.remove();
        if (!r.ok || data.error) {
            previewUnavailable(r.status === 429 ? "Слишком много запросов. Попробуйте позже." : (data.locality ? data.locality + ". " : "") + unavailable);
            return;
        }
        state.reportCache = null;
        state.scrapeRunId = null;
        if (state.scrapedMarkersLayer) map.removeLayer(state.scrapedMarkersLayer);
        updateChatInputState();
        state.scrapedData = [];
        state.organizations = data.organizations;
        state.scores = data.scores;
        state.categories = data.categories;
        state.orgText = data.org_text;
        state.activeFilter = null;
        applyFreshness(data);
        if (state.heatLayer) map.removeLayer(state.heatLayer);
        state.heatLayer=null;
        const filtered = data.organizations.filter(o => isInsideDrawn(o.lat, o.lon));
        if (rental?.bbox === requestedArea) {
            const tags = [...needs["Транспорт"],...needs["Парки"]];
            rental.infrastructure = filtered.filter(p=>p.types?.some(t=>tags.includes(t)));
        }
        showRental(filtered, data);
        if (filtered.length > 0) {
            state.heatLayer = L.heatLayer(filtered.map(o => [o.lat, o.lon, 1]), {
                radius: 22, blur: 18,
                gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" }
            }).addTo(map);
        }
        renderFilteredMarkers();
        showScores(data.scores);
        const namedCount = data.organizations.length;
        const hiddenCount = data.scores.total_places - namedCount;
        let msg = (state.areaName ? state.areaName + " · " : "") + "Индекс: " + data.scores.overall + "/100\nМест: " + namedCount;
        if (hiddenCount > 0) msg += " (скрыто " + hiddenCount + " безымянных)";
        if (state.scores.closed_permanently) msg += "\nЗакрыто навсегда: " + state.scores.closed_permanently;
        if (state.changes && state.changes.available) msg += "\n" + state.changes.headline;
        addBotMessage(msg);
        saveToHistory("free", filtered.length, data.scores.overall);
        document.getElementById("report-btn").style.display = "inline-flex";
        updateChatInputState();
    } catch (e) {
        if (!request.signal.aborted && request === previewRequest && requestedArea === state.bbox) previewUnavailable(unavailable);
    } finally {
        clearTimeout(progress);
        loading.remove();
        if (request !== previewRequest) return;
        previewRequest = null;
        if (btn) {
            btn.disabled = paidPending;
            btn.innerHTML = '<span data-icon="activity"></span> Обзор района <span class="btn-tag tag-free">Бесплатно</span>';
        }
        if (runBtn) runBtn.disabled = paidPending;
        paintSvgIcons();
    }
}

function currentPaidRun() {
    const p = typeof state !== "undefined" && state.paidReport;
    return p && p.area === state.bbox && p.report === state.reportCache && p.user === currentUser?.id ? p.id : null;
}
async function atlasAuthHeaders() {
        const headers = {"Content-Type":"application/json"};
        if (currentUser?.serverSession) return headers;
        const session = (await supabaseClient?.auth.getSession())?.data?.session;
        if (session?.access_token) {
            const auth = await fetch("/api/auth/session", {method:"POST",headers,body:JSON.stringify({access_token:session.access_token})});
            // Without this check a rejected session looked like a signed-out user later on.
            if (!auth.ok) throw Error(auth.status===401 ? "Сеанс истёк. Войдите в аккаунт заново." : "Сервис авторизации временно недоступен. Повторите попытку.");
            headers.Authorization = "Bearer " + (await auth.json()).token;
        }
        return headers;
}

/** The part of a paid report that is needed to compare addresses later. */
function comparisonFacts(d,categories) {
    const ratings={};
    for (const r of Array.isArray(d.ratingsByCategory) ? d.ratingsByCategory : [])
        if (categories.includes(r.category)) ratings[r.category]={average:r.average,count:r.count};
    return {categories,ratings,overall:d.scores?.overall,
        topics:[...String(d.summary||"").matchAll(/^- \*\*(.+?)\.?\*\*/gm)].map(m=>m[1]).slice(0,3),
        top:d.data.filter(p=>p.rating>=4.5 && p.reviews_count>=10 && p.status!=="CLOSED_PERMANENTLY" && categories.includes(p.category_ui))
            .sort((a,b)=>b.reviews_count-a.reviews_count).slice(0,3).map(p=>p.name+" ★ "+p.rating)};
}

let paidPending=false;
async function runProAnalysis(categories, test=false, reopen=false, comparing=false) {
    if(paidPending || (previewRequest && !previewRequest.signal.aborted)) return;
    // Authorization is checked by the Worker.
    if (!currentUser) {
        addBotMessage("Разбор района доступен после входа.");
        toggleAuth();
        return;
    }
    const requestedArea = state.bbox;
    const btn = document.getElementById("analyze-pro-btn");
    state.lastCategories = categories && categories.length ? categories : state.lastCategories;
    paidPending=true;
    rentEl("new-analysis").disabled=true;
    document.getElementById("analyze-btn").disabled=true;
    btn.disabled = true;
    btn.innerHTML = '<span data-icon="clock" class="spinning"></span> Собираю...';
    paintSvgIcons();
    addLoading("Собираю рейтинги и отзывы. Отчёт появится здесь. Это может занять до шести минут", "paid-loading");
    drawComparison();
    // The clock runs on its own: answers of the server come at uneven intervals.
    let started=Date.now();
    const clock=document.createElement("span");
    clock.className="loading-clock";
    clock.setAttribute("aria-hidden","true");
    document.getElementById("paid-loading")?.append(clock);
    const tick=()=>{
        const total=Math.max(0,Math.floor((Date.now()-started)/1000));
        const time=Math.floor(total/60)+":"+String(total%60).padStart(2,"0");
        clock.textContent=time;
        btn.textContent=(comparing ? "Сравниваю · " : "Собираю · ")+time;
        const compareRun=document.getElementById("compare-run");
        if(compareRun) compareRun.textContent="Сравниваем адреса · "+time;
    };
    tick();
    const ticking=setInterval(tick,1000);
    try {
        const selection=Object.assign(areaBody(),{categories,test,reopen,house:houseNumber(rental?.name),name:rental?.name || state.areaName || ""});
        const owner=currentUser.id;
        let r,d,errors=0;
        let headers=await atlasAuthHeaders(),renewed=false;
        for (;;) {
            if(state.bbox!==requestedArea || owner!==currentUser?.id) return;
            try {
                r=await fetch("/api/scrape/start",{method:"POST",headers,body:JSON.stringify(selection)});
                d=await safeJson(r);
                errors=0;
                // The token may expire while the report is being collected.
                if(r.status===401 && !renewed) { renewed=true; headers=await atlasAuthHeaders(); continue; }
                if(r.status!==202) break;
            } catch(error) {
                if(++errors>3) throw error;
            }
            // Even after a lost response, subsequent requests can only resume.
            selection.resume=true;
            const elapsed=Math.round((Date.now()-started)/1000);
            if(elapsed>440) {addBotMessage("Откройте тот же разбор повторно, чтобы проверить готовность.");return;}
            // A report resumed after a reload has been running for longer than this page.
            if((d?.elapsed||0)>elapsed+5) started=Date.now()-d.elapsed*1000;
            await new Promise(resolve=>setTimeout(resolve,2000));
        }
        if (state.bbox !== requestedArea) return;
        if (isMobile()) openMobileChat();
        if (r.status===402 && !test && !reopen) { showPlans(); return; }
        if (r.status===401) { addBotMessage(d.error); toggleAuth(); return; }
        if (!d.run_id) { addBotMessage(d.error || d.detail || "Не удалось получить данные"); return; }
        if (Array.isArray(d.data)) {
            processApifyResults(d.data, d.from_cache, d.freshness, d.changes, d.alerts,d.ratingsByCategory,d);
            if (d.report) {
                state.reportCache = d.report;
                state.paidReport = {plan:d.plan || "Single", capacity:d.capacity || 1, id:d.run_id, left:d.questions_left??10, expires:d.expires, area:state.bbox, report:d.report, user:currentUser.id, compare:comparisonFacts(d,categories)};
                updateChatInputState();
                if (rental?.bbox === state.bbox) {
                    showRental(d.data.concat(d.infrastructure ?? rental.infrastructure ?? []), d);
                    rental.rows["Рейтинг мест"] = state.scores?.avg_rating || "—";
                    rental.rows["Всего объектов"] = state.scores.total_places;
                    rental.rows["Мест в выборке рейтингов"] = d.data.length;
                    document.getElementById("rent-save").disabled = false;
                    document.getElementById("rent-save").hidden = !comparisonLimit();
                    if (d.capacity > 1 || comparing) addToComparison();
                }
                addBotMessage(state.paidReport.plan + (d.partial ? " · Отчёт готов. За отведённое время удалось проверить часть мест." : " · Полный отчёт готов.") + " Скачайте PDF. На каждый адрес даём 10 вопросов на 24 часа. Отчёт хранится в профиле 30 дней." +
                    (rental?.bbox === state.bbox && comparisons.includes(rental) ? " Адрес добавлен в сравнение." : ""));
            }
            if (d.summary) addBotMessage("Выводы по отзывам добавлены в полный отчёт.");
            if (d.data.length) saveToHistory("pro+ai",d.data.length,state.scores?.overall);
            if (comparing && comparisons.length>1 && comparisons.includes(rental)) {
                addBotMessage("Сравнение адресов готово. Отчёт по этому адресу тоже сохранён, вопросы можно задать ниже.");
                openComparison(compareAddresses(comparisons));
            }
            return;
        }
        addBotMessage("Не удалось прочитать результат разбора.");
    } catch (e) { addBotMessage("Ошибка: " + e.message); }
    finally {
        paidPending=false;
        clearInterval(ticking);
        removeLoading("paid-loading");
        drawComparison();
        rentEl("new-analysis").disabled=false;
        document.getElementById("analyze-btn").disabled=false;
        btn.disabled = false;
        btn.innerHTML = '<span data-icon="chart"></span> Разбор района <span class="btn-tag tag-pro">от €5</span>';
        updateReportAccess();
        paintSvgIcons();
    }
}

function renderScrapedMarkers() {
    if (state.scrapedMarkersLayer) map.removeLayer(state.scrapedMarkersLayer);
    state.scrapedMarkersLayer = L.layerGroup();
    state.scrapedData.forEach(o => {
        if (!o.lat || !o.lon) return;
        if (!isInsideDrawn(o.lat, o.lon)) return;
        let color = "#888";
        /* Тон один: высокий рейтинг чуть темнее, низкий светлее. */
        if (o.rating >= 4.5) color = "#c08a63";
        else if (o.rating >= 4.0) color = "#b07a5a";
        else if (o.rating >= 3.5) color = "#9d7050";
        else if (o.rating > 0) color = "#86604a";
        const radius = Math.min(12, 4 + Math.log10((o.reviews_count || 1) + 1) * 3);
        let tt = "<b>" + atlasEscape(o.name) + "</b>";
        if (o.rating) tt += "<br>рейтинг " + o.rating + " (" + (o.reviews_count || 0) + " отз.)";
        addPlace([o.lat, o.lon], { radius, color: "#fff", weight: 2, fillColor: color, fillOpacity: 0.85 }, tt, state.scrapedMarkersLayer);
    });
    state.scrapedMarkersLayer.addTo(map);
}

// ========== CHAT ==========
/* Приветственный блок в чате: сразу видно, что это за сервис и откуда данные. */
function ensureChatIntro() {
    const box = document.getElementById("chat-messages");
    if (!box || box.querySelector(".chat-intro")) return;
    const intro = document.createElement("div");
    intro.className = "chat-intro";
    intro.hidden = true;
    box.insertBefore(intro, box.firstChild || null);
}

// lang is set for chat answers: they follow the language of the question.
function addBotMessage(t,lang) {
    state.chatHistory.push({ role: "assistant", content: t });
    const c = document.getElementById("chat-messages");
    ensureChatIntro();
    const d = document.createElement("div");
    const isError = /^(Ошибка|Не удалось|Таймаут|Превышено)/.test(t.trim());
    d.className = "message msg-assistant" + (isError ? " msg-error" : "");
    if (lang) d.dataset.raw = "";
    else d.source = t;
    d.innerHTML = markdownToHtml(lang ? inLanguage(lang,()=>trText(t)) : trText(t));
    c.appendChild(d);
    c.scrollTop = c.scrollHeight;
}

function addUserMessage(t) {
    state.chatHistory.push({ role: "user", content: t });
    const c = document.getElementById("chat-messages");
    const d = document.createElement("div");
    d.className = "message msg-user";
    d.dataset.raw = "";
    d.textContent = t;
    c.appendChild(d);
    c.scrollTop = c.scrollHeight;
}

function loadingText(el, label) {
    const dots = document.createElement("span");
    dots.className = "loading-dots";
    dots.setAttribute("aria-hidden", "true");
    dots.innerHTML = "<i>.</i><i>.</i><i>.</i>";
    el.replaceChildren(label, dots);
}

// The paid run has its own id: a chat answer must not remove its indicator.
function addLoading(label = "Собираю данные", id = "loading-msg") {
    removeLoading(id);
    ensureChatIntro();
    const c = document.getElementById("chat-messages");
    const d = document.createElement("div");
    d.className = "message msg-loading"; d.id = id;
    d.setAttribute("role", "status");
    loadingText(d, label);
    c.appendChild(d); c.scrollTop = c.scrollHeight;
    return d;
}

function removeLoading(id = "loading-msg") { document.getElementById(id)?.remove(); }


function setChatBusy(b) {
    state.chatBusy = b;
    rentEl("new-analysis").disabled = b || paidPending;
    document.querySelectorAll(".btn-chip").forEach(x => { x.disabled = b; x.style.opacity = b ? "0.4" : "1"; });
    updateChatInputState();
}

function showDistrictAnswer(d,area) {
    if (area!==state.bbox) return;
    const answer=d.answer || "Пустой ответ";
    const say=text=>addBotMessage(text,d.lang);
    if(!d.row || !rental?.nearby) return say(answer);
    const groups={...needs,"Школы":["school"],"Детские сады":["kindergarten","preschool"],
        "Кафе и рестораны":["restaurant","cafe","fast_food"],"Парковка":["parking","parking_entrance"]};
    const places=tags=>rental.nearby.filter(p=>tags.some(tag=>p.types?.includes(tag)||p.amenity===tag));
    const radius="в радиусе "+rental.radius+" м";
    const clean=t=>String(t||"").replace(/[\n\r*]/g," ").trim();
    function label(p) {
        const name=clean(p.name);
        return (name && name!=="Без названия" ? name : clean(p.address)||"Название не указано")+
            " — "+p.meters+" м"+(Number(p.rating)>0?" · ★ "+Number(p.rating):"");
    }
    const facts=[];
    if(d.row==="Жители") {
        if(!answer.includes("не списан")) return say(answer);
        const cues=[
            [["bar","pub","nightclub"],"По вечерам сюда могут приходить гости баров и клубов"],
            [["university","college"],"В учебные дни рядом могут быть студенты"],
            [["school","kindergarten"],"Утром и после занятий здесь могут встречаться родители с детьми"],
            [["restaurant","cafe","fast_food"],"В обед здесь могут собираться посетители кафе и ресторанов"],
            [["supermarket","convenience","pharmacy"],"Часть прохожих днём, вероятно, приходит за покупками"]
        ];
        for(const [tags,phrase] of cues) {
            const p=places(tags)[0];
            if(p) facts.push(phrase+". Рядом — "+label(p)+".");
            if(facts.length===2) break;
        }
        return say(["**По данным карты**",...facts,
          "Кто живёт в самом доме, по заведениям определить нельзя. Загляните во двор в будний вечер, когда соседи возвращаются домой.",answer].join("\n\n"));
    }
    if(["Обзор","Пробелы"].includes(d.row)) {
        const missing=[];
        for(const [key,tags] of Object.entries(needs)) {
            const found=places(tags);
            if(!found.length) missing.push(key.toLowerCase());
            else if(d.row!=="Пробелы") facts.push(key+" · "+label(found[0]));
        }
        if(missing.length) facts.push("Нет данных по категориям: "+missing.join(", ")+".");
        else if(d.row==="Пробелы") facts.push("В выборке есть места всех шести основных категорий.");
        facts.unshift("**Что видно по карте "+radius+"**");
    } else if(groups[d.row]) {
        const found=places(groups[d.row]);
        facts.push("**"+d.row+"** · "+radius);
        if(found.length) {
            facts.push("Найдено: "+found.length+". Расстояния по прямой от дома.");
            facts.push(...found.slice(0,5).map(label));
            if(found.length>5) facts.push("Показаны пять ближайших мест.");
        } else facts.push("В выборке нет таких мест. Это не исключает их наличия рядом.");
        if(d.row==="Школы" && !found.length && places(groups["Детские сады"]).length)
            facts.push("В общей строке образования учтены детские сады. Ближайший — "+label(places(groups["Детские сады"])[0])+".");
    }
    say([...facts,answer].join("\n"));
}

async function sendMessage(question) {
    if (state.chatBusy || !currentPaidRun() || !state.paidReport.left || state.paidReport.expires <= Date.now()) return;
    const i = document.getElementById("chat-input"), t = (question || i.value).trim();
    if (!t) return;
    i.value = ""; setChatBusy(true); addUserMessage(t); addLoading(); trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const paidRun = currentPaidRun();
        const chatArea = state.bbox;
        const r = await fetch('/api/chat', {
            method: "POST", headers: await atlasAuthHeaders(),
            body: JSON.stringify({run_id:paidRun,question:t}),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { removeLoading(); addBotMessage("Ошибка: " + jsonErr.message); return; }
        removeLoading();
        if (paidRun !== currentPaidRun()) return;
        if (Number.isInteger(d.questions_left)) state.paidReport.left=d.questions_left;
        showDistrictAnswer(d,chatArea);
    } catch (e) {
        removeLoading();
        if (e.name === 'AbortError') addBotMessage("⏱ Таймаут AI");
        else addBotMessage("Ошибка: " + e.message);
    }
    finally { setChatBusy(false); }
}

function askQuick(q) { return sendMessage(tr(q)); }

document.getElementById("chat-input").addEventListener("keypress", e => { if (e.key === "Enter" && !state.chatBusy) sendMessage(); });

function toggleHelp() {
    const p = document.getElementById("help-popup");
    if (p) p.style.display = p.style.display === "none" ? "flex" : "none";
}



function atlasEscape(value) {
    const d = document.createElement('span');
    d.textContent = String(value);
    return d.innerHTML;
}
function markdownToHtml(t) {
    if (!t) return "";
    return atlasEscape(t).replace(/^## (.+)$/gm, "<h2>$1</h2>")
            .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.*?)\*/g, "<em>$1</em>")
            .replace(/\n/g, "<br>");
}

// ==================== MOBILE PANEL ====================
const mobileHandle = document.getElementById("mobile-handle");
const mobileOverlay = document.getElementById("mobile-overlay");
const mobileClose = document.getElementById("mobile-close");
const mobileBody = document.getElementById("mobile-body");
const mobileContent = document.getElementById("mobile-content");

function isMobile() {
    return window.innerWidth <= 920 || ('ontouchstart' in window && window.innerWidth < 1024);
}

function moveChatToMobile() {
    const chat = document.getElementById("chat-section");
    const quick = document.getElementById("quick-questions");

    if (!mobileBody || !chat) return;

    mobileBody.prepend(document.getElementById("reset-dock"), document.getElementById("rent"), document.getElementById("scores-panel"), document.getElementById("actions-panel"));

    if (quick) {
        quick.style.display = quick.style.display === "none" ? "none" : "grid";
        mobileBody.appendChild(quick);
    }

    mobileBody.appendChild(chat);
}

function moveChatBackToSidebar() {
    const chat = document.getElementById("chat-section");
    const quick = document.getElementById("quick-questions");
    const sidebarEl = document.getElementById("sidebar");

    if (!sidebarEl || !chat) return;

    sidebarEl.prepend(document.getElementById("reset-dock"), document.getElementById("rent"), document.getElementById("scores-panel"));
    document.getElementById("scores-panel").after(document.getElementById("actions-panel"));
    if (quick && mobileBody && mobileBody.contains(quick)) {
        sidebarEl.appendChild(quick);
    }

    if (mobileBody && mobileBody.contains(chat)) {
        sidebarEl.appendChild(chat);
    }
}

function openMobileChat() {
    moveChatToMobile();
    if (mobileOverlay) mobileOverlay.classList.add("active");
    document.body.style.overflow = "hidden";
    setTimeout(() => {
        const chatMessages = document.getElementById("chat-messages");
        if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
    }, 100);
    paintSvgIcons();
}

function closeMobileChat() {
    if (mobileOverlay) mobileOverlay.classList.remove("active");
    document.body.style.overflow = "";
    moveChatBackToSidebar();
}

if (mobileHandle) {
    mobileHandle.addEventListener("click", openMobileChat);
    mobileHandle.addEventListener("touchend", function(e) {
        e.preventDefault();
        openMobileChat();
    }, { passive: false });
}

if (mobileClose) {
    mobileClose.addEventListener("click", closeMobileChat);
}

if (mobileOverlay) {
    mobileOverlay.addEventListener("click", (e) => {
        if (e.target === mobileOverlay) closeMobileChat();
    });
}

let touchStartY = 0;
if (mobileContent) {
    mobileContent.addEventListener("touchstart", (e) => {
        touchStartY = e.touches[0].clientY;
    }, { passive: true });

    mobileContent.addEventListener("touchmove", (e) => {
        const msgBox = document.getElementById("chat-messages");
        if (msgBox && msgBox.scrollTop > 0) return;
        if (e.touches[0].clientY - touchStartY > 90) closeMobileChat();
    }, { passive: true });
}

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mobileOverlay?.classList.contains("active")) {
        closeMobileChat();
    }
});

window.addEventListener("resize", () => {
    if (!isMobile() && mobileOverlay?.classList.contains("active")) {
        closeMobileChat();
    }
});


/**
 * Страховка от «морозится сайт»: если модальное окно осталось открытым без
 * содержимого (например, фон оверлея есть, а карточка пустая), оно ловит клики
 * по всей странице, и кажется, что интерфейс завис. Такие окна закрываем сами.
 */
function closeOrphanModals() {
    ["auth-modal", "profile-modal", "confirm-modal",
     "analyze-modal", "help-popup", "report-modal"].forEach(function (id) {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.style.display === "none" || el.style.display === "") return;
        /* Пустое окно — это только угроза: его фон ловит клики. Окна, у которых
           внутри есть карточка с разметкой (вход, профиль), закрывать
           автоматически нельзя, их показывает сам код. */
        const box = el.querySelector(".modal-box, .report-content, #analyze-modal-content");
        const empty = !box;
        if (empty && id !== "analyze-modal") el.style.display = "none";
    });
}

document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    ["auth-modal", "profile-modal", "confirm-modal",
     "analyze-modal", "help-popup", "report-modal"].forEach(function (id) {
        const el = document.getElementById(id);
        if (!el || el.style.display !== "flex") return;
        if (id === "report-modal") closeReport(); else el.style.display = "none";
    });
});

// Иконки в статической разметке (первая отрисовка)
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => paintSvgIcons());
} else {
    paintSvgIcons();
}

// Запуск инициализации города
setTimeout(() => {
    buildMapControls();
    initLocationNotice();
    addBotMessage("Найдите адрес или нажмите на дом на карте, укажите радиус и запустите обзор.");
    paintSvgIcons();
    closeOrphanModals();
    // OAuth callback обрабатываем ТОЛЬКО после того, как карта создана
    try { processOAuthCallback(); } catch(e) { console.warn(e); }
    renderAuthProviders();
    loadServerAccount();
}, 100);


document.addEventListener('DOMContentLoaded', function() {
    document.querySelectorAll('input').forEach(function(input) {
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('autocapitalize', 'none');
        input.setAttribute('spellcheck', 'false');
    });
});

// Text in the DOM is translated by i18n.js. Messages, canvases and dates are redrawn here.
document.addEventListener("cp-language", () => {
    document.querySelectorAll("#chat-messages .message").forEach(el => {
        if (el.source) el.innerHTML = markdownToHtml(trText(el.source));
    });
    updateReportAccess();
    updateChatInputState();
    if (viewing) renderView();
    else if (state.reportCache) document.getElementById("report-text").innerHTML = markdownToHtml(trText(state.reportCache));
    if (document.getElementById("report-modal").style.display === "flex") {
        withView(()=>{ renderCharts(); renderChartLegend(); });
    }
    paintSvgIcons();
});
