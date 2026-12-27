(() => {
  const socket = io({
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
    timeout: 15000
  });
  const STORAGE_KEY = 'texas_holdem_session_v1';
  const STEALTH_KEY = 'texas_holdem_stealth_v1';
  const TIPS_HIDDEN_KEY = 'texas_holdem_tips_hidden_v1';

  const POKER_TIPS = [
    '位置即力量：按钮位(D)最后行动可打更宽',
    '起手纪律：7-2/9-3 杂色烂牌果断弃牌',
    '翻前好牌加注 2.5-3BB，少平跟抢主动权',
    '2-4法则：翻牌出路×4%，转牌出路×2%',
    '高牌(AK/AQ)翻牌中对率 32%，2/3 会错过',
    '口袋对(66/77)翻牌中暗三概率 11.8%',
    '同花起手直接成花 0.8%，听同花 10.9%',
    '连张起手直接成顺 1.3%，听两头顺 9.6%',
    'AA 单挑胜率 85%，5人池降至 56% 须加注',
    '经典跑马：AKs 对 66 胜率 46% vs 54%',
    '四张同花 9 出路：翻牌 35%，转牌 19%',
    '两头顺 8 出路：翻牌 32%，转牌 17%',
    '卡顺仅 4 出路，转牌成牌不到 9% 慎追',
    'GTO MDF：满池守 50%，半池守 67% 范围',
    'GTO 范围优势：AK高牌面高频打 1/3 池',
    'GTO 坚果优势：低连牌面(654)利好大盲',
    'GTO 极化：河牌重注只用强牌 + 纯诈唬',
    'GTO 阻断牌：手握同花 A 最适合河牌偷鸡',
    'GTO 河牌满池价值与诈唬最优比例 2:1',
    'GTO 3-bet：有位置 3 倍，盲注位 3.5-4 倍',
    'GTO 轻 3-bet：A2s-A5s 带阻断且听花顺',
    'GTO 平衡：中强牌偶尔过牌防对手乱偷',
    'SPR < 3 顶对常打光，SPR > 10 学会控池',
    '顶对弱踢脚(如A4)控池过牌，别轻易打光',
    '朋友局河牌突然重注，大概率真有大牌',
    '按钮位遇前位全弃，可宽范围加注偷盲',
    '牌面三张同花或连张，单凭一对需警惕',
    '底池赔率：跟 100 赢 300 需 25% 胜率',
    '别因已投筹码不舍得弃，拒绝沉没成本',
    '输大池后深呼吸紧打几手，切忌上头乱跟',
    '拿到 AA/KK 少慢打，翻前加注做大底池',
    '同花+顺子双听(15出路)翻牌胜率超 54%',
    'GTO 打底再剥削：针对爱偷鸡或紧弱对手',
    '大盲遇小加注已投 1BB，同花连张可防守',
    '4 人以上多人底池少纯偷鸡，中牌打价值',
    'AK 翻牌完全没中遇重注，该放手就放手',
    '两对以上安全牌面，分三条街打 1/2-2/3 池',
    'GTO 转牌二枪：发高牌或听牌未成最有效',
    '后门同花听牌约 +4% 胜率，可跟小额下注',
    '深码(100BB+)隐含赔率高，小对同花连更值钱'
  ];

  const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const RED_SUITS = new Set(['h', 'd']);

  const OTHER_PHRASES = [
    '你是不是炸鸡？🐔',
    '快点啊，等花都谢了',
    '这手牌有点东西',
    '给个面子，过牌吧',
    '敢不敢 All-in？',
    '这都能河杀？！😱',
    '老板大气，谢谢筹码',
    '我信你个鬼 😂',
    '演，接着演 🎭',
    '又在偷鸡了是吧？',
    '别装了，肯定有货',
    '这把你必输！',
    '手下留情啊大哥',
    '接招！看你跟不跟',
    '天牌是吧，惹不起',
    '快补码，别跑！💰'
  ];

  const SELF_PHRASES = [
    '纯纯偷鸡成功 😎',
    '手气太背了…',
    '这把稳了！',
    '我先想想，别催',
    '别逼我 All-in',
    '这牌怎么玩啊',
    '补码继续干！💪',
    '溜了溜了 🏃',
    '求来张好牌 🙏',
    '绝杀！爽！🔥',
    '心态崩了 😭',
    '先苟一波，不跟了',
    '我就看看，不说话',
    '发牌员针对我吧？',
    '今晚必须翻本！',
    '哈哈哈哈笑死我了'
  ];

  let state = null;
  let currentRoomId = null;
  let activeSession = null; // { roomId, token, name }
  let isRejoining = false;
  let hasConnectedOnce = false;
  let emoteTargetId = null;
  const activeBubbles = new Map(); // playerId -> { text, isVoice, audioUrl, timer }
  let tipIndex = Math.floor(Math.random() * POKER_TIPS.length);
  let lastTipHandNumber = -1;
  let tipsHidden = localStorage.getItem(TIPS_HIDDEN_KEY) === '1';
  let logFilter = 'all'; // all | hand | chat | chips

  // Voice speaker mute state
  let voiceMuted = false;
  let audioUnlocked = false;
  const voiceAudio = new Audio();
  voiceAudio.playsInline = true;

  const SILENT_WAV =
    'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  function unlockAudioOnce() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      }
      // Unlock HTMLAudioElement on iOS Safari with a tiny silent WAV
      voiceAudio.src = SILENT_WAV;
      const p = voiceAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          voiceAudio.pause();
          voiceAudio.currentTime = 0;
        }).catch(() => {});
      }
    } catch (_) {}
  }
  document.addEventListener('pointerdown', unlockAudioOnce, { once: true });
  document.addEventListener('touchstart', unlockAudioOnce, { once: true });

  // ==================== DOM HELPERS ====================
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(message, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    $('toast-container').appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function loadSession() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function saveSession(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function clearSession() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  // ==================== TABS & MODALS ====================
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      $('create-form').classList.toggle('hidden', tab !== 'create');
      $('join-form').classList.toggle('hidden', tab !== 'join');
    });
  });

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });

  // Check URL ?room=XXXXXX
  const urlParams = new URLSearchParams(window.location.search);
  const inviteRoom = (urlParams.get('room') || '').trim().toUpperCase();
  const saved = loadSession();

  if (saved && saved.name) {
    $('create-name').value = saved.name;
    $('join-name').value = saved.name;
  }

  if (inviteRoom) {
    $('join-room-id').value = inviteRoom;
    document.querySelector('.tab-btn[data-tab="join"]').click();
  }

  function setConnStatus(status) {
    const el = $('conn-status');
    if (!el) return;
    el.className = `conn-dot ${status}`;
    el.textContent = '●';
    if (status === 'online') el.title = '在线';
    else if (status === 'reconnecting') el.title = '重连中...';
    else el.title = '已断开';
  }

  function rejoinActiveRoom(silent = false) {
    const session = activeSession || loadSession();
    if (!session || !session.roomId || !session.token) return;
    if (isRejoining) return;
    isRejoining = true;

    socket.emit(
      'join_room',
      {
        roomId: session.roomId,
        playerName: session.name,
        token: session.token
      },
      (res) => {
        isRejoining = false;
        if (res && res.ok) {
          currentRoomId = res.roomId;
          activeSession = { roomId: res.roomId, token: res.token, name: session.name };
          saveSession(activeSession);
          enterGameView();
          setConnStatus('online');
          if (!silent) {
            showToast('已自动重连回房间', 'success');
          }
        } else if (res && res.error && res.error.includes('房间不存在')) {
          clearSession();
          activeSession = null;
          enterLobbyView();
          showToast('原房间已关闭，请重新创建或加入', 'warn');
        }
      }
    );
  }

  // Auto-reconnect ONLY when URL explicitly has matching ?room=XXXXXX;
  // Opening root URL without ?room= stays in lobby with a 1-tap resume banner so you can freely create a new room!
  if (saved && saved.roomId && saved.token) {
    if (inviteRoom && inviteRoom === saved.roomId) {
      activeSession = saved;
    } else if (!inviteRoom) {
      $('resume-banner-text').textContent = `上次在房间 ${saved.roomId}（${saved.name || '玩家'}）`;
      $('resume-banner').classList.remove('hidden');
    }
  }

  $('btn-resume-room').addEventListener('click', () => {
    const s = loadSession();
    if (!s || !s.roomId) return;
    activeSession = s;
    history.replaceState(null, '', `?room=${s.roomId}`);
    rejoinActiveRoom(false);
  });

  $('btn-dismiss-resume').addEventListener('click', () => {
    clearSession();
    activeSession = null;
    $('resume-banner').classList.add('hidden');
  });

  // Keep Render free tier awake while in a room (HTTP ping every 4 min)
  setInterval(() => {
    if (currentRoomId) {
      fetch('/api/health').catch(() => {});
    }
  }, 4 * 60 * 1000);

  // When returning from WeChat / unlocking phone / regaining network, immediately resync
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!activeSession) return;
    if (socket.disconnected) {
      setConnStatus('reconnecting');
      socket.connect();
    } else {
      socket.emit('sync_state', (res) => {
        if (!res || !res.ok) {
          rejoinActiveRoom(true);
        }
      });
    }
  });

  window.addEventListener('online', () => {
    if (!activeSession) return;
    setConnStatus('reconnecting');
    if (socket.disconnected) {
      socket.connect();
    } else {
      rejoinActiveRoom(true);
    }
  });

  function enterGameView() {
    $('lobby-view').classList.add('hidden');
    $('game-view').classList.remove('hidden');
  }

  function enterLobbyView() {
    $('game-view').classList.add('hidden');
    $('lobby-view').classList.remove('hidden');
    state = null;
    currentRoomId = null;
  }

  // ==================== CREATE & JOIN ====================
  $('create-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const [sb, bb] = $('create-blinds').value.split('/').map(Number);
    const playerName = $('create-name').value.trim();
    const pin = $('create-pin').value.trim();
    if (pin && !/^\d{3}$/.test(pin)) {
      showToast('个人密码请填写 3 位数字（或留空）', 'warn');
      return;
    }
    const roomName = $('create-room-name').value.trim();
    const defaultBuyIn = Number($('create-buyin').value) || 1000;
    const password = $('create-password').value.trim();
    const requireRebuyApproval = $('create-approval').checked;

    socket.emit(
      'create_room',
      {
        playerName,
        pin,
        roomName,
        smallBlind: sb,
        bigBlind: bb,
        defaultBuyIn,
        password,
        requireRebuyApproval
      },
      (res) => {
        if (!res || !res.ok) {
          showToast(res?.error || '创建房间失败', 'error');
          return;
        }
        currentRoomId = res.roomId;
        activeSession = { roomId: res.roomId, token: res.token, name: playerName };
        saveSession(activeSession);
        history.replaceState(null, '', `?room=${res.roomId}`);
        enterGameView();
        setConnStatus('online');
        showToast(`房间 ${res.roomId} 创建成功，点顶部房间号可复制邀请链接`, 'success');
      }
    );
  });

  $('join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const roomId = $('join-room-id').value.trim().toUpperCase();
    const playerName = $('join-name').value.trim();
    const pin = $('join-pin').value.trim();
    if (pin && !/^\d{3}$/.test(pin)) {
      showToast('个人密码请填写 3 位数字（或留空）', 'warn');
      return;
    }
    const password = $('join-password').value.trim();
    const existing = loadSession();
    const token = existing && existing.roomId === roomId ? existing.token : undefined;

    function submitJoin(allowTakeover = false) {
      socket.emit('join_room', { roomId, playerName, pin, password, token, allowTakeover }, (res) => {
        if (!res || !res.ok) {
          if (res?.code === 'NAME_IN_USE_ONLINE' && !allowTakeover) {
            if (confirm(res.error)) {
              submitJoin(true);
            }
            return;
          }
          showToast(res?.error || '加入房间失败', 'error');
          return;
        }
        currentRoomId = res.roomId;
        activeSession = { roomId: res.roomId, token: res.token, name: playerName };
        saveSession(activeSession);
        history.replaceState(null, '', `?room=${res.roomId}`);
        enterGameView();
        setConnStatus('online');
        if (res.tookOver) {
          showToast(`已成功接管「${playerName}」的原座位和筹码`, 'success');
        }
      });
    }

    submitJoin(false);
  });

  // ==================== TOP BAR ACTIONS ====================
  $('btn-copy-invite').addEventListener('click', () => {
    if (!currentRoomId) return;
    const link = `${window.location.origin}/?room=${currentRoomId}`;
    navigator.clipboard
      .writeText(link)
      .then(() => showToast(`邀请链接已复制：${link}`, 'success'))
      .catch(() => showToast(`房间号：${currentRoomId}`, 'info'));
  });

  // ==================== STEALTH / 摸鱼模式 ====================
  let stealthMode = localStorage.getItem(STEALTH_KEY) === '1';

  function applyStealthMode() {
    document.body.classList.toggle('stealth-mode', stealthMode);
    document.title = stealthMode ? 'Q4 项目进度看板 - 工作台' : '朋友局德州扑克';
    const btn = $('btn-toggle-stealth');
    if (btn) {
      btn.textContent = stealthMode ? '还原' : '办公';
    }
  }

  function toggleStealthMode(silent = false) {
    stealthMode = !stealthMode;
    localStorage.setItem(STEALTH_KEY, stealthMode ? '1' : '0');
    applyStealthMode();
    if (!silent) {
      showToast(stealthMode ? '已切换办公伪装模式（仅自己可见）' : '已恢复正常牌桌界面', 'info');
    }
  }

  function applyTipsVisibility() {
    $('tips-bar').classList.toggle('hidden', tipsHidden);
    const btn = $('btn-toggle-tips');
    if (btn) {
      btn.textContent = tipsHidden ? '💡 打法攻略条：已隐藏' : '💡 打法攻略条：显示';
    }
  }

  function renderTipText() {
    $('tip-text').textContent = `💡 ${POKER_TIPS[tipIndex % POKER_TIPS.length]}`;
  }

  function closeMoreMenu() {
    $('more-menu').classList.add('hidden');
  }

  applyStealthMode();
  applyTipsVisibility();
  renderTipText();

  $('btn-more-menu').addEventListener('click', (e) => {
    e.stopPropagation();
    $('more-menu').classList.toggle('hidden');
  });

  document.addEventListener('pointerdown', (e) => {
    if (!$('more-menu').classList.contains('hidden')) {
      if (!e.target.closest('.more-menu-wrap')) {
        closeMoreMenu();
      }
    }
  });

  $('btn-toggle-stealth').addEventListener('click', () => {
    toggleStealthMode(false);
  });

  $('btn-toggle-tips').addEventListener('click', () => {
    tipsHidden = !tipsHidden;
    localStorage.setItem(TIPS_HIDDEN_KEY, tipsHidden ? '1' : '0');
    applyTipsVisibility();
    closeMoreMenu();
  });

  function pickRandomTipIndex() {
    if (POKER_TIPS.length <= 1) return 0;
    let next = tipIndex;
    while (next === tipIndex) {
      next = Math.floor(Math.random() * POKER_TIPS.length);
    }
    return next;
  }

  $('btn-next-tip').addEventListener('click', () => {
    tipIndex = pickRandomTipIndex();
    renderTipText();
  });

  $('btn-open-guide').addEventListener('click', () => {
    openModal('guide-modal');
  });

  // Desktop quick panic key: press Esc to toggle stealth mode (when no modal is open)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const anyModalOpen = ['rebuy-modal', 'ledger-modal', 'admin-modal', 'guide-modal'].some(
      (id) => !$(id).classList.contains('hidden')
    );
    if (!anyModalOpen && !$('game-view').classList.contains('hidden')) {
      toggleStealthMode(true);
    }
  });

  $('btn-toggle-audio').addEventListener('click', () => {
    unlockAudioOnce();
    voiceMuted = !voiceMuted;
    $('btn-toggle-audio').textContent = voiceMuted ? '🔇 听筒静音：已静音' : '🔊 听筒声音：开启';
    closeMoreMenu();
    for (const peer of rtcPeers.values()) {
      if (peer.audioEl) peer.audioEl.muted = voiceMuted;
    }
    showToast(voiceMuted ? '已静音其他人的实时语音' : '已恢复播放实时语音', 'info');
  });

  $('btn-open-rebuy').addEventListener('click', () => {
    renderRebuyModal();
    openModal('rebuy-modal');
  });

  $('btn-open-ledger').addEventListener('click', () => {
    renderLedgerModal();
    openModal('ledger-modal');
  });

  $('btn-open-admin').addEventListener('click', () => {
    renderAdminModal();
    openModal('admin-modal');
  });

  $('btn-toggle-log').addEventListener('click', () => {
    closeMoreMenu();
    $('log-drawer').classList.toggle('hidden');
  });
  $('btn-close-log').addEventListener('click', () => {
    $('log-drawer').classList.add('hidden');
  });

  $('log-filters').querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      logFilter = btn.dataset.filter;
      $('log-filters').querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      renderActionLog();
    });
  });

  function classifyLogEntry(msg) {
    if (msg.startsWith('--- 第')) return { kind: 'hand-start', group: 'hand' };
    if (msg.startsWith('🏆')) return { kind: 'win', group: 'hand' };
    if (msg.startsWith('翻牌：') || msg.startsWith('转牌：') || msg.startsWith('河牌：') || msg.startsWith('🃏')) {
      return { kind: 'board', group: 'hand' };
    }
    if (msg.startsWith('💬')) return { kind: 'chat', group: 'chat' };
    if (msg.includes('补码') || msg.includes('管理员') || msg.includes('盲注') || msg.includes('退码')) {
      return { kind: 'chips', group: 'chips' };
    }
    return { kind: 'normal', group: 'hand' };
  }

  function formatLogMessageHtml(msg) {
    // Escape first, then prettify card codes like As, 10h, Kd, 7c into crisp colored suit symbols
    const escaped = escapeHtml(msg);
    return escaped.replace(/\b(10|[2-9JQKA])([shdc])\b/g, (_m, rank, suit) => {
      const sym = SUIT_SYMBOLS[suit] || suit;
      const cls = RED_SUITS.has(suit) ? 'log-suit-red' : 'log-suit-blk';
      return `<span class="${cls}">${rank}${sym}</span>`;
    });
  }

  function renderActionLog() {
    if (!state) return;
    const listEl = $('action-log-list');
    const wasAtBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 40;

    const entries = (state.actionLog || []).filter((l) => {
      if (logFilter === 'all') return true;
      return classifyLogEntry(l.message || '').group === logFilter;
    });

    listEl.innerHTML = entries.length
      ? entries
          .map((l) => {
            const { kind } = classifyLogEntry(l.message || '');
            const t = l.time
              ? new Date(l.time).toLocaleTimeString('zh-CN', { hour12: false })
              : '';
            return `<div class="log-entry kind-${kind}">
              <span class="log-time">${t}</span>
              <span class="log-msg">${formatLogMessageHtml(l.message)}</span>
            </div>`;
          })
          .join('')
      : '<div class="tip-text" style="text-align:center;margin-top:20px;">暂无此类记录</div>';

    if (wasAtBottom) {
      listEl.scrollTop = listEl.scrollHeight;
    }
  }

  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('chat-input').value.trim();
    if (!text) return;
    socket.emit('chat_message', { text }, (res) => {
      if (res && res.ok) {
        $('chat-input').value = '';
      } else {
        showToast(res?.error || '发送失败', 'error');
      }
    });
  });

  // ==================== SEAT & GAME CONTROLS ====================
  $('btn-sit-out').addEventListener('click', () => {
    if (!state || !state.me) return;
    socket.emit('toggle_sit_out', { sitOut: !state.me.sittingOut }, (res) => {
      if (!res?.ok) showToast(res?.error || '操作失败', 'error');
    });
  });

  $('btn-stand-up').addEventListener('click', () => {
    socket.emit('stand_up', (res) => {
      if (!res?.ok) showToast(res?.error || '离座失败', 'error');
    });
  });

  $('btn-admin-start').addEventListener('click', () => {
    socket.emit('start_game', (res) => {
      if (!res?.ok) showToast(res?.error || '无法开始牌局', 'error');
    });
  });

  $('btn-reveal-cards').addEventListener('click', () => {
    socket.emit('reveal_cards', (res) => {
      if (!res?.ok) showToast(res?.error || '亮牌失败', 'error');
      else showToast('已亮出底牌', 'success');
    });
  });

  $('btn-prefold').addEventListener('click', () => {
    if (!state || !state.me) return;
    const next = !state.me.preFold;
    socket.emit('set_prefold', { enabled: next }, (res) => {
      if (!res?.ok) showToast(res?.error || '设置失败', 'error');
    });
  });

  // ==================== WEBRTC REAL-TIME VOICE ROOM (开麦 / 闭麦自由聊) ====================
  const RTC_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };

  let inVoiceRoom = false;
  let micMuted = false;
  let localVoiceStream = null;
  const rtcPeers = new Map(); // peerPlayerId -> { pc, audioEl, pendingCandidates }
  const voiceMembers = new Map(); // playerId -> { muted }

  function showBubble(playerId, { text, durationMs = 4500 }) {
    const prev = activeBubbles.get(playerId);
    if (prev && prev.timer) clearTimeout(prev.timer);
    const timer = setTimeout(() => {
      activeBubbles.delete(playerId);
      renderState();
    }, durationMs);
    activeBubbles.set(playerId, { text, shownAt: Date.now(), timer });
    renderState();
  }

  function updateVoiceUi() {
    const toggleBtn = $('btn-voice-toggle');
    const leaveBtn = $('btn-voice-leave');
    if (!toggleBtn || !leaveBtn) return;

    if (!inVoiceRoom) {
      toggleBtn.className = 'btn btn-sm btn-voice';
      toggleBtn.textContent = '🎙️ 加入语音';
      leaveBtn.classList.add('hidden');
    } else if (micMuted) {
      toggleBtn.className = 'btn btn-sm btn-voice muted';
      toggleBtn.textContent = '🔇 已闭麦';
      leaveBtn.classList.remove('hidden');
    } else {
      toggleBtn.className = 'btn btn-sm btn-voice live';
      toggleBtn.textContent = '🎙️ 开麦中';
      leaveBtn.classList.remove('hidden');
    }
  }

  function closePeerConnection(peerId) {
    const entry = rtcPeers.get(peerId);
    if (!entry) return;
    try { entry.pc.close(); } catch (_) {}
    if (entry.audioEl) {
      try {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      } catch (_) {}
    }
    rtcPeers.delete(peerId);
  }

  function createPeerConnection(peerId) {
    closePeerConnection(peerId);
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const entry = { pc, audioEl: null, pendingCandidates: [] };
    rtcPeers.set(peerId, entry);

    if (localVoiceStream) {
      localVoiceStream.getTracks().forEach((track) => {
        pc.addTrack(track, localVoiceStream);
      });
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        socket.emit('voice_signal', { targetPlayerId: peerId, candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams && ev.streams[0];
      if (!stream) return;
      if (!entry.audioEl) {
        const audio = document.createElement('audio');
        audio.autoplay = true;
        audio.playsInline = true;
        audio.muted = voiceMuted;
        audio.style.display = 'none';
        document.body.appendChild(audio);
        entry.audioEl = audio;
      }
      entry.audioEl.srcObject = stream;
      const p = entry.audioEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        closePeerConnection(peerId);
      }
    };

    return entry;
  }

  async function joinVoiceRoom() {
    unlockAudioOnce();
    if (!currentRoomId) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      showToast('当前浏览器不支持实时语音，请用 Safari / Chrome 打开', 'warn');
      return;
    }

    const toggleBtn = $('btn-voice-toggle');
    toggleBtn.disabled = true;
    toggleBtn.textContent = '连接中...';

    try {
      localVoiceStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });

      inVoiceRoom = true;
      micMuted = false;
      updateVoiceUi();

      socket.emit('voice_join', async (res) => {
        toggleBtn.disabled = false;
        if (!res || !res.ok) {
          leaveVoiceRoom(false);
          showToast(res?.error || '加入语音失败', 'error');
          return;
        }
        showToast('已接入实时语音（点击按钮可随时闭麦）', 'success');
        // Newcomer initiates WebRTC offers to all existing peers in the voice room
        const peers = res.peers || [];
        for (const peer of peers) {
          try {
            const entry = createPeerConnection(peer.playerId);
            const offer = await entry.pc.createOffer();
            await entry.pc.setLocalDescription(offer);
            socket.emit('voice_signal', {
              targetPlayerId: peer.playerId,
              sdp: entry.pc.localDescription
            });
          } catch (_) {}
        }
      });
    } catch (_) {
      toggleBtn.disabled = false;
      updateVoiceUi();
      showToast('无法打开麦克风，请在浏览器中允许麦克风权限', 'error');
    }
  }

  function leaveVoiceRoom(notifyServer = true) {
    if (notifyServer && inVoiceRoom) {
      socket.emit('voice_leave', () => {});
    }
    inVoiceRoom = false;
    micMuted = false;
    for (const peerId of [...rtcPeers.keys()]) {
      closePeerConnection(peerId);
    }
    if (localVoiceStream) {
      localVoiceStream.getTracks().forEach((t) => t.stop());
      localVoiceStream = null;
    }
    updateVoiceUi();
  }

  function toggleVoiceMic() {
    if (!inVoiceRoom) {
      joinVoiceRoom();
      return;
    }
    micMuted = !micMuted;
    if (localVoiceStream) {
      localVoiceStream.getAudioTracks().forEach((t) => {
        t.enabled = !micMuted;
      });
    }
    socket.emit('voice_mute_state', { muted: micMuted }, () => {});
    updateVoiceUi();
  }

  $('btn-voice-toggle').addEventListener('click', () => toggleVoiceMic());
  $('btn-voice-leave').addEventListener('click', () => {
    leaveVoiceRoom(true);
    showToast('已退出实时语音', 'info');
  });

  // ==================== NON-BLOCKING EMOTE TRAY & BOTTOM CHAT ====================
  function setChatTarget(player) {
    if (!player || !state?.me || player.id === state.me.id) {
      emoteTargetId = null;
      $('chat-target-pill').classList.add('hidden');
      $('chat-target-pill').textContent = '';
      $('bottom-chat-input').placeholder = '输入聊天飘桌面...';
    } else {
      emoteTargetId = player.id;
      $('chat-target-pill').textContent = `@${player.name} ✕`;
      $('chat-target-pill').classList.remove('hidden');
      $('bottom-chat-input').placeholder = `向 ${player.name} 喊话...`;
    }
  }

  function openEmoteTray(player) {
    if (!state || !state.me) return;
    $('raise-panel').classList.add('hidden');
    const isSelf = !player || player.id === state.me.id;
    setChatTarget(isSelf ? null : player);
    $('emote-tray-title').textContent = isSelf ? '快捷常用语' : `向 ${player.name} 喊话`;
    const phrases = isSelf ? SELF_PHRASES : OTHER_PHRASES;
    $('emote-phrase-grid').innerHTML = phrases
      .map((txt) => `<button type="button" class="emote-btn" data-phrase="${escapeHtml(txt)}">${escapeHtml(txt)}</button>`)
      .join('');
    $('emote-phrase-grid').querySelectorAll('[data-phrase]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sendEmote(btn.dataset.phrase);
      });
    });
    $('emote-tray').classList.remove('hidden');
  }

  function closeEmoteTray() {
    $('emote-tray').classList.add('hidden');
  }

  function sendEmote(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    socket.emit('send_emote', { targetPlayerId: emoteTargetId, text: clean }, (res) => {
      if (!res?.ok) {
        showToast(res?.error || '发送失败', 'error');
      } else {
        closeEmoteTray();
        $('bottom-chat-input').value = '';
        setChatTarget(null);
      }
    });
  }

  $('btn-toggle-emote').addEventListener('click', () => {
    if (!$('emote-tray').classList.contains('hidden')) {
      closeEmoteTray();
    } else {
      openEmoteTray(null);
    }
  });

  $('btn-close-emote-tray').addEventListener('click', () => closeEmoteTray());

  // Tap anywhere outside the quick-phrase tray to dismiss it cleanly
  document.addEventListener('pointerdown', (e) => {
    if (!$('emote-tray').classList.contains('hidden')) {
      if (!e.target.closest('#emote-tray, #btn-toggle-emote, [data-player-id]')) {
        closeEmoteTray();
      }
    }
  });

  $('chat-target-pill').addEventListener('click', () => setChatTarget(null));

  $('bottom-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sendEmote($('bottom-chat-input').value);
  });

  // ==================== BETTING CONTROLS ====================
  function syncRaiseValue(rawVal) {
    if (!state || !state.myTurn) return;
    const t = state.myTurn;
    const clamped = Math.max(t.minRaiseTo, Math.min(t.maxBet, Math.round(Number(rawVal) || t.minRaiseTo)));
    $('raise-slider').value = clamped;
    $('raise-input').value = clamped;
    if (clamped >= t.maxBet) {
      $('btn-confirm-raise').textContent = `确认全下 ${clamped}`;
    } else {
      $('btn-confirm-raise').textContent = t.currentBet === 0 ? `下注 ${clamped}` : `加注至 ${clamped}`;
    }
  }

  $('btn-fold').addEventListener('click', () => sendAction('fold'));

  $('btn-check-call').addEventListener('click', () => {
    if (!state || !state.myTurn) return;
    sendAction(state.myTurn.canCheck ? 'check' : 'call');
  });

  $('btn-toggle-raise').addEventListener('click', () => {
    closeEmoteTray();
    $('raise-panel').classList.toggle('hidden');
    if (!$('raise-panel').classList.contains('hidden')) {
      syncRaiseValue($('raise-input').value);
    }
  });

  $('raise-slider').addEventListener('input', () => {
    syncRaiseValue($('raise-slider').value);
  });

  $('raise-input').addEventListener('input', () => {
    syncRaiseValue($('raise-input').value);
  });

  $('btn-raise-minus').addEventListener('click', () => {
    if (!state || !state.myTurn) return;
    const step = Math.max(1, state.bigBlind || 20);
    syncRaiseValue(Number($('raise-input').value) - step);
  });

  $('btn-raise-plus').addEventListener('click', () => {
    if (!state || !state.myTurn) return;
    const step = Math.max(1, state.bigBlind || 20);
    syncRaiseValue(Number($('raise-input').value) + step);
  });

  document.querySelectorAll('[data-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state || !state.myTurn) return;
      const t = state.myTurn;
      const pot = state.pot || state.bigBlind * 2;
      let target = t.minRaiseTo;
      const kind = btn.dataset.quick;
      if (kind === 'min') target = t.minRaiseTo;
      else if (kind === 'half') target = Math.max(t.minRaiseTo, Math.round(t.currentBet + pot * 0.5));
      else if (kind === 'twothirds') target = Math.max(t.minRaiseTo, Math.round(t.currentBet + pot * 0.67));
      else if (kind === 'pot') target = Math.max(t.minRaiseTo, Math.round(t.currentBet + pot));
      else if (kind === 'allin') {
        sendAction('allin');
        return;
      }
      syncRaiseValue(target);
    });
  });

  $('btn-confirm-raise').addEventListener('click', () => {
    const val = Number($('raise-input').value);
    sendAction('raise', val);
  });

  function sendAction(action, amount) {
    if (socket.disconnected) {
      showToast('网络重连中，请稍候...', 'warn');
      socket.connect();
      return;
    }
    socket.emit('player_action', { action, amount }, (res) => {
      if (!res || !res.ok) {
        if (res?.error === '未加入房间' && activeSession) {
          rejoinActiveRoom(true);
          showToast('正在同步房间状态，请再试一次', 'warn');
        } else {
          showToast(res?.error || '操作失败', 'error');
        }
      } else {
        $('raise-panel').classList.add('hidden');
      }
    });
  }

  // ==================== REBUY MODAL ====================
  document.querySelectorAll('[data-rebuy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('rebuy-amount').value = btn.dataset.rebuy;
    });
  });

  $('rebuy-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = Number($('rebuy-amount').value);
    const note = $('rebuy-note').value.trim();
    socket.emit('request_rebuy', { amount, note }, (res) => {
      if (!res || !res.ok) {
        showToast(res?.error || '补码申请失败', 'error');
        return;
      }
      $('rebuy-note').value = '';
      if (res.autoApproved) {
        showToast(
          res.immediate ? `补码 +${res.amount} 已立即到账` : `补码 +${res.amount} 已登记，本局结束后自动到账`,
          'success'
        );
        closeModal('rebuy-modal');
      } else {
        showToast('补码申请已提交，等待管理员审批', 'info');
        renderRebuyModal();
      }
    });
  });

  function renderRebuyModal() {
    if (!state) return;
    const isAdmin = state.me?.isAdmin;
    if (isAdmin || !state.requireRebuyApproval) {
      $('rebuy-mode-tip').textContent =
        '当前可直接补码（若正在牌局中，补码将在本局结束后自动生效，并计入账本）。';
    } else {
      $('rebuy-mode-tip').textContent =
        '当前开启了管理员审批：提交后管理员同意即可生效（牌局中则下局自动到账）。';
    }

    const mine = (state.rebuyRequests || []).filter((r) => r.playerId === state.me?.id);
    if (mine.length > 0) {
      $('my-pending-rebuys').classList.remove('hidden');
      $('my-pending-rebuys-list').innerHTML = mine
        .map(
          (r) =>
            `<div class="list-row"><span>申请 +${r.amount} ${r.note ? `(${escapeHtml(r.note)})` : ''}</span><span style="color:#eab308">待审批</span></div>`
        )
        .join('');
    } else {
      $('my-pending-rebuys').classList.add('hidden');
    }
  }

  // ==================== LEDGER MODAL ====================
  $('btn-copy-settlement').addEventListener('click', () => {
    if (!state) return;
    const lines = [
      `【${state.name} 结算单】房间号: ${state.roomId} | 共 ${state.handNumber} 局`,
      '------------------------'
    ];
    const sorted = [...state.ledger.players].sort((a, b) => b.net - a.net);
    for (const p of sorted) {
      const sign = p.net > 0 ? '+' : '';
      lines.push(`${p.name}：买入 ${p.totalBuyIn} | 剩余 ${p.currentChips} | 盈亏 ${sign}${p.net}`);
    }
    const text = lines.join('\n');
    navigator.clipboard
      .writeText(text)
      .then(() => showToast('结算单已复制，可直接粘贴到微信群', 'success'))
      .catch(() => showToast('复制失败，请手动截图', 'warn'));
  });

  function renderLedgerModal() {
    if (!state) return;
    const sorted = [...state.ledger.players].sort((a, b) => b.net - a.net);
    $('ledger-summary-body').innerHTML = sorted
      .map((p) => {
        const cls = p.net > 0 ? 'profit-pos' : p.net < 0 ? 'profit-neg' : '';
        const sign = p.net > 0 ? '+' : '';
        return `<tr>
          <td>${escapeHtml(p.name)}</td>
          <td>${p.totalBuyIn}</td>
          <td>${p.currentChips}</td>
          <td class="${cls}">${sign}${p.net}</td>
        </tr>`;
      })
      .join('');

    const hist = state.ledger.history || [];
    $('ledger-history-list').innerHTML = hist.length
      ? hist
          .map((h) => {
            const t = new Date(h.time).toLocaleTimeString('zh-CN', { hour12: false });
            const sign = h.amount > 0 ? '+' : '';
            const cls = h.amount > 0 ? 'profit-pos' : 'profit-neg';
            return `<div class="list-row">
              <span>${escapeHtml(h.playerName)} · ${escapeHtml(h.note || h.type)} <small style="color:#94a3b8">(${t}, 操作人:${escapeHtml(h.by)})</small></span>
              <span class="${cls}">${sign}${h.amount}</span>
            </div>`;
          })
          .join('')
      : '<div class="tip-text">暂无明细</div>';
  }

  // ==================== ADMIN MODAL ====================
  $('adm-btn-next-hand').addEventListener('click', () => {
    socket.emit('start_game', (res) => {
      if (!res?.ok) showToast(res?.error || '无法开始下一局', 'error');
      else closeModal('admin-modal');
    });
  });

  $('adm-btn-pause').addEventListener('click', () => {
    if (!state) return;
    socket.emit('admin_update_settings', { paused: !state.paused }, (res) => {
      if (!res?.ok) showToast(res?.error || '操作失败', 'error');
    });
  });

  $('adm-chk-approval').addEventListener('change', (e) => {
    socket.emit('admin_update_settings', { requireRebuyApproval: e.target.checked }, (res) => {
      if (!res?.ok) showToast(res?.error || '设置失败', 'error');
    });
  });

  $('adm-chk-autodeal').addEventListener('change', (e) => {
    socket.emit('admin_update_settings', { autoDeal: e.target.checked }, (res) => {
      if (!res?.ok) showToast(res?.error || '设置失败', 'error');
    });
  });

  $('adm-deal-delay').addEventListener('change', (e) => {
    const sec = Number(e.target.value);
    socket.emit('admin_update_settings', { autoDealDelaySec: sec }, (res) => {
      if (!res?.ok) showToast(res?.error || '设置失败', 'error');
      else showToast(`已设置下局间隔为 ${sec} 秒`, 'success');
    });
  });

  $('adm-turn-timeout').addEventListener('change', (e) => {
    const sec = Number(e.target.value);
    socket.emit('admin_update_settings', { turnTimeoutSec: sec }, (res) => {
      if (!res?.ok) showToast(res?.error || '设置失败', 'error');
      else showToast(sec === 0 ? '已关闭思考限时' : `已设置思考限时为 ${Math.round(sec / 60)} 分钟`, 'success');
    });
  });

  $('adm-blinds-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const sb = Number($('adm-sb').value);
    const bb = Number($('adm-bb').value);
    socket.emit('admin_update_settings', { smallBlind: sb, bigBlind: bb }, (res) => {
      if (!res?.ok) showToast(res?.error || '修改失败', 'error');
      else showToast('盲注已更新', 'success');
    });
  });

  function renderAdminModal() {
    if (!state || !state.me?.isAdmin) return;

    // Pending rebuy approvals
    const reqs = state.rebuyRequests || [];
    if (reqs.length === 0) {
      $('admin-rebuy-list').innerHTML = '<div class="tip-text" style="margin:0">暂无待审批补码申请</div>';
    } else {
      $('admin-rebuy-list').innerHTML = reqs
        .map(
          (r) => `<div class="list-row">
            <div>
              <strong>${escapeHtml(r.playerName)}</strong> 申请补码 <strong style="color:#4ade80">+${r.amount}</strong>
              ${r.note ? `<div style="font-size:12px;color:#94a3b8">备注：${escapeHtml(r.note)}</div>` : ''}
            </div>
            <div class="list-row-actions">
              <button class="btn btn-xs btn-primary" data-approve="${r.id}">同意</button>
              <button class="btn btn-xs btn-danger" data-reject="${r.id}">拒绝</button>
            </div>
          </div>`
        )
        .join('');

      $('admin-rebuy-list').querySelectorAll('[data-approve]').forEach((btn) => {
        btn.addEventListener('click', () => {
          socket.emit('admin_approve_rebuy', { requestId: btn.dataset.approve }, (res) => {
            if (!res?.ok) showToast(res?.error || '审批失败', 'error');
          });
        });
      });
      $('admin-rebuy-list').querySelectorAll('[data-reject]').forEach((btn) => {
        btn.addEventListener('click', () => {
          socket.emit('admin_reject_rebuy', { requestId: btn.dataset.reject }, (res) => {
            if (!res?.ok) showToast(res?.error || '操作失败', 'error');
          });
        });
      });
    }

    // Settings
    $('adm-btn-pause').textContent = state.paused ? '恢复自动开局' : '本局后暂停';
    $('adm-chk-approval').checked = state.requireRebuyApproval;
    $('adm-chk-autodeal').checked = state.autoDeal;
    $('adm-deal-delay').value = String(state.autoDealDelaySec || 5);
    $('adm-turn-timeout').value = String(state.turnTimeoutSec !== undefined ? state.turnTimeoutSec : 120);
    if (document.activeElement !== $('adm-sb')) $('adm-sb').value = state.pendingBlinds?.smallBlind || state.smallBlind;
    if (document.activeElement !== $('adm-bb')) $('adm-bb').value = state.pendingBlinds?.bigBlind || state.bigBlind;

    // Players list
    $('admin-players-list').innerHTML = state.players
      .map((p) => {
        const isSelf = p.id === state.me.id;
        return `<div class="list-row">
          <div>
            <strong>${p.isAdmin ? '👑 ' : ''}${escapeHtml(p.name)}</strong>
            <span style="color:#eab308;margin-left:6px">筹码 ${p.chips}${p.pendingRebuy > 0 ? ` (+${p.pendingRebuy}待生效)` : ''}</span>
            <span style="color:#94a3b8;font-size:12px;margin-left:6px">${p.seat !== null ? `${p.seat + 1}号位` : '旁观'}${!p.connected ? ' · 离线' : ''}</span>
          </div>
          <div class="list-row-actions">
            <button class="btn btn-xs btn-primary" data-add1k="${p.id}">+1000</button>
            <button class="btn btn-xs btn-ghost" data-custom-chip="${p.id}">调码</button>
            ${!isSelf ? `<button class="btn btn-xs btn-ghost" data-transfer="${p.id}">转管理</button>` : ''}
            ${!isSelf ? `<button class="btn btn-xs btn-gold" data-kick-keep="${p.id}">踢出(留码)</button>` : ''}
            ${!isSelf ? `<button class="btn btn-xs btn-danger" data-kick-drop="${p.id}">清零移除</button>` : ''}
          </div>
        </div>`;
      })
      .join('');

    $('admin-players-list').querySelectorAll('[data-add1k]').forEach((btn) => {
      btn.addEventListener('click', () => {
        socket.emit('admin_adjust_chips', { targetPlayerId: btn.dataset.add1k, delta: 1000, note: '管理员快捷发码' }, (res) => {
          if (!res?.ok) showToast(res?.error || '操作失败', 'error');
          else showToast('已发码 +1000', 'success');
        });
      });
    });

    $('admin-players-list').querySelectorAll('[data-custom-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = prompt('输入增减筹码数（正数发码，负数退码，例如 500 或 -500）：', '1000');
        if (raw === null) return;
        const delta = Number(raw);
        if (!Number.isFinite(delta) || delta === 0) {
          showToast('请输入非零数字', 'warn');
          return;
        }
        socket.emit('admin_adjust_chips', { targetPlayerId: btn.dataset.customChip, delta, note: delta > 0 ? '管理员发码' : '管理员退码' }, (res) => {
          if (!res?.ok) showToast(res?.error || '操作失败', 'error');
          else showToast(`筹码已调整 ${delta > 0 ? '+' : ''}${delta}`, 'success');
        });
      });
    });

    $('admin-players-list').querySelectorAll('[data-transfer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('确定要将管理员权限转让给该玩家吗？')) return;
        socket.emit('admin_transfer', { targetPlayerId: btn.dataset.transfer }, (res) => {
          if (!res?.ok) showToast(res?.error || '转让失败', 'error');
          else {
            showToast('已转让管理员权限', 'info');
            closeModal('admin-modal');
          }
        });
      });
    });

    $('admin-players-list').querySelectorAll('[data-kick-keep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('确定将该玩家请离牌桌吗？（会保留他的筹码和账本，下次用原昵称进来可继续）')) return;
        socket.emit('admin_kick', { targetPlayerId: btn.dataset.kickKeep, keepChips: true }, (res) => {
          if (!res?.ok) showToast(res?.error || '操作失败', 'error');
          else showToast('已请离牌桌并保留其筹码', 'info');
        });
      });
    });

    $('admin-players-list').querySelectorAll('[data-kick-drop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('警告：彻底移除会清除该玩家的筹码和账本记录，确定吗？（如只需请离请点「踢出(留码)」）')) return;
        socket.emit('admin_kick', { targetPlayerId: btn.dataset.kickDrop, keepChips: false }, (res) => {
          if (!res?.ok) showToast(res?.error || '移除失败', 'error');
          else showToast('已彻底移除该玩家', 'warn');
        });
      });
    });
  }

  // ==================== RENDERING ====================
  function renderCardHtml(card, small = false) {
    const sizeCls = small ? 'sm' : '';
    if (!card) return `<div class="card slot ${sizeCls}"></div>`;
    if (card.hidden) return `<div class="card back ${sizeCls}"></div>`;
    const colorCls = RED_SUITS.has(card.suit) ? 'red' : '';
    return `<div class="card ${sizeCls} ${colorCls}">
      <span class="rank">${escapeHtml(card.label)}</span>
      <span class="suit">${SUIT_SYMBOLS[card.suit] || ''}</span>
    </div>`;
  }

  function renderState() {
    if (!state) return;

    // Header
    $('hdr-room-name').textContent = state.name;
    $('hdr-room-id').textContent = state.roomId;
    const blindTxt = state.pendingBlinds
      ? `${state.smallBlind}/${state.bigBlind}→${state.pendingBlinds.smallBlind}/${state.pendingBlinds.bigBlind}`
      : `${state.smallBlind}/${state.bigBlind}`;
    $('hdr-blinds').textContent = blindTxt;
    $('hdr-hand').textContent = `第 ${state.handNumber} 局`;

    // Pick a fresh random strategy tip on each new hand
    if (state.handNumber !== lastTipHandNumber) {
      lastTipHandNumber = state.handNumber;
      if (state.handNumber > 0) {
        tipIndex = pickRandomTipIndex();
        renderTipText();
      }
    }

    // Admin button & badge
    const isAdmin = Boolean(state.me?.isAdmin);
    $('btn-open-admin').classList.toggle('hidden', !isAdmin);
    if (isAdmin) {
      const cnt = state.pendingRebuyCount || 0;
      $('admin-badge').textContent = cnt;
      $('admin-badge').classList.toggle('hidden', cnt === 0);
    }

    // Pot & Side Pots
    $('pot-display').textContent = `底池 ${state.pot}`;
    if (state.pots && state.pots.length > 1) {
      $('side-pots-display').classList.remove('hidden');
      $('side-pots-display').textContent = state.pots
        .map((p, i) => `${i === 0 ? '主池' : `边池${i}`} ${p.amount}`)
        .join(' · ');
    } else {
      $('side-pots-display').classList.add('hidden');
    }

    // Community Cards (5 slots)
    const commHtml = [];
    for (let i = 0; i < 5; i++) {
      commHtml.push(renderCardHtml(state.communityCards[i], false));
    }
    $('community-cards').innerHTML = commHtml.join('');

    const phaseMap = {
      waiting: '等待开局',
      preflop: '翻前下注',
      flop: '翻牌圈',
      turn: '转牌圈',
      river: '河牌圈',
      showdown: '摊牌结算'
    };
    function updateStatusBannerText() {
      if (!state) return;
      if (state.phase === 'showdown' && state.winners.length > 0) {
        const winText = state.winners
          .map((w) => `🏆 ${w.playerName} +${w.amount}（${w.handName}）`)
          .join(' | ');
        $('status-banner').textContent = winText + (state.paused ? ' · 已暂停' : '');
      } else if (state.phase === 'waiting') {
        $('status-banner').textContent = isAdmin
          ? '人数满 2 人后，点击右下角「开始游戏」发牌'
          : '等待管理员开始游戏...';
      } else {
        const activePlayer =
          state.turnSeat !== null && state.turnSeat !== undefined
            ? state.players.find((p) => p.seat === state.turnSeat)
            : null;
        if (activePlayer) {
          let timerSuffix = '';
          if (state.turnDeadline) {
            const leftSec = Math.max(0, Math.ceil((state.turnDeadline - Date.now()) / 1000));
            if (leftSec <= 30) {
              timerSuffix = `（⏱ ${leftSec}s）`;
            }
          }
          $('status-banner').textContent = `${phaseMap[state.phase]} · 等待 ${activePlayer.name} 行动${timerSuffix}`;
        } else {
          $('status-banner').textContent = `${phaseMap[state.phase]} · 发牌中...`;
        }
      }
    }
    updateStatusBannerText();

    // Render 9 seats (rotate so my seat is at visual pos 0)
    const mySeat = state.me?.seat;
    const offset = mySeat !== null && mySeat !== undefined ? mySeat : 0;
    const winnerIds = new Set((state.winners || []).map((w) => w.playerId));
    const seatByIndex = new Map();
    for (const p of state.players) {
      if (p.seat !== null) seatByIndex.set(p.seat, p);
    }

    const seatsHtml = [];
    for (let actualSeat = 0; actualSeat < state.maxSeats; actualSeat++) {
      const visualPos = (actualSeat - offset + state.maxSeats) % state.maxSeats;
      const p = seatByIndex.get(actualSeat);
      if (!p) {
        seatsHtml.push(
          `<div class="seat" data-pos="${visualPos}">
            <div class="seat-empty" data-sit="${actualSeat}">+ ${actualSeat + 1}号位</div>
          </div>`
        );
      } else {
        const isMe = p.id === state.me?.id;
        const isTurn = state.turnSeat === actualSeat;
        const isWinner = winnerIds.has(p.id);
        const cls = [
          'seat-card',
          isMe ? 'is-me' : '',
          isTurn ? 'is-turn' : '',
          isWinner ? 'is-winner' : '',
          p.folded && p.inHand ? 'is-folded' : ''
        ]
          .filter(Boolean)
          .join(' ');

        let roleChip = '';
        if (state.dealerSeat === actualSeat) roleChip = '<span class="role-chip dealer">D</span>';
        else if (state.sbSeat === actualSeat && state.phase !== 'waiting') roleChip = '<span class="role-chip sb">SB</span>';
        else if (state.bbSeat === actualSeat && state.phase !== 'waiting') roleChip = '<span class="role-chip bb">BB</span>';

        const betPill = p.currentBet > 0 ? `<span class="seat-bet-pill">${p.currentBet}</span>` : '';
        const cardsHtml = p.holeCards.length
          ? p.holeCards.map((c) => renderCardHtml(c, true)).join('')
          : '';

        let subTag = p.lastAction || '';
        if (p.sittingOut) subTag = '暂离';
        else if (!p.connected) subTag = '断线';
        else if (p.chips === 0 && !p.inHand) subTag = '筹码不足·请补码';
        else if (p.handName && state.phase === 'showdown' && !p.folded) subTag = p.handName;

        const bubble = activeBubbles.get(p.id);
        const isFreshBubble = bubble && Date.now() - (bubble.shownAt || 0) < 220;
        const bubbleHtml = bubble
          ? `<div class="seat-bubble ${bubble.isVoice ? 'is-voice' : ''} ${isFreshBubble ? 'bubble-enter' : ''}" ${bubble.isVoice ? `data-replay-voice="${p.id}"` : ''}>${escapeHtml(bubble.text)}</div>`
          : '';

        const voiceInfo = voiceMembers.get(p.id);
        const voiceBadge = voiceInfo
          ? `<span class="voice-mic-tag" title="${voiceInfo.muted ? '已闭麦' : '开麦中'}">${voiceInfo.muted ? '🔇' : '🎙️'}</span>`
          : '';

        seatsHtml.push(
          `<div class="seat" data-pos="${visualPos}">
            <div class="${cls}" data-player-id="${p.id}" title="点击发送常用语">
              ${bubbleHtml}
              ${roleChip}
              ${betPill}
              <div class="seat-cards-row">${cardsHtml}</div>
              <div class="seat-name">${p.isAdmin ? '👑 ' : ''}${escapeHtml(p.name)}${voiceBadge}</div>
              <div class="seat-chips">${p.chips}</div>
              ${p.pendingRebuy > 0 ? `<div class="seat-pending">+${p.pendingRebuy} 下局生效</div>` : ''}
              ${subTag ? `<div class="seat-action-tag">${escapeHtml(subTag)}</div>` : ''}
            </div>
          </div>`
        );
      }
    }
    $('seats-layer').innerHTML = seatsHtml.join('');

    $('seats-layer').querySelectorAll('[data-sit]').forEach((el) => {
      el.addEventListener('click', () => {
        socket.emit('take_seat', { seat: Number(el.dataset.sit) }, (res) => {
          if (!res?.ok) showToast(res?.error || '入座失败', 'error');
        });
      });
    });

    $('seats-layer').querySelectorAll('[data-player-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const target = state.players.find((pl) => pl.id === el.dataset.playerId);
        if (target) openEmoteTray(target);
      });
    });

    // Action log (200 entries, color-coded, filterable, with colored suit symbols)
    renderActionLog();

    // Bottom bar info
    const meFull = state.players.find((p) => p.id === state.me?.id);
    $('my-hand-hint').textContent =
      meFull && meFull.handName && !meFull.folded ? `当前牌型：${meFull.handName}` : '';

    const seated = state.me?.seat !== null && state.me?.seat !== undefined;
    $('btn-sit-out').classList.toggle('hidden', !seated);
    $('btn-stand-up').classList.toggle('hidden', !seated);
    if (seated) {
      const isOut = Boolean(state.me.sittingOut);
      $('btn-sit-out').textContent = isOut ? '回到座位' : '下局暂离';
      $('btn-sit-out').classList.toggle('btn-primary', isOut);
      $('btn-sit-out').classList.toggle('btn-ghost', !isOut);
    }

    const canReveal = Boolean(state.me?.canRevealCards);
    $('btn-reveal-cards').classList.toggle('hidden', !canReveal);

    const canStart = isAdmin && (state.phase === 'waiting' || state.phase === 'showdown');
    $('btn-admin-start').classList.toggle('hidden', !canStart);
    $('btn-admin-start').textContent = state.handNumber === 0 ? '开始游戏' : '开始下一局';

    // Betting controls (fixed-height slot so table never shifts)
    const t = state.myTurn;
    if (t) {
      $('bet-wait-row').classList.add('hidden');
      $('btn-prefold').classList.add('hidden');
      $('bet-controls').classList.remove('hidden');
      $('btn-check-call').textContent = t.canCheck ? '过牌' : `跟注 ${t.toCall}`;
      $('btn-toggle-raise').classList.toggle('hidden', !t.canRaise);
      $('btn-toggle-raise').textContent = t.currentBet === 0 ? '下注' : '加注';

      $('raise-slider').min = t.minRaiseTo;
      $('raise-slider').max = t.maxBet;
      $('raise-slider').step = Math.max(1, state.smallBlind);
      $('raise-input').min = t.minRaiseTo;
      $('raise-input').max = t.maxBet;
      const curVal = Number($('raise-input').value);
      syncRaiseValue(curVal < t.minRaiseTo || curVal > t.maxBet ? t.minRaiseTo : curVal);
    } else {
      $('bet-controls').classList.add('hidden');
      $('raise-panel').classList.add('hidden');
      $('bet-wait-row').classList.remove('hidden');
      const activeP =
        state.turnSeat !== null && state.turnSeat !== undefined
          ? state.players.find((p) => p.seat === state.turnSeat)
          : null;
      $('bet-wait-hint').textContent = activeP
        ? `等待 ${activeP.name} 行动...`
        : state.phase === 'showdown'
          ? '本局已结算，准备下一局...'
          : '等待开局...';

      const canPreFold = Boolean(state.me?.canPreFold);
      const isPreFolded = Boolean(state.me?.preFold);
      $('btn-prefold').classList.toggle('hidden', !canPreFold);
      $('bet-wait-hint').classList.remove('hidden');
      $('btn-prefold').classList.toggle('armed', isPreFolded);
      $('btn-prefold').setAttribute('aria-checked', String(isPreFolded));
      $('prefold-label').textContent = isPreFolded ? '已选过/弃' : '过/弃';
    }

    // Live-refresh open modals
    if (!$('rebuy-modal').classList.contains('hidden')) renderRebuyModal();
    if (!$('ledger-modal').classList.contains('hidden')) renderLedgerModal();
    if (!$('admin-modal').classList.contains('hidden')) renderAdminModal();
  }

  // Live 1s countdown refresh when a turn timer is within last 30s
  setInterval(() => {
    if (!state || !state.turnDeadline || state.turnSeat === null) return;
    const leftSec = Math.max(0, Math.ceil((state.turnDeadline - Date.now()) / 1000));
    if (leftSec <= 30) {
      const activePlayer =
          state.turnSeat !== null && state.turnSeat !== undefined
            ? state.players.find((p) => p.seat === state.turnSeat)
            : null;
      if (activePlayer) {
        const phaseMap = {
          preflop: '翻前下注',
          flop: '翻牌圈',
          turn: '转牌圈',
          river: '河牌圈'
        };
        $('status-banner').textContent = `${phaseMap[state.phase] || ''} · 等待 ${activePlayer.name} 行动（⏱ ${leftSec}s）`;
      }
    }
  }, 1000);

  // ==================== SOCKET LISTENERS ====================
  socket.on('connect', () => {
    setConnStatus('online');
    if (activeSession) {
      // Automatically re-bind this new socket to the room without needing page refresh
      rejoinActiveRoom(!hasConnectedOnce ? false : true);
    }
    hasConnectedOnce = true;
  });

  socket.on('disconnect', () => {
    setConnStatus('reconnecting');
  });

  socket.on('connect_error', () => {
    setConnStatus('reconnecting');
  });

  socket.on('seat_bubble', ({ fromPlayerId, text }) => {
    if (!fromPlayerId || !text) return;
    showBubble(fromPlayerId, { text, durationMs: 4500 });
  });

  socket.on('voice_members_update', ({ members } = {}) => {
    voiceMembers.clear();
    for (const m of members || []) {
      voiceMembers.set(m.playerId, { muted: Boolean(m.muted) });
    }
    if (state) renderState();
  });

  socket.on('voice_peer_left', ({ playerId }) => {
    closePeerConnection(playerId);
  });

  socket.on('voice_signal', async ({ fromPlayerId, sdp, candidate } = {}) => {
    if (!inVoiceRoom || !fromPlayerId) return;
    try {
      let entry = rtcPeers.get(fromPlayerId);
      if (sdp) {
        if (sdp.type === 'offer') {
          entry = createPeerConnection(fromPlayerId);
          await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
          for (const c of entry.pendingCandidates) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          entry.pendingCandidates = [];
          const answer = await entry.pc.createAnswer();
          await entry.pc.setLocalDescription(answer);
          socket.emit('voice_signal', {
            targetPlayerId: fromPlayerId,
            sdp: entry.pc.localDescription
          });
        } else if (sdp.type === 'answer' && entry) {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
          for (const c of entry.pendingCandidates) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          entry.pendingCandidates = [];
        }
      } else if (candidate) {
        if (!entry) entry = createPeerConnection(fromPlayerId);
        if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          entry.pendingCandidates.push(candidate);
        }
      }
    } catch (_) {}
  });

  socket.on('room_state', (newState) => {
    state = newState;
    renderState();
  });

  socket.on('toast', ({ message, type }) => {
    showToast(message, type || 'info');
  });

  socket.on('kicked', ({ message }) => {
    leaveVoiceRoom(false);
    showToast(message || '你已被移出房间', 'error');
    clearSession();
    activeSession = null;
    enterLobbyView();
  });

  socket.on('replaced', ({ message }) => {
    leaveVoiceRoom(false);
    showToast(message || '你的账号已在另一台设备登录', 'warn');
    clearSession();
    activeSession = null;
    enterLobbyView();
  });
})();
