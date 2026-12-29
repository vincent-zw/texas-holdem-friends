const crypto = require('crypto');
const { shuffleDeck, evaluateBestHand } = require('./handEvaluator');

function makeId(prefix = '') {
  return prefix + crypto.randomBytes(6).toString('hex');
}

class PokerRoom {
  constructor({
    id,
    name = '朋友德州局',
    password = '',
    smallBlind = 10,
    bigBlind = 20,
    defaultBuyIn = 1000,
    requireRebuyApproval = true,
    autoDeal = true,
    autoDealDelaySec = 5,
    turnTimeoutSec = 120,
    maxSeats = 9
  }) {
    this.id = id;
    this.name = name;
    this.password = password || '';
    this.smallBlind = Math.max(1, Math.floor(smallBlind));
    this.bigBlind = Math.max(this.smallBlind * 2, Math.floor(bigBlind));
    this.pendingBlinds = null;
    this.defaultBuyIn = Math.max(100, Math.floor(defaultBuyIn));
    this.requireRebuyApproval = Boolean(requireRebuyApproval);
    this.autoDeal = Boolean(autoDeal);
    this.autoDealDelaySec = Math.min(30, Math.max(2, Math.floor(Number(autoDealDelaySec) || 5)));
    this.turnTimeoutSec = Math.max(0, Math.min(600, Math.floor(Number(turnTimeoutSec) || 0)));
    this.turnDeadline = null;
    this.paused = false;
    this.maxSeats = maxSeats;

    this.players = new Map(); // playerId -> player
    this.tokenToPlayerId = new Map(); // token -> playerId
    this.ledger = []; // chip history
    this.rebuyRequests = []; // pending rebuy requests
    this.actionLog = [];

    // Hand state
    this.phase = 'waiting'; // waiting | preflop | flop | turn | river | showdown
    this.handNumber = 0;
    this.deck = [];
    this.communityCards = [];
    this.dealerSeat = null;
    this.sbSeat = null;
    this.bbSeat = null;
    this.turnSeat = null;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.winners = [];
    this.pots = [];
    this.handParticipants = new Set(); // playerIds dealt into current hand
    this.createdAt = Date.now();
  }

  log(message) {
    this.actionLog.push({
      id: makeId('log_'),
      time: Date.now(),
      message
    });
    if (this.actionLog.length > 300) {
      this.actionLog.shift();
    }
  }

  recordLedger({ playerId, playerName, type, amount, note = '', by = '系统' }) {
    this.ledger.push({
      id: makeId('led_'),
      time: Date.now(),
      playerId,
      playerName,
      type, // initial | rebuy | admin_add | admin_deduct | admin_set
      amount,
      note,
      by
    });
  }

  getSeatedPlayers() {
    return [...this.players.values()]
      .filter((p) => p.seat !== null)
      .sort((a, b) => a.seat - b.seat);
  }

  getPlayerBySeat(seat) {
    for (const p of this.players.values()) {
      if (p.seat === seat) return p;
    }
    return null;
  }

  findFirstEmptySeat() {
    const taken = new Set(this.getSeatedPlayers().map((p) => p.seat));
    for (let i = 0; i < this.maxSeats; i++) {
      if (!taken.has(i)) return i;
    }
    return null;
  }

  isHandActive() {
    return ['preflop', 'flop', 'turn', 'river'].includes(this.phase);
  }

  addPlayer({ name, socketId, token, pin = '', isAdmin = false, buyIn, allowTakeover = false }) {
    const cleanPin = String(pin || '').trim();
    if (cleanPin && !/^\d{3}$/.test(cleanPin)) {
      throw new Error('个人密码请填写 3 位数字（或留空不设）');
    }

    // 1. Reconnect by token
    if (token && this.tokenToPlayerId.has(token)) {
      const existing = this.players.get(this.tokenToPlayerId.get(token));
      if (existing) {
        const previousSocketId = existing.socketId && existing.socketId !== socketId ? existing.socketId : null;
        existing.connected = true;
        existing.socketId = socketId;
        if (name && name.trim()) {
          existing.name = name.trim().slice(0, 16);
        }
        if (cleanPin && !existing.pin) {
          existing.pin = cleanPin;
        }
        return { player: existing, reconnected: true, tookOver: false, previousSocketId };
      }
    }

    const cleanName = (name || '玩家').trim().slice(0, 16) || '玩家';

    // 2. Reclaim / takeover by exact same nickname (e.g. switching browser or phone -> iPad)
    const sameNamePlayer = [...this.players.values()].find((p) => p.name === cleanName);
    if (sameNamePlayer) {
      if (sameNamePlayer.pin) {
        if (cleanPin !== sameNamePlayer.pin) {
          const err = new Error(
            cleanPin
              ? `「${cleanName}」的 3 位个人密码不正确，无法接管`
              : `「${cleanName}」已设 3 位个人密码，请在昵称旁输入正确密码`
          );
          err.code = 'PIN_REQUIRED';
          throw err;
        }
      } else if (sameNamePlayer.connected && !allowTakeover) {
        const err = new Error(`房间里已有在线的「${cleanName}」，是否顶掉旧设备并接管原座位和筹码？`);
        err.code = 'NAME_IN_USE_ONLINE';
        throw err;
      }
      const previousSocketId =
        sameNamePlayer.socketId && sameNamePlayer.socketId !== socketId ? sameNamePlayer.socketId : null;
      sameNamePlayer.connected = true;
      sameNamePlayer.socketId = socketId;
      if (sameNamePlayer.seat === null) {
        const emptySeat = this.findFirstEmptySeat();
        if (emptySeat !== null) {
          sameNamePlayer.seat = emptySeat;
          sameNamePlayer.sittingOut = false;
        }
      }
      this.log(`${cleanName} 已重新回到房间${sameNamePlayer.seat !== null ? `（${sameNamePlayer.seat + 1}号位，筹码 ${sameNamePlayer.chips}）` : ''}`);
      return { player: sameNamePlayer, reconnected: true, tookOver: true, previousSocketId };
    }

    const playerId = makeId('p_');
    const playerToken = token || makeId('tk_');
    const seat = this.findFirstEmptySeat();
    const initialChips = Number.isFinite(buyIn) && buyIn >= 0 ? Math.floor(buyIn) : this.defaultBuyIn;

    const hasAdmin = [...this.players.values()].some((p) => p.isAdmin);
    const player = {
      id: playerId,
      token: playerToken,
      pin: cleanPin,
      name: cleanName,
      seat,
      chips: initialChips,
      pendingRebuy: 0,
      totalBuyIn: initialChips,
      isAdmin: isAdmin || !hasAdmin,
      connected: true,
      socketId,
      sittingOut: false,
      folded: false,
      allIn: false,
      preFold: false,
      holeCards: [],
      revealedCards: false,
      currentBet: 0,
      totalBetThisHand: 0,
      hasActedThisRound: false,
      lastAction: ''
    };

    this.players.set(playerId, player);
    this.tokenToPlayerId.set(playerToken, playerId);

    if (initialChips > 0) {
      this.recordLedger({
        playerId,
        playerName: cleanName,
        type: 'initial',
        amount: initialChips,
        note: '初始带入',
        by: '系统'
      });
    }

    this.log(`${cleanName} 加入了房间${seat !== null ? `（${seat + 1}号位）` : '（旁观）'}`);
    return { player, reconnected: false };
  }

  markDisconnected(playerId, socketId = null) {
    const p = this.players.get(playerId);
    if (!p) return false;
    // Ignore stale disconnect events if player already reconnected on a newer socket
    if (socketId && p.socketId && p.socketId !== socketId) {
      return false;
    }
    p.connected = false;
    p.socketId = null;
    return true;
  }

  takeSeat(playerId, seatIndex) {
    const p = this.players.get(playerId);
    if (!p) throw new Error('玩家不存在');
    if (seatIndex < 0 || seatIndex >= this.maxSeats) throw new Error('无效座位号');
    if (this.getPlayerBySeat(seatIndex)) throw new Error('该座位已有人');
    if (this.isHandActive() && this.handParticipants.has(playerId)) {
      throw new Error('正在牌局中，无法换座');
    }
    p.seat = seatIndex;
    p.sittingOut = false;
    this.log(`${p.name} 坐到了 ${seatIndex + 1} 号位`);
  }

  _forceFoldPlayer(p) {
    if (!this.isHandActive() || !this.handParticipants.has(p.id) || p.folded) {
      return { handEnded: false, needsRunout: false };
    }
    if (p.seat === this.turnSeat) {
      return this.handleAction(p.id, 'fold');
    }
    // Out-of-turn fold (player stood up or was kicked while waiting)
    p.folded = true;
    p.hasActedThisRound = true;
    p.preFold = false;
    p.lastAction = '弃牌';
    this.pots = this.calculateSidePots();

    const remaining = this._nonFoldedPlayers();
    if (remaining.length === 1) {
      this._awardUncontested(remaining[0]);
      return { handEnded: true, needsRunout: false };
    }
    const actionable = this._actionablePlayers();
    const allSettled = actionable.every(
      (pl) => pl.hasActedThisRound && pl.currentBet === this.currentBet
    );
    if (allSettled || this._shouldRunOut()) {
      if (this._shouldRunOut()) {
        this.turnSeat = null;
        return { handEnded: false, needsRunout: true };
      }
      const advanced = this.advanceStreet();
      if (advanced.handEnded || advanced.needsRunout) {
        return { handEnded: Boolean(advanced.handEnded), needsRunout: Boolean(advanced.needsRunout) };
      }
      return this._processAutoPreFolds();
    }
    return { handEnded: false, needsRunout: false };
  }

  standUp(playerId) {
    const p = this.players.get(playerId);
    if (!p) throw new Error('玩家不存在');
    const handRes = this._forceFoldPlayer(p);
    p.seat = null;
    p.sittingOut = true;
    p.preFold = false;
    this.log(`${p.name} 离座旁观`);
    return handRes;
  }

  toggleSitOut(playerId, sitOut) {
    const p = this.players.get(playerId);
    if (!p) throw new Error('玩家不存在');
    p.sittingOut = Boolean(sitOut);
    this.log(`${p.name} ${p.sittingOut ? '已设置下局暂离' : '已回到牌桌'}`);
  }

  // ==================== REBUY & ADMIN ====================

  requestRebuy(playerId, amount, note = '') {
    const p = this.players.get(playerId);
    if (!p) throw new Error('玩家不存在');
    const cleanAmount = Math.floor(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 1000000) {
      throw new Error('补码金额无效');
    }

    if (!this.requireRebuyApproval || p.isAdmin) {
      const immediate = this._applyChipAddition(p, cleanAmount, 'rebuy', note || '自助补码', p.name);
      return { autoApproved: true, immediate, amount: cleanAmount };
    }

    const req = {
      id: makeId('rb_'),
      playerId: p.id,
      playerName: p.name,
      amount: cleanAmount,
      note: (note || '').trim().slice(0, 40),
      createdAt: Date.now()
    };
    this.rebuyRequests.push(req);
    this.log(`${p.name} 申请补码 +${cleanAmount}，等待管理员审批`);
    return { autoApproved: false, request: req };
  }

  approveRebuy(adminId, requestId) {
    const admin = this._requireAdmin(adminId);
    const idx = this.rebuyRequests.findIndex((r) => r.id === requestId);
    if (idx === -1) throw new Error('该补码申请已处理或不存在');
    const req = this.rebuyRequests.splice(idx, 1)[0];
    const target = this.players.get(req.playerId);
    if (!target) throw new Error('目标玩家已不在房间');

    const immediate = this._applyChipAddition(
      target,
      req.amount,
      'rebuy',
      req.note || '补码审批通过',
      admin.name
    );
    return { request: req, immediate };
  }

  rejectRebuy(adminId, requestId) {
    const admin = this._requireAdmin(adminId);
    const idx = this.rebuyRequests.findIndex((r) => r.id === requestId);
    if (idx === -1) throw new Error('该补码申请已处理或不存在');
    const req = this.rebuyRequests.splice(idx, 1)[0];
    this.log(`管理员 ${admin.name} 拒绝了 ${req.playerName} 的补码申请（+${req.amount}）`);
    return req;
  }

  adminAdjustChips(adminId, targetPlayerId, delta, note = '') {
    const admin = this._requireAdmin(adminId);
    const target = this.players.get(targetPlayerId);
    if (!target) throw new Error('目标玩家不存在');
    const cleanDelta = Math.floor(Number(delta));
    if (!Number.isFinite(cleanDelta) || cleanDelta === 0) {
      throw new Error('调整金额不能为 0');
    }

    if (cleanDelta > 0) {
      const immediate = this._applyChipAddition(
        target,
        cleanDelta,
        'admin_add',
        note || '管理员发码',
        admin.name
      );
      return { immediate, delta: cleanDelta };
    } else {
      // Deduct chips (only allowed outside active hand participation to avoid breaking pots)
      if (this.isHandActive() && this.handParticipants.has(target.id) && !target.folded) {
        throw new Error('该玩家正在牌局中，请等本局结束后再扣减筹码');
      }
      const deduct = Math.min(target.chips, Math.abs(cleanDelta));
      if (deduct === 0) throw new Error('该玩家当前筹码为 0');
      target.chips -= deduct;
      target.totalBuyIn -= deduct;
      this.recordLedger({
        playerId: target.id,
        playerName: target.name,
        type: 'admin_deduct',
        amount: -deduct,
        note: note || '管理员退码/扣减',
        by: admin.name
      });
      this.log(`管理员 ${admin.name} 为 ${target.name} 退码 -${deduct}`);
      return { immediate: true, delta: -deduct };
    }
  }

  _applyChipAddition(player, amount, type, note, by) {
    const inActiveHand = this.isHandActive() && this.handParticipants.has(player.id);
    player.totalBuyIn += amount;
    this.recordLedger({
      playerId: player.id,
      playerName: player.name,
      type,
      amount,
      note,
      by
    });

    if (inActiveHand) {
      player.pendingRebuy += amount;
      this.log(`${player.name} 补码 +${amount}（本局结束后自动生效）`);
      return false;
    } else {
      player.chips += amount;
      this.log(`${player.name} 补码 +${amount}（已立即到账）`);
      return true;
    }
  }

  kickPlayer(adminId, targetPlayerId, { keepChips = true } = {}) {
    const admin = this._requireAdmin(adminId);
    if (adminId === targetPlayerId) throw new Error('不能踢出自己');
    const target = this.players.get(targetPlayerId);
    if (!target) throw new Error('玩家不存在');

    const handRes = this._forceFoldPlayer(target);
    this.rebuyRequests = this.rebuyRequests.filter((r) => r.playerId !== target.id);

    const prevSocketId = target.socketId;
    if (keepChips) {
      target.seat = null;
      target.sittingOut = true;
      target.connected = false;
      target.socketId = null;
      target.preFold = false;
      this.log(`管理员 ${admin.name} 将 ${target.name} 请离了牌桌（已保留筹码 ${target.chips}，可随时重进）`);
      return { target, prevSocketId, keepChips: true, ...handRes };
    }

    this.players.delete(target.id);
    this.tokenToPlayerId.delete(target.token);
    this.log(`管理员 ${admin.name} 将 ${target.name} 彻底移出了房间`);
    return { target, prevSocketId, keepChips: false, ...handRes };
  }

  transferAdmin(adminId, targetPlayerId) {
    const admin = this._requireAdmin(adminId);
    const target = this.players.get(targetPlayerId);
    if (!target) throw new Error('目标玩家不存在');
    admin.isAdmin = false;
    target.isAdmin = true;
    this.log(`${admin.name} 将管理员权限转让给了 ${target.name}`);
  }

  autoReassignAdminIfOffline() {
    const currentAdmin = [...this.players.values()].find((p) => p.isAdmin);
    if (currentAdmin && currentAdmin.connected) return null;

    // Pick best online replacement: seated & active > seated > any connected player
    const candidates = [...this.players.values()].filter(
      (p) => p.connected && (!currentAdmin || p.id !== currentAdmin.id)
    );
    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
      const score = (p) => (p.seat !== null && !p.sittingOut ? 3 : p.seat !== null ? 2 : 1);
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return (a.seat ?? 99) - (b.seat ?? 99);
    });

    const nextAdmin = candidates[0];
    const oldName = currentAdmin ? currentAdmin.name : '原管理员';
    if (currentAdmin) currentAdmin.isAdmin = false;
    nextAdmin.isAdmin = true;
    this.log(`👑 ${oldName} 已离线，管理员权限已自动移交给 ${nextAdmin.name}`);
    return { oldName, newAdmin: nextAdmin };
  }

  updateSettings(adminId, { smallBlind, bigBlind, requireRebuyApproval, autoDeal, autoDealDelaySec, turnTimeoutSec, paused, defaultBuyIn }) {
    const admin = this._requireAdmin(adminId);
    if (typeof requireRebuyApproval === 'boolean') {
      this.requireRebuyApproval = requireRebuyApproval;
      this.log(`管理员 ${admin.name} 设置补码模式为：${requireRebuyApproval ? '需审批' : '自由补码'}`);
    }
    if (typeof autoDeal === 'boolean') {
      this.autoDeal = autoDeal;
    }
    if (autoDealDelaySec !== undefined) {
      const sec = Math.min(30, Math.max(2, Math.floor(Number(autoDealDelaySec))));
      if (Number.isFinite(sec)) {
        this.autoDealDelaySec = sec;
        this.log(`管理员 ${admin.name} 设置下局自动发牌间隔为 ${sec} 秒`);
      }
    }
    if (turnTimeoutSec !== undefined) {
      const sec = Math.min(600, Math.max(0, Math.floor(Number(turnTimeoutSec))));
      if (Number.isFinite(sec)) {
        this.turnTimeoutSec = sec;
        this.log(`管理员 ${admin.name} 设置思考限时为：${sec === 0 ? '不限时' : `${Math.round(sec / 60)} 分钟`}`);
      }
    }
    if (typeof paused === 'boolean') {
      this.paused = paused;
      this.log(`管理员 ${admin.name} ${paused ? '已暂停下一局自动发牌' : '已恢复牌局'}`);
    }
    if (Number.isFinite(Number(defaultBuyIn)) && Number(defaultBuyIn) >= 100) {
      this.defaultBuyIn = Math.floor(Number(defaultBuyIn));
    }
    if (smallBlind !== undefined && bigBlind !== undefined) {
      const sb = Math.max(1, Math.floor(Number(smallBlind)));
      const bb = Math.max(sb * 2, Math.floor(Number(bigBlind)));
      if (this.isHandActive()) {
        this.pendingBlinds = { smallBlind: sb, bigBlind: bb };
        this.log(`管理员 ${admin.name} 调整盲注为 ${sb}/${bb}（下局生效）`);
      } else {
        this.smallBlind = sb;
        this.bigBlind = bb;
        this.pendingBlinds = null;
        this.log(`管理员 ${admin.name} 调整盲注为 ${sb}/${bb}`);
      }
    }
  }

  _requireAdmin(playerId) {
    const p = this.players.get(playerId);
    if (!p || !p.isAdmin) throw new Error('仅管理员可执行此操作');
    return p;
  }

  // ==================== HAND LIFECYCLE ====================

  getEligiblePlayersForNextHand() {
    return this.getSeatedPlayers().filter(
      (p) => p.connected && !p.sittingOut && p.chips + p.pendingRebuy > 0
    );
  }

  startHand() {
    if (this.isHandActive()) {
      throw new Error('当前牌局尚未结束');
    }

    // Apply pending blinds
    if (this.pendingBlinds) {
      this.smallBlind = this.pendingBlinds.smallBlind;
      this.bigBlind = this.pendingBlinds.bigBlind;
      this.pendingBlinds = null;
    }

    // Apply pending rebuys to all players
    for (const p of this.players.values()) {
      if (p.pendingRebuy > 0) {
        p.chips += p.pendingRebuy;
        this.log(`${p.name} 的待生效补码 +${p.pendingRebuy} 已到账`);
        p.pendingRebuy = 0;
      }
    }

    const eligible = this.getEligiblePlayersForNextHand();
    if (eligible.length < 2) {
      this.phase = 'waiting';
      throw new Error('至少需要 2 名有筹码且在座的玩家才能开始');
    }

    this.handNumber += 1;
    this.deck = shuffleDeck();
    this.communityCards = [];
    this.winners = [];
    this.pots = [];
    this.handParticipants = new Set(eligible.map((p) => p.id));

    // Reset per-hand player fields
    for (const p of this.players.values()) {
      p.holeCards = [];
      p.revealedCards = false;
      p.preFold = false;
      p.folded = !this.handParticipants.has(p.id);
      p.allIn = false;
      p.currentBet = 0;
      p.totalBetThisHand = 0;
      p.hasActedThisRound = false;
      p.lastAction = '';
    }

    // Rotate dealer button among eligible seats
    const eligibleSeats = eligible.map((p) => p.seat);
    if (this.dealerSeat === null) {
      this.dealerSeat = eligibleSeats[0];
    } else {
      const next = eligibleSeats.find((s) => s > this.dealerSeat);
      this.dealerSeat = next !== undefined ? next : eligibleSeats[0];
    }

    const dealerIdx = eligibleSeats.indexOf(this.dealerSeat);
    const isHeadsUp = eligibleSeats.length === 2;

    if (isHeadsUp) {
      this.sbSeat = eligibleSeats[dealerIdx];
      this.bbSeat = eligibleSeats[(dealerIdx + 1) % 2];
    } else {
      this.sbSeat = eligibleSeats[(dealerIdx + 1) % eligibleSeats.length];
      this.bbSeat = eligibleSeats[(dealerIdx + 2) % eligibleSeats.length];
    }

    // Deal 2 hole cards to each participant
    for (const p of eligible) {
      p.holeCards = [this.deck.pop(), this.deck.pop()];
    }

    // Post blinds
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    const sbPlayer = this.getPlayerBySeat(this.sbSeat);
    const bbPlayer = this.getPlayerBySeat(this.bbSeat);
    this._postChips(sbPlayer, this.smallBlind, '小盲');
    this._postChips(bbPlayer, this.bigBlind, '大盲');
    this.currentBet = Math.max(sbPlayer.currentBet, bbPlayer.currentBet, this.bigBlind);

    this.phase = 'preflop';
    this.log(`--- 第 ${this.handNumber} 局开始（盲注 ${this.smallBlind}/${this.bigBlind}）---`);

    // Determine first to act preflop
    const firstSeat = isHeadsUp
      ? this.sbSeat
      : this._nextActionableSeat(this.bbSeat);

    if (firstSeat === null || this._shouldRunOut()) {
      this.turnSeat = null;
      return { needsRunout: true };
    }

    this.turnSeat = firstSeat;
    this.pots = this.calculateSidePots();
    return { needsRunout: false };
  }

  _postChips(player, amount, label) {
    const actual = Math.min(player.chips, amount);
    player.chips -= actual;
    player.currentBet += actual;
    player.totalBetThisHand += actual;
    if (player.chips === 0) {
      player.allIn = true;
      player.lastAction = `${label} All-in`;
    } else {
      player.lastAction = `${label} ${actual}`;
    }
    return actual;
  }

  _activeHandPlayers() {
    return this.getSeatedPlayers().filter((p) => this.handParticipants.has(p.id));
  }

  _nonFoldedPlayers() {
    return this._activeHandPlayers().filter((p) => !p.folded);
  }

  _actionablePlayers() {
    return this._activeHandPlayers().filter((p) => !p.folded && !p.allIn);
  }

  _nextActionableSeat(fromSeat) {
    const actionable = this._actionablePlayers();
    if (actionable.length === 0) return null;
    const seats = actionable.map((p) => p.seat);
    const after = seats.find((s) => s > fromSeat);
    return after !== undefined ? after : seats[0];
  }

  _shouldRunOut() {
    const nonFolded = this._nonFoldedPlayers();
    if (nonFolded.length <= 1) return false;
    const actionable = this._actionablePlayers();
    if (actionable.length === 0) return true;
    if (actionable.length === 1) {
      // Only 1 player not all-in: if they already matched currentBet, no more betting needed
      const sole = actionable[0];
      return sole.currentBet >= this.currentBet;
    }
    return false;
  }

  setPreFold(playerId, enabled) {
    if (!this.isHandActive()) throw new Error('当前没有进行中的牌局');
    const p = this.players.get(playerId);
    if (!p) throw new Error('玩家不存在');
    if (!this.handParticipants.has(playerId) || p.folded || p.allIn) {
      throw new Error('当前状态无法设置提前弃牌');
    }
    if (p.seat === this.turnSeat) {
      throw new Error('已经轮到你行动，请直接点击弃牌');
    }
    p.preFold = Boolean(enabled);
    return p.preFold;
  }

  handleTurnTimeout(playerId, { offline = false } = {}) {
    if (!this.isHandActive() || this.turnSeat === null) return null;
    const player = this.players.get(playerId);
    if (!player || player.seat !== this.turnSeat) return null;

    const toCall = Math.max(0, this.currentBet - player.currentBet);
    const action = toCall === 0 ? 'check' : 'fold';
    const actionLabel = action === 'check' ? '自动过牌' : '自动弃牌';

    // Sit player out for subsequent hands if timed out while online; offline players are already skipped next hand
    if (!offline) {
      player.sittingOut = true;
      this.log(`⏱ ${player.name} 超时未操作，系统已${actionLabel}，下局将暂离直至本人点击「回到座位」`);
    } else {
      this.log(`⏱ ${player.name} 已离线，系统已${actionLabel}`);
    }
    const res = this.handleAction(player.id, action);
    return { action, actionLabel, playerName: player.name, offline, ...res };
  }

  _processAutoPreFolds() {
    let lastRes = { handEnded: false, needsRunout: false };
    while (this.isHandActive() && this.turnSeat !== null) {
      const actor = this.getPlayerBySeat(this.turnSeat);
      if (!actor || !actor.preFold) break;
      actor.preFold = false;
      const toCall = Math.max(0, this.currentBet - actor.currentBet);
      const autoAction = toCall === 0 ? 'check' : 'fold';
      lastRes = this.handleAction(actor.id, autoAction, 0, true);
      if (lastRes.handEnded || lastRes.needsRunout) break;
    }
    return lastRes;
  }

  handleAction(playerId, action, amount = 0, _isAutoPreFold = false) {
    if (!this.isHandActive()) throw new Error('当前没有进行中的牌局');
    const player = this.players.get(playerId);
    if (!player || player.seat !== this.turnSeat) {
      throw new Error('还没轮到你行动');
    }

    player.preFold = false;
    const toCall = Math.max(0, this.currentBet - player.currentBet);

    if (action === 'fold') {
      player.folded = true;
      player.hasActedThisRound = true;
      player.lastAction = _isAutoPreFold ? '提前弃牌' : '弃牌';
      this.log(`${player.name} ${_isAutoPreFold ? '提前弃牌' : '弃牌'}`);
    } else if (action === 'check') {
      if (toCall > 0) throw new Error(`当前需要跟注 ${toCall}，不能过牌`);
      player.hasActedThisRound = true;
      player.lastAction = _isAutoPreFold ? '提前过牌' : '过牌';
      this.log(`${player.name} ${_isAutoPreFold ? '提前过牌' : '过牌'}`);
    } else if (action === 'call') {
      const actual = Math.min(player.chips, toCall);
      player.chips -= actual;
      player.currentBet += actual;
      player.totalBetThisHand += actual;
      player.hasActedThisRound = true;
      if (player.chips === 0) {
        player.allIn = true;
        player.lastAction = `全下 ${player.currentBet}`;
        this.log(`${player.name} 跟注并全下（${player.currentBet}）`);
      } else {
        player.lastAction = actual === 0 ? '过牌' : `跟注 ${actual}`;
        this.log(`${player.name} ${actual === 0 ? '过牌' : `跟注 ${actual}`}`);
      }
    } else if (action === 'raise' || action === 'bet' || action === 'allin') {
      let targetBet;
      if (action === 'allin') {
        targetBet = player.currentBet + player.chips;
      } else {
        targetBet = Math.floor(Number(amount));
        if (!Number.isFinite(targetBet) || targetBet <= this.currentBet) {
          throw new Error(`加注总额必须大于当前注额 ${this.currentBet}`);
        }
      }

      const maxPossibleBet = player.currentBet + player.chips;
      const isAllIn = targetBet >= maxPossibleBet;
      if (isAllIn) {
        targetBet = maxPossibleBet;
      } else {
        const minTarget = this.currentBet === 0 ? this.bigBlind : this.currentBet + this.minRaise;
        if (targetBet < minTarget) {
          throw new Error(`最小加注至 ${minTarget}`);
        }
      }

      const addAmount = targetBet - player.currentBet;
      if (addAmount <= 0) throw new Error('下注金额无效');

      const prevBet = this.currentBet;
      const raiseDelta = targetBet - prevBet;

      player.chips -= addAmount;
      player.currentBet = targetBet;
      player.totalBetThisHand += addAmount;
      player.hasActedThisRound = true;

      if (player.chips === 0) {
        player.allIn = true;
      }

      if (targetBet > prevBet) {
        this.currentBet = targetBet;
        // Full raise reopens action for everyone else
        if (raiseDelta >= this.minRaise) {
          this.minRaise = raiseDelta;
        }
        for (const other of this._actionablePlayers()) {
          if (other.id !== player.id) {
            other.hasActedThisRound = false;
          }
        }
      }

      if (player.allIn) {
        player.lastAction = `全下 ${player.currentBet}`;
        this.log(`${player.name} 全下至 ${player.currentBet}`);
      } else if (prevBet === 0) {
        player.lastAction = `下注 ${player.currentBet}`;
        this.log(`${player.name} 下注 ${player.currentBet}`);
      } else {
        player.lastAction = `加注至 ${player.currentBet}`;
        this.log(`${player.name} 加注至 ${player.currentBet}`);
      }
    } else {
      throw new Error('未知操作');
    }

    this.pots = this.calculateSidePots();

    // Check if only 1 non-folded player remains -> immediate win without showdown
    const remaining = this._nonFoldedPlayers();
    if (remaining.length === 1) {
      this._awardUncontested(remaining[0]);
      return { handEnded: true, needsRunout: false };
    }

    // Check if betting round is complete
    const actionable = this._actionablePlayers();
    const allSettled = actionable.every(
      (p) => p.hasActedThisRound && p.currentBet === this.currentBet
    );

    if (allSettled || this._shouldRunOut()) {
      if (this._shouldRunOut()) {
        this.turnSeat = null;
        return { handEnded: false, needsRunout: true };
      }
      const advanced = this.advanceStreet();
      if (advanced.handEnded || advanced.needsRunout) {
        return { handEnded: Boolean(advanced.handEnded), needsRunout: Boolean(advanced.needsRunout) };
      }
      if (!_isAutoPreFold) {
        return this._processAutoPreFolds();
      }
      return { handEnded: false, needsRunout: false };
    }

    // Move turn to next actionable player
    this.turnSeat = this._nextActionableSeat(player.seat);
    if (!_isAutoPreFold) {
      return this._processAutoPreFolds();
    }
    return { handEnded: false, needsRunout: false };
  }

  advanceStreet() {
    // Reset street bets
    for (const p of this._activeHandPlayers()) {
      p.currentBet = 0;
      p.hasActedThisRound = false;
      if (!p.folded && !p.allIn) {
        p.lastAction = '';
      }
    }
    this.currentBet = 0;
    this.minRaise = this.bigBlind;

    if (this.phase === 'preflop') {
      this.phase = 'flop';
      this.communityCards.push(this.deck.pop(), this.deck.pop(), this.deck.pop());
      this.log(`翻牌：${this.communityCards.map((c) => c.code).join(' ')}`);
    } else if (this.phase === 'flop') {
      this.phase = 'turn';
      this.communityCards.push(this.deck.pop());
      this.log(`转牌：${this.communityCards[3].code}`);
    } else if (this.phase === 'turn') {
      this.phase = 'river';
      this.communityCards.push(this.deck.pop());
      this.log(`河牌：${this.communityCards[4].code}`);
    } else if (this.phase === 'river') {
      this._resolveShowdown();
      return { handEnded: true };
    }

    if (this._shouldRunOut()) {
      this.turnSeat = null;
      return { handEnded: false, needsRunout: true };
    }

    // Postflop first to act: first actionable seat after dealer
    this.turnSeat = this._nextActionableSeat(this.dealerSeat);
    if (this.turnSeat === null) {
      return { handEnded: false, needsRunout: true };
    }
    return { handEnded: false };
  }

  calculateSidePots() {
    const contributors = this._activeHandPlayers().filter((p) => p.totalBetThisHand > 0);
    if (contributors.length === 0) return [];

    const levels = [...new Set(contributors.map((p) => p.totalBetThisHand))].sort((a, b) => a - b);
    const pots = [];
    let prevLevel = 0;

    for (const level of levels) {
      const slice = level - prevLevel;
      let potAmount = 0;
      const eligibleIds = [];
      for (const p of contributors) {
        if (p.totalBetThisHand >= level) {
          potAmount += slice;
          if (!p.folded) {
            eligibleIds.push(p.id);
          }
        }
      }
      if (potAmount > 0) {
        // Merge with previous pot if eligible set is identical
        const last = pots[pots.length - 1];
        if (
          last &&
          last.eligibleIds.length === eligibleIds.length &&
          last.eligibleIds.every((id, idx) => id === eligibleIds[idx])
        ) {
          last.amount += potAmount;
        } else {
          pots.push({ amount: potAmount, eligibleIds });
        }
      }
      prevLevel = level;
    }

    return pots;
  }

  _awardUncontested(winner) {
    const totalPot = this._activeHandPlayers().reduce((sum, p) => sum + p.totalBetThisHand, 0);
    winner.chips += totalPot;
    this.phase = 'showdown';
    this.turnSeat = null;
    this.winners = [
      {
        playerId: winner.id,
        playerName: winner.name,
        amount: totalPot,
        handName: '其余玩家弃牌',
        bestFive: [],
        potIndex: 0
      }
    ];
    this.log(`${winner.name} 赢得底池 ${totalPot}（其余玩家弃牌）`);
  }

  _resolveShowdown() {
    this.phase = 'showdown';
    this.turnSeat = null;
    this.pots = this.calculateSidePots();

    const contenders = this._nonFoldedPlayers();
    const evalMap = new Map();
    for (const p of contenders) {
      const evaluated = evaluateBestHand([...p.holeCards, ...this.communityCards]);
      evalMap.set(p.id, evaluated);
    }

    const winMap = new Map(); // playerId -> { amount, handName, bestFive }

    for (let i = 0; i < this.pots.length; i++) {
      const pot = this.pots[i];
      const eligible = pot.eligibleIds
        .map((id) => this.players.get(id))
        .filter((p) => p && !p.folded);

      if (eligible.length === 0) continue;

      let bestScore = -1;
      let potWinners = [];
      for (const p of eligible) {
        const ev = evalMap.get(p.id);
        if (ev.score > bestScore) {
          bestScore = ev.score;
          potWinners = [p];
        } else if (ev.score === bestScore) {
          potWinners.push(p);
        }
      }

      // Split pot, odd chips go to earliest seat after dealer
      const share = Math.floor(pot.amount / potWinners.length);
      let remainder = pot.amount - share * potWinners.length;

      const orderedWinners = potWinners.slice().sort((a, b) => {
        const da = (a.seat - this.dealerSeat - 1 + this.maxSeats) % this.maxSeats;
        const db = (b.seat - this.dealerSeat - 1 + this.maxSeats) % this.maxSeats;
        return da - db;
      });

      for (const w of orderedWinners) {
        const extra = remainder > 0 ? 1 : 0;
        if (remainder > 0) remainder -= 1;
        const gain = share + extra;
        w.chips += gain;
        const ev = evalMap.get(w.id);
        const prev = winMap.get(w.id);
        if (prev) {
          prev.amount += gain;
        } else {
          winMap.set(w.id, {
            playerId: w.id,
            playerName: w.name,
            amount: gain,
            handName: ev.name,
            bestFive: ev.bestFive.map((c) => c.code)
          });
        }
      }
    }

    this.winners = [...winMap.values()];
    for (const w of this.winners) {
      this.log(`🏆 ${w.playerName} 赢得 ${w.amount}（${w.handName}）`);
    }
  }

  revealHoleCards(playerId) {
    const p = this.players.get(playerId);
    if (!p) throw new Error('玩家不存在');
    if (this.phase !== 'showdown') throw new Error('仅可在牌局结束时亮牌');
    if (!p.holeCards || p.holeCards.length !== 2) throw new Error('本局没有可展示的底牌');
    if (p.revealedCards) return p;
    p.revealedCards = true;
    p.lastAction = '已亮牌';
    this.log(`🃏 ${p.name} 选择亮牌：${p.holeCards.map((c) => c.code).join(' ')}`);
    return p;
  }

  getTotalPot() {
    return this._activeHandPlayers().reduce((sum, p) => sum + p.totalBetThisHand, 0);
  }

  getLedgerSummary() {
    const playersSummary = [...this.players.values()].map((p) => {
      const currentTotal = p.chips + p.pendingRebuy;
      return {
        playerId: p.id,
        name: p.name,
        totalBuyIn: p.totalBuyIn,
        currentChips: currentTotal,
        net: currentTotal - p.totalBuyIn
      };
    });
    return {
      players: playersSummary,
      history: this.ledger.slice(-100).reverse()
    };
  }

  getStateForPlayer(viewerId) {
    const viewer = this.players.get(viewerId);
    const showAllCards = this.phase === 'showdown' && this._nonFoldedPlayers().length > 1;

    const playersList = [...this.players.values()].map((p) => {
      const autoShownAtShowdown = showAllCards && this.handParticipants.has(p.id) && !p.folded;
      const canSeeCards = p.id === viewerId || p.revealedCards || autoShownAtShowdown;

      let handName = '';
      if (canSeeCards && p.holeCards.length === 2 && this.communityCards.length >= 3) {
        try {
          handName = evaluateBestHand([...p.holeCards, ...this.communityCards]).name;
        } catch (_) {}
      }

      return {
        id: p.id,
        name: p.name,
        seat: p.seat,
        chips: p.chips,
        pendingRebuy: p.pendingRebuy,
        totalBuyIn: p.totalBuyIn,
        isAdmin: p.isAdmin,
        connected: p.connected,
        sittingOut: p.sittingOut,
        folded: p.folded,
        allIn: p.allIn,
        currentBet: p.currentBet,
        totalBetThisHand: p.totalBetThisHand,
        lastAction: p.lastAction,
        inHand: this.handParticipants.has(p.id),
        revealedCards: p.revealedCards,
        holeCards: canSeeCards ? p.holeCards : p.holeCards.map(() => ({ hidden: true })),
        handName
      };
    });

    // Compute valid actions for viewer if it's their turn
    let myTurn = null;
    if (viewer && this.isHandActive() && viewer.seat === this.turnSeat) {
      const toCall = Math.max(0, this.currentBet - viewer.currentBet);
      const maxBet = viewer.currentBet + viewer.chips;
      const minRaiseTo = Math.min(
        maxBet,
        this.currentBet === 0 ? this.bigBlind : this.currentBet + this.minRaise
      );
      myTurn = {
        toCall,
        canCheck: toCall === 0,
        canCall: toCall > 0,
        canRaise: maxBet > this.currentBet,
        minRaiseTo,
        maxBet,
        currentBet: this.currentBet
      };
    }

    return {
      roomId: this.id,
      name: this.name,
      hasPassword: Boolean(this.password),
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      pendingBlinds: this.pendingBlinds,
      defaultBuyIn: this.defaultBuyIn,
      requireRebuyApproval: this.requireRebuyApproval,
      autoDeal: this.autoDeal,
      autoDealDelaySec: this.autoDealDelaySec,
      turnTimeoutSec: this.turnTimeoutSec,
      turnDeadline: this.turnDeadline,
      paused: this.paused,
      maxSeats: this.maxSeats,
      phase: this.phase,
      handNumber: this.handNumber,
      dealerSeat: this.dealerSeat,
      sbSeat: this.sbSeat,
      bbSeat: this.bbSeat,
      turnSeat: this.turnSeat,
      currentBet: this.currentBet,
      minRaise: this.minRaise,
      pot: this.getTotalPot(),
      pots: this.pots,
      communityCards: this.communityCards,
      winners: this.winners,
      players: playersList,
      rebuyRequests: viewer && viewer.isAdmin ? this.rebuyRequests : this.rebuyRequests.filter((r) => r.playerId === viewerId),
      pendingRebuyCount: this.rebuyRequests.length,
      ledger: this.getLedgerSummary(),
      actionLog: this.actionLog.slice(-200),
      me: viewer
        ? {
            id: viewer.id,
            name: viewer.name,
            seat: viewer.seat,
            isAdmin: viewer.isAdmin,
            sittingOut: viewer.sittingOut,
            chips: viewer.chips,
            pendingRebuy: viewer.pendingRebuy,
            preFold: viewer.preFold,
            canPreFold:
              this.isHandActive() &&
              this.handParticipants.has(viewer.id) &&
              !viewer.folded &&
              !viewer.allIn &&
              viewer.seat !== this.turnSeat,
            canRevealCards:
              this.phase === 'showdown' &&
              viewer.holeCards.length === 2 &&
              !viewer.revealedCards &&
              !(showAllCards && this.handParticipants.has(viewer.id) && !viewer.folded)
          }
        : null,
      myTurn
    };
  }
}

module.exports = { PokerRoom };
