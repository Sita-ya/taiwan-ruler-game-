/* 獨立投影視窗：讀取房間資料並顯示；唯一的操作是「點某一組放大／點一下收起」，不能換頁 */
(function () {
  const stage = document.getElementById('pjs'), fsBtn = document.getElementById('fsBtn');
  const code = new URLSearchParams(location.search).get('room');
  let last = null;     // 上一次畫的 {step, sub}：步驟改變時才播動畫，重新整理或資料小更新不重播

  const fit = () => Proj.fit(stage);
  const msg = (t, sub) => { stage.innerHTML = `<div class="pj pj-msg"><div><h1>${App.esc(t)}</h1>${sub ? `<p>${App.esc(sub)}</p>` : ''}</div></div>`; fit(); };

  /* ---- 全螢幕：按鈕、F 鍵、連點兩下 ---- */
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  function toggleFs() {
    const d = document.documentElement;
    try {
      if (fsEl()) { const p = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (p && p.catch) p.catch(() => {}); }
      else { const p = d.requestFullscreen ? d.requestFullscreen() : d.webkitRequestFullscreen(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) {}
  }
  const onFs = () => { fsBtn.classList.toggle('hidden', !!fsEl()); fit(); };
  fsBtn.addEventListener('click', e => { e.stopPropagation(); toggleFs(); });
  // 連點兩下切換全螢幕；但在「點一組放大／點一下收起」的地方不算（避免快速點兩下就跳出全螢幕）
  document.addEventListener('dblclick', e => { if (e.target.closest && e.target.closest('[data-spot],[data-unspot]')) return; toggleFs(); });
  // 唯一可以在投影視窗做的操作：點某一組放大、點一下收起（寫入 state/spot；只有開房間的這台電腦有權限）
  Proj.onSpot = n => { if (/^\d{4}$/.test(code || '')) DB.set(`rooms/${code}/state/spot`, n || null).catch(() => {}); };
  document.addEventListener('keydown', e => { if (e.key === 'f' || e.key === 'F') toggleFs(); });
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  window.addEventListener('resize', fit);
  // 視窗在背景、被拖到另一個螢幕或剛切回來時，resize 事件不一定會發生，所以多加這兩個保險
  document.addEventListener('visibilitychange', fit);
  try { new ResizeObserver(fit).observe(document.documentElement); } catch (e) {}
  let lastSize = '';
  setInterval(() => { const sz = innerWidth + 'x' + innerHeight; if (sz !== lastSize) { lastSize = sz; fit(); } }, 1000);
  fit();

  if (!/^\d{4}$/.test(code || '')) { msg('網址缺少房間代碼', '請從教師控制台按「🖥 開啟投影視窗」'); return; }
  DB.ready.then(() => {
    let lastVid;   // 遙控指令的 n；undefined＝剛打開頁面，先記住不重播
    DB.on('rooms/' + code, M => {
      if (!M || !M.state) { last = null; return msg('找不到房間 ' + code, '請確認教師控制台已開啟這個房間'); }
      if (!Proj.shouldSkip(stage, M, last)) {          // 影片播放中不重畫，只處理遙控指令
        stage.innerHTML = Proj.render(M, Proj.env(code), last);
        last = Proj.mark(M);
        fit();
      }
      lastVid = Proj.handleVid(stage, M, lastVid);
    });
  }).catch(err => msg('連線失敗', String(err && err.message || err)));
})();
