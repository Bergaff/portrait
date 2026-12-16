// app.js - ИСПРАВЛЕННАЯ ВЕРСИЯ

const APP_VERSION = "1.0";



// Настройка: принудительная регистрация только с почтами РФ (.ru, .su, .рф, Yandex, Mail.ru и др.)
const REQUIRE_RU_EMAIL = false; // Поставь false, чтобы отключить ограничение

function isRussianEmail(email) {
    if (!email || !email.includes("@")) return false;
    const domain = email.split("@")[1].toLowerCase();
    const ruTLDs = [".ru", ".su", ".рф"];
    const ruDomains = ["yandex.ru", "mail.ru", "bk.ru", "inbox.ru", "list.ru", "rambler.ru", "ya.ru", "vk.com"];
    return ruTLDs.some(tld => domain.endsWith(tld)) || ruDomains.includes(domain);
}



async function safeJson(response) {
    const text = await response.text();
    try {
        return JSON.parse(text);
    } catch (e) {
        console.error("Non-JSON response:", text.substring(0, 300));
        throw new Error("Сервер перегружен или временно недоступен, попробуйте ещё раз");
    }
}



// ========== CITY ==========
let detectedCity = "", detectedLat = 55.7558, detectedLon = 37.6173;
let cityInitTimeout = null;

/* zoomControl: false — зум у нас в общем блоке инструментов, иначе кнопки
   Leaflet и кнопки рисования стоят в одном углу друг на друге. */
const map = L.map("map", { zoomControl: false }).setView([55.7558, 37.6173], 13);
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
        attribution: "OpenStreetMap",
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


let districtsLayer = null;

window.confirmCity = function() {
    clearTimeout(cityInitTimeout);
    markCityChosen();
    localStorage.setItem("qp_city", JSON.stringify({ name: detectedCity, lat: detectedLat, lon: detectedLon }));
    map.setView([detectedLat, detectedLon], 13);
    const modal = document.getElementById("city-modal");
    if (modal) modal.style.display = "none";
    addBotMessage("Найдите адрес и выберите «Дом». Чтобы сравнить расстояния, отметьте вторую точку как «Работа».");
};

window.skipCity = function() {
    clearTimeout(cityInitTimeout);
    markCityChosen();
    localStorage.setItem("qp_city", JSON.stringify({ name: "Москва", lat: 55.7558, lon: 37.6173 }));
    map.setView([55.7558, 37.6173], 13);
    const modal = document.getElementById("city-modal");
    if (modal) modal.style.display = "none";
    addBotMessage("Найдите адрес и выберите «Дом». Чтобы сравнить расстояния, отметьте вторую точку как «Работа».");
};

window.searchAndGoCity = async function() {
    const q = document.getElementById("city-input").value.trim();
    if (!q) return;
    try {
        const r = await fetch("/api/search?q=" + encodeURIComponent(q));
        const d = await r.json();
        if (d.results?.length > 0) {
            detectedLat = d.results[0].lat;
            detectedLon = d.results[0].lon;
            detectedCity = d.results[0].display_name.split(",")[0];
        }
    } catch (e) {}
    window.confirmCity();
};

window.closeCityModal = function() {
    clearTimeout(cityInitTimeout);
    const modal = document.getElementById("city-modal");
    if (modal) modal.style.display = "none";
};

window.showCityInput = function() {
    clearTimeout(cityInitTimeout);
    document.getElementById("city-detecting").style.display = "none";
    document.getElementById("city-confirm").style.display = "none";
    document.getElementById("city-input-block").style.display = "block";
};

// ========== ТЕМА ==========
// ========== ТЕМА ==========
function toggleTheme() {
    const cur = document.body.getAttribute("data-theme") || "dark";
    const newTheme = cur === "dark" ? "light" : "dark";
    document.body.setAttribute("data-theme", newTheme);
    localStorage.setItem("qp_theme", newTheme);
    if (window.currentTileLayer) map.removeLayer(window.currentTileLayer);
    window.currentTileLayer = makeTileLayer(newTheme).addTo(map);
    paintSvgIcons();
}
const savedTheme = localStorage.getItem("qp_theme") || "dark";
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
        if (session) { currentUser = session.user; updateAuthUI(); loadUserStats(); }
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
    if (session && session.user) {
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
    updateChatInputState();
}

function updateAuthUILoggedOut() {
    document.getElementById("auth-btn").style.display = "inline-flex";
    document.getElementById("user-info").style.display = "none";
    updateChatInputState();
}

function updateChatInputState() {
    const chatInput = document.getElementById("chat-input");
    const sendBtn = document.getElementById("send-btn");
    if (!chatInput) return;

    if (isUserPro() || (currentUser && currentPaidRun())) {
        chatInput.disabled = false;
        chatInput.placeholder = "Спросите про район...";
        if (sendBtn) sendBtn.disabled = false;
    } else {
        // Для всех остальных (неавторизованных и Free) поле заблокировано
        chatInput.disabled = true;
        chatInput.placeholder = "Ввод текста доступен в PRO. Используйте быстрые кнопки";
        if (sendBtn) sendBtn.disabled = true;
    }
}
async function socialLogin(provider) {
    showAuthError("Открываем " + provider + "...");
    if (!["google","x"].includes(provider)) return;
    const { error } = await supabaseClient.auth.signInWithOAuth({
        provider, options: { redirectTo: window.location.origin + "/" }
    });
    if (error) showAuthError(error.message);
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

function loginTelegram() {
    const slot = document.getElementById("telegram-slot");
    const bot = authConfig && authConfig.telegram && authConfig.telegram.bot;
    if (!slot || !bot) {
        showAuthError("Вход через Telegram не настроен: нужен бот и его токен");
        return;
    }
    /* Официальный виджет Telegram: рисует кнопку «войти» и после подтверждения
       возвращает подписанные данные на серверный адрес. Скрипт грузим только
       по нажатию: это единственное внешнее подключение, без него вход не работает. */
    slot.style.display = "block";
    slot.innerHTML = "";
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", bot);
    script.setAttribute("data-size", "medium");
    script.setAttribute("data-userpic", "false");
    script.setAttribute("data-auth-url", window.location.origin + "/api/auth/telegram/callback");

    slot.appendChild(script);
    showAuthError("Подтвердите вход в Telegram");
}

/** Оформление кнопок по тому, что реально настроено на сервере. */
async function renderAuthProviders() {
    const cfg = await loadAuthConfig();
    const notes = {
        telegram: document.getElementById("auth-telegram-note"),
        mailru: document.getElementById("auth-mailru-note"),
    };
    ["telegram", "mailru"].forEach((key) => {
        const btn = document.getElementById("auth-" + key);
        const ready = cfg[key] && cfg[key].ready;
        if (btn) {
            btn.classList.toggle("is-off", !ready);
            btn.disabled = !ready;
            if (key === "mailru") btn.style.display = ready ? "" : "none";
        }
        if (notes[key] && !ready) notes[key].textContent = "не настроен";
    });
}

/** Кто вошёл: профиль берём у сервера, он же знает тариф из токена. */
async function loadServerAccount() {
    try {
        const r = await fetch("/api/auth/me");
        const d = await r.json();
        if (!d || !d.signed_in) { telegramAccount = null; return null; }
        telegramAccount = d;
        if (d.id && (!currentUser || currentUser.serverSession)) {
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
    var hp = new URLSearchParams(window.location.hash.substring(1));

    var code = sp.get("code");
    var error = sp.get("error");

    var isRecovery =
        sp.get("reset") === "1" ||
        sp.get("reset_password") === "1" ||
        sp.get("type") === "recovery" ||
        hp.get("type") === "recovery" ||
        localStorage.getItem("qp_recovery_pending") === "1";

    if (isRecovery) {
        localStorage.removeItem("qp_recovery_pending");

        setTimeout(function() {
            var modal = document.getElementById("reset-password-modal");
            if (modal) {
                modal.style.display = "flex";
                paintSvgIcons();
                window.history.replaceState({}, document.title, window.location.pathname);
            }
        }, 200);

        return;
    }

    if (error) {
        document.getElementById("auth-modal").style.display = "flex";
        showAuthError("Ошибка: " + error);
        window.history.replaceState({}, document.title, window.location.pathname);
        return;
    }

    /* Вход через Mail.ru и Telegram завершает сервер: он проверяет
       подпись и ставит cookie, а сюда возвращает только результат в адресе.
       Поэтому клиенту остаётся показать сообщение или приветствие. */
    var authError = sp.get("auth_error");
    if (authError) {
        document.getElementById("auth-modal").style.display = "flex";
        showAuthError("Вход не удался: " + authError);
        window.history.replaceState({}, document.title, window.location.pathname);
        return;
    }

    if (sp.get("welcome") === "1") {
        window.history.replaceState({}, document.title, window.location.pathname);
        loadServerAccount().then(function (acc) {
            if (!acc) return;
            addBotMessage((acc.name ? acc.name + ", " : "") + "вход выполнен через " +
                (acc.provider === "telegram" ? "Telegram" : "Mail.ru") +
                ". История анализов доступна в этом браузере.");
        });
    }
}

function saveMapPosition() {
    try {
        if (window.map && typeof window.map.getCenter === 'function') {
            const c = window.map.getCenter();
            const z = window.map.getZoom();
            localStorage.setItem("qp_map_pos", JSON.stringify({ lat: c.lat, lon: c.lng, zoom: z }));
        }
    } catch (e) {
        console.warn("Map position not saved:", e.message);
    }
}
// OAuth callback запускаем ПОСЛЕ инициализации карты
window.addEventListener("hashchange", processOAuthCallback);

// ========== EMAIL AUTH ==========
async function emailSignIn() {
    const e = document.getElementById("auth-email").value.trim();
    const p = document.getElementById("auth-password").value;
    if (!e || !p) { showAuthError("Заполните поля"); return; }

    if (REQUIRE_RU_EMAIL === true && !isRussianEmail(e)) {
        showAuthError("Согласно ФЗ №405, регистрация возможна только через российскую почту (.ru, .su, .рф)");
        return;
    }

    const { error } = await supabaseClient.auth.signInWithPassword({ email: e, password: p });
    if (error) showAuthError(translateError(error.message));
}

async function emailSignUp() {
    const e = document.getElementById("auth-email").value.trim();
    const p = document.getElementById("auth-password").value;
    if (!e || !p) { showAuthError("Заполните поля"); return; }
    if (p.length < 6) { showAuthError("Минимум 6 символов"); return; }

    if (REQUIRE_RU_EMAIL === true && !isRussianEmail(e)) {
        showAuthError("Согласно ФЗ №405, регистрация возможна только через российскую почту (.ru, .su, .рф)");
        return;
    }

    const { error } = await supabaseClient.auth.signUp({ email: e, password: p });
    if (error) showAuthError(translateError(error.message));
    else showAuthError("Проверьте почту");
}
function translateError(m) {
    if (m.includes("rate limit")) return "Подождите час";
    if (m.includes("Invalid login")) return "Неверный email/пароль";
    if (m.includes("already registered")) return "Email занят";
    return m;
}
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
        renderAuthProviders();
        loadServerAccount().then((acc) => {
            if (!acc) return;
            showAuthError("Вы уже вошли как " + (acc.name || acc.email || acc.provider));
        });
    }
}

// ========== PROFILE ==========
function loadUserStats() {
    const s = localStorage.getItem("stats_" + currentUser?.id);
    if (s) userStats = JSON.parse(s);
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
function saveStats() { if (currentUser) localStorage.setItem("stats_" + currentUser.id, JSON.stringify(userStats)); }
function trackRequest() { userStats.requests++; saveStats(); }
function openProfile() {
    if (!currentUser) { toggleAuth(); return; }
    const d = new Date(currentUser.created_at).toLocaleDateString("ru-RU");
    const p = currentUser.app_metadata?.provider || "email";
    const container = document.getElementById("profile-content");
    container.innerHTML = "";
    const info = document.createElement("div");
    const plan = localStorage.getItem("plan_" + currentUser.id) || "free";
    let planBadge = '<span style="color:var(--muted-fg)">Free</span>';
    if (plan === "vip") planBadge = '<span class="plan-badge plan-vip">VIP</span>';
    else if (plan === "pro") planBadge = '<span class="plan-badge plan-pro">PRO</span>';

    info.innerHTML =
        '<div class="profile-row"><span class="profile-label">Тариф</span><span>' + planBadge + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Email</span><span>' + (currentUser.email || "не указан") + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Способ входа</span><span style="text-transform:capitalize">' + p + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Регистрация</span><span>' + d + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Запросов</span><span>' + userStats.requests + '</span></div>';
    container.appendChild(info);
    const history = JSON.parse(localStorage.getItem(getHistoryKey()) || "[]");
    const histHeader = document.createElement("div");
    histHeader.style.cssText = "margin-top:16px;display:flex;justify-content:space-between;align-items:center;margin-bottom:8px";
    histHeader.innerHTML = '<span class="profile-label" style="font-weight:600">История анализов (' + history.length + ')</span>';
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
        empty.textContent = "Пока нет сохранённых анализов";
        container.appendChild(empty);
    } else {
        const list = document.createElement("div");
        list.className = "history-list";
        history.forEach((item, idx) => {
            const dt = new Date(item.date);
            const dtStr = dt.toLocaleDateString("ru-RU") + " " + dt.toLocaleTimeString("ru-RU", {hour:'2-digit', minute:'2-digit'});
            const modeLabel = item.mode === "free" ? "обзор" : item.mode === "pro+ai" ? "с отзывами" : "премиум";
            const shapeLabel = item.circle?.radius ? "радиус " + formatRadius(Number(item.circle.radius)) : "свой участок карты";
            const histItem = document.createElement("div");
            histItem.className = "history-item";
            const itemContent = document.createElement("div");
            itemContent.className = "history-item-content";
            itemContent.style.cssText = "flex:1;cursor:pointer;min-width:0";
            itemContent.innerHTML =
                '<div class="history-item-title">' + modeLabel + ', ' + shapeLabel + ', индекс: ' + (item.score || "?") + '/100, мест: ' + (item.places || 0) + '</div>' +
                '<div class="history-item-meta"><span>' + dtStr + '</span><span>' + (item.mode || "free") + '</span></div>';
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
    document.getElementById("profile-modal").style.display = "flex";
}
function closeProfile() { document.getElementById("profile-modal").style.display = "none"; }

// ========== ИСТОРИЯ ЗАПРОСОВ ==========
function getHistoryKey() {
    return currentUser ? "qp_history_" + currentUser.id : "qp_history_guest";
}

/* Гео-проверка при входе больше не повторяется: после первого выбора города
   ставим флаг, чтобы возврат с oauth (?code=...) не блокировал карту. */
function markCityChosen() {
    try { localStorage.setItem("qp_city_ready", "1"); } catch (e) {}
}
function cityAlreadyChosen() {
    try { return localStorage.getItem("qp_city_ready") === "1"; } catch (e) { return false; }
}

function saveToHistory(mode, placesCount, score) {
    if (!state.bbox) return;
    const key = getHistoryKey();
    let history = [];
    try {
        history = JSON.parse(localStorage.getItem(key) || "[]");
    } catch (e) {}
    const center = state.drawnLayer ? state.drawnLayer.getBounds().getCenter() : null;
    let shapeData = null;
    if (state.drawnLayer) {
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
        date: new Date().toISOString()
    });
    history = history.slice(0, 20);
    localStorage.setItem(key, JSON.stringify(history));
}

function loadFromHistory(idx) {
    const key = getHistoryKey();
    const history = JSON.parse(localStorage.getItem(key) || "[]");
    if (!history[idx]) return;
    const h = history[idx];
    state.bbox = h.bbox;
    state.areaShape = h.areaShape || (h.shape && h.shape.type === "polygon" ? "polygon" : "rectangle");
    state.circle = h.circle || null;
    state.scores = h.scores || {};
    state.organizations = h.organizations || [];
    state.scrapedData = h.scrapedData || [];
    state.orgText = h.orgText || "";
    state.categories = h.categories || {};
    state.reportCache = null;
    drawnItems.clearLayers();
    let shape = null;
    if (h.shape && h.shape.points && h.shape.points.length >= 2) {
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
    document.getElementById("quick-questions").style.display = "flex";
    closeProfile();
    addBotMessage("Загружено из истории: " + new Date(h.date).toLocaleString("ru-RU"));
}

function clearHistory() {
    if (!confirm("Удалить всю историю?")) return;
    localStorage.removeItem(getHistoryKey());
    openProfile();
}

function deleteHistoryItem(idx, event) {
    if (event) event.stopPropagation();
    const key = getHistoryKey();
    let history = JSON.parse(localStorage.getItem(key) || "[]");
    if (!history[idx]) return;
    history.splice(idx, 1);
    localStorage.setItem(key, JSON.stringify(history));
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
let scrapingPollInterval = null;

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

const savedPos = localStorage.getItem("qp_map_pos");
if (savedPos) {
    try {
        const p = JSON.parse(savedPos);
        map.setView([p.lat, p.lon], p.zoom);
        localStorage.removeItem("qp_map_pos");
    } catch (e) {}
}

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
        checkAreaShape({ withQuartals: true });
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
    if (districtsLayer) { map.removeLayer(districtsLayer); districtsLayer = null; }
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

async function checkAreaShape(opts) {
    const o = opts || {};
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
        /* Кварталы нужны не всегда: до первого анализа их просто нет.
           Поэтому спрашиваем только если область уже считалась. */
        if (d.snapshot) {
            fetchAreaQuartals();
        } else if (o.withQuartals) {
            showAreaCheck(radiusText + place + size, "ok", {
                line: "Кварталы появятся после анализа области: выделение готово, данные ещё не собраны."
            });
        }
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
            '<button type="button" class="area-check-btn" onclick="openDistricts()">Кварталы</button>' +
            '<button type="button" class="area-check-btn" onclick="checkAreaShape({ withQuartals: true })">Проверить снова</button>' +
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

/* Проверка «считываются ли районы и кварталы» одним вызовом: сервер уже
   умеет отдавать имена кварталов из OpenStreetMap, здесь показываем итог
   в той же строке, что и проверка области. */
async function fetchAreaQuartals() {
    if (!state.bbox) return;
    try {
        const r = await fetch("/api/districts?" + areaQuery());
        const d = await safeJson(r);
        const el = document.getElementById("area-check");
        if (!el) return;
        let line = "";
        if (!r.ok) {
            line = "Кварталы не посчитались: " + (d.detail || d.error || "сервер не ответил");
        } else if (!d.cells || !d.cells.length) {
            line = d.note || "Кварталов пока нет: сначала запустите анализ области.";
            (d.hints || []).slice(0, 1).forEach((h) => { line += " " + h; });
        } else {
            const names = (d.cells || [])
                .map((c) => c.quarter || c.district)
                .filter(Boolean);
            const unique = [...new Set(names)].slice(0, 3);
            const b = d.boundaries || {};
            const src = b.available
                ? "имена из OpenStreetMap" + (b.source === "cache" ? " (кеш)" : "")
                : "имена не подтянулись, область посчитана без них";
            line = "Кварталов: " + d.cells.length + " · " + src +
                (unique.length ? " · " + unique.join(", ") : "");
        }
        let lineEl = el.querySelector(".area-check-line");
        if (!lineEl) {
            lineEl = document.createElement("span");
            lineEl.className = "area-check-line";
            el.insertBefore(lineEl, el.querySelector(".area-check-actions"));
        }
        lineEl.innerHTML = line;
    } catch (e) {
        /* Молча: основная проверка области уже показана, вторая строка не критична. */
    }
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
            <span class="btn-tag tag-free">FREE</span>
        </button>

        <button class="btn-outline" onclick="openAnalyzeModal('pro')">
            <span data-icon="chart"></span>
            Разбор
            <span class="btn-tag tag-pro">PRO</span>
        </button>

        <button class="btn-ghost analyze-close-btn" onclick="clearDrawnArea()" aria-label="Закрыть"><span data-icon="close"></span></button>
    `;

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
    if (districtsLayer) { map.removeLayer(districtsLayer); districtsLayer = null; }
    drawnItems.clearLayers();
    state.bbox = null;
    state.drawnLayer = null;
    state.areaShape = null;
    state.circle = null;
    state.areaCheck = null;
    hideAreaCheck();
    hideAnalyzeToolbar();
    document.getElementById("actions-panel").style.display = "none";
    addBotMessage("Область удалена");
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

// ========== CITY INIT ==========
function initCity() {
    const saved = localStorage.getItem("qp_city");
    if (saved) {
        const d = JSON.parse(saved);
        map.setView([d.lat, d.lon], 13);
        markCityChosen();
        document.getElementById("city-modal").style.display = "none";
        const msg = "Найдите адрес и выберите «Дом». Чтобы сравнить расстояния, отметьте вторую точку как «Работа».";
        addBotMessage(msg);
        return;
    }

    /* Окно города нужно всем: иначе человек не понимает, на каком городе
       стоит карта. Но это подсказка, а не блокировка: клик по фону и Escape
       закрывают её, карта остаётся рабочей. */
    document.getElementById("city-modal").style.display = "flex";

    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                try {
                    const r = await fetch("https://nominatim.openstreetmap.org/reverse?lat=" + pos.coords.latitude + "&lon=" + pos.coords.longitude + "&format=json&accept-language=ru");
                    const d = await r.json();
                    const city = d.address?.city || d.address?.town || d.address?.village || "Ваш город";
                    showCityConfirm(city, pos.coords.latitude, pos.coords.longitude);
                } catch (e) {
                    skipToMoscow();
                }
            },
            () => {
                // Пользователь отказал в доступе к геолокации
                skipToMoscow();
            },
            { timeout: 7000, enableHighAccuracy: false }
        );
    } else {
        skipToMoscow();
    }
}

function skipToMoscow() {
    clearTimeout(cityInitTimeout);
    detectedCity = "Москва";
    detectedLat = 55.7558;
    detectedLon = 37.6173;
    document.getElementById("city-detecting").style.display = "none";
    document.getElementById("city-confirm").style.display = "none";
    document.getElementById("city-input-block").style.display = "none";
    markCityChosen();
    map.setView([55.7558, 37.6173], 13);
    document.getElementById("city-modal").style.display = "none";
    addBotMessage("Найдите адрес и выберите «Дом». Чтобы сравнить расстояния, отметьте вторую точку как «Работа».");
}

function showCityConfirm(c, lat, lon) {
    detectedCity = c; detectedLat = lat; detectedLon = lon;
    document.getElementById("city-detecting").style.display = "none";
    document.getElementById("city-name-show").textContent = c;
    document.getElementById("city-confirm").style.display = "block";
}

// ========== SEARCH ==========
let searchTimeout;
document.getElementById("search-input").addEventListener("input", e => {
    clearTimeout(searchTimeout);
    const q = e.target.value.trim();
    const resultsContainer = document.getElementById("search-results");

    if (q.length < 2) {
        resultsContainer.innerHTML = "";
        return;
    }


    searchTimeout = setTimeout(async () => {
        try {
            const r = await fetch("/api/search?q=" + encodeURIComponent(q));
            if (!r.ok) return;
            const d = await r.json();

            resultsContainer.innerHTML = "";
            if (document.getElementById("search-input").value.trim() !== q) return;
            if (!d.results || !d.results.length) {
                resultsContainer.innerHTML = '<div class="search-item">Не найдено</div>';
                return;
            }

            d.results.forEach(item => {
                const div = document.createElement("div");
                div.className = "search-item";
                div.textContent = item.display_name.substring(0, 70);
                div.onclick = () => {
                    document.querySelector(".search-box").classList.remove("search-open");
                    choosePoint(+item.lat, +item.lon, item.display_name, true);
                    resultsContainer.innerHTML = "";
                    document.getElementById("search-input").value = item.display_name.substring(0, 50);
                };
                resultsContainer.appendChild(div);
            });
        } catch (e) {
            console.error("Ошибка поиска:", e);
        }
    }, 400);
});


    const searchBoxEl = document.querySelector(".search-box");
    const searchInputEl = document.getElementById("search-input");

    if (searchInputEl && searchBoxEl) {
        searchInputEl.addEventListener("focus", () => {
            if (isMobile()) {
                searchBoxEl.classList.add("search-open");
                searchInputEl.removeAttribute("readonly");
            }
        });

        document.addEventListener("click", (e) => {
            if (isMobile() && searchBoxEl.classList.contains("search-open")) {
                if (!e.target.closest(".search-box")) {
                    searchBoxEl.classList.remove("search-open");
                    document.getElementById("search-results").innerHTML = "";
                }
            }
        });
    }





function processApifyResults(items, fromCache, freshness, changes, alerts) {
    const filtered = items.filter(o => o.lat && o.lon && isInsideDrawn(o.lat, o.lon));
    if (filtered.length === 0) {
        addBotMessage("Для этого места пока нет данных.");
        return;
    }
    state.organizations = filtered.map(x => ({
        name: x.name,
        amenity: mapApifyCategory(x.category),
        category_raw: x.category,
        rating: x.rating,
        reviews_count: x.reviews_count,
        lat: x.lat,
        lon: x.lon
    }));
    state.reportCache = null;
    state.scrapedData = filtered;
    state.scores = calculateApifyScores(filtered);
    state.categories = countApifyCategories(filtered);
    state.orgText = filtered.slice(0, 30).map(x =>
        "- " + x.name + " [" + (x.category || "?") + "] " + (x.rating || "?")
    ).join("\n");
    state.activeFilter = null;
    applyFreshness({ freshness: freshness || null, changes: changes || null, alerts: alerts || [], source: (freshness && freshness.source) || "apify" });
    if (state.heatLayer) map.removeLayer(state.heatLayer);
    state.heatLayer = L.heatLayer(filtered.map(o => [o.lat, o.lon, 1]), {
        radius: 22, blur: 18,
        gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" }
    }).addTo(map);
    renderApifyMarkers();
    showScores(state.scores);
    const topPlaces = filtered
        .filter(x => x.rating >= 4.5 && x.reviews_count >= 10 && x.status !== "CLOSED_PERMANENTLY")
        .sort((a, b) => (b.reviews_count || 0) - (a.reviews_count || 0))
        .slice(0, 3);
    let msg = (fromCache ? "Из кеша. " : "") + "Готово. " + (SOURCE_LABELS[state.dataSource] || "карты") + "\nИндекс: " + state.scores.overall + "/100\nЗаведений: " + filtered.length;
    if (state.scores.avg_rating) msg += "\nСредний рейтинг: " + state.scores.avg_rating;
    if (topPlaces.length > 0) {
        msg += "\n\nТоп мест:";
        topPlaces.forEach(p => { msg += "\n- " + p.name + " (" + p.rating + ")"; });
    }
    addBotMessage(msg);
    document.getElementById("report-btn").style.display = "inline-flex";
    const scrapeBtn = document.getElementById("scrape-btn");
    if (scrapeBtn) scrapeBtn.style.display = "inline-flex";
    document.getElementById("quick-questions").style.display = "flex";
}

function renderApifyMarkers() {
    if (state.markersLayer) map.removeLayer(state.markersLayer);
    state.markersLayer = L.layerGroup();
    state.organizations.forEach(o => {
        if (!isInsideDrawn(o.lat, o.lon)) return;
        if (state.activeFilter && state.activeFilter !== "Разнообразие") {
            if (!(CAT_MAP[state.activeFilter] || []).includes(o.amenity)) return;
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
        L.circleMarker([o.lat, o.lon], {
            radius: radius, color: "#fff", weight: 1.5,
            fillColor: color, fillOpacity: 0.85
        }).bindTooltip(tt, { direction: "top" }).addTo(state.markersLayer);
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
    const ratings = items.filter(x => x.rating > 0).map(x => x.rating);
    const avgRating = ratings.length ? Math.round(ratings.reduce((a,b)=>a+b,0)/ratings.length * 10) / 10 : 0;
    const food = Math.min(100, Math.round((cats["Еда"]||0)/total*280));
    const health = Math.min(100, Math.round((cats["Здоровье"]||0)/area/5*100));
    const sport = Math.min(100, Math.round((cats["Спорт"]||0)/area/3*100));
    const edu = Math.min(100, Math.round((cats["Образование"]||0)/area/2*100));
    const shop = Math.min(100, Math.round((cats["Шопинг"]||0)/total*220));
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
    state.activeFilter = state.activeFilter === c ? null : c;
    renderFilteredMarkers();
    showScores(state.scores);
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
            if (!(CAT_MAP[state.activeFilter] || []).includes(o.amenity)) return;
        }

        let name = o.name || o.amenity || "";
        if (!name || name === "Без названия" || name === "Другое") {
            name = o.amenity ? o.amenity.charAt(0).toUpperCase() + o.amenity.slice(1) : "Точка интереса";
        }

        // Каждая категория окрашивается в свой цвет из CAT_COLORS
        const color = CAT_COLORS[poiCategory] || "#b07a5a";

        L.circleMarker([o.lat, o.lon], {
            radius: 5,
            color: "#3a332e",
            fillColor: color,
            fillOpacity: 0.9,
            weight: 1
        }).bindTooltip("<b>" + atlasEscape(o.name || "Точка интереса") + "</b><br><span style='color:" + color + "'>точка</span> " + (poiCategory || "Другое"), { direction: "top" }).addTo(state.markersLayer);
    });
    state.markersLayer.addTo(map);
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
// Сервер всегда отдаёт возраст данных. Показываем его прямо, без иллюзий
// «реального времени»: пользователь решает, верить картинке или обновить.
const SOURCE_LABELS = {
    apify: "Скрапер карт",
    ya: "Яндекс.Карты",
    google: "Google Places",
    google_places: "Google Places",
    osm: "OpenStreetMap"
};
const SOURCE_HINTS = {
    apify: "данные, которые видит человек в Google Maps",
    osm: "бесплатный OSM: без рейтингов и статусов",
    google: "резервный источник Places API"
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
    renderFreshnessChip();
    renderChangesBlock();
    if (Array.isArray(data.organizations) && data.organizations.length) renderAlertsInScores();
}

function renderFreshnessChip() {
    const el = document.getElementById("map-freshness");
    if (!el) return;
    const f = state.freshness;
    if (!f && !state.dataSource) { el.style.display = "none"; return; }
    const srcKey = (f && f.source) || state.dataSource;
    const src = SOURCE_LABELS[srcKey] || "данные";
    const hint = SOURCE_HINTS[srcKey] || "";
    const age = f ? f.age_label : "нет данных";
    const cls = f ? (f.stale ? "stale" : (f.cached ? "cached" : "live")) : "live";
    const ch = state.changes;
    let html = '<div class="freshness-top"><span class="freshness-dot ' + cls + '"></span>';
    html += '<span class="freshness-age">' + (f ? (f.cached ? "Слепок: " : "Данные: ") + age : "Данные получены") + '</span>';
    html += '<span class="freshness-src" title="' + hint + '">' + src + '</span></div>';
    if (state.apify) {
        html += '<div class="freshness-scraper">' + Math.round((state.apify.duration_ms || 0) / 1000) + ' с · ' +
            state.apify.items_raw + ' строк → ' + state.apify.items_used + ' мест' +
            (state.apify.cached ? " · кеш" : "") + '</div>';
    }
    if (ch && ch.available) {
        html += '<div class="freshness-changes">' + ch.headline + '</div>';
    }
    const closed = state.scores && state.scores.closed_permanently;
    if (closed) html += '<div class="freshness-warn">Закрыто навсегда: ' + closed + '</div>';
    html += '<button class="freshness-refresh" onclick="refreshAnalysis()" title="Запросить свежие данные">Обновить</button>';
    el.innerHTML = html;
    el.style.display = "block";
}

function refreshAnalysis() {
    if (!state.bbox) { addBotMessage("Нажмите на карту и выберите «Дом»."); return; }
    runFreeAnalysis(state.lastCategories || [], { refresh: true });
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
        const html = changesHtml(state.changes);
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

/* ==================== КВАРТАЛЫ В ОБЛАСТИ ====================
   Сервер режет выделенную область на клетки ~250 м и считает по каждой те же
   метрики, что и для всей области. Здесь показываем список и подсвечиваем
   клетки на карте: человек видит не средний индекс, а «где именно живее». */


async function openDistricts() {
    if (!state.bbox) {
        addBotMessage("Выберите «Дом» на карте, дождитесь обзора и откройте «Кварталы».");
        return;
    }
    openDrawer("districts-modal", "Кварталы рядом",
        '<div id="districts-body"><div class="changes-empty">Считаю кварталы по уже собранным данным.</div></div>' +
        '<div class="drawer-hint">Сравните участки размером около 250 м по данным последнего обзора.</div>');

    try {
        const r = await fetch("/api/districts?" + areaQuery());
        const d = await safeJson(r);
        if (!r.ok) {
            document.getElementById("districts-body").innerHTML =
                '<div class="changes-empty">' + (d.detail || d.error || "Не удалось посчитать кварталы") + '</div>';
            return;
        }
        renderDistricts(d);
    } catch (e) {
        document.getElementById("districts-body").innerHTML =
            '<div class="changes-empty">Ошибка: ' + e.message + '</div>';
    }
}

function renderDistricts(d) {
    const body = document.getElementById("districts-body");
    if (!body) return;

    if (!d.cells || !d.cells.length) {
        body.innerHTML =
            '<div class="changes-empty">' + (d.note || "В этой области слишком мало данных для разбивки на кварталы.") + '</div>' +
            (d.hints || []).map((h) => '<div class="districts-hint">' + h + '</div>').join("");
        return;
    }

    const rows = d.cells.slice(0, 12).map((c) => {
        const gapText = c.gaps && c.gaps.length ? "нет: " + c.gaps.join(", ") : "";
        const strongText = c.strong && c.strong.length ? "сильнее: " + c.strong.join(", ") : "";
        /* Имя района и имя квартала показываем отдельно: внутри одного района
           обычно несколько клеток, и человеку важно видеть, какая именно. */
        const place = (c.district && c.quarter && c.district !== c.quarter)
            ? c.district + ' · ' + c.quarter
            : (c.district || c.quarter || '');
        return '<button class="district-row" onclick="focusDistrict(\'' + c.bbox + '\')">' +
            '<span class="district-index">' + c.index + '</span>' +
            '<span class="district-text">' +
                '<span class="district-name">' + c.label + '</span>' +
                (place && place !== c.label ? '<span class="district-place">' + place + '</span>' : '') +
                '<span class="district-meta">' + c.places + ' мест · ' + c.poi_density + ' на км² · ' +
                    (c.avg_rating ? 'рейтинг ' + c.avg_rating : 'без рейтинга') +
                    (c.closed_permanently ? ' · закрыто навсегда: ' + c.closed_permanently : '') + '</span>' +
                '<span class="district-verdict">' + c.verdict + '</span>' +
                ((gapText || strongText)
                    ? '<span class="district-tags">' + gapText + (gapText && strongText ? " · " : "") + strongText + '</span>'
                    : "") +
            '</span></button>';
    }).join("");

    const summary = d.summary || {};
    body.innerHTML =
        '<div class="districts-head">' +
            '<span class="changes-stat">' + summary.count + ' кварталов в области</span>' +
            (summary.best ? '<span class="changes-stat new">живее всех: ' + summary.best + '</span>' : '') +
            (summary.quietest ? '<span class="changes-stat vanished">спокойнее всех: ' + summary.quietest + '</span>' : '') +
        '</div>' +
        ((summary.districts || []).length
            ? '<div class="districts-areas">Районы: ' + summary.districts.join(', ') + '</div>'
            : '') +
        '<div class="districts-freshness">Данные: ' + (d.source || "нет данных") +
            (d.as_of ? ', собраны ' + ageLabel(d.age_min) : '') +
            '. Всего мест: ' + d.total_places + '.</div>' +
        '<div class="districts-list">' + rows + '</div>' +
        ((summary.neighbors || []).length
            ? '<div class="districts-neighbors-title">Рядом, но вне области</div>' +
              '<div class="districts-neighbors">' +
              summary.neighbors.map((n) =>
                  '<div class="neighbor-row"><span class="neighbor-name">' + n.name +
                  '</span><span class="neighbor-meta">' + (n.kind === 'district' ? 'район' : 'квартал') +
                  ' · ' + n.places + ' мест в данных</span></div>').join('') +
              '</div>'
            : '') +
        (d.hints || []).map((h) => '<div class="districts-hint">' + h + '</div>').join("");

    paintSvgIcons();
    paintDistricts(d);
}

function ageLabel(minutes) {
    const m = Number(minutes) || 0;
    if (m < 1) return "только что";
    if (m < 60) return m + " мин назад";
    const h = Math.round(m / 60);
    if (h < 24) return h + " ч назад";
    return Math.round(h / 24) + " дн назад";
}

/* Подсветка клеток: чем выше индекс, тем плотнее заливка. Один тон, как в остальном интерфейсе. */
function paintDistricts(d) {
    if (districtsLayer) { map.removeLayer(districtsLayer); districtsLayer = null; }
    if (!d.cells || !d.cells.length) return;
    districtsLayer = L.layerGroup();
    const max = Math.max.apply(null, d.cells.map((c) => c.index)) || 100;
    d.cells.forEach((c) => {
        const intensity = Math.max(0.06, Math.min(0.42, (c.index / max) * 0.42));
        const rect = L.rectangle([
            [c.center.lat - 0.00125, c.center.lon - 0.00125],
            [c.center.lat + 0.00125, c.center.lon + 0.00125]
        ], {
            color: "#b07a5a", weight: 1, opacity: 0.55,
            fillColor: "#b07a5a", fillOpacity: intensity
        });
        rect.bindTooltip(
            "<b>" + c.label + "</b><br>индекс " + c.index + ", мест " + c.places +
            "<br>" + c.verdict, { direction: "top" }
        );
        rect.addTo(districtsLayer);
    });
    districtsLayer.addTo(map);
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

window.focusDistrict = function (bboxStr) {
    const parts = String(bboxStr).split(",").map(Number);
    if (parts.length !== 4 || parts.some((n) => !isFinite(n))) return;
    const [south, west, north, east] = parts;
    map.fitBounds([[south, west], [north, east]], { maxZoom: 17 });
};

window.openDistricts = openDistricts;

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
            const when = z.snapshot_as_of ? new Date(z.snapshot_as_of).toLocaleString("ru-RU") : "нет данных";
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
                const dt = new Date(h.as_of).toLocaleDateString("ru-RU");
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
/* Кнопка «Кварталы» нужна только когда есть что разбирать. */
function enableDistrictsButton() {
    const btn = document.getElementById("rail-districts");
    if (btn) btn.classList.add("nav-ready");
}

function showScores(s) {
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
    html += '<div class="score-label">Плотность POI</div>';
    html += '<div class="score-big" style="font-size:24px">' + dLevel + '</div>';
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
    if (s.closed_permanently || s.closed_temporarily || s.open_now) {
        html += '<div class="score-card score-status-card">';
        html += '<div class="score-label">Статус заведений</div>';
        html += '<div class="status-row">' +
            '<span class="status-chip open">Открыто: ' + (s.open_now || 0) + '</span>' +
            '<span class="status-chip temp">⏸ Временно: ' + (s.closed_temporarily || 0) + '</span>' +
            '<span class="status-chip closed">Закрыто навсегда: ' + (s.closed_permanently || 0) + '</span></div>';
        html += '<div class="score-sub">' + (state.freshness ? "Проверено: " + state.freshness.age_label : "") + '</div>';
        html += '</div>';
    }

    const metrics = [
        { label: "Еда", value: s.food }, { label: "Здоровье", value: s.health },
        { label: "Шопинг", value: s.shopping }, { label: "Спорт", value: s.sport },
        { label: "Образование", value: s.education }, { label: "Досуг", value: s.entertainment },
        { label: "Разнообразие", value: s.diversity }
    ];
    html += '<div class="score-card"><div class="score-label">Метрики</div><div class="metrics-grid">';
    metrics.forEach(m => {
        const color = m.value >= 60 ? "var(--success)" : m.value >= 30 ? "var(--warning)" : "var(--destructive)";
        const active = state.activeFilter === m.label ? "active" : "";
        html += '<div class="metric-row ' + active + '" onclick="toggleFilter(\'' + m.label + '\')">';
        html += '<span class="metric-dot" style="background:' + (CAT_COLORS[m.label] || "#b07a5a") + '"></span>';
        html += '<span class="metric-label">' + m.label + '</span>';
        html += '<div class="metric-bar-bg"><div class="metric-bar-fill" style="width:' + m.value + '%;background:' + color + '"></div></div>';
        html += '<span class="metric-value">' + m.value + '</span></div>';
    });
    html += '</div></div>';
    panel.innerHTML = html;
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
async function generateReport() {
    const snapshot = state.organizations;
    const area = state.bbox;
    const btn = document.getElementById("report-btn");
    if (state.reportCache) {
        document.getElementById("report-text").innerHTML = markdownToHtml(state.reportCache);
        renderCharts();
        renderChartLegend();
        document.getElementById("report-modal").style.display = "flex";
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
        document.getElementById("report-text").innerHTML = markdownToHtml(data.report);
        renderCharts();
        renderChartLegend();
        document.getElementById("report-modal").style.display = "flex";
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
const REPORT_CATS = [
    { key: "food", label: "Еда", color: "#c08a63" },
    { key: "health", label: "Здоровье", color: "#a9795a" },
    { key: "shopping", label: "Шопинг", color: "#d3a17a" },
    { key: "beauty", label: "Красота", color: "#b98a6e" },
    { key: "sport", label: "Спорт", color: "#9d7156" },
    { key: "education", label: "Образование", color: "#c9a184" },
    { key: "entertainment", label: "Досуг", color: "#a67c5c" },
    { key: "diversity", label: "Разнообразие", color: "#8f6a52" }
];

function reportShares() {
    /* Доли категорий считаем из того же источника, что и полосы: state.categories
       содержит число мест по категориям, пришедшее с сервера. */
    const cats = state.categories || {};
    const names = Object.keys(cats);
    const total = names.reduce((acc, n) => acc + (Number(cats[n]) || 0), 0);
    return names.map((name) => {
        const meta = REPORT_CATS.find((c) => c.label === name);
        return {
            name: name,
            value: Number(cats[name]) || 0,
            share: total ? Math.round((Number(cats[name]) || 0) / total * 100) : 0,
            color: meta ? meta.color : "#a89484"
        };
    });
}

function renderCharts() {
    if (typeof Chart === "undefined") return;
    const s = state.scores || {};
    const rows = reportShares();

    /* Круг: только цвета из палитры категорий, в том же порядке, что и легенда. */
    if (state.pieChart) { state.pieChart.destroy(); state.pieChart = null; }
    const pieEl = document.getElementById("pieChart");
    if (pieEl && rows.length) {
        state.pieChart = new Chart(pieEl, {
            type: "doughnut",
            data: {
                labels: rows.map((r) => r.name + " · " + r.value),
                datasets: [{
                    data: rows.map((r) => r.value),
                    backgroundColor: rows.map((r) => r.color),
                    borderColor: "#2b2724",
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false, cutout: "58%",
                plugins: {
                    legend: {
                        position: "right",
                        labels: { color: "#d8d2ca", font: { size: 10 }, boxWidth: 10, padding: 8 }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const row = rows[ctx.dataIndex];
                                return " " + row.name + ": " + row.value + " мест, " + row.share + "%";
                            }
                        }
                    }
                }
            }
        });
    }

    /* Горизонтальные полосы: цвет тот же, что у сектора и подписи. */
    if (state.barChart) { state.barChart.destroy(); state.barChart = null; }
    const barEl = document.getElementById("barChart");
    if (barEl) {
        const bars = REPORT_CATS.map((c) => ({
            label: c.label,
            value: Number(s[c.key] || 0),
            color: c.color
        }));
        state.barChart = new Chart(barEl, {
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
                indexAxis: "y", responsive: true, maintainAspectRatio: false,
                scales: {
                    x: { max: 100, grid: { color: "rgba(255,255,255,0.06)" }, ticks: { color: "#a9a29a" } },
                    y: { grid: { display: false }, ticks: { color: "#d8d2ca", font: { size: 11 } } }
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
    if (state.radarChart) { state.radarChart.destroy(); state.radarChart = null; }
    const radarEl = document.getElementById("radarChart");
    if (radarEl) {
        state.radarChart = new Chart(radarEl, {
            type: "radar",
            data: {
                labels: REPORT_CATS.map((c) => c.label),
                datasets: [{
                    label: "Район",
                    data: REPORT_CATS.map((c) => Number(s[c.key] || 0)),
                    backgroundColor: "rgba(176,122,90,0.16)",
                    borderColor: "#b07a5a",
                    borderWidth: 2,
                    pointBackgroundColor: REPORT_CATS.map((c) => c.color),
                    pointBorderColor: "#2b2724",
                    pointRadius: 3
                }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                scales: {
                    r: {
                        min: 0, max: 100,
                        grid: { color: "rgba(255,255,255,0.08)" },
                        angleLines: { color: "rgba(255,255,255,0.08)" },
                        pointLabels: { color: "#d8d2ca", font: { size: 10 } },
                        ticks: { color: "#7d7770", backdropColor: "transparent", stepSize: 25 }
                    }
                },
                plugins: { legend: { display: false } }
            }
        });
    }
}

/* Подписи под графиками: без цвета значение категории не прочитать */
function renderChartLegend() {
    const box = document.getElementById("chart-legend");
    if (!box) return;
    const rows = reportShares();
    if (!rows.length) { box.innerHTML = ""; return; }
    box.innerHTML = rows.map((r) =>
        '<span class="legend-item"><span class="legend-swatch" style="background:' + r.color + '"></span>' +
        r.name + " · " + r.value + " (" + r.share + "%)</span>"
    ).join("");
}

function closeReport() { document.getElementById("report-modal").style.display = "none"; }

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
    const scale = 2;  // плотность для печати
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

function buildReportPages() {
    const W = PDF_PAGE.w, H = PDF_PAGE.h, M = PDF_PAGE.margin;
    const pages = [];
    const reportText = state.reportCache || "";
    const rows = reportShares();

    let page = null, y = 0;

    const startPage = (withHeader) => {
        page = pdfCanvasPage(W, H, (ctx) => {
            ctx.fillStyle = "#f6f2ec";
            ctx.fillRect(0, 0, W, H);
            if (withHeader) {
                ctx.fillStyle = "#2b2724";
                ctx.fillRect(0, 0, W, 64);
                ctx.fillStyle = "#f6f2ec";
                ctx.font = "600 13px Helvetica, Arial, sans-serif";
                ctx.fillText("Atlas. Портрет квартала", M, 30);
                ctx.font = "9px Helvetica, Arial, sans-serif";
                ctx.fillStyle = "#c9bfb4";
                ctx.fillText(new Date().toLocaleString("ru-RU"), M, 46);
            }
            ctx.fillStyle = "#2b2724";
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
    ctx0.fillStyle = "#2b2724";
    const title = state.areaName || "Анализ района";
    ctx0.fillText(title, M, y + 16);
    y += 34;

    ctx0.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
    ctx0.fillStyle = "#6b635b";
    const meta = [
        "Индекс района: " + (s.overall != null ? s.overall + " / 100" : "нет данных"),
        "Мест: " + (s.total_places || 0),
        "Площадь: " + (s.area_km2 || 0) + " км²",
        "Средний рейтинг: " + (s.avg_rating || "нет данных")
    ].join("   ·   ");
    ctx0.fillText(meta, M, y);
    y += 26;

    /* Полосы категорий с цветовой легендой */
    ctx0.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
    ctx0.fillStyle = "#2b2724";
    ctx0.fillText("Метрики по категориям", M, y);
    y += 12;
    REPORT_CATS.forEach((cat) => {
        ensure(20);
        const ctx = page.getContext("2d");
        const value = Number(s[cat.key] || 0);
        const barW = W - M * 2 - 150;
        ctx.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
        ctx.fillStyle = "#2b2724";
        ctx.fillText(cat.label, M, y + 9);
        ctx.fillStyle = "#e2d9ce";
        ctx.fillRect(M + 78, y + 2, barW, 8);
        ctx.fillStyle = cat.color;
        ctx.fillRect(M + 78, y + 2, Math.max(2, barW * Math.min(100, value) / 100), 8);
        ctx.fillStyle = "#4a443e";
        ctx.fillText(String(value), M + 78 + barW + 8, y + 9);
        y += 16;
    });
    y += 10;

    /* Как читается круг: доли мест */
    if (rows.length) {
        ensure(22);
        const ctx = page.getContext("2d");
        ctx.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
        ctx.fillStyle = "#2b2724";
        ctx.fillText("Состав района", M, y);
        y += 14;
        ctx.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
        let x = M;
        rows.forEach((r) => {
            const label = r.name + " " + r.share + "%";
            const w = ctx.measureText(label).width + 22;
            if (x + w > W - M) { x = M; y += 16; ensure(16); }
            const c = page.getContext("2d");
            c.fillStyle = r.color;
            c.fillRect(x, y - 7, 8, 8);
            c.fillStyle = "#2b2724";
            c.font = `${PDF_FONT.small}px Helvetica, Arial, sans-serif`;
            c.fillText(label, x + 12, y);
            x += w;
        });
        y += 18;
    }

    /* Текст отчёта, постранично */
    ensure(30);
    let ctx = page.getContext("2d");
    ctx.fillStyle = "#2b2724";
    ctx.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
    ctx.fillText("Разбор", M, y);
    y += 16;

    const paragraphs = String(reportText).split("\n");
    paragraphs.forEach((raw) => {
        const line = raw.trim();
        const isHeading = /^#{1,3}\s/.test(line);
        const text = isHeading ? line.replace(/^#{1,3}\s*/, "") : line;
        const font = isHeading
            ? `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`
            : `${PDF_FONT.body}px Helvetica, Arial, sans-serif`;
        ctx = page.getContext("2d");
        ctx.font = font;
        const lineHeight = isHeading ? 18 : 14;
        const wrapped = text ? wrapTextLines(ctx, text, W - M * 2) : [""];
        wrapped.forEach((w) => {
            const need = lineHeight + (isHeading ? 6 : 0);
            if (y + need > H - M) {
                startPage(false);
                ctx = page.getContext("2d");
                ctx.font = font;
            }
            if (isHeading && y > M + 40) y += 6;
            ctx.fillStyle = isHeading ? "#2b2724" : "#3a342f";
            ctx.font = font;
            ctx.fillText(w, M, y);
            y += lineHeight;
        });
    });

    /* Графики, если они нарисованы на экране */
    const chartIds = ["pieChart", "barChart", "radarChart"];
    const charts = chartIds
        .map((id) => document.getElementById(id))
        .filter((el) => el && el.width > 0);

    if (charts.length) {
        startPage(true);
        const ctx2 = page.getContext("2d");
        ctx2.font = `600 ${PDF_FONT.h2}px Helvetica, Arial, sans-serif`;
        ctx2.fillStyle = "#2b2724";
        ctx2.fillText("Графики", M, y + 6);
        y += 24;
        charts.forEach((el) => {
            const imgW = W - M * 2;
            const imgH = Math.min(240, imgW * (el.height / el.width));
            if (y + imgH > H - M) { startPage(false); y += 10; }
            const c = page.getContext("2d");
            c.drawImage(el, M, y, imgW, imgH);
            c.strokeStyle = "#d8cfc4";
            c.strokeRect(M, y, imgW, imgH);
            y += imgH + 18;
        });
    }

    /* Подвал на каждой странице: номер и оговорка о данных */
    pages.forEach((p, i) => {
        const c = p.getContext("2d");
        c.fillStyle = "#8b837a";
        c.font = `8px Helvetica, Arial, sans-serif`;
        c.fillText("Данные собраны скраперами карт и OpenStreetMap, могут устаревать. Проверяйте статус заведений.", M, H - 24);
        c.textAlign = "right";
        c.fillText("стр. " + (i + 1) + " из " + pages.length, W - M, H - 24);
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

        const imgData = canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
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

    const total = catalogId + pages.length * 3 + 1;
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
    const btn = document.getElementById("pdf-btn");
    if (btn) { btn.disabled = true; btn.innerHTML = "Готовлю файл"; }
    try {
        if (!state.reportCache) {
            addBotMessage("Сначала сформируйте отчёт: кнопка «Полный отчёт».");
            return;
        }
        const pages = buildReportPages();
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
        const name = "atlas-" + (state.areaName || "район").replace(/[^a-zA-Zа-яА-Я0-9]+/g, "-").toLowerCase() + ".pdf";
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
        if (btn) { btn.disabled = false; btn.innerHTML = '<span data-icon="download"></span> PDF'; paintSvgIcons(); }
    }
}

// ========== ЕДИНОЕ ОКНО НАСТРОЕК АНАЛИЗА ==========
function openAnalyzeModal(mode) {
    if (!state.bbox) {
        addBotMessage("Нажмите на карту и выберите «Дом».");
        return;
    }
    const isPro = mode === 'pro';
    const cats = ["Еда", "Здоровье", "Шопинг", "Красота", "Спорт", "Образование", "Досуг", "Авто", "Финансы", "Услуги"];
    const container = document.getElementById("analyze-modal-content");
    container.innerHTML = "";
    const closeBtn = document.createElement("button");
    closeBtn.className = "modal-close";
    closeBtn.textContent = "×";
    closeBtn.onclick = closeAnalyzeModal;
    container.appendChild(closeBtn);
    const h2 = document.createElement("h2");
    h2.textContent = isPro ? "Разбор района" : "Обзор района";
    container.appendChild(h2);
    const p = document.createElement("p");
    p.textContent = isPro ? "Google Maps · доступ PRO" : "Данные из OpenStreetMap (бесплатно)";
    container.appendChild(p);
    if (isPro) {
        const voucher = document.createElement('input');
        voucher.id='report-code';
        voucher.placeholder='Одноразовый код отчёта';
        voucher.className='search-input';
        voucher.type='password';
        voucher.autocomplete='off';
        voucher.setAttribute('aria-label', voucher.placeholder);
        container.appendChild(voucher);
        p.textContent='Один отчёт · $5. После подтверждения оплаты введите код. Радиус до 1,2 км.';
        const depthSection = document.createElement("div");
        depthSection.className = "opt-section";
        depthSection.innerHTML = '<h3>Глубина анализа</h3>';
        const toggle = document.createElement("div");
        toggle.className = "opt-toggle";
        const btnBasic = document.createElement("button");
        btnBasic.className = "opt-toggle-btn active";
        btnBasic.id = "depth-basic";
        btnBasic.innerHTML = 'Обычный<span class="opt-desc">Названия + рейтинги</span>';
        btnBasic.onclick = function() { selectDepth("basic"); };
        const btnAi = document.createElement("button");
        btnAi.className = "opt-toggle-btn";
        btnAi.id = "depth-ai";
        btnAi.innerHTML = 'Обзор отзывов<span class="opt-desc">До 3 отзывов на место</span>';
        btnAi.onclick = function() { selectDepth("ai"); };
        toggle.appendChild(btnBasic);
        toggle.appendChild(btnAi);
        depthSection.appendChild(toggle);
        container.appendChild(depthSection);
    }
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
    container.appendChild(catSection);
    const runBtn = document.createElement("button");
    runBtn.className = "btn-primary";
    runBtn.textContent = "Получить результаты";
    runBtn.onclick = function() { runAnalysis(mode); };
    container.appendChild(runBtn);
    document.getElementById("analyze-modal").style.display = "flex";
    if (isPro) selectDepth("ai");
}

function closeAnalyzeModal() {
    document.getElementById("analyze-modal").style.display = "none";
}

function selectDepth(d) {
    window._analyzeDepth = d;
    const basic = document.getElementById("depth-basic");
    const ai = document.getElementById("depth-ai");
    if (basic) basic.classList.toggle("active", d === "basic");
    if (ai) ai.classList.toggle("active", d === "ai");
}

async function runAnalysis(mode) {
    const checked = Array.from(document.querySelectorAll('input[name="cat-opt"]:checked')).map(x => x.value);
    if (checked.length === 0) { alert("Выберите хотя бы одну категорию"); return; }
    const code = document.getElementById("report-code")?.value.trim();
    if (mode==='pro' && !code) { alert('Введите код отчёта'); return; }
    closeAnalyzeModal();
    if (mode==='pro') return runProAnalysis(checked, window._analyzeDepth==='ai', code);
    state.reportCache = null;
    state.scrapedData = [];
    state.scrapeRunId = null;
    state.organizations = [];
    if (state.heatLayer) { map.removeLayer(state.heatLayer); state.heatLayer = null; }
    if (state.markersLayer) { map.removeLayer(state.markersLayer); state.markersLayer = null; }
    if (state.scrapedMarkersLayer) { map.removeLayer(state.scrapedMarkersLayer); state.scrapedMarkersLayer = null; }
    trackRequest();
    await runFreeAnalysis(checked);
}

let previewRequest;
async function runFreeAnalysis(categories, opts) {
    previewRequest?.abort();
    const request = previewRequest = new AbortController();
    const requestedArea = state.bbox;
    const forceRefresh = !!(opts && opts.refresh);
    const btn = document.getElementById("analyze-btn");
    const runBtn = document.getElementById("analyze-pro-btn");
    state.lastCategories = categories && categories.length ? categories : state.lastCategories;
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span data-icon="clock" class="spinning"></span> Анализ...';
        paintSvgIcons();
    }
    if (runBtn) runBtn.disabled = true;
    const loading = addLoading(forceRefresh ? "Запрашиваю свежие данные" : "Загружаю данные о заведениях");
    try {
        const r = await fetch("/api/analyze" + (forceRefresh ? "?refresh=1" : ""), {
            signal: request.signal,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.assign(areaBody(), { categories: state.lastCategories || [] }))
        });
        const data = await safeJson(r);
        if (request !== previewRequest || requestedArea !== state.bbox) return;
        loading.remove();
        if (!r.ok) { addBotMessage((data.error || data.detail || ("Ошибка " + r.status))); return; }
        if (data.error) { addBotMessage(data.error); return; }
        state.reportCache = null;
        state.scrapedData = [];
        state.organizations = data.organizations;
        state.scores = data.scores;
        state.categories = data.categories;
        state.orgText = data.org_text;
        state.activeFilter = null;
        applyFreshness(data);
        if (state.heatLayer) map.removeLayer(state.heatLayer);
        const filtered = data.organizations.filter(o => isInsideDrawn(o.lat, o.lon));
        showRental(filtered, data);
        if (filtered.length > 0) {
            state.heatLayer = L.heatLayer(filtered.map(o => [o.lat, o.lon, 1]), {
                radius: 22, blur: 18,
                gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" }
            }).addTo(map);
        }
        renderFilteredMarkers();
        showScores(data.scores);
    enableDistrictsButton();
        const namedCount = data.organizations.length;
        const hiddenCount = data.scores.total_places - namedCount;
        let msg = (state.areaName ? state.areaName + " · " : "") + "Индекс: " + data.scores.overall + "/100\nМест: " + namedCount;
        if (hiddenCount > 0) msg += " (скрыто " + hiddenCount + " безымянных)";
        if (state.scores.closed_permanently) msg += "\nЗакрыто навсегда: " + state.scores.closed_permanently;
        if (state.freshness) msg += "\n⏱ Данные: " + state.freshness.age_label;
        if (data.apify) msg += "\nСкрапер: " + Math.round((data.apify.duration_ms || 0) / 1000) + " с, " +
            data.apify.items_raw + " строк → " + data.apify.items_used + " мест" + (data.apify.cached ? " (кеш)" : "");
        if (state.changes && state.changes.available) msg += "\n" + state.changes.headline;
    if (state.brief && state.brief.recommendation) msg += "\n" + state.brief.recommendation;
    else if (state.gaps && state.gaps.length) msg += "\nНе хватает: " + state.gaps.slice(0, 3).map(g => g.category.toLowerCase()).join(", ");
        msg += "\n\nЧтобы сравнить несколько домов, нажмите «Сравнить» для каждого адреса.";
        addBotMessage(msg);
        saveToHistory("free", filtered.length, data.scores.overall);
        document.getElementById("report-btn").style.display = "inline-flex";
        document.getElementById("quick-questions").style.display = "flex";
    } catch (e) {
        if (request === previewRequest && requestedArea === state.bbox) addBotMessage("Ошибка: " + e.message);
    } finally {
        loading.remove();
        if (request !== previewRequest) return;
        previewRequest = null;
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span data-icon="activity"></span> Обзор района <span class="btn-tag tag-free">FREE</span>';
        }
        if (runBtn) runBtn.disabled = false;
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
            if (auth.ok) headers.Authorization = "Bearer " + (await auth.json()).token;
        }
        return headers;
}

async function runProAnalysis(categories, enrichData, code) {
    // Authorization is checked by the Worker.
    if (!currentUser) {
        addBotMessage("Разбор района доступен после входа.");
        toggleAuth();
        return;
    }
    const requestedArea = state.bbox;
    const btn = document.getElementById("analyze-pro-btn");
    state.lastCategories = categories && categories.length ? categories : state.lastCategories;
    btn.disabled = true;
    btn.innerHTML = '<span data-icon="clock" class="spinning"></span> Собираю...';
    paintSvgIcons();
    const msg = enrichData ? "Глубокий разбор рейтингов и отзывов..." : "Собираю живые данные заведений...";
    addBotMessage(msg);
    try {
        const headers = await atlasAuthHeaders();
        if (state.bbox !== requestedArea) return;
        const r = await fetch("/api/scrape/start", {
            method: "POST",
            headers,
            body: JSON.stringify(Object.assign(areaBody(), {
                categories: categories,
                code,
                max_results: enrichData ? 60 : 100,
                enrich_data: enrichData
            }))
        });
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { addBotMessage("Ошибка: " + jsonErr.message); return; }
        if (state.bbox !== requestedArea) return;
        if (isMobile()) openMobileChat();
        if (!d.run_id) { addBotMessage(d.error || d.detail || "Не удалось получить данные"); return; }
        if (Array.isArray(d.data)) {
            processApifyResults(d.data, d.from_cache, d.freshness, d.changes, d.alerts);
            if (d.report) {
                state.reportCache = d.report;
                state.paidReport = {id:d.run_id, area:state.bbox, report:d.report, user:currentUser.id};
                updateChatInputState();
                addBotMessage("Полный отчёт готов. Скачайте PDF. При подключённом DeepSeek доступны два вопроса в течение часа.");
            }
            if (enrichData) addBotMessage(d.summary ? "Обзор отзывов добавлен в полный отчёт." : "Недостаточно данных для обзора отзывов.");
            if (d.data.length) saveToHistory(enrichData ? "pro+ai" : "pro",d.data.length,state.scores?.overall);
            return;
        }
        if (d.from_cache) addBotMessage("Из кеша (" + (d.cache_age_min || 0) + " мин)");
        applyFreshness(d);
        if (d.status === "SUCCEEDED" && d.freshness && d.freshness.age_label) addBotMessage("⏱ Данные: " + d.freshness.age_label);
        state.scrapeRunId = d.run_id;
        state.scrapeEnriched = enrichData;
        pollProAnalyze(d.run_id);
    } catch (e) { addBotMessage("Ошибка: " + e.message); }
    finally {
        setTimeout(() => {
            btn.disabled = false;
            btn.innerHTML = '<span data-icon="chart"></span> Разбор района <span class="btn-tag tag-pro">PRO</span>';
            paintSvgIcons();
        }, 2000);
    }
}

function pollProAnalyze(runId) {
    let attempts = 0;
    const max = state.scrapeEnriched ? 80 : 36;
    if (scrapingPollInterval) clearInterval(scrapingPollInterval);
    const interval = runId.startsWith("cached_") ? 100 : 10000;
    // Воркер отвечает сразу (без внешней очереди), поэтому первый запрос
    // статуса делаем немедленно, а не через 10 секунд.
    const pollOnce = async () => {
        attempts++;
        if (attempts > max) { clearInterval(scrapingPollInterval); addBotMessage("Таймаут"); return; }
        try {
            const r = await fetch("/api/scrape/status/" + runId);
            let d;
            try { d = await safeJson(r); }
            catch (jsonErr) { clearInterval(scrapingPollInterval); addBotMessage("Ошибка: " + jsonErr.message); return; }
            if (d.status === "SUCCEEDED") {
                clearInterval(scrapingPollInterval);
                processApifyResults(d.data || [], d.from_cache, d.freshness, d.changes, d.alerts);
                saveToHistory(state.scrapeEnriched ? "pro+ai" : "pro", (d.data || []).length, state.scores.overall);
            } else if (["FAILED", "ABORTED", "TIMED-OUT"].includes(d.status)) {
                clearInterval(scrapingPollInterval);
                addBotMessage("Парсинг не удался");
            } else {
                if (attempts === 3) addBotMessage("⏳ Парсим...");
                if (attempts === 12) addBotMessage("⏳ Ещё парсим...");
                if (attempts === 30) addBotMessage("⏳ AI обрабатывает...");
            }
        } catch (e) {}
    };
    scrapingPollInterval = setInterval(pollOnce, interval);
    pollOnce();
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
        L.circleMarker([o.lat, o.lon], { radius, color: "#fff", weight: 2, fillColor: color, fillOpacity: 0.85 })
            .bindTooltip(tt, { direction: "top" }).addTo(state.scrapedMarkersLayer);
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

function addBotMessage(t) {
    state.chatHistory.push({ role: "assistant", content: t });
    const c = document.getElementById("chat-messages");
    ensureChatIntro();
    const d = document.createElement("div");
    const isError = /^(Ошибка|Не удалось|Таймаут|Превышено)/.test(t.trim());
    d.className = "message msg-assistant" + (isError ? " msg-error" : "");
    d.innerHTML = markdownToHtml(t);
    c.appendChild(d);
    c.scrollTop = c.scrollHeight;
}

function addUserMessage(t) {
    state.chatHistory.push({ role: "user", content: t });
    const c = document.getElementById("chat-messages");
    const d = document.createElement("div");
    d.className = "message msg-user";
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

function addLoading(label = "Собираю данные") {
    removeLoading();
    const c = document.getElementById("chat-messages");
    const d = document.createElement("div");
    d.className = "message msg-loading"; d.id = "loading-msg";
    d.setAttribute("role", "status");
    loadingText(d, label);
    c.appendChild(d); c.scrollTop = c.scrollHeight;
    return d;
}

function removeLoading() { const el = document.getElementById("loading-msg"); if (el) el.remove(); }


function setChatBusy(b) {
    state.chatBusy = b;
    document.querySelectorAll(".btn-chip").forEach(x => { x.disabled = b; x.style.opacity = b ? "0.4" : "1"; });
    const s = document.getElementById("send-btn"); if (s) s.disabled = b;
}


function checkGuestActionAllowed() {
    if (currentUser) return true; // Авторизованные проходят лимит анонима

    let guestRequests = parseInt(localStorage.getItem("qp_guest_requests") || "0");
    if (guestRequests >= 3) {
        addBotMessage("Бесплатные попытки закончились. Войдите или зарегистрируйтесь, чтобы продолжить.");
        toggleAuth();
        return false;
    }
    guestRequests++;
    localStorage.setItem("qp_guest_requests", guestRequests.toString());
    return true;
}



async function submitNewPassword() {
    const pw = document.getElementById("new-password-input").value;
    const confirmPw = document.getElementById("confirm-password-input").value;
    const errorEl = document.getElementById("reset-password-error");

    if (!pw || pw.length < 6) {
        errorEl.textContent = "Минимум 6 символов";
        return;
    }
    if (pw !== confirmPw) {
        errorEl.textContent = "Пароли не совпадают";
        return;
    }

    errorEl.textContent = "Сохраняем...";
    const { error } = await supabaseClient.auth.updateUser({ password: pw });

    if (error) {
        errorEl.textContent = "Ошибка: " + error.message;
    } else {
        errorEl.textContent = "";
        document.getElementById("reset-password-modal").style.display = "none";
        addBotMessage("Пароль изменён. Войдите с новым паролем.");
        toggleAuth(); // Открываем окно входа
    }
}




async function sendMessage() {
    if (state.chatBusy) return;

    if (!currentUser && !checkGuestActionAllowed()) return;

    if (currentUser && !isUserPro() && !currentPaidRun()) {
        addBotMessage("Свободный ввод вопросов доступен в PRO. Можно нажимать быстрые кнопки выше!");
        return;
    }

    const i = document.getElementById("chat-input"), t = i.value.trim();
    if (!t) return;
    // ... далее текущий код sendMessage() без изменений
    i.value = ""; setChatBusy(true); addUserMessage(t); addLoading(); trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const paidRun = currentPaidRun();
        const r = await fetch("/api/chat", {
            method: "POST", headers: paidRun ? await atlasAuthHeaders() : { "Content-Type": "application/json" },
            body: JSON.stringify({
                run_id: paidRun,
                question: t,
                org_text: state.orgText || "",
                scores: state.scores || {},
                history: state.chatHistory.slice(-6)
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { removeLoading(); addBotMessage("Ошибка: " + jsonErr.message); return; }
        removeLoading();
        addBotMessage(d.answer || "Пустой ответ");
    } catch (e) {
        removeLoading();
        if (e.name === 'AbortError') addBotMessage("⏱ Таймаут AI");
        else addBotMessage("Ошибка: " + e.message);
    }
    finally { setChatBusy(false); }
}

async function askQuick(q) {
    if (!q || state.chatBusy) return;
    if (!checkGuestActionAllowed()) return;
    setChatBusy(true); addUserMessage(q); addLoading(); trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const paidRun = currentPaidRun();
        const r = await fetch("/api/chat", {
            method: "POST", headers: paidRun ? await atlasAuthHeaders() : { "Content-Type": "application/json" },
            body: JSON.stringify({
                run_id: paidRun,
                question: q,
                org_text: state.orgText || "",
                scores: state.scores || {},
                history: state.chatHistory.slice(-6)
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { removeLoading(); addBotMessage("Ошибка: " + jsonErr.message); return; }
        removeLoading();
        addBotMessage(d.answer || "Пустой ответ");
    } catch (e) {
        removeLoading();
        if (e.name === 'AbortError') addBotMessage("⏱ Таймаут AI");
        else addBotMessage("Ошибка: " + e.message);
    }
    finally { setChatBusy(false); }
}

document.getElementById("chat-input").addEventListener("keypress", e => { if (e.key === "Enter" && !state.chatBusy) sendMessage(); });
document.addEventListener("click", e => { if (!e.target.closest(".search-box")) document.getElementById("search-results").innerHTML = ""; });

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

    mobileBody.prepend(document.getElementById("rent"), document.getElementById("report-btn"));

    if (quick) {
        quick.style.display = quick.style.display === "none" ? "none" : "flex";
        mobileBody.appendChild(quick);
    }

    mobileBody.appendChild(chat);
}

function moveChatBackToSidebar() {
    const chat = document.getElementById("chat-section");
    const quick = document.getElementById("quick-questions");
    const sidebarEl = document.getElementById("sidebar");

    if (!sidebarEl || !chat) return;

    sidebarEl.prepend(document.getElementById("rent"));
    document.getElementById("actions-panel").append(document.getElementById("report-btn"));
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
    setTimeout(moveChatBackToSidebar, 250);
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
 * по всей странице, и кажется, что интерфейс завис. Такие окна закрываем сами,
 * а пустое окно города не мешает работе: клик по фону просто убирает его.
 */
function closeOrphanModals() {
    ["city-modal", "auth-modal", "profile-modal", "confirm-modal",
     "reset-password-modal", "analyze-modal", "help-popup", "report-modal"].forEach(function (id) {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.style.display === "none" || el.style.display === "") return;
        /* Пустое окно — это только угроза: его фон ловит клики. Окна, у которых
           внутри есть карточка с разметкой (город, вход, профиль), закрывать
           автоматически нельзя, их показывает сам код. */
        const box = el.querySelector(".modal-box, .report-content, #analyze-modal-content");
        const empty = !box;
        if (empty && id !== "analyze-modal") el.style.display = "none";
    });
}

document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    ["city-modal", "auth-modal", "profile-modal", "confirm-modal",
     "reset-password-modal", "analyze-modal", "help-popup", "report-modal"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el && el.style.display === "flex") el.style.display = "none";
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
    if (localStorage.getItem("qp_city")) initCity();
    else { markCityChosen(); document.getElementById("city-modal").style.display = "none"; }
    paintSvgIcons();
    closeOrphanModals();
    // OAuth callback обрабатываем ТОЛЬКО после того, как карта создана
    try { processOAuthCallback(); } catch(e) { console.warn(e); }
    renderAuthProviders();
    loadServerAccount();
}, 100);


function togglePasswordVisibility() {
    var pw = document.getElementById("auth-password");
    var btn = document.querySelector("#auth-modal .btn-toggle-pw");
    if (!pw) return;
    if (pw.type === "password") {
        pw.type = "text";
        if (btn) btn.innerHTML = '<span data-icon="eye"></span>';
    } else {
        pw.type = "password";
        if (btn) btn.innerHTML = '<span data-icon="eye"></span>';
    }
}

function toggleNewPasswordVisibility() {
    var pw = document.getElementById("new-password-input");
    var btn = document.querySelector("#reset-password-modal .btn-toggle-pw");
    if (!pw) return;
    if (pw.type === "password") {
        pw.type = "text";
        if (btn) btn.innerHTML = '<span data-icon="eye-off"></span>';
    } else {
        pw.type = "password";
        if (btn) btn.innerHTML = '<span data-icon="eye"></span>';
    }
}

document.addEventListener('DOMContentLoaded', function() {
    document.querySelectorAll('input').forEach(function(input) {
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('autocapitalize', 'none');
        input.setAttribute('spellcheck', 'false');
    });
});


async function forgotPassword() {
    const email = document.getElementById("auth-email").value.trim();
    if (!email) {
        showAuthError("Введите email, затем нажмите «Забыли пароль?»");
        return;
    }

    const btn = document.querySelector('[onclick="forgotPassword()"]');
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Отправляем...";
    }

    try {
        const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin + "?reset=1"
        });

        if (error) {
            if (error.message.includes("rate limit") || error.status === 429) {
                showAuthError("Слишком много запросов. Попробуйте через 15 минут.");
            } else {
                showAuthError("Ошибка: " + translateError(error.message));
            }
        } else {
            showAuthError("Ссылка отправлена на почту, проверьте папку «Спам».");
            localStorage.setItem("qp_recovery_pending", "1");
        }
    } catch (e) {
        showAuthError("Ошибка сети. Попробуйте позже.");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "Забыли пароль?";
        }
    }
}


