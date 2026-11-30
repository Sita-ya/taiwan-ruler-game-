/* 學生端 */
(function () {
  const C = CONFIG, A = App, $ = A.$, fmt = A.fmt, esc = A.esc;
  const root = $('#app');
  let R = null, N = null;          // 房間代碼、組別
  let S = null, G = null;          // 老師的狀態、本組資料
  let gotState = false, gotGroup = false;
  let unsubs = [];
  let viewCC = null;               // 搜尋站目前看的國家
  let draft = '';                  // 答案輸入框
  let hint = '';
  let joinDraft = '';

  const ses = {
    // 示範模式：每個分頁當作一台平板（用 sessionStorage）；正式模式用 localStorage（重開瀏覽器也能接續）
    st() { return DB.demo ? sessionStorage : localStorage; },
    get() { try { return JSON.parse(this.st().getItem('sgSession')); } catch (e) { return null; } },
    set(v) { try { this.st().setItem('sgSession', JSON.stringify(v)); } catch (e) {} },
    clear() { try { this.st().removeItem('sgSession'); } catch (e) {} }
  };
  const gp = p => `rooms/${R}/groups/${N}` + (p ? '/' + p : '');
  const W = (p, v) => DB.set(gp(p), v);

  DB.onConnection(ok => { $('#conn').className = 'conn ' + (ok ? 'ok' : 'bad'); $('#conn').title = ok ? '已連線' : '連線中斷，重新連線後會自動同步'; });
  A.preload();

  /* ---------- 加入流程 ---------- */
  function showJoin(msg, code) {
    unsub();
    R = null; N = null; S = null; G = null; gotState = gotGroup = false;
    joinDraft = code || joinDraft || (new URLSearchParams(location.search).get('room') || '');
    root.innerHTML = `<div class="center-card join">
      <h1>🎒 世界的尺</h1><h2>背包客生存挑戰</h2>
      ${msg ? `<p class="warn">${esc(msg)}</p>` : ''}
      <p>請輸入老師投影幕上的 4 位數房間代碼</p>
      <input id="code" class="code-input" inputmode="numeric" maxlength="4" value="${esc(joinDraft)}" placeholder="0000">
      <button class="btn primary big" data-act="code">下一步</button></div>`;
  }
  async function stepGroups(code) {
    const st = await DB.get(`rooms/${code}/state`);
    if (!st) { showJoin('找不到這個房間，請再確認代碼', code); return; }
    const groups = (await DB.get(`rooms/${code}/groups`)) || {};
    let h = `<div class="center-card join"><h1>房間 ${esc(code)}</h1><p>請選擇你們是第幾組</p><div class="group-pick">`;
    for (let i = 1; i <= st.groupCount; i++) {
      const u = groups[i] && groups[i].uid;
      const taken = u && u !== DB.uid;
      h += `<button class="btn ${taken ? 'disabled' : 'primary'} big" ${taken ? 'disabled' : ''} data-act="group" data-code="${code}" data-n="${i}">第 ${i} 組${taken ? '<small>已有平板</small>' : (u ? '<small>回到這組</small>' : '')}</button>`;
    }
    h += `</div><button class="btn ghost" data-act="back">換房間代碼</button></div>`;
    root.innerHTML = h;
  }
  async function join(code, n) {
    const existing = await DB.get(`rooms/${code}/groups/${n}/uid`);
    if (existing && existing !== DB.uid) { A.toast('這一組已經有平板加入了，請找老師'); return stepGroups(code); }
    try {
      await DB.update(`rooms/${code}/groups/${n}`, { uid: DB.uid, joined: Date.now() });
    } catch (e) { A.toast('加入失敗，這一組可能已被佔用'); return stepGroups(code); }
    ses.set({ room: code, group: n });
    start(code, n);
  }

  /* ---------- 訂閱 ---------- */
  function unsub() { unsubs.forEach(f => f()); unsubs = []; }
  function start(code, n) {
    unsub();
    R = code; N = n; S = null; G = null; gotState = gotGroup = false;
    unsubs.push(DB.on(`rooms/${R}/state`, v => { S = v; gotState = true; if (!v && gotState) { A.alert('這個房間已經不見了，請重新加入'); ses.clear(); return showJoin(); } render(); }));
    unsubs.push(DB.on(gp(), v => {
      const first = !gotGroup; gotGroup = true; G = v;
      if (!v || v.uid !== DB.uid) {
        const room = R, msg = v && v.uid ? '這一組現在是別台平板在用' : '你已經離開這一組，請重新選擇';
        ses.clear(); showJoin(msg, room);
        stepGroups(room).then(() => A.toast(msg)); return;
      }
      if (first) restoreBackup(v);
      try { localStorage.setItem(`sgBackup_${R}_${N}`, JSON.stringify(v)); } catch (e) {}
      render();
    }));
  }
  /* 雲端資料比平板備份少（例如斷線時寫入失敗）→ 把備份補回去 */
  function restoreBackup(v) {
    let b = null;
    try { b = JSON.parse(localStorage.getItem(`sgBackup_${R}_${N}`)); } catch (e) {}
    if (!b || b.uid !== v.uid) return;
    ['ans', 'r1', 'r2'].forEach(k => { if (b[k] && !v[k]) DB.set(gp(k), b[k]); });
  }

  /* ---------- 繪製 ---------- */
  function stepInfo() { return C.steps[S.step] || { title: '' }; }
  function render() {
    if (!S || !G) return;
    const cc = S.assign && S.assign[N];
    $('#pause').classList.toggle('hidden', !S.paused);
    $('#frozen').classList.toggle('hidden', !(S.frozen && S.frozen[N]) || S.paused);
    // ⏱ 老師開的倒數計時：右上角小碼表；時間到蓋上「時間到！眼睛看老師」幾秒
    const tk = JSON.stringify(S.timer || null), tb = $('#tmrBox');
    if (tb && tb.dataset.k !== tk) { tb.dataset.k = tk; tb.innerHTML = A.timerHTML(S.timer); A.tickTimers(); }
    if (cc) A.setTitleFlagColor(cc);
    const head = `<div class="topbar"><div class="tb-l">${cc ? A.flag(cc, 'tb-flag') : '🎒'} 第 ${N} 組${cc ? '・' + A.cname(cc) : ''}</div><div class="tb-c">步驟 ${S.step}：${esc(stepInfo().title)}</div><div class="tb-r">房間 ${esc(R)}</div></div>`;
    let body = '';
    const st = S.step, id = A.sid(st), kind = A.stepKind(st);
    if (st !== lastStepSeen) { lastStepSeen = st; noticeAt = {}; }   // 換步驟時，通知的倒數重新計算
    let look = null;   // 不是 null 就顯示「請抬頭看大螢幕」（整頁，沒有任何可以點的東西）
    if (id === 'lobby') body = viewLobby();
    else if (kind === 'video') look = '🎬 一起看影片';
    else if (kind === 'videoIntro') look = '🎬 等一下要一起看影片';
    else if (id === 'showcase') look = '🖼 看看大螢幕上各組的海報';
    else if (kind === 'intro' && id !== 'discover') look = '老師正在說明任務，聽完再開始喔';   // discover＝拍照上傳頁，不蓋
    else if (id === 'card' && (S.sub || 0) >= 1) look = '🗺 看看各組的國家在世界地圖的哪裡';
    else if (kind === 'videoSum' || id === 'numberline') look = '';
    else if (!cc) body = wait('等待老師抽籤分配國家…', '⏳');
    else if (id === 'card') body = viewCard(cc);
    else if (id === 'search') {
      const ans = G.ans || {};
      if (ans.ok && noticeLeft('search') <= 0) look = `✔ 答對了！一天約台幣 ${fmt(C.countries[cc].daily)} 元，這就是第一回合的預算`;
      else body = viewSearch(cc);
    }
    else if (id === 'round1' || id === 'store' || id === 'round2') body = viewShop(cc, id);
    else if (id === 'discover') body = viewUpload(cc);
    else if (id === 'poster') { if (noticeLeft('poster', C.studentPosterSeconds || 20) <= 0) look = '📄 老師要說明海報怎麼完成'; else body = viewPoster(cc); }
    else look = '';
    if (look !== null) { root.innerHTML = lookUpHTML(look); updateFs(); return; }
    root.innerHTML = head + `<div class="stage">${body}</div>`;
    if (id === 'discover' && cc) A.mountPoster($('#upPoster'), A.posterHTML(cc, N, G), Math.min(window.innerWidth - 40, 360));
    if (id === 'poster' && cc) A.mountPoster($('#posterBox'), A.posterHTML(cc, N, G), Math.min(window.innerWidth - 40, 640));
    const inp = $('#ans'); if (inp) { inp.value = draft; }
    updateFs();
  }

  /* ---------- 老師要求的「平板全螢幕」（state/fs） ----------
     瀏覽器規定：網頁不能自己進入全螢幕，一定要學生在平板上親手點一下。
     所以老師按下按鈕後，平板蓋上黃色大按鈕，學生點一下才進入。 */
  let fsFail = false, fsSkipped = false;
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  // 不寫死「iPad 不支援」，實際偵測這台裝置能不能網頁全螢幕
  const fsSupported = () => { const d = document.documentElement; return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) && (d.requestFullscreen || d.webkitRequestFullscreen)); };
  const standalone = () => (window.matchMedia && (matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches)) || navigator.standalone === true;
  // 新 iPad 會偽裝成 Mac，所以要加上觸控點數的判斷
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function updateFs() {
    if (!S || !G) return;
    const want = !!S.fs, isFs = !!fsEl() || standalone();
    if (!want) {
      fsFail = false; fsSkipped = false;
      if (fsEl()) { try { const p = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
    }
    let mode = '';
    if (want && !isFs && !S.paused) {
      if (fsSupported() && !fsFail) mode = 'button';
      else if (isIOS() && !fsSkipped) mode = 'ios';
      else if (fsFail && !fsSkipped) mode = 'fail';
    }
    $('#fsPrompt').classList.toggle('hidden', !mode);
    const html = mode === 'button'
      ? '<button class="fs-big" data-act="fsgo">👆 點一下　進入全螢幕</button><p class="fs-sub">老師請大家把畫面放大</p>'
      : mode === 'ios'
        ? `<div class="fs-card"><h2>📱 這台 iPad 要從「主畫面」開啟，才不會有網址列</h2>
            <ol><li>點畫面上方的「分享」圖示（方框加向上箭頭）</li><li>往下找「加入主畫面」→ 右上角「新增」</li><li>回到 iPad 主畫面，點「世界的尺」圖示打開</li><li>輸入老師投影幕上的房間代碼，選回同一個組別</li></ol>
            <button class="btn primary big" data-act="fsskip">知道了</button></div>`
        : mode === 'fail'
          ? '<div class="fs-card"><h2>這台平板沒有進入全螢幕</h2><p>可以再試一次；不行的話先繼續上課就好。</p><button class="btn big" data-act="fsretry">再試一次</button>　<button class="btn primary big" data-act="fsskip">知道了</button></div>'
          : '';
    const box = $('#fsMsg');
    if (box.dataset.mode !== mode) { box.innerHTML = html; box.dataset.mode = mode; }
    if (G.uid === DB.uid && !!G.fs !== isFs) W('fs', isFs);
  }
  function goFullscreen() {
    const d = document.documentElement;
    try {
      const p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen();
      if (p && p.catch) p.catch(() => { fsFail = true; updateFs(); });
    } catch (e) { fsFail = true; updateFs(); }
    // 有些瀏覽器不回應也不報錯：1.5 秒後還沒全螢幕，就改顯示「再試一次」（這只是檢查，不是在這裡要求全螢幕）
    setTimeout(() => { if (!fsEl()) { fsFail = true; updateFs(); } }, 1500);
  }
  document.addEventListener('fullscreenchange', updateFs);
  document.addEventListener('webkitfullscreenchange', updateFs);
  /* 「請抬頭看大螢幕」：深色底、左右看的大眼睛、下方一行小字。整頁沒有任何可以點的東西 */
  const lookUpHTML = sub => `<div class="lookup"><div class="lookup-eyes">👀</div><h1>請抬頭看大螢幕</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;
  /* 通知類畫面只顯示 studentNoticeSeconds 秒：回傳還剩幾毫秒（第一次呼叫時開始計時，時間到自動重畫） */
  let noticeAt = {}, lastStepSeen = null, noticeTimer = null;
  function noticeLeft(key, sec) {
    const total = (sec || C.studentNoticeSeconds || 10) * 1000;
    if (!noticeAt[key]) noticeAt[key] = Date.now();
    const left = total - (Date.now() - noticeAt[key]);
    if (left > 0) { clearTimeout(noticeTimer); noticeTimer = setTimeout(render, left + 50); }
    return left;
  }
  const wait = (msg, emoji) => `<div class="center-card"><div class="big-emoji">${emoji || '⏳'}</div><h1>${msg}</h1></div>`;

  function viewLobby() {
    return `<div class="center-card"><img class="lobby-img" src="assets/backpackers.jpg" alt="" onerror="this.outerHTML='<div class=big-emoji>🎒</div>'"><h1>第 ${N} 組已加入</h1><p class="big-p">等待老師開始…</p></div>`;
  }
  function viewCard(cc) {
    const c = C.countries[cc];
    return `<div class="passport flip-in" style="--cc:${c.color}">
      <div class="pp-head">✈️ 背包客任務卡　<small>第 ${N} 組</small></div>
      <div class="pp-body">${A.postcard(cc, 'pp-pc')}
        <div class="pp-info">${A.flag(cc, 'pp-flag')}<div class="pp-name">${c.name}</div>
        <p class="pp-task">你們是來到<b>${c.name}</b>的背包客！先找出這個國家的「及格線」。</p></div></div></div>`;
  }

  /* ----- 步驟 2：背包客搜尋站 ----- */
  function viewSearch(cc) {
    const mine = C.countries[cc], ans = G.ans || {};
    const logo = '<span style="color:#3A86C8">背</span><span style="color:#D7263D">包</span><span style="color:#E0A800">客</span><span style="color:#2E8B57">搜</span><span style="color:#3A86C8">尋</span><span style="color:#D7263D">站</span>';
    let h = `<div class="mycountry">你們的國家是 ${A.flag(cc, 'sm-flag')}<b>${mine.name}</b></div>
      <div class="search-page"><div class="s-logo">${logo}</div>
      <div class="s-bar"><span class="s-ico">🔍</span><span class="s-text">${viewCC ? C.countries[viewCC].name + ' 貧窮線' : '點下面的國家名稱，就會搜尋它的貧窮線'}</span></div>
      <div class="s-chips">${C.countryOrder.map(k => `<button class="chip ${viewCC === k ? 'on' : ''}" data-act="view" data-cc="${k}">${A.flag(k, 'chip-flag')}${C.countries[k].name}</button>`).join('')}</div>`;
    if (viewCC && viewCC !== cc) h += `<div class="not-mine">🙅 「${C.countries[viewCC].name}」不是你的國家呦！<br><small>請點你們的國家：${A.flag(cc, 'chip-flag')}<b>${mine.name}</b></small></div>`;
    else if (viewCC) h += dataCard(viewCC);
    h += '</div>';
    h += `<div class="answer-bar">${ans.ok
      ? `<div class="ans-ok">✅ 答對了！我們的國家，一天的及格線大約是台幣 <b>${fmt(mine.daily)}</b> 元。<br><small>這個數字就是第一回合的預算。</small><div class="notice-bar"><i style="animation-duration:${Math.max(0, noticeLeft('search')) / 1000}s"></i></div></div>`
      : `<label>我們的國家，一天的及格線大約是台幣 <input id="ans" class="ans-input" type="number" inputmode="numeric" min="0" placeholder="＿＿"> 元</label>
         <button class="btn primary" data-act="answer">確認</button>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}`}</div>`;
    return h;
  }
  function dataCard(cc) {
    const c = C.countries[cc];
    return `<div class="data-card" style="--cc:${c.color}">
      <div class="dc-top">${A.postcard(cc, 'dc-pc')}<div class="dc-title">${A.flag(cc, 'dc-flag')}<span>${c.name}${c.tag || ''}</span></div></div>
      <div class="dc-row"><span class="dc-k">這個國家怎麼定義貧窮？</span><p>${esc(c.how)}</p></div>
      <div class="dc-row"><span class="dc-k">原始金額</span><p class="dc-raw">${esc(c.raw)}</p></div>
      <div class="dc-row"><span class="dc-k">換算步驟</span><p>① 先換成「一天」：${esc(c.calc)}<br>② 再換成台幣：${esc(c.calc2)}</p></div>
      <div class="dc-big">一天大約 <b>${fmt(c.daily)}</b> 元台幣</div>
      <div class="dc-src">資料來源：${esc(c.source)}<br>${esc(C.rateNote)}</div></div>`;
  }

  /* ----- 步驟 3、4、5：採買 ----- */
  function viewShop(cc, id) {
    const round = id === 'round2' ? 2 : 1;
    const rd = G['r' + round] || {};
    const budget = A.budget(cc, round);
    if (round === 2 && !rd.started && !rd.cart && !rd.checkedOut) {
      return `<div class="center-card intro"><h2>🌍 世界銀行的線</h2><p class="big-p">世界銀行訂的極端貧窮線是<b>每人每天 3 美元</b>。用匯率換算，大約是台幣 <b>${C.wbLineTWD} 元</b>。</p><p class="big-p">現在用這筆錢，在<b>同一個國家</b>再買一次！</p><button class="btn primary big" data-act="startR2">開始採買</button></div>`;
    }
    if (!rd.checkedOut) return needsView(cc, round, rd, budget);
    if (!rd.storeDone && id !== 'round1') return storeView(cc, round, rd, budget);
    const full = !!rd.storeDone;
    const r = A.calcRound(cc, rd, budget);
    let h = '';
    if (round === 2 && rd.storeDone) {
      h = `<div class="compare"><div class="cmp-col"><h3>第一回合：用${A.cname(cc)}的及格線（台幣 ${fmt(A.budget(cc, 1))} 元）</h3>${A.receiptTable(cc, G.r1, A.budget(cc, 1))}</div>
        <div class="cmp-col"><h3>第二回合：用每天 3 美元（約台幣 ${C.wbLineTWD} 元）</h3>${A.receiptTable(cc, G.r2, C.wbLineTWD)}</div></div>
        <div class="cmp-q">比一比：哪一次買得比較多？為什麼？</div>`;
      if (r.unaffordable) h += `<div class="reminder">💡 ${esc(C.reminderCard)}</div>`;
      return h;
    }
    h = `<div class="receipt-view"><h2>🧾 ${round === 1 ? '第一回合' : '第二回合'}收據</h2>${A.receiptTable(cc, rd, budget, { noExtras: !full })}`;
    if (r.unaffordable) h += `<div class="reminder">💡 ${esc(C.reminderCard)}</div>`;
    h += `<p class="big-p">${full ? '這一回合完成了，請等老師的指令。' : '結帳完成！請等老師的指令。'}</p></div>`;
    return h;
  }
  const moneyBar = (budget, remaining) => `<div class="moneybar"><div>今天的預算：台幣 <b>${fmt(budget)}</b> 元</div><div class="left ${remaining <= 0 ? 'zero' : ''}">剩下台幣 <b>${fmt(remaining)}</b> 元</div></div>`;

  function needsView(cc, round, rd, budget) {
    const r = A.calcRound(cc, rd, budget);
    let h = moneyBar(budget, r.remaining) + '<div class="shop-guide">🛒 小組討論好「要買的」和「買不起的」之後，請一欄一欄依序點選<b>商品</b>或<b>「買不起／放棄」</b>。每一欄都選好，才能按最下面的「🧾 結帳」呦！</div><div class="needs">';
    r.lines.forEach(l => {
      const avail = budget - r.needsTotal + l.price;
      h += `<section class="need ${l.state}"><h3>${l.cat.icon} ${l.cat.name}<small>${l.state === 'none' ? '請做決定' : (l.state === 'skip' ? '已放棄' : '已買')}</small></h3><div class="opts">`;
      l.cat.options.forEach(o => {
        const p = C.price[cc][o.id], sel = l.opt && l.opt.id === o.id, no = !sel && p > avail;
        h += `<button class="opt ${sel ? 'sel' : ''} ${no ? 'no' : ''}" ${no ? 'disabled' : ''} data-act="pick" data-r="${round}" data-cat="${l.cat.id}" data-opt="${o.id}">
          <span class="o-name">${esc(o.name)}</span>${o.desc ? `<span class="o-desc">${esc(o.desc)}</span>` : ''}
          <span class="o-price">${fmt(p)} 元</span><span class="o-tag">${sel ? '✓ 已買（再按一次取消）' : (no ? '錢不夠' : '買下')}</span></button>`;
      });
      h += `<button class="opt giveup ${l.state === 'skip' ? 'sel' : ''}" data-act="skip" data-r="${round}" data-cat="${l.cat.id}"><span class="o-name">買不起／放棄</span><span class="o-tag">${l.state === 'skip' ? '✓ 已放棄（再按一次取消）' : ''}</span></button>`;
      h += '</div></section>';
    });
    h += '</div>';
    h += r.allDecided ? `<div class="checkout-bar"><button class="btn primary big pulse" data-act="checkout" data-r="${round}">🧾 結帳</button></div>`
      : `<div class="checkout-bar"><p>每一欄都要做決定（買下，或按「買不起／放棄」）才能結帳</p></div>`;
    return h;
  }
  function storeView(cc, round, rd, budget) {
    const r = A.calcRound(cc, rd, budget);
    const minP = Math.min(...C.store.map(s => C.price[cc][s.id]));
    let h = moneyBar(budget, r.remaining);
    h += `<div class="store-title">🏪 當地商店 <small>必需品之後，還能額外買到的東西</small></div>`;
    if (r.remaining < minP) h += `<div class="nomoney">${r.remaining <= 0 && r.extras.length === 0 ? '' : ''}沒有多的錢可以買其他東西了</div>`;
    h += '<div class="store-grid">';
    C.store.forEach(it => {
      const p = C.price[cc][it.id], q = (rd.store || {})[it.id] || 0, can = p <= r.remaining;
      h += `<div class="item ${!can && !q ? 'no' : ''}"><div class="i-icon">${it.icon}</div><div class="i-name">${esc(it.name)}</div><div class="i-price">${fmt(p)} 元</div>
        <div class="qty"><button class="qbtn" ${q ? '' : 'disabled'} data-act="qty" data-r="${round}" data-id="${it.id}" data-d="-1">−</button><span class="q">${q}</span><button class="qbtn" ${can ? '' : 'disabled'} data-act="qty" data-r="${round}" data-id="${it.id}" data-d="1">＋</button></div>
        ${!can && !q ? '<div class="i-no">錢不夠</div>' : ''}</div>`;
    });
    h += '</div>';
    h += `<div class="checkout-bar"><button class="btn primary big ${r.remaining < minP ? 'pulse' : ''}" data-act="storeDone" data-r="${round}">✅ 完成</button></div>`;
    return h;
  }

  /* ----- 我的大發現：拍照上傳（照片會放進海報的大發現框） ----- */
  let uploading = false;
  function viewUpload(cc) {
    const has = A.isPhoto(G.photo);
    return `<div class="up-view"><h2>✍️ 我的大發現</h2>
      <p class="up-tip">把小組寫好的「我的大發現」放在桌上，拍清楚整張紙，照片就會放進海報裡。</p>
      ${uploading ? '<p class="big-p">⏳ 上傳中，請稍等…</p>'
        : `<div class="up-btns"><button class="btn primary big" data-act="photoCam">📷 ${has ? '重新拍照' : '拍照上傳'}</button><button class="btn big" data-act="photoLib">🖼 從相簿選</button></div>`}
      ${has ? `<p class="up-tip">✅ 已上傳！這是你們的大發現：</p><img class="up-photo" src="${G.photo}" alt=""><div class="up-btns"><button class="btn ghost" data-act="photoDel">🗑 刪除照片</button></div>` : ''}
      <p class="up-tip">海報預覽：</p><div id="upPoster" class="poster-preview"></div></div>`;
  }
  async function onPhoto(file) {
    if (!file) return;
    uploading = true; render();
    try {
      const data = await A.shrinkPhoto(file, 1200);
      if (!A.isPhoto(data)) throw new Error('照片格式不對');
      await W('photo', data);
      A.toast('上傳成功！照片已放進海報');
    } catch (e) { console.error(e); A.alert('上傳失敗，請再拍一次。<br><small>' + esc(e.message || e) + '</small>'); }
    uploading = false; render();
  }
  ['photoCamIn', 'photoLibIn'].forEach(idn => { const el = document.getElementById(idn); if (el) el.addEventListener('change', () => { const f = el.files && el.files[0]; el.value = ''; onPhoto(f); }); });

  /* ----- 步驟 7：海報 ----- */
  function viewPoster(cc) {
    return `<div class="poster-view"><h2>📄 我們的比較海報</h2><div id="posterBox" class="poster-preview"></div>
      <div class="checkout-bar"><button class="btn primary big" data-act="pdf">⬇️ 下載 PDF</button></div></div>`;
  }

  /* ---------- 事件 ---------- */
  document.addEventListener('input', e => { if (e.target.id === 'ans') draft = e.target.value; if (e.target.id === 'code') joinDraft = e.target.value; });
  document.addEventListener('keydown', e => { if (e.key === 'Enter') { if (e.target.id === 'code') $('[data-act=code]').click(); if (e.target.id === 'ans') $('[data-act=answer]').click(); } });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const d = b.dataset, act = d.act;
    if (act === 'code') { const c = (joinDraft || '').trim(); if (!/^\d{4}$/.test(c)) return A.toast('請輸入 4 位數字'); return stepGroups(c); }
    if (act === 'back') { joinDraft = ''; return showJoin(); }
    if (act === 'leave') {
      if (!R || !(await A.confirm(`要離開房間 ${esc(R)} 的第 ${N} 組，換到別的房間嗎？<br><small>這一組的進度會留在雲端，之後選回同一組就能接續。</small>`, '離開', '取消'))) return;
      const room = R, n = N;
      unsub(); ses.clear();
      try { await DB.set(`rooms/${room}/groups/${n}/uid`, null); } catch (e) {}   // 放開這一組，讓之後可以重新加入
      joinDraft = '';
      if (history.replaceState) history.replaceState(null, '', location.pathname + (DB.demo ? '?demo=1' : ''));
      return showJoin();
    }
    if (act === 'group') return join(d.code, +d.n);
    if (act === 'fsskip') { fsSkipped = true; updateFs(); return; }
    if (act === 'fsretry') { fsFail = false; goFullscreen(); return; }
    if (act === 'fsgo') { goFullscreen(); return; }   // 必須在點擊當下直接呼叫，不能延後
    if (!S || !G) return;
    if (S.paused || (S.frozen && S.frozen[N])) return;
    const cc = S.assign && S.assign[N];
    if (act === 'view') { viewCC = d.cc; hint = ''; return render(); }   // 點到別的國家：viewSearch 只顯示「不是你的國家」
    if (act === 'answer' && A.sid(S.step) === 'search') {
      const v = parseFloat(draft);
      if (isNaN(v)) return A.toast('請先輸入一個數字');
      const ok = Math.abs(v - C.countries[cc].daily) <= C.tolerance;
      const tries = ((G.ans && G.ans.tries) || 0) + 1;
      hint = ok ? '' : '再看一次資料卡最大的數字喔！';
      await W('ans', { tries, ok, value: v });
      if (ok) draft = '';
      return;
    }
    if (act === 'startR2') return W('r2/started', true);
    // 拍照上傳：選檔視窗要在點擊當下打開（file input 放在畫面重畫範圍外，重畫也不會中斷選照片）
    if (act === 'photoCam') { $('#photoCamIn').click(); return; }
    if (act === 'photoLib') { $('#photoLibIn').click(); return; }
    if (act === 'photoDel') { if (await A.confirm('要刪除這張照片嗎？刪除後可以重新拍。', '刪除', '取消')) await W('photo', null); return; }
    const round = +d.r, rd = G['r' + round] || {};
    const budget = A.budget(cc, round);
    if (act === 'pick' || act === 'skip') {
      if (rd.checkedOut) return;
      const r = A.calcRound(cc, rd, budget);
      const line = r.lines.find(l => l.cat.id === d.cat);
      const cur = (rd.cart || {})[d.cat];
      if (act === 'skip') return W(`r${round}/cart/${d.cat}`, cur === 'skip' ? null : 'skip');
      if (cur === d.opt) return W(`r${round}/cart/${d.cat}`, null);
      if (C.price[cc][d.opt] > budget - r.needsTotal + line.price) return A.toast('錢不夠');
      return W(`r${round}/cart/${d.cat}`, d.opt);
    }
    if (act === 'checkout') {
      if (!(await A.confirm('結帳後就不能再改囉！', '確定結帳', '再想想'))) return;
      return W(`r${round}/checkedOut`, true);
    }
    if (act === 'qty') {
      if (rd.storeDone) return;
      const r = A.calcRound(cc, rd, budget), q = (rd.store || {})[d.id] || 0, dl = +d.d;
      if (dl > 0 && C.price[cc][d.id] > r.remaining) return A.toast('錢不夠');
      if (q + dl < 0) return;
      return W(`r${round}/store/${d.id}`, q + dl > 0 ? q + dl : null);
    }
    if (act === 'storeDone') {
      if (!(await A.confirm('完成後這一回合就鎖定囉！', '完成', '再逛逛'))) return;
      return W(`r${round}/storeDone`, true);
    }
    if (act === 'pdf') {
      b.disabled = true; b.textContent = '產生中…';
      try { await A.exportPDF([{ html: A.posterHTML(cc, N, G) }], `第${N}組_${A.cname(cc)}_海報.pdf`); }
      catch (err) { console.error(err); A.toast('匯出失敗，請再按一次'); }
      b.disabled = false; b.textContent = '⬇️ 下載 PDF';
    }
  });

  /* ---------- 啟動 ---------- */
  DB.ready.then(() => {
    const s = ses.get();
    const urlRoom = (new URLSearchParams(location.search).get('room') || '').trim();
    // 網址（掃 QR code）帶了別的房間代碼 → 以網址為準，不要自動回到上次的房間
    if (s && s.room && s.group && (!/^\d{4}$/.test(urlRoom) || urlRoom === String(s.room))) start(s.room, s.group);
    else if (/^\d{4}$/.test(urlRoom)) {
      if (s && s.room && s.group) {   // 放開舊房間裡這台裝置佔用的組別
        DB.get(`rooms/${s.room}/groups/${s.group}/uid`).then(u => { if (u === DB.uid) DB.set(`rooms/${s.room}/groups/${s.group}/uid`, null); }).catch(() => {});
      }
      ses.clear(); joinDraft = urlRoom; stepGroups(urlRoom);
    }
    else showJoin();
  }).catch(err => { root.innerHTML = `<div class="center-card"><h1>連線失敗</h1><p>${esc(err.message || err)}</p><p>請確認 Firebase 設定與網路。</p></div>`; });
})();

