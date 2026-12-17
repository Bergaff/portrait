// GeoNames cities15000 subset. Load once on demand, before sending any text.
(() => {
    const input=document.getElementById("search-input");
    const box=input.closest("form"), list=document.getElementById("search-results");
    const countries=new Intl.DisplayNames(["ru"],{type:"region"});
    const historyKey="cp_recent_search";
    const zoom={region:6,city:12,district:14,street:16};
    const kinds={region:"Регион",city:"Город",district:"Район",street:"Улица",point:"Место"};
    const icons={region:"◎",city:"▥",district:"▧",street:"↝",point:"⌖"};
    let cities, timer, controller, version=0, selected=-1;
    const fold=s=>s.toLowerCase().replace(/ł/g,"l").replace(/ё/g,"е").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
    const en="qwertyuiop[]asdfghjkl;'zxcvbnm,.", ru="йцукенгшщзхъфывапролджэячсмитьбю";
    function switchLayout(s) {
        const [from,to]=/[а-я]/i.test(s)?[ru,en]:[en,ru];
        return [...s.toLowerCase()].map(c=>to[from.indexOf(c)]||c).join("");
    }
    function near(a,b) {
        if(Math.abs(a.length-b.length)>1) return false;
        let i=0;
        while(i<a.length && a[i]===b[i]) i++;
        if(a.length!==b.length) return a.length>b.length?a.slice(i+1)===b.slice(i):b.slice(i+1)===a.slice(i);
        return a.slice(i+1)===b.slice(i+1) ||
            (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
    }
    function inventory() {
        return cities ||= fetch("/cities.json?v=45").then(r=>r.json()).then(rows=>rows.map(([names,code,lat,lon])=>{
            const labels=names.split("|");
            return {labels,keys:labels.map(fold),code,lat,lon};
        })).catch(()=>{ cities=null; return []; });
    }
    function matches(rows,text) {
        const q=fold(text), alt=fold(switchLayout(text)), found=[];
        if(/[0-9,]/.test(q)) return [];
        for(const row of rows) {
            let index=row.keys.findIndex(k=>k===q || k===alt);
            let rank=0;
            if(index<0) {
                index=row.keys.findIndex(k=>k.startsWith(q)||k.startsWith(alt));
                rank=1;
            }
            if(index<0 && q.length>=5) {
                index=row.keys.findIndex(k=>near(q,k));
                rank=2;
            }
            if(index<0) continue;
            const {lat,lon,code,labels}=row;
            const local=map.getZoom()>=9 && map.distance(map.getCenter(),[lat,lon])<90000;
            const label=rank===2?labels[0]:labels[index];
            found.push({lat,lon,rank,local,kind:"city",source:"cities",display_name:label+", "+countries.of(code)});
        }
        return found.sort((a,b)=>a.rank-b.rank||b.local-a.local).slice(0,5);
    }
    function cancel() {
        version++;
        clearTimeout(timer);
        controller?.abort();
        list.replaceChildren();
        selected=-1;
    }
    function close() {
        cancel();
        box.classList.remove("search-open");
    }
    function recent() {
        try { return JSON.parse(localStorage.getItem(historyKey)||"[]"); } catch { return []; }
    }
    function choose(item) {
        close();
        input.blur();
        input.value=item.display_name;
        try {
            const saved=recent().filter(x=>x.display_name!==item.display_name);
            localStorage.setItem(historyKey,JSON.stringify([item,...saved].slice(0,6)));
        } catch {}
        map.closePopup();
        if(item.kind==="point") choosePoint(item.lat,item.lon,item.display_name,true);
        else map.setView([item.lat,item.lon],zoom[item.kind]||14,{animate:false});
    }
    function button(label,action) {
        const b=document.createElement("button");
        b.type="button";
        b.className="search-item";
        b.textContent=label;
        b.onclick=action;
        list.append(b);
        return b;
    }
    function render(items,message="",action=null,history=false) {
        list.replaceChildren();
        selected=-1;
        const sources=new Set();
        for(const item of items) {
            sources.add(item.source);
            const b=button("",()=>choose(item));
            const icon=document.createElement("span"), line=document.createElement("div");
            icon.textContent=icons[item.kind];
            const [title,...details]=item.display_name.split(", ");
            const hint=document.createElement("small");
            hint.textContent=[kinds[item.kind],...details].join(" · ");
            line.append(title,hint);
            b.append(icon,line);
        }
        if(message) {
            if(action) button(message,action);
            else list.append(Object.assign(document.createElement("p"),{textContent:message}));
        }
        if(history && items.length) button("Очистить недавние",()=>{localStorage.removeItem(historyKey);close();});
        const refs=document.createElement("footer");
        function link(text,href) {
            refs.append(Object.assign(document.createElement("a"),{href,textContent:text,target:"_blank",rel:"noopener noreferrer"}));
        }
        if(sources.has("geoapify")) link("Powered by Geoapify","https://www.geoapify.com/");
        if(sources.has("geoapify")||sources.has("nominatim")) link("© OpenStreetMap","https://www.openstreetmap.org/copyright");
        if(sources.has("cities")) {
            link("© GeoNames · выборка","https://www.geonames.org/");
            link("CC BY 4.0","https://creativecommons.org/licenses/by/4.0/");
        }
        if(refs.childElementCount) list.prepend(refs);
    }
    async function search(submit=false) {
        cancel();
        const id=version, q=input.value.trim();
        if(!q) return render(recent(),"",null,true);
        const coords=q.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;/\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
        if(coords) {
            const lat=+coords[1],lon=+coords[2];
            if(Math.abs(lat)>90 || Math.abs(lon)>180) return render([],"Проверьте широту и долготу");
            const point={lat,lon,kind:"point",display_name:lat+" / "+lon};
            return submit?choose(point):render([point]);
        }
        if(q.length<2 || /^[-+\d.,;/\s]+$/.test(q)) return;
        const local=matches(await inventory(),q);
        if(id!==version) return;
        if(submit && local[0]?.rank===0) return choose(local[0]);
        render(local);
        if(q.length<3) return;
        if(!submit && local.some(x=>x.rank<2)) return render(local,"Искать улицу или адрес →",()=>search(true));
        const params=new URLSearchParams({q});
        if(submit) params.set("submit","1");
        if(map.getZoom()>=9) {
            const center=map.getCenter();
            params.set("lat",center.lat.toFixed(2));
            params.set("lon",center.lng.toFixed(2));
        }
        async function remote() {
            controller=new AbortController();
            try {
                const response=await fetch("/api/search?"+params,{signal:controller.signal});
                const data=await response.json();
                if(id!==version || input.value.trim()!==q) return;
                if(!response.ok || data.source==="unavailable") throw Error();
                if(data.source==="manual") return render(local,"Искать адрес →",()=>search(true));
                const results=data.results.map(item=>({...item,source:data.source}));
                const items=results.concat(local.filter(a=>!results.some(b=>b.kind==="city" && map.distance([a.lat,a.lon],[b.lat,b.lon])<3000)));
                render(items,items.length?"":"Адрес не найден. Уточните город или улицу.");
            } catch {
                if(id===version) render(local,"Поиск временно недоступен. Повторить",()=>search(true));
            }
        }
        if(submit) return remote();
        timer=setTimeout(remote,450);
    }
    input.maxLength=160;
    input.onfocus=()=>{box.classList.add("search-open"); if(!input.value) search();};
    input.oninput=()=>search();
    input.onkeydown=e=>{
        const options=list.querySelectorAll("button");
        if(e.key==="Escape") {close();input.blur();}
        if(e.key==="Enter") {
            e.preventDefault();
            if(options[selected]) options[selected].click();
            else search(true);
        }
        if(["ArrowDown","ArrowUp"].includes(e.key) && options.length) {
            e.preventDefault();
            options[selected]?.classList.remove("chosen");
            selected=(selected+(e.key==="ArrowDown"?1:-1)+options.length)%options.length;
            options[selected].classList.add("chosen");
            options[selected].scrollIntoView({block:"nearest"});
        }
    };
    box.onsubmit=e=>{ e.preventDefault(); search(true); };
    document.addEventListener("click",e=>{if(!e.composedPath().includes(box)) close();});
})();
