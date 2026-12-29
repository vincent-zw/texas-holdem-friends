const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const { PokerRoom } = require('./pokerEngine');

const PORT = process.env.PORT || 3000;
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 15000,
  pingTimeout: 60000,
  transports: ['websocket', 'polling']
});

app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  })
);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const rooms = new Map(); // roomId -> PokerRoom
const roomTimers = new Map(); // roomId -> { runoutTimer, nextHandTimer, turnTimer }
const roomVoiceMembers = new Map(); // roomId -> Map<playerId, { socketId, muted }>

function getVoiceMap(roomId) {
  let map = roomVoiceMembers.get(roomId);
  if (!map) {
    map = new Map();
    roomVoiceMembers.set(roomId, map);
  }
  return map;
}

function broadcastVoiceMembers(roomId) {
  const map = roomVoiceMembers.get(roomId);
  const members = map
    ? [...map.entries()].map(([playerId, info]) => ({ playerId, muted: Boolean(info.muted) }))
    : [];
  io.to(roomId).emit('voice_members_update', { members });
}

function removeFromVoice(roomId, playerId) {
  const map = roomVoiceMembers.get(roomId);
  if (!map || !map.has(playerId)) return;
  map.delete(playerId);
  io.to(roomId).emit('voice_peer_left', { playerId });
  broadcastVoiceMembers(roomId);
}

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars[crypto.randomInt(0, chars.length)];
  }
  return rooms.has(id) ? generateRoomId() : id;
}

function clearRoomTimers(roomId) {
  const t = roomTimers.get(roomId);
  if (!t) return;
  if (t.runoutTimer) clearTimeout(t.runoutTimer);
  if (t.nextHandTimer) clearTimeout(t.nextHandTimer);
  if (t.turnTimer) clearTimeout(t.turnTimer);
  if (t.adminOfflineTimer) clearTimeout(t.adminOfflineTimer);
  roomTimers.set(roomId, {});
}

function clearAdminOfflineTimer(roomId) {
  const t = roomTimers.get(roomId);
  if (t && t.adminOfflineTimer) {
    clearTimeout(t.adminOfflineTimer);
    t.adminOfflineTimer = null;
  }
}

function scheduleAdminReassignIfOffline(room) {
  clearAdminOfflineTimer(room.id);
  const admin = [...room.players.values()].find((p) => p.isAdmin);
  if (!admin || admin.connected) return;

  const entry = roomTimers.get(room.id) || {};
  entry.adminOfflineTimer = setTimeout(() => {
    try {
      if (!rooms.has(room.id)) return;
      const res = room.autoReassignAdminIfOffline();
      if (res) {
        io.to(room.id).emit('toast', {
          type: 'info',
          message: `👑 ${res.oldName} 已离线，管理员已自动移交给 ${res.newAdmin.name}`
        });
        broadcastRoom(room);
      }
    } catch (_) {}
  }, 30000);
  roomTimers.set(room.id, entry);
}

function maybeResumeAutoDeal(room) {
  if (room.handNumber <= 0 || room.isHandActive() || room.paused || !room.autoDeal) return;
  const entry = roomTimers.get(room.id);
  if (entry && entry.nextHandTimer) return; // already scheduled
  if (room.getEligiblePlayersForNextHand().length >= 2) {
    scheduleNextHandIfReady(room);
  }
}

function clearTurnTimer(room) {
  const t = roomTimers.get(room.id);
  if (t && t.turnTimer) {
    clearTimeout(t.turnTimer);
    t.turnTimer = null;
  }
  room.turnDeadline = null;
}

const OFFLINE_GRACE_SEC = 15;

function syncTurnTimer(room) {
  clearTurnTimer(room);
  if (!rooms.has(room.id) || !room.isHandActive() || room.turnSeat === null) {
    return;
  }
  const actor = room.getPlayerBySeat(room.turnSeat);
  if (!actor) return;

  const isOffline = !actor.connected;
  const timeoutSec = isOffline ? OFFLINE_GRACE_SEC : room.turnTimeoutSec;
  if (!timeoutSec) return;

  const actorId = actor.id;
  const ms = timeoutSec * 1000;
  room.turnDeadline = Date.now() + ms;

  const entry = roomTimers.get(room.id) || {};
  entry.turnTimer = setTimeout(() => {
    try {
      if (!rooms.has(room.id)) return;
      const currentActor = room.players.get(actorId);
      const stillOffline = currentActor ? !currentActor.connected : isOffline;
      const res = room.handleTurnTimeout(actorId, { offline: stillOffline });
      if (!res) return;
      io.to(room.id).emit('toast', {
        type: 'warn',
        message: stillOffline
          ? `⏱ ${res.playerName} 已离线，系统已${res.actionLabel}`
          : `⏱ ${res.playerName} 超时未操作，已${res.actionLabel}并暂离`
      });
      if (res.handEnded) {
        clearTurnTimer(room);
        broadcastRoom(room);
        scheduleNextHandIfReady(room);
      } else if (res.needsRunout) {
        clearTurnTimer(room);
        broadcastRoom(room);
        runOutBoard(room);
      } else {
        syncTurnTimer(room);
        broadcastRoom(room);
      }
    } catch (_) {}
  }, ms);
  roomTimers.set(room.id, entry);
}

function broadcastRoom(room) {
  for (const player of room.players.values()) {
    if (player.connected && player.socketId) {
      io.to(player.socketId).emit('room_state', room.getStateForPlayer(player.id));
    }
  }
}

function scheduleNextHandIfReady(room) {
  clearRoomTimers(room.id);
  if (!room.autoDeal || room.paused) return;
  if (room.getEligiblePlayersForNextHand().length < 2) return;

  const delayMs = Math.max(2000, (room.autoDealDelaySec || 5) * 1000);
  const timer = setTimeout(() => {
    try {
      if (!rooms.has(room.id)) return;
      if (room.isHandActive() || room.paused || !room.autoDeal) return;
      if (room.getEligiblePlayersForNextHand().length < 2) return;
      const res = room.startHand();
      if (res.needsRunout) {
        clearTurnTimer(room);
        broadcastRoom(room);
        runOutBoard(room);
      } else {
        syncTurnTimer(room);
        broadcastRoom(room);
      }
    } catch (_) {
      broadcastRoom(room);
    }
  }, delayMs);

  const entry = roomTimers.get(room.id) || {};
  entry.nextHandTimer = timer;
  roomTimers.set(room.id, entry);
}

function runOutBoard(room) {
  clearRoomTimers(room.id);
  const step = () => {
    if (!rooms.has(room.id) || !room.isHandActive()) return;
    const res = room.advanceStreet();
    broadcastRoom(room);
    if (res.handEnded) {
      scheduleNextHandIfReady(room);
    } else {
      const entry = roomTimers.get(room.id) || {};
      entry.runoutTimer = setTimeout(step, 1200);
      roomTimers.set(room.id, entry);
    }
  };
  const entry = roomTimers.get(room.id) || {};
  entry.runoutTimer = setTimeout(step, 1100);
  roomTimers.set(room.id, entry);
}

io.on('connection', (socket) => {
  let currentRoomId = null;
  let currentPlayerId = null;

  function getContext() {
    if (!currentRoomId || !currentPlayerId) throw new Error('未加入房间');
    const room = rooms.get(currentRoomId);
    if (!room) throw new Error('房间不存在');
    return { room, playerId: currentPlayerId };
  }

  function safeReply(cb, fn) {
    try {
      const result = fn();
      if (typeof cb === 'function') cb({ ok: true, ...result });
    } catch (err) {
      if (typeof cb === 'function') {
        cb({ ok: false, error: err.message || '操作失败', code: err.code || '' });
      }
    }
  }

  socket.on('create_room', (payload = {}, cb) => {
    safeReply(cb, () => {
      const roomId = generateRoomId();
      const room = new PokerRoom({
        id: roomId,
        name: (payload.roomName || '朋友德州局').trim().slice(0, 24) || '朋友德州局',
        password: (payload.password || '').trim(),
        smallBlind: Number(payload.smallBlind) || 10,
        bigBlind: Number(payload.bigBlind) || 20,
        defaultBuyIn: Number(payload.defaultBuyIn) || 1000,
        requireRebuyApproval: payload.requireRebuyApproval !== false
      });
      rooms.set(roomId, room);

      const { player } = room.addPlayer({
        name: payload.playerName || '房主',
        socketId: socket.id,
        token: payload.token,
        pin: payload.pin || '',
        isAdmin: true
      });

      currentRoomId = roomId;
      currentPlayerId = player.id;
      socket.join(roomId);
      broadcastRoom(room);

      return { roomId, playerId: player.id, token: player.token };
    });
  });

  socket.on('join_room', (payload = {}, cb) => {
    safeReply(cb, () => {
      const roomId = String(payload.roomId || '').trim().toUpperCase();
      const room = rooms.get(roomId);
      if (!room) throw new Error('房间不存在，请检查房间号');

      // Check reconnect first (token bypasses password)
      const isReconnect = payload.token && room.tokenToPlayerId.has(payload.token);
      if (!isReconnect && room.password && room.password !== String(payload.password || '').trim()) {
        throw new Error('房间密码不正确');
      }

      const { player, reconnected, tookOver, previousSocketId } = room.addPlayer({
        name: payload.playerName || '玩家',
        socketId: socket.id,
        token: payload.token,
        pin: payload.pin || '',
        allowTakeover: Boolean(payload.allowTakeover)
      });

      // Notify & detach previous device if this player switched devices
      if (previousSocketId && previousSocketId !== socket.id) {
        io.to(previousSocketId).emit('replaced', {
          message: '你的昵称已在另一台设备登录，当前设备已断开'
        });
        const oldSock = io.sockets.sockets.get(previousSocketId);
        if (oldSock) oldSock.leave(roomId);
      }

      currentRoomId = roomId;
      currentPlayerId = player.id;
      socket.join(roomId);
      if (player.isAdmin) {
        clearAdminOfflineTimer(room.id);
      }
      // If this player reconnected while it's their turn, restore normal turn timeout
      if (room.isHandActive() && player.seat === room.turnSeat) {
        syncTurnTimer(room);
      }
      broadcastRoom(room);
      broadcastVoiceMembers(roomId);
      maybeResumeAutoDeal(room);

      return { roomId, playerId: player.id, token: player.token, reconnected, tookOver };
    });
  });

  socket.on('take_seat', ({ seat } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      room.takeSeat(playerId, Number(seat));
      broadcastRoom(room);
      maybeResumeAutoDeal(room);
      return {};
    });
  });

  socket.on('stand_up', (cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const res = room.standUp(playerId);
      if (res.handEnded) {
        clearTurnTimer(room);
        broadcastRoom(room);
        scheduleNextHandIfReady(room);
      } else if (res.needsRunout) {
        clearTurnTimer(room);
        broadcastRoom(room);
        runOutBoard(room);
      } else {
        syncTurnTimer(room);
        broadcastRoom(room);
      }
      return {};
    });
  });

  socket.on('toggle_sit_out', ({ sitOut } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      room.toggleSitOut(playerId, sitOut);
      broadcastRoom(room);
      maybeResumeAutoDeal(room);
      return {};
    });
  });

  socket.on('start_game', (cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const player = room.players.get(playerId);
      if (!player || !player.isAdmin) throw new Error('仅管理员可开始牌局');
      clearRoomTimers(room.id);
      room.paused = false;
      const res = room.startHand();
      if (res.needsRunout) {
        clearTurnTimer(room);
        broadcastRoom(room);
        runOutBoard(room);
      } else {
        syncTurnTimer(room);
        broadcastRoom(room);
      }
      return {};
    });
  });

  socket.on('player_action', ({ action, amount } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const res = room.handleAction(playerId, action, amount);
      if (res.handEnded) {
        clearTurnTimer(room);
        broadcastRoom(room);
        scheduleNextHandIfReady(room);
      } else if (res.needsRunout) {
        clearTurnTimer(room);
        broadcastRoom(room);
        runOutBoard(room);
      } else {
        syncTurnTimer(room);
        broadcastRoom(room);
      }
      return {};
    });
  });

  socket.on('request_rebuy', ({ amount, note } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const res = room.requestRebuy(playerId, amount, note);
      broadcastRoom(room);
      // Notify admins with a toast
      if (!res.autoApproved) {
        for (const p of room.players.values()) {
          if (p.isAdmin && p.connected && p.socketId) {
            io.to(p.socketId).emit('toast', {
              type: 'info',
              message: `${res.request.playerName} 申请补码 +${res.request.amount}`
            });
          }
        }
      }
      return res;
    });
  });

  socket.on('admin_approve_rebuy', ({ requestId } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const res = room.approveRebuy(playerId, requestId);
      broadcastRoom(room);
      const target = room.players.get(res.request.playerId);
      if (target && target.connected && target.socketId) {
        io.to(target.socketId).emit('toast', {
          type: 'success',
          message: res.immediate
            ? `补码 +${res.request.amount} 已通过并立即到账`
            : `补码 +${res.request.amount} 已通过，将在本局结束后到账`
        });
      }
      return res;
    });
  });

  socket.on('admin_reject_rebuy', ({ requestId } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const req = room.rejectRebuy(playerId, requestId);
      broadcastRoom(room);
      const target = room.players.get(req.playerId);
      if (target && target.connected && target.socketId) {
        io.to(target.socketId).emit('toast', {
          type: 'warn',
          message: `你的补码申请（+${req.amount}）已被管理员拒绝`
        });
      }
      return {};
    });
  });

  socket.on('admin_adjust_chips', ({ targetPlayerId, delta, note } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const res = room.adminAdjustChips(playerId, targetPlayerId, delta, note);
      broadcastRoom(room);
      return res;
    });
  });

  socket.on('admin_kick', ({ targetPlayerId, keepChips = true } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const { prevSocketId, keepChips: kept, handEnded, needsRunout } = room.kickPlayer(
        playerId,
        targetPlayerId,
        { keepChips: keepChips !== false }
      );
      if (prevSocketId) {
        removeFromVoice(room.id, targetPlayerId);
        io.to(prevSocketId).emit('kicked', {
          message: kept
            ? '你已被管理员请离牌桌（你的筹码和账本已保留，输原昵称可随时回来）'
            : '你已被管理员彻底移出房间'
        });
        const targetSocket = io.sockets.sockets.get(prevSocketId);
        if (targetSocket) targetSocket.leave(room.id);
      }
      if (handEnded) {
        clearTurnTimer(room);
        broadcastRoom(room);
        scheduleNextHandIfReady(room);
      } else if (needsRunout) {
        clearTurnTimer(room);
        broadcastRoom(room);
        runOutBoard(room);
      } else {
        syncTurnTimer(room);
        broadcastRoom(room);
      }
      return { keepChips: kept };
    });
  });

  socket.on('admin_transfer', ({ targetPlayerId } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      room.transferAdmin(playerId, targetPlayerId);
      broadcastRoom(room);
      return {};
    });
  });

  socket.on('admin_update_settings', (settings = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      room.updateSettings(playerId, settings);
      if (room.paused) {
        const entry = roomTimers.get(room.id);
        if (entry && entry.nextHandTimer) {
          clearTimeout(entry.nextHandTimer);
          entry.nextHandTimer = null;
        }
      }
      broadcastRoom(room);
      return {};
    });
  });

  socket.on('set_prefold', ({ enabled } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const preFold = room.setPreFold(playerId, enabled);
      broadcastRoom(room);
      return { preFold };
    });
  });

  socket.on('reveal_cards', (cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      room.revealHoleCards(playerId);
      broadcastRoom(room);
      return {};
    });
  });

  socket.on('send_emote', ({ targetPlayerId, text } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const sender = room.players.get(playerId);
      if (!sender) throw new Error('玩家不存在');
      const clean = String(text || '').trim().slice(0, 40);
      if (!clean) throw new Error('内容不能为空');

      const target = targetPlayerId && targetPlayerId !== playerId ? room.players.get(targetPlayerId) : null;
      const display = target ? `@${target.name} ${clean}` : clean;

      io.to(room.id).emit('seat_bubble', {
        fromPlayerId: sender.id,
        fromName: sender.name,
        targetPlayerId: target ? target.id : null,
        targetName: target ? target.name : null,
        text: display,
        time: Date.now()
      });
      return {};
    });
  });

  // ==================== WEBRTC REAL-TIME VOICE ROOM SIGNALING ====================
  socket.on('voice_join', (cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const map = getVoiceMap(room.id);
      const existingPeers = [];
      for (const [peerId, info] of map.entries()) {
        if (peerId !== playerId) {
          existingPeers.push({ playerId: peerId, muted: Boolean(info.muted) });
        }
      }
      map.set(playerId, { socketId: socket.id, muted: false });
      socket.to(room.id).emit('voice_peer_joined', { playerId });
      broadcastVoiceMembers(room.id);
      return { peers: existingPeers };
    });
  });

  socket.on('voice_leave', (cb) => {
    safeReply(cb, () => {
      if (currentRoomId && currentPlayerId) {
        removeFromVoice(currentRoomId, currentPlayerId);
      }
      return {};
    });
  });

  socket.on('voice_mute_state', ({ muted } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const map = roomVoiceMembers.get(room.id);
      if (map && map.has(playerId)) {
        map.get(playerId).muted = Boolean(muted);
        broadcastVoiceMembers(room.id);
      }
      return { muted: Boolean(muted) };
    });
  });

  socket.on('voice_signal', ({ targetPlayerId, sdp, candidate } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const map = roomVoiceMembers.get(room.id);
      const target = map ? map.get(targetPlayerId) : null;
      if (target && target.socketId) {
        io.to(target.socketId).emit('voice_signal', {
          fromPlayerId: playerId,
          sdp: sdp || null,
          candidate: candidate || null
        });
      }
      return {};
    });
  });

  socket.on('chat_message', ({ text } = {}, cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const p = room.players.get(playerId);
      const clean = String(text || '').trim().slice(0, 80);
      if (!clean) throw new Error('消息不能为空');
      room.log(`💬 ${p.name}：${clean}`);
      broadcastRoom(room);
      return {};
    });
  });

  socket.on('sync_state', (cb) => {
    safeReply(cb, () => {
      const { room, playerId } = getContext();
      const player = room.players.get(playerId);
      if (player) {
        player.connected = true;
        player.socketId = socket.id;
        socket.emit('room_state', room.getStateForPlayer(playerId));
      }
      return {};
    });
  });

  socket.on('leave_room', (cb) => {
    safeReply(cb, () => {
      if (currentRoomId && currentPlayerId) {
        removeFromVoice(currentRoomId, currentPlayerId);
        const room = rooms.get(currentRoomId);
        if (room) {
          const changed = room.markDisconnected(currentPlayerId, socket.id);
          if (changed) broadcastRoom(room);
        }
        socket.leave(currentRoomId);
      }
      currentRoomId = null;
      currentPlayerId = null;
      return {};
    });
  });

  socket.on('disconnect', () => {
    if (!currentRoomId || !currentPlayerId) return;
    const room = rooms.get(currentRoomId);
    if (!room) return;
    const voiceMap = roomVoiceMembers.get(currentRoomId);
    if (voiceMap && voiceMap.get(currentPlayerId)?.socketId === socket.id) {
      removeFromVoice(currentRoomId, currentPlayerId);
    }
    const changed = room.markDisconnected(currentPlayerId, socket.id);
    if (changed) {
      // If the currently acting player just disconnected, switch to short 15s offline grace timer
      const p = room.players.get(currentPlayerId);
      if (room.isHandActive() && p && p.seat === room.turnSeat) {
        syncTurnTimer(room);
      }
      // If the admin disconnected, auto-reassign admin to an online player after 30s grace period
      if (p && p.isAdmin) {
        scheduleAdminReassignIfOffline(room);
      }
      broadcastRoom(room);
    }
  });
});

// Clean up completely empty inactive rooms every hour
setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    const anyConnected = [...room.players.values()].some((p) => p.connected);
    if (!anyConnected && now - room.createdAt > 6 * 3600 * 1000) {
      clearRoomTimers(id);
      rooms.delete(id);
    }
  }
}, 3600 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Texas Hold'em server running at http://localhost:${PORT}`);
});
