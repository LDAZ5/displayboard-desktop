// ── WIDGET RENDERERS ──

// Proxy all finance through Worker — no CORS issues
async function fetchQuote(sym) {
  if (window.dbDesktop && window.dbDesktop.standalone) {   // desktop app: fetched by the shell, no Worker
    try { const d = await window.dbDesktop.quote(sym); return d && !d.error ? d : null; } catch { return null; }
  }
  if (!getToken()) return null;   // guest mode: quotes need an account
  try {
    const res = await fetch(`${WORKER_URL}/quote/${encodeURIComponent(sym)}`, {
      cache: 'no-store',
      headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${getToken()}` }   // the Worker now requires login for quotes
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.error) return null;
    return data;
  } catch(e) {
    console.warn('fetchQuote failed for', sym, e);
    return null;
  }
}

// Every widget's content lives in a .w-inner wrapper that screens.js scales to fit the widget box.
// Renderers always write into the wrapper (never the widget itself) so scaling survives re-renders.
function _wGear(fn, title) {
  return `<button type="button" class="w-gear" title="${title}" aria-label="${title}" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation();${fn}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/></svg></button>`;
}
function _wInner(el) { return (el && el.querySelector(':scope > .w-inner')) || el; }

// ── CLOCK ──
function renderClockWidget(el) {
  el=_wInner(el);
  el.innerHTML = `<div class="widget-label"><span class="dot"></span>Time</div>
    <div class="clock-time" id="wc-time">--:--</div>
    <div class="clock-secs" id="wc-secs">:--</div>
    <div class="clock-date" id="wc-date">--</div>`;
  tickClock();
}
function tickClock() {
  const now=new Date(),pad=n=>String(n).padStart(2,'0');
  const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const mons=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const t=document.getElementById('wc-time'),s=document.getElementById('wc-secs'),d=document.getElementById('wc-date');
  if(t)t.textContent=`${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if(s)s.textContent=`:${pad(now.getSeconds())}`;
  if(d)d.textContent=`${days[now.getDay()]}, ${mons[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
}
setInterval(tickClock,1000);

// ── WEATHER ──
let _weatherCache=null;
let _weatherPlace=null;
const _WX_DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const _WX_MONS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const _WX_DESCS={0:'Clear sky',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Foggy',48:'Rime fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',56:'Freezing drizzle',57:'Freezing drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',80:'Light showers',81:'Showers',82:'Violent showers',85:'Snow showers',86:'Heavy snow showers',95:'Thunderstorm',96:'Thunderstorm, hail',99:'Thunderstorm, hail'};

// ── weather SVG icons ──
function _wxSun(cx,cy,r){
  let rays='';
  for(let i=0;i<8;i++){const a=i*Math.PI/4,c=Math.cos(a),s=Math.sin(a);
    rays+=`<line x1="${(cx+c*(r+4)).toFixed(1)}" y1="${(cy+s*(r+4)).toFixed(1)}" x2="${(cx+c*(r+9)).toFixed(1)}" y2="${(cy+s*(r+9)).toFixed(1)}"/>`;}
  return `<g stroke="#fcd34d" stroke-width="3.5" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#fbb040"/>`;
}
function _wxCloud(tx,ty,s,fill){
  return `<path transform="translate(${tx} ${ty}) scale(${s})" d="M18 48a10 10 0 0 1-1-20a15 15 0 0 1 29-3a11 11 0 0 1 1 23z" fill="${fill||'#e2e8f0'}" stroke="#94a3b8" stroke-width="1.5" stroke-linejoin="round"/>`;
}
function _wxIcon(code,day){
  const moon='<path d="M40 12a21 21 0 1 0 13 33A17 17 0 0 1 40 12z" fill="#cbd5e1"/>';
  let g;
  if(code===0) g=day?_wxSun(32,32,13):moon;
  else if(code===1||code===2) g=(day?_wxSun(22,22,9):`<g transform="translate(-2 -4) scale(.6)">${moon}</g>`)+_wxCloud(8,10,.85);
  else if(code===45||code===48) g=_wxCloud(0,-4,.9)+'<g stroke="#94a3b8" stroke-width="3" stroke-linecap="round"><line x1="14" y1="47" x2="50" y2="47"/><line x1="20" y1="55" x2="44" y2="55"/></g>';
  else if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code)) g=_wxCloud(0,-2,.9)+'<g stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"><line x1="22" y1="45" x2="19" y2="55"/><line x1="32" y1="45" x2="29" y2="55"/><line x1="42" y1="45" x2="39" y2="55"/></g>';
  else if([71,73,75,77,85,86].includes(code)) g=_wxCloud(0,-2,.9)+'<g fill="#fff" stroke="#94a3b8" stroke-width="1"><circle cx="21" cy="48" r="2.8"/><circle cx="32" cy="53" r="2.8"/><circle cx="43" cy="48" r="2.8"/></g>';
  else if(code>=95) g=_wxCloud(0,-4,.9,'#94a3b8')+'<polygon points="34,38 26,51 32,51 29,62 41,47 34,47" fill="#fbbf24"/>';
  else g=_wxCloud(-2,-6,.8,'#94a3b8')+_wxCloud(6,4,.9);
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${g}</svg>`;
}
function _wxArrow(deg){
  return `<svg viewBox="0 0 24 24" style="transform:rotate(${Math.round((deg||0)+180)}deg)" aria-hidden="true"><path d="M12 2l8 19-8-5z" fill="#3b9eef"/><path d="M12 2v14l-8 5z" fill="#1d6fd1"/></svg>`;
}
const _WX_STAT_SVG={
  humidity:'<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12q4.5-4 9 0t9 0 9 0 9 0M5 22q4.5-4 9 0t9 0 9 0 9 0M5 32q4.5-4 9 0t9 0 9 0 9 0"/></svg>',
  wind:'<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 18h26a6 6 0 1 0-6-6M5 26h32a6 6 0 1 1-6 6M5 34h14"/></svg>',
  pressure:'<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="24" cy="24" r="18"/><circle cx="24" cy="24" r="2" fill="currentColor"/><path d="M24 24l7-9M24 9v3M39 24h-3M9 24h3M13.4 13.4l2.1 2.1M34.6 13.4l-2.1 2.1"/></svg>',
  uv:'<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="24,4 41,14 41,34 24,44 7,34 7,14"/><text x="24" y="29" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor" stroke="none" font-family="Inter,sans-serif">UV</text></svg>'
};
const _WX_SUNRISE='<svg viewBox="0 0 24 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12V2M8 6l4-4 4 4M2 25h20M6 25a6 6 0 0 1 12 0"/></svg>';
const _WX_SUNSET='<svg viewBox="0 0 24 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v10M8 8l4 4 4-4M2 25h20M6 25a6 6 0 0 1 12 0"/></svg>';

// ── widget shell (search bar stays put, data swaps in #weather-inner) ──
function renderWeatherWidget(el) {
  el=_wInner(el);
  el.innerHTML=`<div class="wx-board">
    <div class="wx-top">
      <div class="wx-theme" onclick="_wxToggleTheme()" title="Toggle dark mode"><div class="wx-switch" id="wx-switch"><i></i></div><span>Dark Mode</span></div>
      <div class="wx-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
        <input type="text" id="wx-search-input" placeholder="Search for your preferred city…" autocomplete="off" onkeydown="if(event.key==='Enter')_wxSearch(this.value)"/>
      </div>
      <button class="wx-loc-btn" onclick="_wxUseCurrent()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>
        <span>Current Location</span>
      </button>
    </div>
    <div id="weather-inner" class="wx-inner"><div class="wx-msg">Locating...</div></div>
  </div>`;
  _wxSyncToggle();
  if(_weatherCache){_showWeather(_weatherCache);return;}
  _wxLoad();
}
function _wxMsg(t){const i=document.getElementById('weather-inner');if(i)i.innerHTML=`<div class="wx-msg">${t}</div>`;}

function _wxLoad(){
  const L=state.weatherLoc;
  if(L&&L.lat!=null){_weatherPlace=L.name;_fetchWeather(L.lat,L.lon,L.name);return;}
  _wxGeolocate();
}
function _wxGeolocate(){
  if(!navigator.geolocation){_wxMsg('Location not supported. Search for a city.');return;}
  navigator.geolocation.getCurrentPosition(
    pos=>_fetchWeather(pos.coords.latitude,pos.coords.longitude),
    ()=>_wxMsg('Allow location for weather, or search for a city.')
  );
}
function _wxUseCurrent(){
  state.weatherLoc=null;saveState();
  _weatherCache=null;_weatherPlace=null;
  const inp=document.getElementById('wx-search-input');if(inp)inp.value='';
  _wxMsg('Locating...');_wxGeolocate();
}
async function _wxSearch(q){
  q=(q||'').trim();if(!q)return;
  _wxMsg('Searching...');
  try{
    const r=await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`);
    const j=await r.json();
    const g=j.results&&j.results[0];
    if(!g){_wxMsg(`No city found for "${escHtml(q)}".`);return;}
    const name=[g.name,g.admin1||g.country_code].filter(Boolean).join(', ');
    state.weatherLoc={lat:g.latitude,lon:g.longitude,name};saveState();
    _weatherCache=null;_weatherPlace=name;
    _fetchWeather(g.latitude,g.longitude,name);
  }catch{_wxMsg('Search failed.');}
}
function _wxToggleTheme(){setTheme(state.theme==='light'?'dark':'light');}
function _wxSyncToggle(){const s=document.getElementById('wx-switch');if(s)s.classList.toggle('on',state.theme!=='light');}

function _fetchWeather(lat,lon,place){
  const url=`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
    +`&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,pressure_msl,uv_index`
    +`&hourly=temperature_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m`
    +`&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max`
    +`&forecast_days=7&timezone=auto&temperature_unit=fahrenheit&wind_speed_unit=mph`;
  const wx=fetch(url).then(r=>r.json());
  const loc=place?Promise.resolve(place):_reverseGeocode(lat,lon);
  Promise.all([wx,loc]).then(([d,pl])=>{
    if(!d||!d.current)throw new Error('bad response');
    _weatherCache=d;_weatherPlace=pl;_showWeather(d);
  }).catch(()=>_wxMsg('Weather unavailable.'));
}
async function _reverseGeocode(lat,lon){
  try{
    const r=await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const j=await r.json();
    const city=j.city||j.locality||'';
    const region=j.principalSubdivisionCode?j.principalSubdivisionCode.split('-').pop():(j.principalSubdivision||'');
    return [city,region].filter(Boolean).join(', ')||null;
  }catch{return null;}
}

function _wxFmt12(s){
  const [h,m]=s.split('T')[1].split(':').map(Number);
  return `${((h+11)%12)+1}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`;
}
function _wxTick(){
  const t=document.getElementById('wx-time');if(!t||!_weatherCache)return;
  let p={};
  try{
    new Intl.DateTimeFormat('en-US',{timeZone:_weatherCache.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'long',day:'numeric',month:'short'})
      .formatToParts(new Date()).forEach(x=>p[x.type]=x.value);
  }catch{
    const n=new Date(),pad=v=>String(v).padStart(2,'0');
    p={hour:pad(n.getHours()),minute:pad(n.getMinutes()),weekday:_WX_DAYS[n.getDay()],day:n.getDate(),month:_WX_MONS[n.getMonth()]};
  }
  t.textContent=`${p.hour}:${p.minute}`;
  const d=document.getElementById('wx-date');if(d)d.textContent=`${p.weekday}, ${p.day} ${p.month}`;
}
setInterval(_wxTick,1000);

function _showWeather(d){
  const el=document.getElementById('weather-inner');if(!el)return;
  const c=d.current,code=c.weather_code,day=c.is_day,D=d.daily,H=d.hourly,r=Math.round;
  const uv=c.uv_index!=null?c.uv_index:(D.uv_index_max?D.uv_index_max[0]:null);
  const desc=code===0?(day?'Sunny':'Clear'):code===1?(day?'Mostly sunny':'Mostly clear'):(_WX_DESCS[code]||'Unknown');

  const fc=D.time.slice(1,6).map((t,i)=>{
    const dt=new Date(t+'T12:00:00');
    return `<div class="wx-fc-row"><div class="wx-ico">${_wxIcon(D.weather_code[i+1],1)}</div><div class="wx-fc-temp">${r(D.temperature_2m_max[i+1])}°F</div><div class="wx-fc-date">${_WX_DAYS[dt.getDay()]}, ${dt.getDate()} ${_WX_MONS[dt.getMonth()]}</div></div>`;
  }).join('');

  const nowH=c.time.slice(0,13);
  let i0=H.time.findIndex(t=>t.slice(0,13)>nowH);if(i0<0)i0=0;
  const hrs=[0,3,6,9,12].map(k=>i0+k).filter(i=>i<H.time.length).map(i=>
    `<div class="wx-hr"><div class="wx-hr-t">${H.time[i].slice(11,16)}</div><div class="wx-ico">${_wxIcon(H.weather_code[i],H.is_day[i])}</div><div class="wx-hr-temp">${r(H.temperature_2m[i])}°F</div><div class="wx-arrow">${_wxArrow(H.wind_direction_10m[i])}</div><div class="wx-hr-w">${r(H.wind_speed_10m[i])}mph</div></div>`
  ).join('');

  const stat=(k,v,l)=>`<div class="wx-stat"><div class="wx-stat-ico">${_WX_STAT_SVG[k]}</div><div class="wx-stat-v">${v}</div><div class="wx-stat-l">${l}</div></div>`;

  el.innerHTML=`<div class="wx-grid">
    <div class="wx-card wx-city">
      <div class="wx-city-name">${escHtml(_weatherPlace||'Your location')}</div>
      <div class="wx-city-time" id="wx-time">--:--</div>
      <div class="wx-city-date" id="wx-date">--</div>
    </div>
    <div class="wx-card wx-now">
      <div class="wx-now-l">
        <div class="wx-now-temp">${r(c.temperature_2m)}°F</div>
        <div class="wx-now-feels">Feels like: <b>${r(c.apparent_temperature)}°F</b></div>
        <div class="wx-sun-row"><div class="wx-sun-ico">${_WX_SUNRISE}</div><div><div class="wx-sun-t">Sunrise</div><div class="wx-sun-v">${_wxFmt12(D.sunrise[0])}</div></div></div>
        <div class="wx-sun-row"><div class="wx-sun-ico">${_WX_SUNSET}</div><div><div class="wx-sun-t">Sunset</div><div class="wx-sun-v">${_wxFmt12(D.sunset[0])}</div></div></div>
      </div>
      <div class="wx-now-c"><div class="wx-ico wx-ico-lg">${_wxIcon(code,day)}</div><div class="wx-now-desc">${desc}</div></div>
      <div class="wx-now-r">
        ${stat('humidity',c.relative_humidity_2m+'%','Humidity')}
        ${stat('wind',r(c.wind_speed_10m)+'mph','Wind Speed')}
        ${stat('pressure',(c.pressure_msl*0.02953).toFixed(2)+' inHg','Pressure')}
        ${stat('uv',uv!=null?r(uv):'–','UV')}
      </div>
    </div>
    <div class="wx-card wx-fc"><div class="wx-h">5 Days Forecast:</div>${fc}</div>
    <div class="wx-card wx-hourly"><div class="wx-h">Hourly Forecast:</div><div class="wx-hr-row">${hrs}</div></div>
  </div>`;
  _wxTick();
}
setInterval(()=>{
  if(state.weatherLoc&&state.weatherLoc.lat!=null)_fetchWeather(state.weatherLoc.lat,state.weatherLoc.lon,state.weatherLoc.name);
  else if(navigator.geolocation)navigator.geolocation.getCurrentPosition(p=>_fetchWeather(p.coords.latitude,p.coords.longitude,_weatherPlace),()=>{});
},600000);

// ── COUNTDOWN ──
function renderCountdownWidget(container) {
  const el=_wInner(container||document.querySelector('[data-widget="countdown"]'));if(!el)return;
  const now=new Date(),exams=state.examDates||[];
  const items=exams.length?exams.map(e=>{
    const diff=Math.ceil((new Date(e.date+'T00:00:00')-now)/86400000);
    const cls=diff<=7?'urgent':diff<=14?'warn':'ok';
    return`<div class="cd-item"><div class="cd-name">${e.name}</div><div><div class="cd-days ${cls}">${Math.max(0,diff)}</div><div class="cd-unit">${diff===1?'day':'days'}</div></div></div>`;
  }).join(''):'<div style="font-size:11px;color:var(--muted)">No exams yet. Use the gear to add one.</div>';
  el.innerHTML=`<div class="widget-label"><span class="dot"></span>Exam countdown${_wGear('openExamModal()','Edit exam dates')}</div><div class="countdown-list">${items}</div>`;
}

// ── READING ──
function renderReadingWidget(container) {
  const el = _wInner(container || document.querySelector('[data-widget="reading"]'));
  if (!el) return;

  const lists = state.readingLists || [];
  if (!lists.length) {
    el.innerHTML = `<div class="widget-label"><span class="dot"></span>Reading progress${_wGear('openReadingEditor()','Edit reading lists')}</div>
      <div style="font-size:12px;color:var(--muted);margin-top:8px">No reading lists yet. Use the gear to create one.</div>`;
    return;
  }

  // Active list
  let activeList = lists.find(l=>l.id===state.activeReadingListId) || lists[0];

  // Active exam within list
  const exams = activeList.exams || [];
  let activeExam = exams.find(e=>e.id===state.activeExamId) || exams[0] || null;

  // Progress for active exam
  let total=0, done=0;
  if (activeExam) {
    activeExam.units?.forEach(u=>{ total+=u.chapters?.length||0; done+=u.chapters?.filter(c=>c.done).length||0; });
  }
  const pct = total ? Math.round(done/total*100) : 0;

  // Overall progress across all lists
  let allTotal=0, allDone=0;
  lists.forEach(l=>l.exams?.forEach(ex=>ex.units?.forEach(u=>{ allTotal+=u.chapters?.length||0; allDone+=u.chapters?.filter(c=>c.done).length||0; })));

  el.innerHTML = `
    <div class="widget-label"><span class="dot"></span>Reading progress${_wGear('openReadingEditor()','Edit reading lists')}</div>
    <div style="display:flex;gap:6px;margin-bottom:8px;align-items:center">
      <select onchange="state.activeReadingListId=this.value;state.activeExamId=null;saveState();renderReadingWidget()" style="flex:1;background:var(--surface2);border:0.5px solid var(--border2);border-radius:6px;padding:5px 8px;color:var(--text);font-size:11px;outline:none;cursor:pointer">
        ${lists.map(l=>`<option value="${l.id}" ${l.id===activeList.id?'selected':''}>${l.name}</option>`).join('')}
      </select>
    </div>
    ${exams.length > 1 ? `<select onchange="state.activeExamId=this.value;saveState();renderReadingWidget()" style="width:100%;margin-bottom:8px;background:var(--surface2);border:0.5px solid var(--border2);border-radius:6px;padding:5px 8px;color:var(--text);font-size:11px;outline:none;cursor:pointer">
      ${exams.map(e=>`<option value="${e.id}" ${activeExam&&e.id===activeExam.id?'selected':''}>${e.name}</option>`).join('')}
    </select>` : activeExam ? `<div style="font-size:11px;color:var(--text2);margin-bottom:6px;font-weight:500">${activeExam.name}</div>` : ''}
    <div class="prog-bar-wrap"><div class="prog-bar-fill" style="width:${pct}%"></div></div>
    <div class="prog-stat"><b>${done}</b> of ${total} &mdash; <b>${pct}%</b>${allTotal!==total?` &nbsp;·&nbsp; All: <b>${allDone}/${allTotal}</b>`:''}</div>
    <div style="overflow-y:auto;max-height:calc(100% - 120px)">
      ${activeExam ? activeExam.units?.map(u=>{
        const ud=u.chapters?.filter(c=>c.done).length||0;
        return `<div class="unit-block">
          <div class="unit-hdr" onclick="toggleUnitHdr(this)">
            <div class="unit-hdr-name">${u.name}</div>
            <div class="unit-hdr-right"><span class="unit-prog-mini">${ud}/${u.chapters?.length||0}</span><span class="unit-chev">▾</span></div>
          </div>
          <div class="unit-chapters">
            ${u.chapters?.map(ch=>`
              <div class="ch-item" onclick="toggleChapter('${activeList.id}','${activeExam.id}','${u.id}','${ch.id}')">
                <div class="ch-check ${ch.done?'done':''}"></div>
                <div class="ch-label ${ch.done?'done':''}">${ch.label}</div>
              </div>`).join('')||''}
          </div>
        </div>`;
      }).join('')||'' : '<div style="font-size:11px;color:var(--muted)">No exams in this list.</div>'}
    </div>`;
}

function selectReadingExam(id) { state.activeExamId=id; saveState(); renderReadingWidget(); }
function toggleUnitHdr(hdr) {
  const chaps=hdr.nextElementSibling, chev=hdr.querySelector('.unit-chev'), open=chaps.classList.contains('open');
  chaps.classList.toggle('open',!open); chev.classList.toggle('open',!open);
}

// ── STOCKS ──  (table layout: symbol, name, sparkline, price, change, change %, volume, avg vol, market cap)
function _skSid(s){return s.replace(/[^a-z0-9]/gi,'_');}
function _skName(sym){const p=(typeof PRESET_STOCKS!=='undefined'?PRESET_STOCKS:[]).find(x=>x.sym===sym);return p?p.name:'';}
function _skBig(v,d){
  if(v==null||isNaN(v))return '--';
  const a=Math.abs(v);
  if(a>=1e12)return (v/1e12).toFixed(d)+'T';
  if(a>=1e9)return (v/1e9).toFixed(d)+'B';
  if(a>=1e6)return (v/1e6).toFixed(d)+'M';
  if(a>=1e3)return (v/1e3).toFixed(d)+'K';
  return String(Math.round(v));
}
// Mini area sparkline: line + faded fill, dotted line at previous close (like the reference table)
function _skSpark(arr,prev,pos,sid){
  if(!Array.isArray(arr)||arr.length<2)return '';
  const w=64,h=24,pad=2;
  const vals=arr.filter(v=>v!=null&&!isNaN(v));
  if(vals.length<2)return '';
  let lo=Math.min(...vals),hi=Math.max(...vals);
  if(prev!=null){lo=Math.min(lo,prev);hi=Math.max(hi,prev);}
  const rng=(hi-lo)||1;
  const X=i=>(i/(vals.length-1))*w;
  const Y=v=>pad+(1-(v-lo)/rng)*(h-pad*2);
  const pts=vals.map((v,i)=>`${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
  const col=pos?'#22c55e':'#ef4444';
  const last=vals[vals.length-1];
  const base=prev!=null?`<line x1="0" x2="${w}" y1="${Y(prev).toFixed(1)}" y2="${Y(prev).toFixed(1)}" stroke="${col}" stroke-opacity=".5" stroke-dasharray="1.5 2.5"/>`:'';
  return `<svg class="sk-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="skg-${sid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".45"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${base}
    <polygon points="0,${h} ${pts.join(' ')} ${w},${h}" fill="url(#skg-${sid})"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="1.3" stroke-linejoin="round"/>
    <circle cx="${w}" cy="${Y(last).toFixed(1)}" r="1.8" fill="${col}"/>
  </svg>`;
}

function renderStocksWidget(el) {
  el=_wInner(el);
  const syms=state.selectedStocks||['SPY','QQQ','DIA','IWM','GLD','TLT'];
  el.innerHTML=`
    <div class="widget-label"><span class="dot"></span>Stocks &amp; ETFs${_wGear('openStocksEditor()','Edit watchlist')}</div>
    <div class="stocks-wrap">
      <div class="stocks-scroll" id="stocks-list">
        <table class="stocks-table">
          <thead><tr>
            <th class="l">Symbol</th><th class="l">Name</th><th class="sp"></th>
            <th>Price</th><th>Change</th><th>Change %</th><th>Volume</th><th>Avg Vol (3M)</th><th>Market Cap</th>
          </tr></thead>
          <tbody>
          ${syms.map(s=>`<tr id="sr-${_skSid(s)}">
            <td class="sk-sym">${s}</td>
            <td class="sk-name">${escHtml(_skName(s)||'')}</td>
            <td class="sk-spark"></td>
            <td class="sk-price">--</td><td class="sk-chg">--</td><td class="sk-pct">--</td>
            <td class="sk-vol">--</td><td class="sk-avg">--</td><td class="sk-cap">--</td>
          </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="stock-ts" id="stock-ts">Loading...</div>
    </div>`;
  _loadStocks();
}
async function _loadStocks() {
  const syms=state.selectedStocks||['SPY','QQQ','DIA','IWM','GLD','TLT'];
  const results=await Promise.all(syms.map(s=>fetchQuote(s)));
  results.forEach(r=>{
    if(!r||r.error||!r.sym)return;
    const sid=_skSid(r.sym);
    const row=document.getElementById(`sr-${sid}`);if(!row)return;
    const q=(c)=>row.querySelector('.'+c);
    const chg=r.price-r.prev,pct=r.prev?chg/r.prev*100:0,pos=chg>=0;
    const cls=pos?'pos':'neg',sign=pos?'+':'';
    const nm=r.name||r.shortName||r.longName||_skName(r.sym);
    if(nm)q('sk-name').textContent=nm;
    q('sk-price').textContent=r.price.toFixed(2);
    const c=q('sk-chg');c.textContent=`${sign}${chg.toFixed(2)}`;c.className=`sk-chg ${cls}`;
    const p=q('sk-pct');p.textContent=`${sign}${pct.toFixed(2)}%`;p.className=`sk-pct ${cls}`;
    // Optional fields — filled in when the Worker's /quote response includes them
    const vol=r.volume??r.regularMarketVolume;
    const avg=r.avgVolume??r.avgVol??r.averageDailyVolume3Month;
    const cap=r.marketCap;
    q('sk-vol').textContent=vol!=null?_skBig(vol,3):'--';
    q('sk-avg').textContent=avg!=null?_skBig(avg,3):'--';
    q('sk-cap').textContent=cap!=null?_skBig(cap,2):'--';
    const spark=r.spark||r.sparkline||r.closes||r.history;
    q('sk-spark').innerHTML=_skSpark(spark,r.prev,pos,sid);
  });
  const ts=document.getElementById('stock-ts');
  if(ts)ts.textContent='Updated '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+' · 15min delay';
}
setInterval(()=>{ if(!document.hidden) _loadStocks(); },900000);

// ── CALENDAR WIDGET ──
// Month, 3-day and 7-day views in a dark, colourful style.
// The day views cover all 24 hours but only show a window of N hours at a time (N is a setting).
// The window follows the clock (it moves to the next block as the day goes on) until you move it yourself;
// "Today" hands control back to the clock. Default view and hours are saved in state.calSettings.
const _CAL_COLORS = ['#6a5bb0', '#13b3ca', '#3b4ef2', '#f93c7e', '#f39a47'];
const _CAL_VIEWS = [{ id: 'month', label: 'Month' }, { id: '3day', label: '3 Day' }, { id: '7day', label: '7 Day' }];
const _CAL_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const _CAL_MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let _cal2 = { view: null, offset: 0, startHour: null, manual: false, pop: false, gen: 0, wheelAt: 0 };

// Several calendars: the list comes from Outlook (fetchOutlookCalendars). Which ones are shown is saved in
// state.calSettings.hidden (ids switched off, so a calendar added later shows up by default) and each one's
// colour in state.calSettings.colors. With more than one calendar, events are coloured by calendar.
const _CAL_PALETTE = [..._CAL_COLORS, '#2fa36b', '#d6a21e', '#9a6bd1', '#e0574f'];
let _cal2Cals = { list: [], multi: false, sig: '' };   // list = [{ id, name, color, isDefault }]

function _calSet() {
  const s = state.calSettings = state.calSettings || {};
  if (!_CAL_VIEWS.some(v => v.id === s.defaultView)) s.defaultView = '7day';
  s.hours = _clamp(Math.round(Number(s.hours) || 8), 2, 24);
  if (!Array.isArray(s.hidden)) s.hidden = [];
  if (!s.colors || typeof s.colors !== 'object' || Array.isArray(s.colors)) s.colors = {};
  return s;
}

// First time a calendar is seen it gets a colour (Outlook's own if it has one, else the next unused palette
// colour) and that colour is saved, so it stays the same on every device and when the list changes.
function _calAssignColors(cals) {
  const s = _calSet();
  const used = new Set(Object.values(s.colors));
  let changed = false;
  cals.forEach(c => {
    if (s.colors[c.id]) return;
    let col = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : null;
    if (!col) col = _CAL_PALETTE.find(x => !used.has(x)) || _CAL_PALETTE[Object.keys(s.colors).length % _CAL_PALETTE.length];
    s.colors[c.id] = col; used.add(col); changed = true;
  });
  if (changed) saveState();
}

// Which calendars to read: { ids } = visible calendar ids, or { ids: null } = default calendar only
// (calendar list unavailable, e.g. the Worker has not been updated yet).
async function _calSources() {
  const cals = await fetchOutlookCalendars();
  if (!cals) { _cal2Cals = { list: [], multi: false, sig: '' }; return { ids: null }; }
  _calAssignColors(cals);
  _cal2Cals = { list: cals, multi: cals.length > 1, sig: cals.map(c => c.id + '\u0001' + c.name).join('\u0002') };
  const hidden = new Set(_calSet().hidden);
  return { ids: cals.filter(c => !hidden.has(c.id)).map(c => c.id) };
}
function _calSod(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function _calAdd(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function _calEnd(e) { return e.end > e.start ? e.end : new Date(e.start.getTime() + 30 * 60000); }
function _cal2T(d) { const h = d.getHours(), m = d.getMinutes(); return ((h % 12) || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + (h < 12 ? 'AM' : 'PM'); }
function _cal2H(h) { return ((h % 12) || 12) + ' ' + ((h % 24) < 12 ? 'AM' : 'PM'); }
function _cal2Color(e) {
  const cc = _cal2Cals.multi && e.cal && state.calSettings && state.calSettings.colors && state.calSettings.colors[e.cal];
  if (cc) return cc;
  let h = 0; const s = String(e.title || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return _CAL_COLORS[h % _CAL_COLORS.length];
}
// Every day an event touches (all-day events end on the morning after their last day)
function _calEventDays(ev) {
  const out = []; let d = _calSod(ev.start);
  const end = ev.allDay ? ev.end : _calEnd(ev);
  do { out.push(d); d = _calAdd(d, 1); } while (d < end && out.length < 62);
  return out;
}

// The hour window: { s: first hour, e: last hour (exclusive), N }
function _calWin() {
  const N = _calSet().hours;
  let s = _cal2.startHour;
  if (!_cal2.manual || s == null) {
    const now = new Date();
    s = Math.floor((now.getHours() + now.getMinutes() / 60) / N) * N;
  }
  s = _clamp(s, 0, 24 - N);
  return { s, e: s + N, N };
}

function _calRange() {
  const today = _calSod(new Date());
  if (_cal2.view === 'month') {
    const first = new Date(today.getFullYear(), today.getMonth() + _cal2.offset, 1);
    const lead = (first.getDay() + 6) % 7;                       // weeks start on Monday
    const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const weeks = Math.ceil((lead + dim) / 7);
    const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
    return { v: 'month', first, weeks, gridStart, gridEnd: _calAdd(gridStart, weeks * 7) };
  }
  const n = _cal2.view === '3day' ? 3 : 7;
  const start = _calAdd(today, _cal2.offset * n);                // rolling: starts today, steps by 3 / 7 days
  return { v: _cal2.view, n, start, end: _calAdd(start, n) };
}

function _cal2Title(R) {
  if (R.v === 'month') return `${_CAL_MO[R.first.getMonth()]} ${R.first.getFullYear()}`;
  const last = _calAdd(R.start, R.n - 1), sm = _CAL_MO[R.start.getMonth()].slice(0, 3), lm = _CAL_MO[last.getMonth()].slice(0, 3);
  return `${sm} ${R.start.getDate()} – ${sm === lm ? '' : lm + ' '}${last.getDate()}, ${last.getFullYear()}`;
}

// "Calendars" section of the settings popover: show/hide and colour for each calendar
function _cal2CalsPopHTML() {
  if (!_cal2Cals.multi) return '';
  const s = _calSet(), hidden = new Set(s.hidden);
  return `<div class="cal2-pop-l">Calendars</div>
    <div class="cal2-cals">${_cal2Cals.list.map(c => `<div class="cal2-calrow">
      <input type="checkbox" data-cid="${escHtml(c.id)}" ${hidden.has(c.id) ? '' : 'checked'} onchange="cal2ToggleCal(this.dataset.cid)" aria-label="Show ${escHtml(c.name)}"/>
      <span class="cal2-calname" title="${escHtml(c.name)}">${escHtml(c.name)}</span>
      <input type="color" data-cid="${escHtml(c.id)}" value="${escHtml(s.colors[c.id] || '#6a5bb0')}" onchange="cal2SetCalColor(this.dataset.cid,this.value)" aria-label="Colour for ${escHtml(c.name)}"/>
    </div>`).join('')}</div>`;
}

// Chips under the title: colour key and quick show/hide (only when there is more than one calendar)
function _cal2Legend(root) {
  const el = root.querySelector('#cal2-legend');
  if (!el) return;
  if (!_cal2Cals.multi) { el.innerHTML = ''; return; }
  const s = _calSet(), hidden = new Set(s.hidden);
  el.innerHTML = _cal2Cals.list.map(c => `<button type="button" class="cal2-chip${hidden.has(c.id) ? ' off' : ''}" data-cid="${escHtml(c.id)}" onclick="cal2ToggleCal(this.dataset.cid)" title="${hidden.has(c.id) ? 'Show' : 'Hide'} ${escHtml(c.name)}"><i style="background:${escHtml(s.colors[c.id] || '#6a5bb0')}"></i>${escHtml(c.name)}</button>`).join('');
}

function _cal2PopHTML() {
  const s = _calSet();
  return `<div class="cal2-pop-t">Calendar settings</div>
    <div class="cal2-pop-l">Default view (opens with this)</div>
    <div class="cal2-pills">${_CAL_VIEWS.map(v => `<button class="cal2-pill${s.defaultView === v.id ? ' on' : ''}" onclick="cal2SetDefault('${v.id}')">${v.label}</button>`).join('')}</div>
    <div class="cal2-pop-l">Hours shown at once (2 to 24)</div>
    <div class="cal2-hrset"><input type="number" min="2" max="24" value="${s.hours}" onchange="cal2SetHours(this.value)"/>
      ${[4, 6, 8, 12, 24].map(n => `<button class="cal2-nb txt${s.hours === n ? ' on' : ''}" onclick="cal2SetHours(${n})">${n}</button>`).join('')}</div>
    ${_cal2CalsPopHTML()}
    <div class="cal2-pop-l">Outlook account</div>
    <button class="cal2-pill" onclick="if(confirm('Disconnect Outlook from this board?'))disconnectOutlook()">Disconnect Outlook</button>
    <button class="cal2-pill on" style="margin-top:12px" onclick="cal2Settings()">Done</button>`;
}

async function renderScheduleMini(el) {
  el = _wInner(el);
  if (!el) return;
  const connected = await checkOutlook();
  if (!connected) {
    el.innerHTML = `<div class="cal2-wrap"><div class="cal2-conn"><div class="cal2-conn-t">Calendar</div>
      <div class="cal2-conn-s">Connect your Outlook calendar. It stays connected once linked.</div>
      <button class="cal2-pill on" onclick="connectOutlook()">Connect Outlook →</button></div></div>`;
    return;
  }
  if (_cal2.view == null) _cal2.view = _calSet().defaultView;
  const gear = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="2.8"/><path d="M10 2v2.2M10 15.8V18M2 10h2.2M15.8 10H18M4.3 4.3l1.6 1.6M14.1 14.1l1.6 1.6M4.3 15.7l1.6-1.6M14.1 5.9l1.6-1.6"/></svg>';
  el.innerHTML = `<div class="cal2-wrap"><div class="cal2">
    <div class="cal2-main">
      <div class="cal2-head">
        <div class="cal2-title" id="cal2-title"></div>
        <div class="cal2-ctl">
          <div class="cal2-hwin" id="cal2-hwin"><button class="cal2-nb" onclick="cal2Hour(-1)" title="Earlier hours">▲</button><span></span><button class="cal2-nb" onclick="cal2Hour(1)" title="Later hours">▼</button></div>
          <div class="cal2-nav"><button class="cal2-nb" onclick="cal2Nav(-1)">‹</button><button class="cal2-nb txt" onclick="cal2Today()">Today</button><button class="cal2-nb" onclick="cal2Nav(1)">›</button></div>
          <div class="cal2-pills">${_CAL_VIEWS.map(v => `<button class="cal2-pill" data-v="${v.id}" onclick="cal2SetView('${v.id}')">${v.label}</button>`).join('')}</div>
          <button class="cal2-nb cal2-gear" onclick="cal2Settings()" title="Calendar settings">${gear}</button>
          <div class="cal2-pop" id="cal2-pop" style="display:${_cal2.pop ? 'block' : 'none'}">${_cal2PopHTML()}</div>
        </div>
      </div>
      <div class="cal2-legend" id="cal2-legend"></div>
      <div class="cal2-body" id="cal2-body"><div class="cal2-msg">Loading...</div></div>
    </div>
    <div class="cal2-side" id="cal2-side"></div>
  </div></div>`;
  _cal2Draw();
}

async function _cal2Draw() {
  _cal2CloseDetail();
  const root = document.querySelector('.cal2');
  if (!root) return;
  const gen = ++_cal2.gen;
  const R = _calRange(), W = _calWin();
  const from = R.v === 'month' ? R.gridStart : R.start, to = R.v === 'month' ? R.gridEnd : R.end;
  const prevSig = _cal2Cals.sig;
  const src = await _calSources();
  // ids = null: calendar list unavailable, read the default calendar like before. ids = []: every calendar is switched off.
  const [events, gym] = await Promise.all([
    src.ids && !src.ids.length ? [] : fetchOutlookRange(from, to, false, src.ids),
    fetchGym(_gymKey(from), _gymKey(_calAdd(to, -1))).catch(() => null),
  ]);
  _cal2Gym = gym && (gym.configured || Object.keys((state.gym && state.gym.manual) || {}).length) ? gym : null;
  if (gen !== _cal2.gen || !document.body.contains(root)) return;
  if (_outlookConnected === false) { refreshScheduleWidget(); return; }
  if (_cal2Cals.sig !== prevSig) _cal2PopRefresh();      // the calendar list just loaded or changed
  _cal2Legend(root);
  root.querySelector('#cal2-title').textContent = _cal2Title(R);
  root.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === _cal2.view));
  const hw = root.querySelector('#cal2-hwin');
  if (hw) { hw.style.display = R.v === 'month' ? 'none' : 'flex'; hw.querySelector('span').textContent = `${_cal2H(W.s)} – ${_cal2H(W.e)}`; }
  const body = root.querySelector('#cal2-body');
  body.innerHTML = R.v === 'month' ? _cal2Month(R, events) : _cal2TimeGrid(R, events, W);
  const main = body.querySelector('.cal2-tgmain');
  if (main) main.addEventListener('wheel', ev => {
    ev.preventDefault();
    const t = Date.now();
    if (t - _cal2.wheelAt < 220) return;
    _cal2.wheelAt = t;
    cal2Hour(ev.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  _cal2Side(root);
}

const _GYM_ICON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6v8M13.5 6v8M3.5 8v4M16.5 8v4M6.5 10h7"/></svg>';
let _cal2Gym = null;                       // gym data for the range on screen (null = unavailable)
function _cal2GymMark(d) {
  if (!_cal2Gym || !_gymDay(_gymKey(d), _cal2Gym).gym) return '';
  return `<span class="cal2-gym" title="Gym day">${_GYM_ICON}</span>`;
}
function _cal2Month(R, events) {
  const today = _calSod(new Date()).toDateString();
  const by = {};
  events.forEach(ev => _calEventDays(ev).forEach(d => { (by[d.toDateString()] = by[d.toDateString()] || []).push(ev); }));
  const cap = R.weeks >= 6 ? 2 : 3;
  let cells = '';
  for (let i = 0; i < R.weeks * 7; i++) {
    const d = _calAdd(R.gridStart, i), dow = d.getDay();
    const evs = (by[d.toDateString()] || []).sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
    const cls = ['cal2-cell'];
    if (d.getMonth() !== R.first.getMonth()) cls.push('out');
    if (dow === 0 || dow === 6) cls.push('we');
    if (d.toDateString() === today) cls.push('today');
    cells += `<div class="${cls.join(' ')}">${evs.slice(0, cap).map(e => `<div class="cal2-pl" data-eid="${_cal2Key(e)}" style="background:${_cal2Color(e)}" title="${escHtml(e.title)}">${escHtml(e.title)}</div>`).join('')}${evs.length > cap ? `<div class="cal2-pmore">+${evs.length - cap} more</div>` : ''}<div class="cal2-cn">${d.getDate()}</div>${_cal2GymMark(d)}</div>`;
  }
  const head = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((n, i) => `<div class="${i > 4 ? 'we' : ''}">${n}</div>`).join('');
  return `<div class="cal2-mh">${head}</div><div class="cal2-mg" style="grid-template-rows:repeat(${R.weeks},minmax(0,1fr))">${cells}</div>`;
}

function _cal2TimeGrid(R, events, W) {
  const D = R.n, total = W.N * 3600000, now = new Date(), todayStr = now.toDateString();
  const days = Array.from({ length: D }, (_, i) => _calAdd(R.start, i));
  const cols = `grid-template-columns:48px repeat(${D},minmax(0,1fr)) 14px`;
  const head = `<div class="cal2-tgrow" style="${cols}"><div></div>${days.map(d => `<div class="cal2-dh${d.toDateString() === todayStr ? ' today' : ''}"><span>${_CAL_WD[d.getDay()]}</span><b>${d.getDate()}</b>${_cal2GymMark(d)}</div>`).join('')}<div></div></div>`;

  const adByDay = days.map(d => events.filter(e => e.allDay && _calEventDays(e).some(x => x.toDateString() === d.toDateString())));
  const ad = adByDay.some(a => a.length)
    ? `<div class="cal2-tgrow cal2-ad" style="${cols}"><div class="cal2-adl">All day</div>${adByDay.map(a => `<div class="cal2-adc">${a.map(e => `<div class="cal2-pl" data-eid="${_cal2Key(e)}" style="background:${_cal2Color(e)}" title="${escHtml(e.title)}">${escHtml(e.title)}</div>`).join('')}</div>`).join('')}<div></div></div>`
    : '';

  const hrs = `<div class="cal2-hrs">${Array.from({ length: W.N }, (_, i) => `<span style="top:calc(${(i * 100 / W.N).toFixed(3)}% + 2px)">${_cal2H(W.s + i)}</span>`).join('')}</div>`;

  const colsHTML = days.map(d => {
    const dayStart = d, dayEnd = _calAdd(d, 1);
    const wS = new Date(d.getFullYear(), d.getMonth(), d.getDate(), W.s);
    const wE = new Date(d.getFullYear(), d.getMonth(), d.getDate(), W.e);
    const timed = events.filter(e => !e.allDay && e.start < dayEnd && _calEnd(e) > dayStart).sort((a, b) => a.start - b.start);
    const before = timed.filter(e => _calEnd(e) <= wS).length;
    const after = timed.filter(e => e.start >= wE).length;
    const vis = timed.filter(e => _calEnd(e) > wS && e.start < wE);
    const laneEnd = [], placed = [];
    vis.forEach(e => {
      const s = Math.max(e.start, wS);
      let i = laneEnd.findIndex(t => t <= s);
      if (i < 0) { i = laneEnd.length; laneEnd.push(0); }
      laneEnd[i] = Math.min(_calEnd(e), wE);
      placed.push({ e, lane: i });
    });
    const L = Math.max(1, laneEnd.length);
    const blocks = placed.map(({ e, lane }) => {
      const s = Math.max(e.start, wS), en = Math.min(_calEnd(e), wE);
      const top = (s - wS) / total * 100, h = Math.max(4, (en - s) / total * 100);
      return `<div class="cal2-ev" data-eid="${_cal2Key(e)}" style="top:${top.toFixed(3)}%;height:${h.toFixed(3)}%;left:${(lane / L * 100).toFixed(2)}%;width:calc(${(100 / L).toFixed(2)}% - 3px);background:${_cal2Color(e)}" title="${escHtml(e.title)} · ${_cal2T(e.start)} – ${_cal2T(_calEnd(e))}">
        <div class="cal2-ev-t">${escHtml(e.title)}</div><div class="cal2-ev-s">${_cal2T(e.start)} – ${_cal2T(_calEnd(e))}</div></div>`;
    }).join('');
    const nowLine = (d.toDateString() === todayStr && now >= wS && now < wE) ? `<i class="cal2-now" style="top:${((now - wS) / total * 100).toFixed(3)}%"></i>` : '';
    return `<div class="cal2-col" style="background-size:100% ${(100 / W.N).toFixed(4)}%">${before ? `<span class="cal2-more up">▲ ${before}</span>` : ''}${blocks}${nowLine}${after ? `<span class="cal2-more dn">▼ ${after}</span>` : ''}</div>`;
  }).join('');

  const rail = `<div class="cal2-rail">${Array.from({ length: 24 }, (_, h) => `<i class="${h >= W.s && h < W.e ? 'on' : ''}" onclick="cal2Jump(${h})" title="${_cal2H(h)}"></i>`).join('')}</div>`;
  return `<div class="cal2-tg">${head}${ad}<div class="cal2-tgrow cal2-tgmain" style="${cols}">${hrs}${colsHTML}${rail}</div></div>`;
}

// Right-hand list of the next events, as colour cards
async function _cal2Side(root) {
  const side = root.querySelector('#cal2-side');
  if (!side) return;
  const now = new Date(), from = _calSod(now);
  const src = await _calSources();
  const evs = (src.ids && !src.ids.length ? [] : await fetchOutlookRange(from, _calAdd(from, 45), false, src.ids))
    .filter(e => _calEnd(e) > now || (e.allDay && e.end > now))
    .sort((a, b) => a.start - b.start).slice(0, 5);
  if (!document.body.contains(root)) return;
  side.innerHTML = evs.length ? evs.map(e => `<div class="cal2-card" data-eid="${_cal2Key(e)}" style="background:${_cal2Color(e)}">
      <div class="cal2-card-top"><span class="cal2-card-d">${e.start.getDate()}</span><span class="cal2-card-n">${escHtml(e.title)}</span></div>
      <div class="cal2-card-date">${e.start.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
      <div class="cal2-card-time">${e.allDay ? 'All day' : _cal2T(e.start)}${e.sub ? ' : ' + escHtml(e.sub) : ''}</div>
    </div>`).join('') : '<div class="cal2-msg">No upcoming events.</div>';
}

// ── calendar controls ──
function cal2SetView(v) { _cal2.view = v; _cal2.offset = 0; _cal2Draw(); }
function cal2Nav(dir) { _cal2.offset += dir; _cal2Draw(); }
function cal2Today() { _cal2.offset = 0; _cal2.manual = false; _cal2.startHour = null; _cal2Draw(); }
function cal2Hour(dir) {
  const W = _calWin();
  _cal2.startHour = _clamp(W.s + dir * W.N, 0, 24 - W.N);
  _cal2.manual = true;
  _cal2Draw();
}
function cal2Jump(h) {
  const N = _calSet().hours;
  _cal2.startHour = _clamp(Math.round(h - N / 2), 0, 24 - N);
  _cal2.manual = true;
  _cal2Draw();
}
function _cal2PopRefresh() { const p = document.getElementById('cal2-pop'); if (p) p.innerHTML = _cal2PopHTML(); }
function cal2Settings() {
  _cal2.pop = !_cal2.pop;
  const p = document.getElementById('cal2-pop');
  if (p) { p.style.display = _cal2.pop ? 'block' : 'none'; p.innerHTML = _cal2PopHTML(); }
}
function cal2ToggleCal(id) {
  const s = _calSet(), i = s.hidden.indexOf(id);
  if (i >= 0) s.hidden.splice(i, 1); else s.hidden.push(id);
  saveState(); _cal2PopRefresh(); _cal2Draw();
}
function cal2SetCalColor(id, hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  _calSet().colors[id] = hex;
  saveState(); _cal2Draw();                // the legend and events pick the colour up; the popover stays as it is
}
function cal2SetDefault(v) { _calSet().defaultView = v; saveState(); _cal2PopRefresh(); }
function cal2SetHours(n) {
  _calSet().hours = Number(n);
  _calSet();                      // clamps to 2..24
  _cal2.manual = false; _cal2.startHour = null;
  saveState(); _cal2PopRefresh(); _cal2Draw();
}
// Called every minute: moves the hour window along with the clock and refreshes the now line
function cal2Tick() { if (document.querySelector('.cal2')) _cal2Draw(); }


// ── event detail popover: click any event to see it next to where you clicked ──
const _cal2Ev = [];
function _cal2Key(e) { let i = _cal2Ev.indexOf(e); if (i < 0) { i = _cal2Ev.length; _cal2Ev.push(e); if (_cal2Ev.length > 800) _cal2Ev.splice(0, 400); } return _cal2Ev.indexOf(e); }
function _cal2CloseDetail() { const p = document.getElementById('cal2-detail'); if (p) p.remove(); }
function _cal2ShowDetail(e, target) {
  _cal2CloseDetail();
  const c = _cal2Color(e), end = _calEnd(e);
  const calObj = _cal2Cals.multi && e.cal ? _cal2Cals.list.find(x => x.id === e.cal) : null;
  const calName = calObj ? calObj.name : '';
  const dateStr = x => x.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const multi = e.start.toDateString() !== end.toDateString();
  let when;
  if (e.allDay) {
    const last = new Date(e.end.getTime() - 1);
    when = last.toDateString() !== e.start.toDateString() ? `${dateStr(e.start)} → ${dateStr(last)}` : dateStr(e.start);
  } else when = multi ? `${dateStr(e.start)} ${_cal2T(e.start)}<br>→ ${dateStr(end)} ${_cal2T(end)}` : dateStr(e.start);
  let dur = '';
  if (!e.allDay) { const m = Math.round((end - e.start) / 60000); dur = m >= 60 ? `${Math.floor(m / 60)} hr${Math.floor(m / 60) > 1 ? 's' : ''}${m % 60 ? ' ' + m % 60 + ' min' : ''}` : m + ' min'; }
  const p = document.createElement('div');
  p.id = 'cal2-detail';
  p.innerHTML = `<div class="cal2-dt-bar" style="background:${c}"></div>
    <button class="cal2-dt-x" onclick="_cal2CloseDetail()" aria-label="Close">✕</button>
    <div class="cal2-dt-title">${escHtml(e.title || '(No title)')}</div>
    ${calName ? `<div class="cal2-dt-row cal2-dt-cal"><i style="background:${c}"></i>${escHtml(calName)}</div>` : ''}
    <div class="cal2-dt-row">${when}</div>
    <div class="cal2-dt-row">${e.allDay ? 'All day' : `${_cal2T(e.start)} – ${_cal2T(end)}${dur ? ' · ' + dur : ''}`}</div>
    ${e.sub ? `<div class="cal2-dt-row cal2-dt-sub">${escHtml(e.sub)}</div>` : ''}`;
  document.body.appendChild(p);
  const r = target.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, m = 8;
  let x = r.right + m; if (x + w > innerWidth - m) x = r.left - w - m;
  if (x < m) x = Math.max(m, Math.min(innerWidth - w - m, r.left));
  let y = r.top; if (y + h > innerHeight - m) y = innerHeight - h - m;
  p.style.left = x + 'px'; p.style.top = Math.max(m, y) + 'px';
}
document.addEventListener('click', ev => {
  const t = ev.target.closest && ev.target.closest('.cal2 [data-eid]');
  if (t) { const e = _cal2Ev[+t.dataset.eid]; if (e) { ev.stopPropagation(); _cal2ShowDetail(e, t); } return; }
  if (!ev.target.closest('#cal2-detail')) _cal2CloseDetail();
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') _cal2CloseDetail(); });

// ── GROCERY STUB ──
function renderGroceryWidget(el) {
  el=_wInner(el);
  el.innerHTML=`<div class="widget-label"><span class="dot"></span>Grocery & Stock <span class="stub-badge">coming soon</span></div>
    <div class="stub-msg">Supabase inventory sync — low-stock alerts from both stores + shopping list PWA.</div>`;
}

// ── MARKET HEAT MAP ──
// Finviz-style treemap. Tile area = approximate market cap, colour = 1-day % change.
// Default view is every company below ("All US"); the chips switch to a single sector.
// Quotes come one symbol at a time through the Worker proxy (fetchQuote), so the universe is the
// ~110 largest US companies rather than all 500. Caps are rounded $B and only drive tile size.
const HM_SECTORS = ['Technology', 'Communication Services', 'Consumer Cyclical', 'Consumer Defensive', 'Financial', 'Healthcare', 'Industrials', 'Energy', 'Utilities', 'Real Estate', 'Basic Materials'];
const HM_SHORT = { 'Communication Services': 'Comm. Services', 'Consumer Cyclical': 'Cons. Cyclical', 'Consumer Defensive': 'Cons. Defensive', 'Basic Materials': 'Materials' };
const HM_UNIVERSE = [
  // [symbol, name, sector, approx market cap $B]
  ['NVDA',"NVIDIA Corporation",'Technology',4300],['MSFT',"Microsoft Corporation",'Technology',3700],['AAPL',"Apple Inc.",'Technology',3500],['AVGO',"Broadcom Inc.",'Technology',1500],
  ['ORCL',"Oracle Corporation",'Technology',700],['PLTR',"Palantir Technologies Inc.",'Technology',400],['AMD',"Advanced Micro Devices, Inc.",'Technology',300],['CSCO',"Cisco Systems, Inc.",'Technology',280],
  ['CRM',"Salesforce, Inc.",'Technology',250],['IBM',"International Business Machines Corporation",'Technology',250],['MU',"Micron Technology, Inc.",'Technology',200],['NOW',"ServiceNow, Inc.",'Technology',190],
  ['INTU',"Intuit Inc.",'Technology',190],['QCOM',"QUALCOMM Incorporated",'Technology',170],['TXN',"Texas Instruments Incorporated",'Technology',170],['LRCX',"Lam Research Corporation",'Technology',170],
  ['AMAT',"Applied Materials, Inc.",'Technology',160],['ACN',"Accenture plc",'Technology',160],['ADBE',"Adobe Inc.",'Technology',150],['ANET',"Arista Networks, Inc.",'Technology',140],
  ['KLAC',"KLA Corporation",'Technology',130],['PANW',"Palo Alto Networks, Inc.",'Technology',130],['ADI',"Analog Devices, Inc.",'Technology',120],['INTC',"Intel Corporation",'Technology',120],
  ['GOOGL',"Alphabet Inc.",'Communication Services',3000],['META',"Meta Platforms, Inc.",'Communication Services',1700],['NFLX',"Netflix, Inc.",'Communication Services',480],
  ['TMUS',"T-Mobile US, Inc.",'Communication Services',260],['DIS',"The Walt Disney Company",'Communication Services',210],['T',"AT&T Inc.",'Communication Services',170],
  ['VZ',"Verizon Communications Inc.",'Communication Services',170],['CMCSA',"Comcast Corporation",'Communication Services',130],
  ['AMZN',"Amazon.com, Inc.",'Consumer Cyclical',2400],['TSLA',"Tesla, Inc.",'Consumer Cyclical',1300],['HD',"The Home Depot, Inc.",'Consumer Cyclical',380],['MCD',"McDonald's Corporation",'Consumer Cyclical',215],
  ['BKNG',"Booking Holdings Inc.",'Consumer Cyclical',170],['TJX',"The TJX Companies, Inc.",'Consumer Cyclical',150],['LOW',"Lowe's Companies, Inc.",'Consumer Cyclical',140],['NKE',"NIKE, Inc.",'Consumer Cyclical',100],
  ['SBUX',"Starbucks Corporation",'Consumer Cyclical',100],['ORLY',"O'Reilly Automotive, Inc.",'Consumer Cyclical',85],['ABNB',"Airbnb, Inc.",'Consumer Cyclical',75],['CMG',"Chipotle Mexican Grill, Inc.",'Consumer Cyclical',70],
  ['GM',"General Motors Company",'Consumer Cyclical',55],['F',"Ford Motor Company",'Consumer Cyclical',50],
  ['WMT',"Walmart Inc.",'Consumer Defensive',800],['COST',"Costco Wholesale Corporation",'Consumer Defensive',420],['PG',"The Procter & Gamble Company",'Consumer Defensive',370],['KO',"The Coca-Cola Company",'Consumer Defensive',300],
  ['PM',"Philip Morris International Inc.",'Consumer Defensive',250],['PEP',"PepsiCo, Inc.",'Consumer Defensive',200],['MO',"Altria Group, Inc.",'Consumer Defensive',100],['MDLZ',"Mondelez International, Inc.",'Consumer Defensive',85],
  ['CL',"Colgate-Palmolive Company",'Consumer Defensive',70],['TGT',"Target Corporation",'Consumer Defensive',45],['KMB',"Kimberly-Clark Corporation",'Consumer Defensive',45],
  ['BRK-B',"Berkshire Hathaway Inc.",'Financial',1050],['JPM',"JPMorgan Chase & Co.",'Financial',800],['V',"Visa Inc.",'Financial',650],['MA',"Mastercard Incorporated",'Financial',520],
  ['BAC',"Bank of America Corporation",'Financial',350],['WFC',"Wells Fargo & Company",'Financial',270],['GS',"The Goldman Sachs Group, Inc.",'Financial',230],['MS',"Morgan Stanley",'Financial',230],
  ['AXP',"American Express Company",'Financial',230],['C',"Citigroup Inc.",'Financial',180],['BLK',"BlackRock, Inc.",'Financial',170],['SCHW',"The Charles Schwab Corporation",'Financial',170],
  ['SPGI',"S&P Global Inc.",'Financial',150],['PGR',"The Progressive Corporation",'Financial',140],['CB',"Chubb Limited",'Financial',110],
  ['LLY',"Eli Lilly and Company",'Healthcare',800],['JNJ',"Johnson & Johnson",'Healthcare',450],['ABBV',"AbbVie Inc.",'Healthcare',380],['UNH',"UnitedHealth Group Incorporated",'Healthcare',300],
  ['MRK',"Merck & Co., Inc.",'Healthcare',250],['ABT',"Abbott Laboratories",'Healthcare',230],['TMO',"Thermo Fisher Scientific Inc.",'Healthcare',200],['ISRG',"Intuitive Surgical, Inc.",'Healthcare',190],
  ['AMGN',"Amgen Inc.",'Healthcare',170],['PFE',"Pfizer Inc.",'Healthcare',150],['DHR',"Danaher Corporation",'Healthcare',150],['GILD',"Gilead Sciences, Inc.",'Healthcare',140],
  ['MDT',"Medtronic plc",'Healthcare',120],['VRTX',"Vertex Pharmaceuticals Incorporated",'Healthcare',110],['BMY',"Bristol-Myers Squibb Company",'Healthcare',100],['CVS',"CVS Health Corporation",'Healthcare',85],
  ['GE',"GE Aerospace",'Industrials',300],['CAT',"Caterpillar Inc.",'Industrials',230],['RTX',"RTX Corporation",'Industrials',220],['GEV',"GE Vernova Inc.",'Industrials',160],
  ['BA',"The Boeing Company",'Industrials',150],['HON',"Honeywell International Inc.",'Industrials',140],['UNP',"Union Pacific Corporation",'Industrials',140],['ETN',"Eaton Corporation plc",'Industrials',140],
  ['DE',"Deere & Company",'Industrials',130],['LMT',"Lockheed Martin Corporation",'Industrials',105],['UPS',"United Parcel Service, Inc.",'Industrials',90],['WM',"Waste Management, Inc.",'Industrials',90],
  ['XOM',"Exxon Mobil Corporation",'Energy',480],['CVX',"Chevron Corporation",'Energy',280],['COP',"ConocoPhillips",'Energy',120],['EOG',"EOG Resources, Inc.",'Energy',65],
  ['SLB',"Schlumberger Limited",'Energy',60],['KMI',"Kinder Morgan, Inc.",'Energy',60],['PSX',"Phillips 66",'Energy',55],['MPC',"Marathon Petroleum Corporation",'Energy',55],['OXY',"Occidental Petroleum Corporation",'Energy',42],
  ['NEE',"NextEra Energy, Inc.",'Utilities',160],['SO',"The Southern Company",'Utilities',100],['CEG',"Constellation Energy Corporation",'Utilities',100],['DUK',"Duke Energy Corporation",'Utilities',95],
  ['AEP',"American Electric Power Company, Inc.",'Utilities',60],['D',"Dominion Energy, Inc.",'Utilities',50],
  ['WELL',"Welltower Inc.",'Real Estate',110],['PLD',"Prologis, Inc.",'Real Estate',100],['AMT',"American Tower Corporation",'Real Estate',95],['EQIX',"Equinix, Inc.",'Real Estate',80],
  ['SPG',"Simon Property Group, Inc.",'Real Estate',60],['O',"Realty Income Corporation",'Real Estate',50],
  ['LIN',"Linde plc",'Basic Materials',200],['SHW',"The Sherwin-Williams Company",'Basic Materials',90],['NEM',"Newmont Corporation",'Basic Materials',90],['ECL',"Ecolab Inc.",'Basic Materials',75],
  ['FCX',"Freeport-McMoRan Inc.",'Basic Materials',65],['APD',"Air Products and Chemicals, Inc.",'Basic Materials',65],
].map(([sym, name, sector, cap]) => ({ sym, name, sector, cap }));

const _hmQ = {};            // sym -> { price, pct }
let _hmStamp = 0, _hmLoading = false, _hmDone = 0, _hmView = null;

function _hmColor(p) {
  if (p == null) return '#2a2e39';
  if (p <= -3) return '#f63538';
  if (p <= -2) return '#bf4045';
  if (p <= -1) return '#8b444e';
  if (p < -0.05) return '#5d4650';
  if (p <= 0.05) return '#414554';
  if (p < 1) return '#3a6b50';
  if (p < 2) return '#2f9e4f';
  if (p < 3) return '#2f9e4f';
  return '#30cc5a';
}
function _hmFmt(p) { return (p >= 0 ? '+' : '') + p.toFixed(2) + '%'; }
// Hover tooltip: full company name, ticker, price and 1-day change. One floating element on <body>
// (position:fixed inside a scaled widget would be offset by the transform).
function _hmTipEl() {
  let t = document.getElementById('hm-tip');
  if (!t) { t = document.createElement('div'); t.id = 'hm-tip'; document.body.appendChild(t); }
  return t;
}
// Fixed 1.5in x 1in card anchored to the hovered tile: centred inside the tile when the tile is big
// enough, otherwise just above it (below it if there is no room above), clamped to the screen.
let _hmTipTile = null;
function _hmTipShow(tile) {
  const c = HM_UNIVERSE.find(x => x.sym === tile.dataset.sym);
  if (!c) return;
  const q = _hmQ[c.sym];
  const t = _hmTipEl();
  t.innerHTML = `<div class="hm-tip-name">${escHtml(c.name)}</div>
    <div class="hm-tip-sub">${escHtml(c.sym)}</div>
    <div class="hm-tip-row"><span class="hm-tip-price">${q ? '$' + q.price.toFixed(2) : 'Loading…'}</span>${q ? `<span class="hm-tip-chg" style="color:${q.pct >= 0 ? '#4ade80' : '#f87171'}">${_hmFmt(q.pct)}</span>` : ''}</div>`;
  t.style.display = 'flex';
  const w = t.offsetWidth, h = t.offsetHeight, gap = 6;
  const r = tile.getBoundingClientRect();
  let x, y;
  if (r.width >= w + 4 && r.height >= h + 4) {
    x = r.left + (r.width - w) / 2;
    y = r.top + (r.height - h) / 2;
  } else {
    x = r.left + (r.width - w) / 2;
    y = r.top - h - gap;
    if (y < 8) y = r.bottom + gap;
  }
  x = Math.min(Math.max(8, x), window.innerWidth - w - 8);
  y = Math.min(Math.max(8, y), window.innerHeight - h - 8);
  t.style.left = x + 'px';
  t.style.top = y + 'px';
  _hmTipTile = tile;
}
function _hmTipHide() { _hmTipTile = null; const t = document.getElementById('hm-tip'); if (t) t.style.display = 'none'; }
document.addEventListener('mousemove', e => {
  const tile = e.target.closest && e.target.closest('.hm-tile');
  if (!tile) { if (_hmTipTile) _hmTipHide(); return; }
  if (tile !== _hmTipTile) _hmTipShow(tile);
});
document.addEventListener('mouseleave', _hmTipHide);
window.addEventListener('blur', _hmTipHide);

// Squarified treemap: items [{v,...}] into the rect; returns [{item,x,y,w,h}]
function _hmTreemap(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((a, i) => a + i.v, 0);
  if (!total || w <= 0 || h <= 0) return out;
  const k = (w * h) / total;
  const nodes = items.map(i => ({ i, a: i.v * k })).sort((a, b) => b.a - a.a);
  let row = [], rx = x, ry = y, rw = w, rh = h;
  const sum = r => r.reduce((a, n) => a + n.a, 0);
  const worst = (r, side) => {
    const s = sum(r), mx = Math.max(...r.map(n => n.a)), mn = Math.min(...r.map(n => n.a));
    return Math.max(side * side * mx / (s * s), (s * s) / (side * side * mn));
  };
  const place = r => {
    const s = sum(r);
    if (rw >= rh) {
      const cw = s / rh; let cy = ry;
      r.forEach(n => { const ch = n.a / cw; out.push({ item: n.i, x: rx, y: cy, w: cw, h: ch }); cy += ch; });
      rx += cw; rw -= cw;
    } else {
      const rhh = s / rw; let cx = rx;
      r.forEach(n => { const cw = n.a / rhh; out.push({ item: n.i, x: cx, y: ry, w: cw, h: rhh }); cx += cw; });
      ry += rhh; rh -= rhh;
    }
  };
  nodes.forEach(n => {
    const side = Math.min(rw, rh);
    if (!row.length || worst([...row, n], side) <= worst(row, side)) row.push(n);
    else { place(row); row = [n]; }
  });
  if (row.length) place(row);
  return out;
}

function _hmTileHTML(c, r) {
  const q = _hmQ[c.sym];
  const w = Math.max(0, r.w - 1), h = Math.max(0, r.h - 1);
  let inner = '';
  if (w >= 22 && h >= 14) {
    const fs = Math.max(7, Math.min(24, Math.min(w / (c.sym.length * 0.66), h * 0.42)));
    inner = `<div class="hm-sym" style="font-size:${fs.toFixed(1)}px">${escHtml(c.sym)}</div>`;
    if (h >= 34 && w >= 40) inner += `<div class="hm-pct" style="font-size:${Math.max(7, fs * 0.62).toFixed(1)}px">${q ? _hmFmt(q.pct) : '--'}</div>`;
  }
  return `<div class="hm-tile" data-sym="${escHtml(c.sym)}" style="left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background:${_hmColor(q ? q.pct : null)}">${inner}</div>`;
}

function _hmLayout(map) {
  const W = map.clientWidth, H = map.clientHeight;
  if (W < 20 || H < 20) return;
  const view = _hmView || state.heatmapView || 'all';
  const cos = HM_UNIVERSE.filter(c => view === 'all' || c.sector === view);
  let html = '';
  if (view === 'all') {
    const groups = HM_SECTORS.map(s => ({ s, v: 0, list: cos.filter(c => c.sector === s) })).filter(g => g.list.length);
    groups.forEach(g => { g.v = g.list.reduce((a, c) => a + c.cap, 0); });
    _hmTreemap(groups, 0, 0, W, H).forEach(sr => {
      const g = sr.item;
      const head = sr.w >= 56 && sr.h >= 40 ? 14 : 0;
      if (head) html += `<div class="hm-shead" style="left:${sr.x.toFixed(1)}px;top:${sr.y.toFixed(1)}px;width:${(sr.w - 1).toFixed(1)}px" onclick="setHeatmapView('${g.s}',event)" title="Open ${g.s}">${escHtml(HM_SHORT[g.s] || g.s)}</div>`;
      _hmTreemap(g.list.map(c => ({ v: c.cap, c })), sr.x, sr.y + head, sr.w, sr.h - head)
        .forEach(r => { html += _hmTileHTML(r.item.c, r); });
    });
  } else {
    _hmTreemap(cos.map(c => ({ v: c.cap, c })), 0, 0, W, H).forEach(r => { html += _hmTileHTML(r.item.c, r); });
  }
  map.innerHTML = html;
}

function _hmRelayoutAll() { document.querySelectorAll('.hm-map').forEach(_hmLayout); }

function _hmPaint(sym) {
  const c = HM_UNIVERSE.find(x => x.sym === sym), q = _hmQ[sym];
  if (!c || !q) return;
  document.querySelectorAll(`.hm-tile[data-sym="${sym}"]`).forEach(t => {
    t.style.background = _hmColor(q.pct);
    const p = t.querySelector('.hm-pct'); if (p) p.textContent = _hmFmt(q.pct);
  });
}

function _hmStatus(txt) { document.querySelectorAll('.hm-status').forEach(e => { e.textContent = txt; }); }

async function _hmLoad(force) {
  if (_hmLoading) return;
  if (!force && Date.now() - _hmStamp < 840000 && Object.keys(_hmQ).length) return;
  _hmLoading = true; _hmDone = 0;
  const syms = [...HM_UNIVERSE].sort((a, b) => b.cap - a.cap).map(c => c.sym);
  let idx = 0, ok = 0;
  const worker = async () => {
    while (idx < syms.length) {
      const s = syms[idx++];
      const r = await fetchQuote(s);
      if (r && r.price && r.prev) { _hmQ[s] = { price: r.price, pct: (r.price - r.prev) / r.prev * 100 }; ok++; _hmPaint(s); }
      _hmDone++;
      if (_hmDone % 6 === 0 || _hmDone === syms.length) _hmStatus(`Loading ${_hmDone}/${syms.length}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  _hmLoading = false;
  if (ok) {
    _hmStamp = Date.now();
    _hmStatus('Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · 1 day · ~15 min delay');
  } else {
    _hmStatus('Could not load quotes');
  }
}

function setHeatmapView(v, e) {
  if (e) e.stopPropagation();
  _hmView = v;
  state.heatmapView = v;
  saveState();
  document.querySelectorAll('.hm-chip').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  _hmRelayoutAll();
}

function renderHeatmapWidget(el) {
  el = _wInner(el);
  if (!el) return;
  const view = _hmView || state.heatmapView || 'all';
  const chip = (v, label) => `<button class="hm-chip${v === view ? ' active' : ''}" data-view="${escHtml(v)}" onclick="setHeatmapView('${v}',event)">${escHtml(label)}</button>`;
  el.innerHTML = `<div class="hm-wrap">
    <div class="widget-label"><span class="dot"></span>Market heat map <span class="hm-status">Loading...</span></div>
    <div class="hm-chips">${chip('all', 'All US')}${HM_SECTORS.map(s => chip(s, HM_SHORT[s] || s)).join('')}</div>
    <div class="hm-map"></div>
    <div class="hm-legend">${[['#f63538', '-3%'], ['#bf4045', '-2%'], ['#8b444e', '-1%'], ['#414554', '0%'], ['#3a6b50', '+1%'], ['#2f9e4f', '+2%'], ['#30cc5a', '+3%']].map(([c, t]) => `<span style="background:${c}">${t}</span>`).join('')}</div>
  </div>`;
  const map = el.querySelector('.hm-map');
  let raf = 0;
  const relayout = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => _hmLayout(map)); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(relayout).observe(map);
  relayout();
  if (Object.keys(_hmQ).length && !_hmLoading) {
    _hmStatus('Updated ' + new Date(_hmStamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · 1 day · ~15 min delay');
  }
  _hmLoad(false);
}
// Quotes are ~15 min delayed anyway, and each refresh is ~110 Worker requests: refresh every 15 min, only while visible
setInterval(() => { if (!document.hidden && document.querySelector('[data-widget="heatmap"]')) _hmLoad(true); }, 900000);

// ── GYM DAYS ──
// A day counts as a gym day when Garmin logged an activity of a counted type, or you marked it yourself.
// state.gym = { goal, types: [garmin typeKeys that count], manual: { 'YYYY-MM-DD': true|false } }  (manual beats Garmin)
const _GYM_TYPES = ['strength_training', 'hiit', 'fitness_equipment', 'indoor_cardio'];
const _gym = { month: null, data: { configured: false, days: {}, error: null }, pop: false, loaded: false };

function _gymSet() {
  const g = state.gym || (state.gym = {});
  g.goal = _clamp(Math.round(Number(g.goal) || 4), 1, 7);
  if (!Array.isArray(g.types)) g.types = [..._GYM_TYPES];
  if (!g.manual || typeof g.manual !== 'object' || Array.isArray(g.manual)) g.manual = {};
  return g;
}
function _gymKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _gymWeekStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); }   // Monday
function _gymAdd(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function _gymTypeName(t) { return t ? t.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : 'Other'; }

function _gymDay(key, data) {
  const g = _gymSet(), acts = (data || _gym.data).days[key] || [];
  const auto = acts.some(a => g.types.includes(a.type));
  const m = g.manual[key];
  const gym = m === true || (m !== false && auto);
  return { gym, auto, manual: m, other: !gym && acts.length > 0, acts };
}
// the grid always shows 6 weeks starting on a Monday
function _gymGridStart(month) { return _gymWeekStart(new Date(month.getFullYear(), month.getMonth(), 1)); }
function _gymRange() {
  const today = new Date(), gs = _gymGridStart(_gym.month);
  const start = gs < _gymAdd(today, -84) ? gs : _gymAdd(today, -84);
  const ge = _gymAdd(gs, 41);
  return [_gymKey(start), _gymKey(ge > today ? ge : today)];
}
function _gymStats() {
  const g = _gymSet(), today = new Date(), ws = _gymWeekStart(today);
  const count = from => { let n = 0; for (let i = 0; i < 7; i++) if (_gymDay(_gymKey(_gymAdd(from, i))).gym) n++; return n; };
  const week = count(ws);
  let streak = week >= g.goal ? 1 : 0;
  for (let w = 1; w <= 11; w++) { if (count(_gymAdd(ws, -7 * w)) >= g.goal) streak++; else break; }
  let last30 = 0;
  for (let i = 0; i < 30; i++) if (_gymDay(_gymKey(_gymAdd(today, -i))).gym) last30++;
  return { week, streak, last30 };
}

function _gymStatus() {
  const d = _gym.data;
  if (!_gym.loaded) return 'Loading…';
  if (d.error === 'key_rejected') return 'Garmin rejected the key. It may have expired; tap days to mark them yourself.';
  if (d.error === 'no_worker' || !d.configured) return 'Garmin isn’t connected. Tap days to mark them yourself.';
  if (d.error) return 'Couldn’t reach Garmin (' + d.error + (d.detail ? ': ' + d.detail : '') + '). Showing what’s saved.';
  return 'Synced from Garmin. Tap a day to correct it.';
}

function _gymPaint(el) {
  const g = _gymSet(), st = _gymStats(), todayKey = _gymKey(new Date());
  const gs = _gymGridStart(_gym.month), mo = _gym.month.getMonth();
  const monthName = _gym.month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = _gymAdd(gs, i), k = _gymKey(d), info = _gymDay(k);
    const cls = ['gym-d', info.gym && 'gym', info.other && 'other', info.manual !== undefined && 'man', k === todayKey && 'today', d.getMonth() !== mo && 'out'].filter(Boolean).join(' ');
    const tip = info.acts.length ? info.acts.map(a => (a.name || _gymTypeName(a.type)) + (a.min ? ' · ' + a.min + ' min' : '')).join('\n') : (info.gym ? 'Marked by you' : '');
    cells += `<button type="button" class="${cls}" title="${escHtml(tip)}" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation();gymToggleDay('${k}')">${d.getDate()}</button>`;
  }
  const seen = [...new Set([..._GYM_TYPES, ...g.types, ...Object.values(_gym.data.days).flat().map(a => a.type).filter(Boolean)])].sort();
  const pop = _gym.pop ? `<div class="gym-pop" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation()">
      <div class="gym-pop-h">Weekly goal</div>
      <div class="gym-goals">${[1, 2, 3, 4, 5, 6, 7].map(n => `<button type="button" class="${g.goal === n ? 'on' : ''}" onclick="gymSetGoal(${n})">${n}</button>`).join('')}</div>
      <div class="gym-pop-h">Counts as a gym day</div>
      <div class="gym-types">${seen.map(t => `<label><input type="checkbox" ${g.types.includes(t) ? 'checked' : ''} onchange="gymToggleType('${t}')"/> ${escHtml(_gymTypeName(t))}</label>`).join('')}</div>
      <button type="button" class="gym-sync" onclick="gymRefresh(true)">Sync from Garmin now</button>
    </div>` : '';
  el.innerHTML = `<div class="widget-label"><span class="dot"></span>Gym days${_wGear('gymPop()', 'Gym settings')}</div>${pop}
    <div class="gym-stats">
      <div><b>${st.week}<small>/${g.goal}</small></b><span>this week</span></div>
      <div><b>${st.streak}</b><span>week streak</span></div>
      <div><b>${st.last30}</b><span>last 30 days</span></div>
    </div>
    <div class="gym-nav"><button type="button" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation();gymMonth(-1)" aria-label="Previous month">‹</button><b>${monthName}</b><button type="button" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation();gymMonth(1)" aria-label="Next month">›</button></div>
    <div class="gym-dow">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div>
    <div class="gym-grid">${cells}</div>
    <div class="gym-foot">${escHtml(_gymStatus())}</div>`;
}

async function renderGymWidget(container, force) {
  const el = _wInner(container || document.querySelector('[data-widget="gym"]'));
  if (!el) return;
  if (!_gym.month) { const n = new Date(); _gym.month = new Date(n.getFullYear(), n.getMonth(), 1); }
  _gymPaint(el);
  const [s, e] = _gymRange();
  const before = JSON.stringify(_gym.data);
  const data = await fetchGym(s, e, force);
  const wasLoaded = _gym.loaded;
  _gym.data = data; _gym.loaded = true;
  if (!wasLoaded || before !== JSON.stringify(data)) _gymPaint(el);
}
function _gymRedraw(force) { document.querySelectorAll('[data-widget="gym"]').forEach(w => renderGymWidget(w, force)); }

function gymMonth(n) { _gym.month = new Date(_gym.month.getFullYear(), _gym.month.getMonth() + n, 1); _gymRedraw(); }
function gymPop() { _gym.pop = !_gym.pop; document.querySelectorAll('[data-widget="gym"]').forEach(w => { const el = _wInner(w); if (el) _gymPaint(el); }); }
function gymRefresh(force) { _gym.pop = false; _gymRedraw(force); }
function gymSetGoal(n) { _gymSet().goal = n; saveState(); _gymRedraw(); }
function gymToggleType(t) {
  const g = _gymSet(), i = g.types.indexOf(t);
  if (i >= 0) g.types.splice(i, 1); else g.types.push(t);
  saveState(); _gymRedraw();
}
// tap = flip the day; flipping back to what Garmin says removes the override
function gymToggleDay(key) {
  const g = _gymSet(), info = _gymDay(key), want = !info.gym;
  if (want === info.auto) delete g.manual[key]; else g.manual[key] = want;
  saveState(); _gymRedraw();
}
