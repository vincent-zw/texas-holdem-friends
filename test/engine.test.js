const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateBestHand, compareHands } = require('../server/handEvaluator');
const { PokerRoom } = require('../server/pokerEngine');

function c(code) {
  const suit = code.slice(-1);
  const rankStr = code.slice(0, -1);
  const map = { J: 11, Q: 12, K: 13, A: 14 };
  const rank = map[rankStr] || Number(rankStr);
  return { rank, suit, label: rankStr, code };
}

test('Hand evaluator recognizes Royal Flush, Wheel Straight, Full House, and kickers', () => {
  const royal = evaluateBestHand([c('As'), c('Ks'), c('Qs'), c('Js'), c('10s'), c('2d'), c('3c')]);
  assert.equal(royal.category, 9);
  assert.equal(royal.name, '皇家同花顺');

  const wheel = evaluateBestHand([c('As'), c('2h'), c('3d'), c('4c'), c('5s'), c('Kd'), c('9c')]);
  assert.equal(wheel.category, 4);
  assert.equal(wheel.name, '顺子');
  assert.equal(wheel.tiebreakers[0], 5);

  const fh = evaluateBestHand([c('Ks'), c('Kh'), c('Kd'), c('7c'), c('7s'), c('2d'), c('3c')]);
  assert.equal(fh.category, 6);
  assert.equal(fh.name, '葫芦');

  const pairAceKing = evaluateBestHand([c('As'), c('Ah'), c('Kd'), c('9c'), c('4s')]);
  const pairAceQueen = evaluateBestHand([c('Ad'), c('Ac'), c('Qh'), c('9s'), c('4d')]);
  assert.ok(compareHands(pairAceKing, pairAceQueen) > 0);
});

test('Rebuy approval flow, mid-hand pending rebuy, and ledger accounting', () => {
  const room = new PokerRoom({
    id: 'TEST01',
    smallBlind: 10,
    bigBlind: 20,
    defaultBuyIn: 1000,
    requireRebuyApproval: true
  });

  const { player: admin } = room.addPlayer({ name: '房主', socketId: 's1', isAdmin: true });
  const { player: bob } = room.addPlayer({ name: '小李', socketId: 's2' });

  // Start a hand
  room.startHand();
  assert.equal(room.phase, 'preflop');

  // Bob requests rebuy mid-hand -> should require approval
  const reqRes = room.requestRebuy(bob.id, 500, '加点子弹');
  assert.equal(reqRes.autoApproved, false);
  assert.equal(room.rebuyRequests.length, 1);

  // Admin approves mid-hand -> goes to pendingRebuy, not active chips
  const chipsBefore = bob.chips;
  const approveRes = room.approveRebuy(admin.id, reqRes.request.id);
  assert.equal(approveRes.immediate, false);
  assert.equal(bob.chips, chipsBefore);
  assert.equal(bob.pendingRebuy, 500);
  assert.equal(bob.totalBuyIn, 1500);

  // Finish hand by folding current actor
  const actor = room.getPlayerBySeat(room.turnSeat);
  const actRes = room.handleAction(actor.id, 'fold');
  assert.equal(actRes.handEnded, true);
  assert.equal(room.phase, 'showdown');

  // Start next hand -> pending rebuy is applied to chips
  const bobChipsAfterHand = bob.chips;
  room.startHand();
  assert.equal(bob.pendingRebuy, 0);
  // Bob posted either SB (10) or BB (20), so chips should be bobChipsAfterHand + 500 - blind
  assert.ok(bob.chips === bobChipsAfterHand + 500 - 10 || bob.chips === bobChipsAfterHand + 500 - 20);

  // Verify ledger net sum across all players is 0 (conservation of chips)
  const summary = room.getLedgerSummary();
  const totalNet = summary.players.reduce((s, p) => s + p.net, 0) + room.getTotalPot();
  assert.equal(totalNet, 0);
});

test('Side pot calculation splits correctly on unequal All-ins', () => {
  const room = new PokerRoom({ id: 'TEST02', smallBlind: 10, bigBlind: 20, defaultBuyIn: 100 });
  const { player: p1 } = room.addPlayer({ name: 'A', socketId: 's1', isAdmin: true, buyIn: 100 });
  const { player: p2 } = room.addPlayer({ name: 'B', socketId: 's2', buyIn: 300 });
  const { player: p3 } = room.addPlayer({ name: 'C', socketId: 's3', buyIn: 500 });

  room.startHand();
  // Simulate all three going all-in
  while (room.isHandActive() && room.turnSeat !== null) {
    const actor = room.getPlayerBySeat(room.turnSeat);
    const res = room.handleAction(actor.id, 'allin');
    if (res.needsRunout || res.handEnded) break;
  }

  const pots = room.calculateSidePots();
  assert.equal(pots.length, 3);
  assert.equal(pots[0].amount, 300); // 100 * 3
  assert.equal(pots[0].eligibleIds.length, 3);
  assert.equal(pots[1].amount, 400); // (300 - 100) * 2
  assert.equal(pots[1].eligibleIds.length, 2);
  assert.equal(pots[2].amount, 200); // (500 - 300) * 1
  assert.equal(pots[2].eligibleIds.length, 1);

  // Run out to showdown and verify chip conservation
  while (room.isHandActive()) {
    room.advanceStreet();
  }
  assert.equal(room.phase, 'showdown');
  const totalChips = p1.chips + p2.chips + p3.chips;
  assert.equal(totalChips, 900);
});

test('Stale socket disconnect does not wipe a reconnected player socket', () => {
  const room = new PokerRoom({ id: 'TEST03' });
  const { player } = room.addPlayer({ name: '老王', socketId: 'sock_old', isAdmin: true });
  // Player reconnects on a new socket before old socket fires disconnect
  room.addPlayer({ name: '老王', socketId: 'sock_new', token: player.token });
  assert.equal(player.socketId, 'sock_new');
  assert.equal(player.connected, true);

  // Old socket disconnect arrives late -> must be ignored
  const changed = room.markDisconnected(player.id, 'sock_old');
  assert.equal(changed, false);
  assert.equal(player.connected, true);
  assert.equal(player.socketId, 'sock_new');

  // Actual current socket disconnects -> marks offline
  const changedNew = room.markDisconnected(player.id, 'sock_new');
  assert.equal(changedNew, true);
  assert.equal(player.connected, false);
  assert.equal(player.socketId, null);
});

test('Players can voluntarily reveal hole cards after uncontested win', () => {
  const room = new PokerRoom({ id: 'TEST04' });
  const { player: p1 } = room.addPlayer({ name: '老王', socketId: 's1', isAdmin: true });
  const { player: p2 } = room.addPlayer({ name: '小李', socketId: 's2' });

  room.startHand();
  const actor = room.getPlayerBySeat(room.turnSeat);
  const winner = actor.id === p1.id ? p2 : p1;
  room.handleAction(actor.id, 'fold');

  assert.equal(room.phase, 'showdown');
  // Before revealing, loser cannot see winner's hole cards
  let viewForLoser = room.getStateForPlayer(actor.id);
  let winnerInView = viewForLoser.players.find((p) => p.id === winner.id);
  assert.equal(winnerInView.holeCards[0].hidden, true);
  assert.equal(room.getStateForPlayer(winner.id).me.canRevealCards, true);

  // Winner voluntarily reveals cards
  room.revealHoleCards(winner.id);
  viewForLoser = room.getStateForPlayer(actor.id);
  winnerInView = viewForLoser.players.find((p) => p.id === winner.id);
  assert.equal(winnerInView.holeCards[0].hidden, undefined);
  assert.ok(winnerInView.holeCards[0].code);
  assert.equal(room.getStateForPlayer(winner.id).me.canRevealCards, false);

  // Default autoDealDelaySec is 5s and admin can update it
  assert.equal(room.autoDealDelaySec, 5);
  room.updateSettings(p1.id, { autoDealDelaySec: 10 });
  assert.equal(room.autoDealDelaySec, 10);
});

test('Pre-check/fold auto-checks when free and auto-folds when facing a bet', () => {
  const room = new PokerRoom({ id: 'TEST05' });
  const { player: p1 } = room.addPlayer({ name: 'A', socketId: 's1', isAdmin: true });
  const { player: p2 } = room.addPlayer({ name: 'B', socketId: 's2' });
  const { player: p3 } = room.addPlayer({ name: 'C', socketId: 's3' });

  room.startHand();
  const firstActor = room.getPlayerBySeat(room.turnSeat); // UTG
  const sbPlayer = room.getPlayerBySeat(room.sbSeat);
  const bbPlayer = room.getPlayerBySeat(room.bbSeat);

  // SB and BB both arm pre-check/fold
  room.setPreFold(sbPlayer.id, true);
  room.setPreFold(bbPlayer.id, true);

  // UTG calls (20) -> SB faces toCall=10 so auto-folds; BB has toCall=0 so auto-checks -> advances to flop!
  const res = room.handleAction(firstActor.id, 'call');
  assert.equal(res.handEnded, false);
  assert.equal(sbPlayer.folded, true);
  assert.equal(bbPlayer.folded, false);
  assert.equal(room.phase, 'flop');
});

test('Same-name device switch reclaims seat/chips seamlessly when offline or with takeover confirm', () => {
  const room = new PokerRoom({ id: 'TEST06', defaultBuyIn: 1000 });
  const { player: aa } = room.addPlayer({ name: 'AA', socketId: 'phone_1', isAdmin: true });
  aa.chips = 2350;

  // Switching while old phone is still online requires takeover confirmation
  assert.throws(
    () => room.addPlayer({ name: 'AA', socketId: 'ipad_1', allowTakeover: false }),
    (err) => err.code === 'NAME_IN_USE_ONLINE'
  );

  // Confirmed takeover hands over the exact same player, seat, chips, admin, and token
  const res1 = room.addPlayer({ name: 'AA', socketId: 'ipad_1', allowTakeover: true });
  assert.equal(res1.player.id, aa.id);
  assert.equal(res1.player.chips, 2350);
  assert.equal(res1.player.isAdmin, true);
  assert.equal(res1.tookOver, true);
  assert.equal(res1.previousSocketId, 'phone_1');

  // If iPad disconnects, a third browser with name 'AA' auto-reclaims without prompt
  room.markDisconnected(aa.id, 'ipad_1');
  const res2 = room.addPlayer({ name: 'AA', socketId: 'mac_1', allowTakeover: false });
  assert.equal(res2.player.id, aa.id);
  assert.equal(res2.player.chips, 2350);
  assert.equal(res2.tookOver, true);
});

test('Admin kick with keepChips preserves chips/ledger and allows player to rejoin and continue', () => {
  const room = new PokerRoom({ id: 'TEST07', defaultBuyIn: 1000 });
  const { player: admin } = room.addPlayer({ name: '房主', socketId: 's1', isAdmin: true });
  const { player: bob } = room.addPlayer({ name: '小李', socketId: 's2' });
  bob.chips = 1650;

  // Kick with keepChips = true -> stands up & disconnects, but keeps chips & ledger
  const kickRes = room.kickPlayer(admin.id, bob.id, { keepChips: true });
  assert.equal(kickRes.keepChips, true);
  assert.equal(bob.seat, null);
  assert.equal(bob.connected, false);
  assert.equal(bob.chips, 1650);
  assert.ok(room.players.has(bob.id));

  // Bob rejoins later with same nickname -> automatically seated again with his 1650 chips
  const rejoinRes = room.addPlayer({ name: '小李', socketId: 's2_new' });
  assert.equal(rejoinRes.player.id, bob.id);
  assert.equal(rejoinRes.player.chips, 1650);
  assert.notEqual(rejoinRes.player.seat, null);
  assert.equal(rejoinRes.player.sittingOut, false);
});

test('Turn timeout auto-folds when facing a bet and sets player sittingOut for next hand', () => {
  const room = new PokerRoom({ id: 'TEST08', defaultBuyIn: 1000 });
  const { player: p1 } = room.addPlayer({ name: 'A', socketId: 's1', isAdmin: true });
  const { player: p2 } = room.addPlayer({ name: 'B', socketId: 's2' });
  const { player: p3 } = room.addPlayer({ name: 'C', socketId: 's3' });

  assert.equal(room.turnTimeoutSec, 120);
  room.startHand();
  const actor = room.getPlayerBySeat(room.turnSeat);
  // Preflop first actor faces BB (toCall > 0) -> timeout should auto-fold & sit them out
  const res = room.handleTurnTimeout(actor.id);
  assert.equal(res.action, 'fold');
  assert.equal(actor.folded, true);
  assert.equal(actor.sittingOut, true);
});

test('3-digit personal PIN protects nickname from unauthorized takeover', () => {
  const room = new PokerRoom({ id: 'TEST09', defaultBuyIn: 1000 });
  const { player: aa } = room.addPlayer({ name: 'AA', socketId: 's1', pin: '668', isAdmin: true });
  aa.chips = 1880;

  // Someone else tries to join as AA without PIN or wrong PIN -> blocked!
  assert.throws(
    () => room.addPlayer({ name: 'AA', socketId: 's2', pin: '', allowTakeover: true }),
    (err) => err.code === 'PIN_REQUIRED'
  );
  assert.throws(
    () => room.addPlayer({ name: 'AA', socketId: 's2', pin: '123', allowTakeover: true }),
    (err) => err.code === 'PIN_REQUIRED'
  );

  // Correct 3-digit PIN reclaims seat & chips cleanly
  const ok = room.addPlayer({ name: 'AA', socketId: 's3', pin: '668' });
  assert.equal(ok.player.id, aa.id);
  assert.equal(ok.player.chips, 1880);
  assert.equal(ok.tookOver, true);
});

test('Disconnected players are skipped in new hands so table never waits for offline users', () => {
  const room = new PokerRoom({ id: 'TEST10', defaultBuyIn: 1000 });
  const { player: p1 } = room.addPlayer({ name: 'A', socketId: 's1', isAdmin: true });
  const { player: p2 } = room.addPlayer({ name: 'B', socketId: 's2' });
  const { player: p3 } = room.addPlayer({ name: 'C', socketId: 's3' });

  // C goes offline before next hand
  room.markDisconnected(p3.id, 's3');
  room.startHand();
  assert.equal(room.handParticipants.has(p1.id), true);
  assert.equal(room.handParticipants.has(p2.id), true);
  assert.equal(room.handParticipants.has(p3.id), false);
});

test('Out-of-turn standUp mid-hand folds cleanly and ends hand when 1 player remains', () => {
  const room = new PokerRoom({ id: 'TEST11', defaultBuyIn: 1000 });
  const { player: p1 } = room.addPlayer({ name: 'A', socketId: 's1', isAdmin: true });
  const { player: p2 } = room.addPlayer({ name: 'B', socketId: 's2' });

  room.startHand();
  const nonActor = room.turnSeat === p1.seat ? p2 : p1;
  const actor = room.turnSeat === p1.seat ? p1 : p2;

  // Non-acting player stands up mid-hand -> should fold cleanly without throwing and award pot to actor
  const res = room.standUp(nonActor.id);
  assert.equal(res.handEnded, true);
  assert.equal(room.phase, 'showdown');
  assert.equal(room.turnSeat, null);
  assert.equal(nonActor.seat, null);
  assert.equal(room.winners[0].playerId, actor.id);
});

test('Auto-reassigns admin to an active online player when current admin is offline', () => {
  const room = new PokerRoom({ id: 'TEST12', defaultBuyIn: 1000 });
  const { player: admin } = room.addPlayer({ name: '老王', socketId: 's1', isAdmin: true });
  const { player: p2 } = room.addPlayer({ name: '小李', socketId: 's2' });
  const { player: p3 } = room.addPlayer({ name: '张三', socketId: 's3' });

  // While admin is online -> no reassignment
  assert.equal(room.autoReassignAdminIfOffline(), null);

  // p2 sits out, admin disconnects -> p3 (seated & active) should be chosen over p2
  room.toggleSitOut(p2.id, true);
  room.markDisconnected(admin.id, 's1');
  const res = room.autoReassignAdminIfOffline();
  assert.ok(res);
  assert.equal(admin.isAdmin, false);
  assert.equal(res.newAdmin.id, p3.id);
  assert.equal(p3.isAdmin, true);
});
