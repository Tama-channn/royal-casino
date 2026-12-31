window.CasinoApp = window.CasinoApp || {};

(function (App) {
  let state = null;
  let dealTimers = [];
  let seenCards = new Set();
  let isOnline = false;
  let isHost = true;
  let myId = 'local';
  let tierConfig = App.Chips.TABLE_TIERS.low;
  let lastBet = 0;

  const $ = (id) => document.getElementById(id);

  function clearTimers() {
    dealTimers.forEach((t) => clearTimeout(t));
    dealTimers = [];
  }

  function scheduleDeal(fn, delay) {
    const t = setTimeout(fn, delay);
    dealTimers.push(t);
    return t;
  }

  function buildShoe() {
    return App.Cards.shuffle(App.Cards.createDeck(6));
  }

  function drawCard() {
    if (state.shoe.length < 60) {
      state.shoe = buildShoe();
      App.toast('Đã xào lại hộp bài 6 bộ mới.', 'success');
    }
    return state.shoe.pop();
  }

  function start(opts) {
    clearTimers();
    seenCards.clear();
    isOnline = Boolean(opts.online);
    isHost = !isOnline || opts.isHost;
    myId = isOnline ? App.MP.myId : 'local';
    tierConfig = App.Chips.TABLE_TIERS[opts.tier] || App.Chips.TABLE_TIERS.low;
    lastBet = tierConfig.bjMin;

    bindUI();

    if (isOnline && !isHost) {
      $('bj-table-info').textContent = `Blackjack • Min ${App.Chips.formatChips(tierConfig.bjMin)} • Phòng ${App.MP.roomCode}`;
      return;
    }

    const players = isOnline
      ? opts.players.map((p) => makePlayer(p.id, p.name))
      : [makePlayer('local', App.getPlayerName())];

    state = {
      shoe: buildShoe(),
      dealer: { cards: [], hidden: true, score: 0 },
      players,
      phase: 'betting', // betting | insurance | playing | dealer | end
      turnPlayerIdx: 0,
      statusText: 'Hãy chọn chip để đặt cược và nhấn Chia bài (Deal).',
      minBet: tierConfig.bjMin,
      maxBet: tierConfig.bjMax,
    };

    syncAndRender();
  }

  function makePlayer(id, name) {
    return {
      id,
      name,
      pendingBet: 0,
      hands: [],
      activeHandIdx: 0,
      insuranceBet: 0,
      insuranceDone: false,
      ready: false,
      done: false,
    };
  }

  function getMe(s) {
    return s.players.find((p) => p.id === myId) || s.players[0];
  }

  function handleAction(actorId, payload) {
    if (!isHost || !state) return;
    const p = state.players.find((x) => x.id === actorId);
    if (!p) return;

    if (payload.type === 'set_bet' && state.phase === 'betting') {
      const amt = Math.max(0, Math.min(state.maxBet, Math.floor(payload.amount || 0)));
      p.pendingBet = amt;
      syncAndRender();
      return;
    }

    if (payload.type === 'deal' && state.phase === 'betting') {
      const amt = Math.floor(payload.amount || p.pendingBet);
      if (amt < state.minBet) {
        if (actorId === myId) App.toast(`Cược tối thiểu là ${App.Chips.formatChips(state.minBet)} chip.`, 'error');
        return;
      }
      if (actorId === myId && amt > App.Chips.getBankroll()) {
        App.toast('Bạn không đủ chip!', 'error');
        return;
      }
      p.pendingBet = amt;
      p.ready = true;
      if (actorId === myId) App.Chips.addChips(-amt);

      if (state.players.every((pl) => pl.ready)) {
        dealInitialCards();
      } else {
        state.statusText = `Đang chờ người chơi khác đặt cược... (${state.players.filter((x) => x.ready).length}/${state.players.length})`;
        syncAndRender();
      }
      return;
    }

    if (payload.type === 'insurance' && state.phase === 'insurance') {
      if (payload.buy) {
        const half = Math.floor(p.hands[0].bet / 2);
        if (actorId === myId && half > App.Chips.getBankroll()) {
          App.toast('Không đủ chip mua bảo hiểm!', 'error');
        } else {
          p.insuranceBet = half;
          if (actorId === myId) App.Chips.addChips(-half);
        }
      }
      p.insuranceDone = true;
      if (state.players.every((pl) => pl.insuranceDone)) {
        checkDealerBlackjackAfterInsurance();
      } else {
        syncAndRender();
      }
      return;
    }

    if (state.phase === 'playing') {
      const cur = state.players[state.turnPlayerIdx];
      if (!cur || cur.id !== actorId) return;
      const hand = cur.hands[cur.activeHandIdx];
      if (!hand) return;

      if (payload.type === 'hit') {
        hand.cards.push(drawCard());
        if (App.Sound) App.Sound.playCard();
        const val = App.Cards.blackjackValue(hand.cards).total;
        if (val > 21) {
          hand.result = 'BUST';
          hand.resultClass = 'res-lose';
          advanceHand(cur);
        } else if (val === 21) {
          advanceHand(cur);
        }
      } else if (payload.type === 'stand') {
        if (App.Sound) App.Sound.playClick();
        advanceHand(cur);
      } else if (payload.type === 'double') {
        if (hand.cards.length !== 2) return;
        if (actorId === myId && hand.bet > App.Chips.getBankroll()) {
          App.toast('Không đủ chip để Double Down!', 'error');
          return;
        }
        if (actorId === myId) App.Chips.addChips(-hand.bet);
        hand.bet *= 2;
        hand.doubled = true;
        hand.cards.push(drawCard());
        if (App.Sound) App.Sound.playCard();
        const val = App.Cards.blackjackValue(hand.cards).total;
        if (val > 21) {
          hand.result = 'BUST';
          hand.resultClass = 'res-lose';
        }
        advanceHand(cur);
      } else if (payload.type === 'split') {
        if (hand.cards.length !== 2) return;
        if (App.Cards.blackjackCardPoints(hand.cards[0]) !== App.Cards.blackjackCardPoints(hand.cards[1])) return;
        if (cur.hands.length >= 4) return;
        if (actorId === myId && hand.bet > App.Chips.getBankroll()) {
          App.toast('Không đủ chip để Tách bài (Split)!', 'error');
          return;
        }
        if (actorId === myId) App.Chips.addChips(-hand.bet);
        const c2 = hand.cards.pop();
        hand.cards.push(drawCard());
        const newHand = {
          cards: [c2, drawCard()],
          bet: hand.bet,
          isSplit: true,
          doubled: false,
          surrendered: false,
          result: '',
          resultClass: '',
          payout: 0,
        };
        hand.isSplit = true;
        cur.hands.splice(cur.activeHandIdx + 1, 0, newHand);
        if (App.Sound) App.Sound.playCard();
      } else if (payload.type === 'surrender') {
        if (hand.cards.length !== 2 || cur.hands.length > 1) return;
        hand.surrendered = true;
        hand.result = 'SURRENDER';
        hand.resultClass = 'res-lose';
        const refund = Math.floor(hand.bet / 2);
        hand.payout = refund;
        if (actorId === myId) App.Chips.addChips(refund);
        advanceHand(cur);
      }
      syncAndRender();
      return;
    }

    if (payload.type === 'new_round' && state.phase === 'end') {
      state.phase = 'betting';
      state.dealer = { cards: [], hidden: true, score: 0 };
      state.players.forEach((pl) => {
        pl.hands = [];
        pl.activeHandIdx = 0;
        pl.insuranceBet = 0;
        pl.insuranceDone = false;
        pl.ready = false;
        pl.done = false;
      });
      state.statusText = 'Chọn chip đặt cược cho ván mới!';
      syncAndRender();
    }
  }

  function dealInitialCards() {
    clearTimers();
    seenCards.clear();
    state.phase = 'dealing';
    state.dealer = { cards: [], hidden: true, score: 0 };
    state.players.forEach((pl) => {
      pl.hands = [{
        cards: [],
        bet: pl.pendingBet,
        isSplit: false,
        doubled: false,
        surrendered: false,
        result: '',
        resultClass: '',
        payout: 0,
      }];
      pl.activeHandIdx = 0;
      pl.insuranceBet = 0;
      pl.insuranceDone = false;
      pl.done = false;
    });
    state.statusText = 'Đang chia bài...';
    syncAndRender();

    // Sequential deal: each player card 1 -> dealer card 1 -> each player card 2 -> dealer card 2
    const steps = [];
    for (let round = 0; round < 2; round++) {
      state.players.forEach((pl) => {
        steps.push(() => pl.hands[0].cards.push(drawCard()));
      });
      steps.push(() => state.dealer.cards.push(drawCard()));
    }

    steps.forEach((dealFn, idx) => {
      scheduleDeal(() => {
        dealFn();
        if (App.Sound) App.Sound.playCard();
        syncAndRender();
      }, (idx + 1) * 280);
    });

    scheduleDeal(() => {
      const up = state.dealer.cards[0];
      if (up.rank === 'A') {
        state.phase = 'insurance';
        state.statusText = 'Nhà cái ngửa lá Át! Có muốn mua Bảo Hiểm không?';
        syncAndRender();
        return;
      }

      // Dealer peeks on 10-value upcard
      const dVal = App.Cards.blackjackValue(state.dealer.cards).total;
      if (App.Cards.blackjackCardPoints(up) === 10 && dVal === 21) {
        resolveDealerBlackjack();
        return;
      }

      startPlayingPhase();
    }, (steps.length + 1) * 280 + 80);
  }

  function checkDealerBlackjackAfterInsurance() {
    const dVal = App.Cards.blackjackValue(state.dealer.cards).total;
    if (dVal === 21) {
      state.players.forEach((pl) => {
        if (pl.insuranceBet > 0 && pl.id === myId) {
          App.Chips.addChips(pl.insuranceBet * 3); // return stake + 2:1 win
        }
      });
      resolveDealerBlackjack();
      return;
    }
    state.statusText = 'Nhà cái không có Blackjack. Tiếp tục chơi!';
    startPlayingPhase();
  }

  function resolveDealerBlackjack() {
    state.dealer.hidden = false;
    state.phase = 'end';
    state.players.forEach((pl) => {
      const h = pl.hands[0];
      const pVal = App.Cards.blackjackValue(h.cards).total;
      if (pVal === 21) {
        h.result = 'PUSH';
        h.resultClass = 'res-push';
        h.payout = h.bet;
        if (pl.id === myId) App.Chips.addChips(h.bet);
      } else {
        h.result = 'LOSE (Dealer BJ)';
        h.resultClass = 'res-lose';
      }
    });
    state.statusText = 'Nhà cái có Blackjack!';
    if (App.Sound) App.Sound.playLose();
    syncAndRender();
  }

  function startPlayingPhase() {
    state.phase = 'playing';
    state.turnPlayerIdx = 0;
    // Auto-finish natural Blackjacks
    while (state.turnPlayerIdx < state.players.length) {
      const pl = state.players[state.turnPlayerIdx];
      const val = App.Cards.blackjackValue(pl.hands[0].cards).total;
      if (val === 21) {
        pl.done = true;
        state.turnPlayerIdx++;
      } else {
        break;
      }
    }
    if (state.turnPlayerIdx >= state.players.length) {
      runDealerTurn();
      return;
    }
    state.statusText = `Tới lượt ${state.players[state.turnPlayerIdx].name}`;
    syncAndRender();
  }

  function advanceHand(player) {
    if (player.activeHandIdx + 1 < player.hands.length) {
      player.activeHandIdx++;
      state.statusText = `${player.name} — Chơi tụ bài #${player.activeHandIdx + 1}`;
      return;
    }
    player.done = true;
    state.turnPlayerIdx++;
    while (state.turnPlayerIdx < state.players.length) {
      const next = state.players[state.turnPlayerIdx];
      const val = App.Cards.blackjackValue(next.hands[0].cards).total;
      if (val === 21 && next.hands.length === 1) {
        next.done = true;
        state.turnPlayerIdx++;
      } else {
        break;
      }
    }
    if (state.turnPlayerIdx >= state.players.length) {
      runDealerTurn();
    } else {
      state.statusText = `Tới lượt ${state.players[state.turnPlayerIdx].name}`;
    }
  }

  function runDealerTurn() {
    clearTimers();
    state.phase = 'dealer';
    state.dealer.hidden = false;
    state.statusText = 'Lượt Nhà Cái rút bài...';
    syncAndRender();

    const anyAlive = state.players.some((pl) => pl.hands.some((h) => !h.surrendered && App.Cards.blackjackValue(h.cards).total <= 21));

    function dealerStep() {
      if (anyAlive && App.Cards.blackjackValue(state.dealer.cards).total < 17) {
        scheduleDeal(() => {
          state.dealer.cards.push(drawCard());
          if (App.Sound) App.Sound.playCard();
          syncAndRender();
          dealerStep();
        }, 450);
      } else {
        scheduleDeal(() => settleDealerTurn(), 300);
      }
    }

    dealerStep();
  }

  function settleDealerTurn() {
    state.phase = 'end';
    const dVal = App.Cards.blackjackValue(state.dealer.cards).total;
    const dBust = dVal > 21;
    let netMe = 0;

    state.players.forEach((pl) => {
      pl.hands.forEach((h) => {
        if (h.surrendered || h.result === 'BUST') {
          if (pl.id === myId) netMe += h.surrendered ? -Math.floor(h.bet / 2) : -h.bet;
          return;
        }
        const pVal = App.Cards.blackjackValue(h.cards).total;
        const isBJ = !h.isSplit && h.cards.length === 2 && pVal === 21;
        if (isBJ) {
          const win = Math.floor(h.bet * 2.5);
          h.result = 'BLACKJACK! (3:2)';
          h.resultClass = 'res-win';
          h.payout = win;
          if (pl.id === myId) { App.Chips.addChips(win); netMe += win - h.bet; }
        } else if (dBust || pVal > dVal) {
          const win = h.bet * 2;
          h.result = dBust ? 'THẮNG (Dealer Bust)' : 'THẮNG';
          h.resultClass = 'res-win';
          h.payout = win;
          if (pl.id === myId) { App.Chips.addChips(win); netMe += h.bet; }
        } else if (pVal === dVal) {
          h.result = 'HÒA (Push)';
          h.resultClass = 'res-push';
          h.payout = h.bet;
          if (pl.id === myId) App.Chips.addChips(h.bet);
        } else {
          h.result = 'THUA';
          h.resultClass = 'res-lose';
          if (pl.id === myId) netMe -= h.bet;
        }
      });
    });

    if (netMe > 0) {
      state.statusText = `Chúc mừng! Bạn lời +${App.Chips.formatChips(netMe)} chip.`;
      if (App.Sound) App.Sound.playWin();
    } else if (netMe < 0) {
      state.statusText = `Kết thúc ván: ${App.Chips.formatChips(netMe)} chip.`;
      if (App.Sound) App.Sound.playLose();
    } else {
      state.statusText = 'Hòa vốn (Push)!';
    }
    syncAndRender();
  }

  function syncAndRender() {
    render(state);
    if (isOnline && isHost) {
      App.MP.broadcast({ type: 'GAME_STATE', state });
    }
  }

  function onRemoteState(newState) {
    state = newState;
    render(state);
  }

  function onRemoteAction(peerId, payload) {
    handleAction(peerId, payload);
  }

  function render(view) {
    if (!view) return;
    $('bj-table-info').textContent = `Blackjack • Min ${App.Chips.formatChips(view.minBet)} • Max ${App.Chips.formatChips(view.maxBet)}`;
    $('bj-shoe-info').textContent = `Shoe: ${view.shoe.length} lá`;
    $('bj-status-text').textContent = view.statusText;

    if (view.phase === 'betting') seenCards.clear();

    // Dealer
    const dealerEl = $('bj-dealer-cards');
    dealerEl.innerHTML = view.dealer.cards
      .map((c, idx) => {
        const key = `dealer-${idx}-${c.id}`;
        const isNew = !seenCards.has(key);
        seenCards.add(key);
        return App.Cards.renderCardHTML(c, { faceDown: view.dealer.hidden && idx === 1, animate: isNew });
      })
      .join('');

    const dealerScoreEl = $('bj-dealer-score');
    if (view.dealer.cards.length > 0) {
      dealerScoreEl.classList.remove('hidden');
      if (view.dealer.hidden) {
        dealerScoreEl.textContent = String(App.Cards.blackjackCardPoints(view.dealer.cards[0]));
      } else {
        const dv = App.Cards.blackjackValue(view.dealer.cards);
        dealerScoreEl.textContent = dv.total > 21 ? `${dv.total} (Bust)` : String(dv.total);
      }
    } else {
      dealerScoreEl.classList.add('hidden');
    }

    const me = getMe(view);
    const isMyTurn = view.phase === 'playing' && view.players[view.turnPlayerIdx] && view.players[view.turnPlayerIdx].id === myId;

    // Other online players
    const oppEl = $('bj-opponents-area');
    const others = view.players.filter((p) => p.id !== myId);
    if (others.length > 0) {
      oppEl.classList.remove('hidden');
      oppEl.innerHTML = others.map((pl) => {
        const info = pl.hands.length > 0
          ? pl.hands.map((h) => `${App.Cards.blackjackValue(h.cards).total}${h.result ? ` (${h.result})` : ''}`).join(' | ')
          : `Cược: ${App.Chips.formatChips(pl.pendingBet)}`;
        return `<div class="bj-opp-box"><strong>${pl.name}</strong><div>${info}</div></div>`;
      }).join('');
    } else {
      oppEl.classList.add('hidden');
    }

    // Player hands
    const pHandsEl = $('bj-player-hands');
    if (me && me.hands.length > 0) {
      pHandsEl.innerHTML = me.hands.map((h, idx) => {
        const hv = App.Cards.blackjackValue(h.cards);
        const active = isMyTurn && idx === me.activeHandIdx;
        return `
          <div class="bj-hand-box${active ? ' active-hand' : ''}">
            <div class="bj-area-label">
              ${me.hands.length > 1 ? `TỤ ${idx + 1}` : me.name.toUpperCase()}
              <span class="score-pill">${hv.total}${hv.isSoft && hv.total < 21 ? ' (Soft)' : ''}</span>
            </div>
            <div class="bj-cards-row">${h.cards.map((c, cIdx) => {
              const key = `p-${idx}-${cIdx}-${c.id}`;
              const isNew = !seenCards.has(key);
              seenCards.add(key);
              return App.Cards.renderCardHTML(c, { animate: isNew });
            }).join('')}</div>
            <div class="seat-bet-pill">${App.Chips.renderChipStack(h.bet)}<span>${App.Chips.formatChips(h.bet)}</span></div>
            ${h.result ? `<div class="bj-hand-result ${h.resultClass}">${h.result}</div>` : ''}
          </div>`;
      }).join('');
    } else {
      pHandsEl.innerHTML = `<div class="muted">Đặt cược bằng chip bên dưới để bắt đầu</div>`;
    }

    // Panels
    $('bj-betting-panel').classList.toggle('hidden', view.phase !== 'betting');
    $('bj-insurance-panel').classList.toggle('hidden', !(view.phase === 'insurance' && me && !me.insuranceDone));
    $('bj-play-panel').classList.toggle('hidden', !isMyTurn);
    $('bj-end-panel').classList.toggle('hidden', !(view.phase === 'end' && isHost));

    if (view.phase === 'betting' && me) {
      $('bj-current-bet').textContent = App.Chips.formatChips(me.pendingBet);
      $('bj-bet-stack').innerHTML = App.Chips.renderChipStack(me.pendingBet);
      $('bj-bet-limits').textContent = `(Min: ${App.Chips.formatChips(view.minBet)} • Max: ${App.Chips.formatChips(view.maxBet)})`;
      const avail = Math.min(App.Chips.getBankroll(), view.maxBet) - me.pendingBet;
      App.Chips.renderChipTray($('bj-chip-tray'), (val) => {
        const next = Math.min(view.maxBet, Math.min(App.Chips.getBankroll(), me.pendingBet + val));
        sendAction({ type: 'set_bet', amount: next });
      }, avail);
      $('bj-btn-deal').disabled = me.pendingBet < view.minBet;
      $('bj-btn-rebet').disabled = lastBet < view.minBet || lastBet > App.Chips.getBankroll();
    }

    if (isMyTurn && me) {
      const h = me.hands[me.activeHandIdx];
      const bank = App.Chips.getBankroll();
      const canDouble = h.cards.length === 2 && bank >= h.bet;
      const canSplit = h.cards.length === 2 &&
        App.Cards.blackjackCardPoints(h.cards[0]) === App.Cards.blackjackCardPoints(h.cards[1]) &&
        me.hands.length < 4 && bank >= h.bet;
      const canSurrender = h.cards.length === 2 && me.hands.length === 1;
      $('bj-btn-double').disabled = !canDouble;
      $('bj-btn-split').disabled = !canSplit;
      $('bj-btn-surrender').disabled = !canSurrender;
    }
  }

  function sendAction(payload) {
    if (isOnline && !isHost) App.MP.sendAction(payload);
    else handleAction(myId, payload);
  }

  let uiBound = false;
  function bindUI() {
    if (uiBound) return;
    uiBound = true;

    $('bj-btn-clear').addEventListener('click', () => sendAction({ type: 'set_bet', amount: 0 }));
    $('bj-btn-rebet').addEventListener('click', () => sendAction({ type: 'set_bet', amount: Math.min(tierConfig.bjMax, lastBet) }));
    $('bj-btn-deal').addEventListener('click', () => {
      const me = state && getMe(state);
      if (me) lastBet = me.pendingBet;
      sendAction({ type: 'deal', amount: me ? me.pendingBet : 0 });
    });
    $('bj-btn-ins-yes').addEventListener('click', () => sendAction({ type: 'insurance', buy: true }));
    $('bj-btn-ins-no').addEventListener('click', () => sendAction({ type: 'insurance', buy: false }));
    $('bj-btn-hit').addEventListener('click', () => sendAction({ type: 'hit' }));
    $('bj-btn-stand').addEventListener('click', () => sendAction({ type: 'stand' }));
    $('bj-btn-double').addEventListener('click', () => sendAction({ type: 'double' }));
    $('bj-btn-split').addEventListener('click', () => sendAction({ type: 'split' }));
    $('bj-btn-surrender').addEventListener('click', () => sendAction({ type: 'surrender' }));
    $('bj-btn-new-round').addEventListener('click', () => sendAction({ type: 'new_round' }));
  }

  function stop() {
    clearTimers();
  }

  App.Blackjack = { start, stop, onRemoteState, onRemoteAction };
})(window.CasinoApp);
