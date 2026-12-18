// Quản lý giao diện: Sảnh chờ, HUD, widget điểm chạm, thanh lực, banner, bảng bài tập, 2P Offline, phòng Online, Chat & Emoji.
import { HIT_LIMIT, colorOf, GROUP_NAME } from './constants.js';
import { DRILLS, LEVEL_NAMES } from './training.js';
import { formatRoomCode, normalizeRoomCode } from './net.js';
import {
  validateLocalNames,
  swapLocalNames,
  loadSavedLocalNames,
  saveLocalNames,
} from './local.js';

const $ = (id) => document.getElementById(id);

export function hitLabel(a, b) {
  const parts = [];
  if (b > 0.15) parts.push('Cule'); else if (b < -0.15) parts.push('Trô bi');
  if (a > 0.15) parts.push('Áp-phê phải'); else if (a < -0.15) parts.push('Áp-phê trái');
  return parts.length ? parts.join(' + ') : 'Tâm bi';
}
export function elevLabel(e) {
  if (e < 5) return 'Cơ thẳng';
  if (e < 20) return 'Nâng nhẹ';
  if (e < 35) return 'Massé (cong bi) với áp-phê';
  return 'Massé / Nhảy bi khi đánh mạnh';
}

export class UI {
  constructor() {
    this.cb = {};
    this.bannerTimer = 0;
    this.inputLocked = false;
    this.onlineRoom = null;
    this.chatOpen = false;
    this.chatUnread = 0;
    this.el = (id) => $(id);
    this.bindModals();
    this.bindHit();
    this.bindPower();
    this.bindHud();
    this.bindChat();
    this.buildDrillSelect();
  }
  on(name, fn) { this.cb[name] = fn; }
  emit(name, ...a) { if (this.cb[name]) this.cb[name](...a); }

  show(id) { $(id).classList.remove('hidden'); }
  hide(id) { $(id).classList.add('hidden'); }

  setMatchMode(mode) {
    const m = mode === 'online' ? 'online' : mode === 'local' ? 'local' : 'ai';
    this.matchOpts.mode = m;
    document.querySelectorAll('#segMode .seg-btn').forEach((x) => x.classList.toggle('active', x.dataset.mode === m));
    $('aiLevelBox').classList.toggle('hidden', m !== 'ai');
    $('localBox').classList.toggle('hidden', m !== 'local');
    $('onlineBox').classList.toggle('hidden', m !== 'online');
    $('btnSetupStart').classList.toggle('hidden', m === 'online');
    if (m === 'local') this.setLocalNameError('');
  }

  setLocalNameError(msg = '') {
    const el = $('localNameError');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('visible', Boolean(msg));
  }

  loadLocalNameInputs() {
    const saved = loadSavedLocalNames();
    const p1 = $('inputPlayer1');
    const p2 = $('inputPlayer2');
    if (p1) p1.value = saved.p1;
    if (p2) p2.value = saved.p2;
    this.setLocalNameError('');
  }

  setLocalBadgeVisible(visible) {
    const b = $('localBadge');
    if (b) b.classList.toggle('hidden', !visible);
  }

  openOnlineSetup(prefillCode = '') {
    this.hide('lobby');
    this.loadLocalNameInputs();
    this.show('matchSetup');
    this.setMatchMode('online');
    if (prefillCode) {
      $('inputRoomCode').value = formatRoomCode(prefillCode);
    }
  }

  updateRuleHint() {
    const chk = $('chkAllowAimAssist');
    const hint = $('ruleAimHint');
    if (!chk || !hint) return;
    const on = chk.checked;
    hint.textContent = on ? 'Bật' : 'Tắt (Cấm)';
    hint.classList.toggle('off', !on);
  }

  setOnlineCreateState({ busy = false, room = null, statusText = '', allowAimAssist = true } = {}) {
    const createBtn = $('btnCreateRoom');
    const box = $('onlineCreated');
    const chk = $('chkAllowAimAssist');
    createBtn.disabled = busy;
    createBtn.classList.toggle('hidden', Boolean(room));
    box.classList.toggle('hidden', !room);
    if (chk) chk.disabled = busy || Boolean(room);
    const ruleEl = $('onlineRoomRule');
    if (ruleEl) {
      const allowed = allowAimAssist !== false;
      ruleEl.textContent = allowed ? 'Luật phòng: Đường ngắm Bật' : 'Luật phòng: Đường ngắm Tắt (Cấm)';
      ruleEl.classList.toggle('forbid', !allowed);
    }
    if (room) {
      this.onlineRoom = room;
      $('onlineRoomCode').textContent = formatRoomCode(room);
      if (statusText) $('onlineHostStatusText').textContent = statusText;
    } else {
      this.onlineRoom = null;
    }
  }

  setOnlineJoinState({ busy = false, msg = '', kind = '' } = {}) {
    $('btnJoinRoom').disabled = busy;
    $('inputRoomCode').disabled = busy;
    const el = $('onlineJoinStatus');
    el.textContent = msg;
    el.className = `online-feedback ${kind}`.trim();
  }

  resetOnlineSetup() {
    const chk = $('chkAllowAimAssist');
    this.setOnlineCreateState({
      busy: false,
      room: null,
      allowAimAssist: chk ? chk.checked : true,
    });
    this.setOnlineJoinState({ busy: false, msg: '', kind: '' });
  }

  async copyText(text, btn, tempLabel = '✔ Đã sao chép') {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      if (btn) {
        const prev = btn.dataset.origLabel || btn.textContent;
        btn.dataset.origLabel = prev;
        btn.textContent = tempLabel;
        clearTimeout(btn._copyTimer);
        btn._copyTimer = setTimeout(() => { btn.textContent = prev; }, 1600);
      }
      return true;
    } catch {
      return false;
    }
  }

  bindModals() {
    $('btnTraining').onclick = () => this.emit('startTraining');
    $('btnMatch').onclick = () => {
      this.hide('lobby');
      this.loadLocalNameInputs();
      this.show('matchSetup');
      this.emit('ui');
    };
    $('btnSetupBack').onclick = () => { this.hide('matchSetup'); this.show('lobby'); this.emit('setupBack'); };
    this.matchOpts = { mode: 'ai', level: 'medium', allowAimAssist: true };
    for (const b of document.querySelectorAll('#segMode .seg-btn')) b.onclick = () => {
      this.setMatchMode(b.dataset.mode);
    };
    for (const b of document.querySelectorAll('#segLevel .seg-btn')) b.onclick = () => {
      document.querySelectorAll('#segLevel .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      this.matchOpts.level = b.dataset.level;
    };
    $('btnSetupStart').onclick = () => {
      if (this.matchOpts.mode === 'local') {
        const p1 = $('inputPlayer1')?.value ?? '';
        const p2 = $('inputPlayer2')?.value ?? '';
        const check = validateLocalNames(p1, p2);
        if (!check.ok) {
          this.setLocalNameError(check.error);
          $('inputPlayer2')?.focus();
          return;
        }
        this.setLocalNameError('');
        saveLocalNames(check.names);
        this.hide('matchSetup');
        this.emit('startMatch', { mode: 'local', names: check.names, starter: 0 });
        return;
      }
      this.hide('matchSetup');
      this.emit('startMatch', { mode: 'ai', level: this.matchOpts.level });
    };

    // Thiết lập 2 Người (Offline)
    const inpP1 = $('inputPlayer1');
    const inpP2 = $('inputPlayer2');
    if (inpP1) {
      inpP1.addEventListener('input', () => this.setLocalNameError(''));
      inpP1.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          inpP2?.focus();
        }
      });
    }
    if (inpP2) {
      inpP2.addEventListener('input', () => this.setLocalNameError(''));
      inpP2.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          $('btnSetupStart').click();
        }
      });
    }
    const btnSwap = $('btnSwapNames');
    if (btnSwap) {
      btnSwap.onclick = () => {
        const [next1, next2] = swapLocalNames(inpP1?.value ?? '', inpP2?.value ?? '');
        if (inpP1) inpP1.value = next1;
        if (inpP2) inpP2.value = next2;
        this.setLocalNameError('');
      };
    }

    const chkAim = $('chkAllowAimAssist');
    if (chkAim) {
      chkAim.onchange = () => {
        this.matchOpts.allowAimAssist = chkAim.checked;
        this.updateRuleHint();
      };
      this.updateRuleHint();
    }

    // Online phòng
    $('btnCreateRoom').onclick = () => this.emit('createRoom', {
      allowAimAssist: chkAim ? chkAim.checked : true,
    });
    $('btnCancelRoom').onclick = () => this.emit('cancelRoom');
    $('btnCopyCode').onclick = () => {
      if (this.onlineRoom) this.copyText(this.onlineRoom, $('btnCopyCode'));
    };
    $('btnCopyLink').onclick = () => {
      if (!this.onlineRoom) return;
      const u = new URL(window.location.href);
      u.search = `?room=${this.onlineRoom}`;
      this.copyText(u.toString(), $('btnCopyLink'));
    };
    const roomInput = $('inputRoomCode');
    roomInput.addEventListener('input', () => {
      const clean = normalizeRoomCode(roomInput.value);
      roomInput.value = clean.length > 3 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
    });
    roomInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.emit('joinRoom', roomInput.value); }
    });
    $('btnJoinRoom').onclick = () => this.emit('joinRoom', roomInput.value);

    const help = () => { this.show('help'); this.emit('ui'); };
    $('btnHelpLobby').onclick = help; $('btnHelp').onclick = help;
    $('btnHelpClose').onclick = () => this.hide('help');
    $('btnSoundLobby').onclick = () => this.emit('toggleSound');
    $('btnSound').onclick = () => this.emit('toggleSound');
    $('btnBack').onclick = () => this.emit('toLobby');
    $('btnResultLobby').onclick = () => { this.hide('result'); this.emit('toLobby'); };
    $('btnRematch').onclick = () => { this.emit('rematch'); };
  }

  setSound(on) {
    $('btnSound').textContent = on ? '🔊' : '🔇';
    $('btnSoundLobby').textContent = `${on ? '🔊' : '🔇'} Âm thanh: ${on ? 'Bật' : 'Tắt'}`;
  }

  setControlsLocked(locked) {
    this.inputLocked = Boolean(locked);
    $('hud').classList.toggle('controls-locked', this.inputLocked);
    $('elev').disabled = this.inputLocked;
  }

  setAimAssistState({ allowed = true, on = true } = {}) {
    const b = $('btnAimAssist');
    if (!b) return;
    if (!allowed) {
      b.disabled = true;
      b.classList.remove('active');
      b.textContent = 'Đường ngắm: Tắt (Luật phòng)';
    } else {
      b.disabled = false;
      this.setToggle('btnAimAssist', Boolean(on), 'Đường ngắm');
    }
  }

  setOnlineBadge({ visible = false, room = '', count = 1, connected = true, opponentOnline = false } = {}) {
    const badge = $('onlineBadge');
    badge.classList.toggle('hidden', !visible);
    if (!visible) return;
    this.onlineRoom = room;
    $('onlineBadgeText').textContent = `🌐 Phòng ${formatRoomCode(room)} · ${count}/2`;
    $('onlineDot').className = `status-dot ${!connected ? 'err' : opponentOnline ? 'ok' : 'warn'}`;
  }

  // ---- Chat & Emoji trong phòng Online ----
  bindChat() {
    for (const btn of document.querySelectorAll('.emoji-btn[data-emoji]')) {
      btn.onclick = () => this.emit('sendEmoji', btn.dataset.emoji);
    }
    $('btnChatToggle').onclick = () => this.setChatOpen(!this.chatOpen);
    $('btnChatClose').onclick = () => this.setChatOpen(false);
    $('chatForm').onsubmit = (e) => {
      e.preventDefault();
      const inp = $('chatInput');
      const text = inp.value.trim().slice(0, 200).trim();
      if (!text) return;
      inp.value = '';
      this.emit('sendChat', text);
    };
    $('chatInput').addEventListener('focus', () => this.emit('chatFocus'));
  }

  setOnlineChatVisible(visible) {
    $('onlineChatWrap').classList.toggle('hidden', !visible);
    if (!visible) this.setChatOpen(false);
  }

  setChatOpen(open) {
    this.chatOpen = Boolean(open);
    $('chatPanel').classList.toggle('hidden', !this.chatOpen);
    $('btnChatToggle').classList.toggle('active', this.chatOpen);
    if (this.chatOpen) {
      this.chatUnread = 0;
      this.updateChatUnread();
      const msgs = $('chatMessages');
      msgs.scrollTop = msgs.scrollHeight;
      $('chatInput').focus();
    }
  }

  updateChatUnread() {
    const badge = $('chatUnread');
    badge.classList.toggle('hidden', this.chatUnread <= 0);
    badge.textContent = this.chatUnread > 9 ? '9+' : String(this.chatUnread);
  }

  appendChatMessage({ self = false, text = '' } = {}) {
    const clean = String(text ?? '').trim().slice(0, 200).trim();
    if (!clean) return;
    const box = $('chatMessages');
    const empty = box.querySelector('.chat-empty');
    if (empty) empty.remove();
    const row = document.createElement('div');
    row.className = `chat-msg ${self ? 'me' : 'opp'}`;
    const sender = document.createElement('span');
    sender.className = 'chat-msg-sender';
    sender.textContent = `${self ? 'Bạn' : 'Đối thủ'}:`;
    const body = document.createElement('span');
    body.className = 'chat-msg-text';
    body.textContent = clean;
    row.append(sender, body);
    box.appendChild(row);
    while (box.children.length > 80) box.removeChild(box.firstElementChild);
    box.scrollTop = box.scrollHeight;
    if (!self && !this.chatOpen) {
      this.chatUnread += 1;
      this.updateChatUnread();
    }
  }

  showEmojiToast(playerIdx, emoji) {
    const clean = String(emoji ?? '').trim();
    if (!clean || clean.length > 8) return;
    const card = $(`p${playerIdx === 1 ? 1 : 0}`);
    if (!card) return;
    const prev = card.querySelector('.emoji-toast');
    if (prev) prev.remove();
    const toast = document.createElement('div');
    toast.className = 'emoji-toast';
    toast.textContent = clean;
    card.appendChild(toast);
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, 1800);
  }

  resetOnlineChat() {
    this.chatUnread = 0;
    this.updateChatUnread();
    this.setChatOpen(false);
    const box = $('chatMessages');
    box.textContent = '';
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.textContent = 'Chưa có tin nhắn nào.';
    box.appendChild(empty);
    $('chatInput').value = '';
    document.querySelectorAll('.emoji-toast').forEach((el) => el.remove());
  }

  // ---- Điểm chạm bi cái ----
  bindHit() {
    const ball = $('hitBall'); this.hit = { a: 0, b: 0 };
    const set = (e) => {
      if (this.inputLocked) return;
      const r = ball.getBoundingClientRect();
      let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      const l = Math.hypot(x, y); if (l > HIT_LIMIT) { x *= HIT_LIMIT / l; y *= HIT_LIMIT / l; }
      this.setHit(x, y, true);
    };
    let down = false;
    ball.addEventListener('pointerdown', (e) => { if (this.inputLocked) return; down = true; ball.setPointerCapture(e.pointerId); set(e); });
    ball.addEventListener('pointermove', (e) => { if (down && !this.inputLocked) set(e); });
    ball.addEventListener('pointerup', () => { down = false; });
    $('btnHitReset').onclick = () => { if (!this.inputLocked) this.setHit(0, 0, true); };
  }
  setHit(a, b, notify) {
    this.hit.a = a; this.hit.b = b;
    const r = $('hitBall').getBoundingClientRect(); const w = r.width || 96;
    const dot = $('hitDot');
    dot.style.left = `${(a + 1) / 2 * w - 6}px`; dot.style.top = `${(1 - b) / 2 * w - 6}px`;
    $('hitLabel').textContent = hitLabel(a, b);
    if (notify) this.emit('hit', a, b);
  }

  // ---- Thanh lực ----
  bindPower() {
    const bar = $('powerBar'); let drag = false;
    const calc = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); };
    bar.addEventListener('pointerdown', (e) => {
      if (this.inputLocked) return;
      drag = true; bar.setPointerCapture(e.pointerId); this.emit('powerStart'); this.emit('power', calc(e));
    });
    bar.addEventListener('pointermove', (e) => { if (drag && !this.inputLocked) this.emit('power', calc(e)); });
    bar.addEventListener('pointerup', (e) => { if (!drag) return; drag = false; this.emit('powerRelease', calc(e)); });
    bar.addEventListener('pointercancel', () => { drag = false; this.emit('powerCancel'); });
  }
  setPower(p) {
    const pct = Math.round(p * 100);
    $('powerFill').style.height = `${pct}%`;
    $('powerFill').style.setProperty('--barh', `${$('powerBar').clientHeight}px`);
    // gradient: xanh ở đáy -> đỏ ở đỉnh; thanh kéo xuống nên đảo: dùng fill từ trên với gradient theo chiều đảo
    $('powerKnob').style.top = `${Math.max(0, pct)}%`;
    $('powerVal').textContent = `${pct}%`;
  }

  bindHud() {
    for (const b of document.querySelectorAll('.cam[data-cam]')) b.onclick = () => this.emit('cam', b.dataset.cam);
    $('btnAction').onclick = () => this.emit('toggleAction');
    $('btnAimAssist').onclick = () => this.emit('toggleAim');
    $('btnBridge').onclick = () => this.emit('toggleBridge');
    $('elev').oninput = (e) => { if (!this.inputLocked) this.emit('elev', +e.target.value); };
    $('elev').addEventListener('pointerup', () => $('elev').blur());
    $('btnUndo').onclick = () => this.emit('undo');
    $('btnReset').onclick = () => this.emit('resetDrill');
    $('btnMove').onclick = () => this.emit('toggleMove');
    $('btnPrevDrill').onclick = () => this.emit('drillStep', -1);
    $('btnNextDrill').onclick = () => this.emit('drillStep', 1);
    $('drillSelect').onchange = (e) => this.emit('drillPick', e.target.value);
    $('btnCollapse').onclick = () => {
      const c = $('trainBody').classList.toggle('hidden'); $('btnCollapse').textContent = c ? '▸' : '▾';
    };
    $('onlineBadge').onclick = () => {
      if (this.onlineRoom) {
        this.copyText(this.onlineRoom, null);
        this.banner(`Đã sao chép mã phòng ${formatRoomCode(this.onlineRoom)}`, 'good', 2000);
      }
    };
  }
  buildDrillSelect() {
    const sel = $('drillSelect'); let lvl = 0, grp = null;
    for (const d of DRILLS) {
      if (d.level !== lvl) { lvl = d.level; grp = document.createElement('optgroup'); grp.label = LEVEL_NAMES[lvl]; sel.appendChild(grp); }
      const o = document.createElement('option'); o.value = d.id; o.textContent = `${d.free ? '' : d.id + ' · '}${d.title}`; grp.appendChild(o);
    }
  }
  setElev(e) { $('elev').value = e; $('elevVal').textContent = `${Math.round(e)}°`; $('elevLabel').textContent = elevLabel(e); }
  setCamActive(mode) { document.querySelectorAll('.cam[data-cam]').forEach((b) => b.classList.toggle('active', b.dataset.cam === mode)); }
  setToggle(id, on, label) { const b = $(id); b.classList.toggle('active', on); if (label) b.textContent = `${label}: ${on ? 'Bật' : 'Tắt'}`; }

  banner(msg, kind = '', ms = 3500) {
    const b = $('banner'); b.textContent = msg; b.className = `banner ${kind}`.trim();
    clearTimeout(this.bannerTimer);
    if (ms) this.bannerTimer = setTimeout(() => b.classList.add('hidden'), ms);
  }
  hideBanner() { $('banner').classList.add('hidden'); }

  setMode(mode) {
    $('trainPanel').classList.toggle('hidden', mode !== 'training');
    $('players').classList.toggle('hidden', mode !== 'match');
  }

  setDrill(d, status) {
    $('drillSelect').value = d.id;
    $('trainLevel').textContent = LEVEL_NAMES[d.level];
    $('drillTitle').textContent = d.title; $('drillGoal').textContent = `Mục tiêu: ${d.goal}`; $('drillTip').textContent = `Gợi ý: ${d.tip}`;
    this.setDrillStatus(status || '');
  }
  setDrillStatus(msg, ok) {
    const s = $('drillStatus'); s.textContent = msg; s.className = `status ${ok === true ? 'ok' : ok === false ? 'bad' : ''}`;
    if (ok === true) s.textContent = `✔ ${msg}`;
  }
  setMoveTool(on) { $('btnMove').classList.toggle('on', on); }
  setTray(balls, onPick) {
    const t = $('tray'); t.textContent = '';
    const out = balls.filter((b) => b.state === 'pocketed');
    $('trayBox').classList.toggle('hidden', !out.length);
    for (const b of out) {
      const c = document.createElement('div'); c.className = `chip ${b.id > 8 ? 'stripe' : ''}`;
      c.style.backgroundColor = b.id === 0 ? '#f4f1ea' : colorOf(b.id); if (b.id === 0) c.style.color = '#222';
      c.textContent = b.id === 0 ? '●' : b.id; c.onclick = () => onPick(b.id); t.appendChild(c);
    }
  }

  // Bảng người chơi
  setPlayers(names, st, balls, current) {
    const isLocal = Boolean(names.local);
    for (let p = 0; p < 2; p++) {
      const el = $(`p${p}`);
      const active = current === p;
      el.classList.toggle('turn', active);
      el.classList.toggle('inactive', !active);
      el.classList.toggle('is-local', isLocal);
      el.classList.toggle('p1-card', isLocal && p === 0);
      el.classList.toggle('p2-card', isLocal && p === 1);

      const label = String(names[p] ?? '');
      const sig = `${isLocal ? 'L' : names.ai ? 'A' : 'O'}|${active ? 1 : 0}|${label}`;
      if (el.dataset.nameSig !== sig) {
        el.dataset.nameSig = sig;
        const nameEl = el.querySelector('.pname');
        nameEl.textContent = '';
        if (isLocal) {
          const badge = document.createElement('span');
          badge.className = `pbadge ${p === 0 ? 'p1' : 'p2'}`;
          badge.textContent = p === 0 ? 'P1' : 'P2';
          nameEl.appendChild(badge);
        } else {
          const ico = document.createElement('span');
          ico.className = 'pname-ico';
          ico.textContent = p === 0 ? '👤' : names.ai ? '🤖' : '👤';
          nameEl.appendChild(ico);
        }

        const txt = document.createElement('span');
        txt.className = 'pname-text';
        txt.textContent = label;
        txt.title = label;
        nameEl.appendChild(txt);

        if (isLocal && active) {
          const pill = document.createElement('span');
          pill.className = 'turn-pill';
          pill.textContent = 'ĐANG ĐÁNH';
          nameEl.appendChild(pill);
        }
      }

      const g = st.groups[p];
      el.querySelector('.pgroup').textContent = g ? GROUP_NAME[g] : 'Bàn mở – chưa chọn nhóm';
      const dots = el.querySelector('.pballs'); dots.textContent = '';
      if (g) {
        const ids = g === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
        for (const id of ids) {
          const d = document.createElement('div'); d.className = `pdot ${g}`; d.style.background = colorOf(id);
          if (balls[id].state !== 'play') d.classList.add('out'); dots.appendChild(d);
        }
        const e8 = document.createElement('div'); e8.className = 'pdot'; e8.style.background = '#111'; e8.style.marginLeft = '4px';
        if (balls[8].state !== 'play') e8.classList.add('out'); dots.appendChild(e8);
      }
    }
  }

  showResult(title, reason, stats) {
    $('resultTitle').textContent = title;
    $('resultReason').textContent = reason;
    const statsEl = $('resultStats');
    statsEl.textContent = '';
    for (const s of stats) {
      const item = document.createElement('div');
      item.className = 'stat';
      const val = document.createElement('b');
      val.textContent = String(s.value);
      const lbl = document.createElement('span');
      lbl.className = 'muted';
      lbl.textContent = String(s.label);
      item.append(val, lbl);
      statsEl.appendChild(item);
    }
    $('resultOnlineStatus').classList.add('hidden');
    $('resultOnlineStatus').textContent = '';
    $('btnRematch').disabled = false;
    $('btnRematch').textContent = 'Đấu lại';
    this.show('result');
  }

  setRematchState({ msg = '', waiting = false, kind = '' } = {}) {
    const el = $('resultOnlineStatus');
    el.textContent = msg;
    el.className = `online-feedback ${kind}`.trim();
    el.classList.toggle('hidden', !msg);
    $('btnRematch').disabled = waiting;
    $('btnRematch').textContent = waiting ? 'Đang chờ đối thủ…' : 'Đấu lại';
  }
}
