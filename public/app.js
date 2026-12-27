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
    '位置就是力量：按钮位(D)最后行动信息最多，可比前位玩更宽的起手牌',
    '起手牌纪律：7-2、9-3、J-4 等杂色烂牌果断弃牌，少进池能省一半筹码',
    '翻前拿到好牌尽量加注 2.5–3 倍大盲，少平跟（Limp），主动拿话语权',
    '2-4 法则：翻牌圈听牌概率 ≈ 出路数×4%，转牌圈 ≈ 出路数×2%',
    '中牌率：两张高牌（如 AK/AQ）翻牌击中一对及以上约 32.4%，近 2/3 会错过',
    '中牌率：口袋对子（如 66/77）翻牌圈击中暗三条（Set）的概率约 11.8%（约 1/8.5）',
    '中牌率：同花起手牌翻牌直接成同花仅 0.84%，听四张同花的概率约 10.9%',
    '中牌率：同花连张（如 98s）翻牌直接成顺约 1.3%，听两头顺约 9.6%',
    '胜率参考：AA 单挑随机牌胜率约 85%，但 5 人同池会降到约 56%，翻前务必加注隔离',
    '经典跑马：AKs 对小口袋对子（如 66）胜率约 46% vs 54%，基本五五开',
    '四张同花（9张出路）：翻牌圈到河牌成同花概率约 35%，约三分之一',
    '两头顺子（8张出路）：翻牌圈成顺子概率约 32%，转牌圈只剩约 17%',
    '卡顺只有 4 张出路，转牌圈成牌概率不到 9%，对手重注时果断放手',
    'GTO 最小防守频率(MDF)：对手打满池你只需防守 50% 范围，打半池约需防守 67%',
    'GTO 范围优势：A-K-7、K-Q-4 等高牌面利好翻前加注者，可高频打 1/3 底池持续下注',
    'GTO 坚果优势：6-5-4 等低连牌面利好大盲防守方，翻前加注者别盲目高频 C-bet',
    'GTO 极化下注：河牌大注应由「超强价值 + 纯诈唬」组成，中等牌力优先过牌控池',
    'GTO 阻断牌(Blocker)：手握同花 A 可大幅降低对手拿坚果同花的概率，适合做河牌诈唬',
    'GTO 价值与诈唬比：河牌打满池最优比例约 2:1，打半池约 3:1，避免过度偷鸡',
    'GTO 3-bet 尺度：有位置通常加注至对手开池的 3 倍，无位置（盲注位）加注至 3.5–4 倍',
    'GTO 轻 3-bet 选牌：A2s–A5s 带 A 阻断牌且能听坚果同花和卡顺，是优质轻 3-bet 牌',
    'GTO 平衡过牌范围：中强牌偶尔过牌保护过牌范围，防止对手一见你过牌就无脑重注偷鸡',
    'SPR（筹码底池比）：翻牌圈剩余筹码÷底池 < 3 时顶对好踢脚常直接打光；SPR > 10 需控池',
    '顶对弱踢脚（如 A-4 击中 A）适合控池过牌/跟小注，别轻易打光全下',
    '朋友局里，河牌突然超池重注或加注，大概率是真的大牌而非纯偷鸡',
    '在按钮位遇到前面全部弃牌，可以用较宽范围加注尝试偷盲',
    '牌面有 3 张同花或连张时，单凭一对要警惕对手已经成同花或顺子',
    '底池赔率：跟注 100 赢 300 只需 25% 胜率就划算，算清赔率再决定跟不跟',
    '不要因为已经往底池投了筹码就不舍得弃牌，沉没成本最容易让人上头',
    '输掉大底池后深呼吸，先紧打几手稳住心态，避免情绪化（Tilt）乱跟',
    '拿到 AA/KK 别老想着慢打埋伏，翻前正常加注做大底池才是长期盈利之道',
    '手握强听牌（同花+顺子双听，15张出路）翻牌圈胜率超 54%，可主动半诈唬加注',
    '观察对手习惯：有人只拿大牌才加注，有人爱河牌偷鸡，GTO 打底再做针对性剥削',
    '在大盲位面对小额加注，因为已投入 1 个大盲，可以用同花牌/连张适当防守',
    '多人底池（4人以上看翻牌）尽量少纯偷鸡，击中强牌直接打价值更稳',
    '手牌 A-K 翻前虽强，但若翻牌完全没中且面对重注，该放手时也要果断',
    '两对以上强牌遇到安全牌面，分三条街打 1/2–2/3 池慢慢榨取最大价值',
    'GTO 转牌二次开火：当转牌发出高牌或听牌顺子/同花未成时，继续施压效果最好',
    '后门听牌（如翻牌有两张同花）能增加约 4% 胜率，也是翻牌圈继续跟注小额 C-bet 的好理由',
    '筹码越深（100BB+）越看重隐含赔率，小对子和同花连张的价值比短码时高得多'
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

  // Voice PTT & playback state
  let voiceMuted = false;
  let audioUnlocked = false;
  const voiceQueue = [];
  let isPlayingVoice = false;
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
      btn.textContent = stealthMode ? '🃏 还原正常绿桌' : '💼 办公模式（摸鱼伪装）';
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
    closeMoreMenu();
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
    $('btn-toggle-audio').textContent = voiceMuted ? '🔇 语音播报：已静音' : '🔊 语音播报：开启';
    closeMoreMenu();
    if (voiceMuted) {
      voiceAudio.pause();
      voiceQueue.length = 0;
      isPlayingVoice = false;
      showToast('已静音语音播报', 'info');
    } else {
      showToast('已开启语音自动播放', 'success');
    }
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

  // ==================== VOICE PUSH-TO-TALK (按住说话) ====================
  const pttBtn = $('btn-ptt');
  let mediaRecorder = null;
  let mediaStream = null;
  let recordChunks = [];
  let recordStartAt = 0;
  let recordTimer = null;
  let recordStartY = 0;
  let recordCanceling = false;
  let pttPressed = false;

  function pickVoiceMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'audio/mp4',
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus'
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  function resetPttUi() {
    if (recordTimer) {
      clearInterval(recordTimer);
      recordTimer = null;
    }
    pttBtn.classList.remove('recording', 'canceling');
    pttBtn.textContent = '🎙️ 按住说话';
  }

  function stopMicStream() {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
  }

  function showBubble(playerId, { text, isVoice = false, audioUrl = null, durationMs = 4500 }) {
    const prev = activeBubbles.get(playerId);
    if (prev) {
      if (prev.timer) clearTimeout(prev.timer);
      if (prev.audioUrl && prev.audioUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(prev.audioUrl); } catch (_) {}
      }
    }
    const timer = setTimeout(() => {
      const cur = activeBubbles.get(playerId);
      if (cur && cur.audioUrl && cur.audioUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(cur.audioUrl); } catch (_) {}
      }
      activeBubbles.delete(playerId);
      renderState();
    }, durationMs);
    activeBubbles.set(playerId, { text, isVoice, audioUrl, shownAt: Date.now(), timer });
    renderState();
  }

  function base64ToBlobUrl(base64, mimeType) {
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType || 'audio/webm' });
      return URL.createObjectURL(blob);
    } catch (_) {
      return `data:${mimeType || 'audio/webm'};base64,${base64}`;
    }
  }

  async function startPttRecording(e) {
    e.preventDefault();
    unlockAudioOnce();
    if (!currentRoomId) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('当前浏览器不支持录音，请用 Safari / Chrome 打开', 'warn');
      return;
    }
    if (pttPressed) return;
    pttPressed = true;
    recordCanceling = false;
    recordStartY = e.clientY || 0;

    pttBtn.classList.add('recording');
    pttBtn.textContent = '🔴 准备中...';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });

      // User already released while permission dialog was open
      if (!pttPressed) {
        stream.getTracks().forEach((t) => t.stop());
        resetPttUi();
        return;
      }

      mediaStream = stream;
      recordChunks = [];
      const mimeType = pickVoiceMimeType();
      try {
        const options = mimeType ? { mimeType, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 };
        mediaRecorder = new MediaRecorder(stream, options);
      } catch (_) {
        try {
          mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        } catch (__) {
          mediaRecorder = new MediaRecorder(stream);
        }
      }

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunks.push(ev.data);
      };

      mediaRecorder.onstop = () => {
        const elapsedSec = (Date.now() - recordStartAt) / 1000;
        const wasCanceled = recordCanceling;
        const finalMime = (mediaRecorder && mediaRecorder.mimeType) || mimeType || 'audio/webm';
        stopMicStream();
        mediaRecorder = null;
        resetPttUi();

        if (wasCanceled) {
          showToast('已取消语音发送', 'info');
          return;
        }
        if (elapsedSec < 0.45 || recordChunks.length === 0) {
          showToast('按住时间太短，未发送', 'warn');
          return;
        }

        const blob = new Blob(recordChunks, { type: finalMime });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          const commaIdx = dataUrl.indexOf(',');
          if (commaIdx === -1) return;
          const audioBase64 = dataUrl.slice(commaIdx + 1);
          const dur = Math.min(10, Math.max(1, Math.round(elapsedSec)));
          socket.emit('send_voice', { audioBase64, mimeType: finalMime, durationSec: dur }, (res) => {
            if (!res || !res.ok) {
              showToast(res?.error || '语音发送失败', 'error');
            } else if (state?.me?.id) {
              showBubble(state.me.id, { text: `🎙️ 已发语音 ${dur}"`, durationMs: 3200 });
            }
          });
        };
        reader.readAsDataURL(blob);
      };

      recordStartAt = Date.now();
      try {
        mediaRecorder.start(250);
      } catch (_) {
        mediaRecorder.start();
      }
      pttBtn.textContent = '🔴 松开发送 0s';
      recordTimer = setInterval(() => {
        const sec = (Date.now() - recordStartAt) / 1000;
        if (sec >= 10) {
          stopPttRecording();
          return;
        }
        if (!recordCanceling) {
          pttBtn.textContent = `🔴 松开发送 ${sec.toFixed(1)}s`;
        }
      }, 150);
    } catch (err) {
      pttPressed = false;
      stopMicStream();
      resetPttUi();
      showToast('无法使用麦克风，请允许浏览器麦克风权限', 'error');
    }
  }

  function stopPttRecording() {
    if (!pttPressed) return;
    pttPressed = false;
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try {
        mediaRecorder.stop();
      } catch (_) {
        stopMicStream();
        resetPttUi();
      }
    } else {
      stopMicStream();
      resetPttUi();
    }
  }

  pttBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  pttBtn.addEventListener('pointerdown', (e) => {
    try { pttBtn.setPointerCapture(e.pointerId); } catch (_) {}
    startPttRecording(e);
  });
  pttBtn.addEventListener('pointermove', (e) => {
    if (!pttPressed || !mediaRecorder) return;
    const dy = recordStartY - (e.clientY || 0);
    const shouldCancel = dy > 55;
    if (shouldCancel !== recordCanceling) {
      recordCanceling = shouldCancel;
      pttBtn.classList.toggle('canceling', recordCanceling);
      if (recordCanceling) pttBtn.textContent = '松开取消发送';
    }
  });
  pttBtn.addEventListener('pointerup', () => stopPttRecording());
  pttBtn.addEventListener('pointercancel', () => {
    // Mobile OS long-press gestures can fire pointercancel; only cancel if user actually slid upward
    stopPttRecording();
  });

  function playVoiceUrl(url, onDone) {
    voiceAudio.pause();
    voiceAudio.src = url;
    try { voiceAudio.load(); } catch (_) {}
    voiceAudio.onended = () => { if (onDone) onDone(); };
    voiceAudio.onerror = () => { if (onDone) onDone(); };
    const p = voiceAudio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        showToast('收到语音，点一下绿色语音气泡即可播放', 'info');
        if (onDone) onDone();
      });
    }
  }

  function playNextVoice() {
    if (isPlayingVoice || voiceMuted) return;
    const next = voiceQueue.shift();
    if (!next) return;
    isPlayingVoice = true;
    playVoiceUrl(next.audioUrl, () => {
      isPlayingVoice = false;
      playNextVoice();
    });
  }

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

        seatsHtml.push(
          `<div class="seat" data-pos="${visualPos}">
            <div class="${cls}" data-player-id="${p.id}" title="点击发送常用语">
              ${bubbleHtml}
              ${roleChip}
              ${betPill}
              <div class="seat-cards-row">${cardsHtml}</div>
              <div class="seat-name">${p.isAdmin ? '👑 ' : ''}${escapeHtml(p.name)}</div>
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

    $('seats-layer').querySelectorAll('[data-replay-voice]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        unlockAudioOnce();
        const b = activeBubbles.get(el.dataset.replayVoice);
        if (b && b.audioUrl) {
          playVoiceUrl(b.audioUrl);
        }
      });
    });

    $('seats-layer').querySelectorAll('[data-player-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const target = state.players.find((pl) => pl.id === el.dataset.playerId);
        if (target) openEmoteTray(target);
      });
    });

    // Action log
    $('action-log-list').innerHTML = (state.actionLog || [])
      .map((l) => `<div>${escapeHtml(l.message)}</div>`)
      .join('');
    $('action-log-list').scrollTop = $('action-log-list').scrollHeight;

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

  socket.on('voice_message', (msg) => {
    if (!msg || !msg.fromPlayerId || !msg.audioBase64) return;
    const audioUrl = base64ToBlobUrl(msg.audioBase64, msg.mimeType || 'audio/webm');
    const dur = msg.durationSec || 1;
    showBubble(msg.fromPlayerId, {
      text: `🔊 语音 ${dur}"`,
      isVoice: true,
      audioUrl,
      durationMs: Math.max(8000, dur * 1000 + 4500)
    });
    if (!voiceMuted) {
      voiceQueue.push({ ...msg, audioUrl });
      playNextVoice();
    }
  });

  socket.on('room_state', (newState) => {
    state = newState;
    renderState();
  });

  socket.on('toast', ({ message, type }) => {
    showToast(message, type || 'info');
  });

  socket.on('kicked', ({ message }) => {
    showToast(message || '你已被移出房间', 'error');
    clearSession();
    activeSession = null;
    enterLobbyView();
  });

  socket.on('replaced', ({ message }) => {
    showToast(message || '你的账号已在另一台设备登录', 'warn');
    clearSession();
    activeSession = null;
    enterLobbyView();
  });
})();
