window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const BOT_NAMES = ['Nam', 'Vy', 'Long'];

  let state = null;
  let aiTimer = null;
  let dealTimers = [];
  let seenHandIds = new Set();
  let lastPlayStamp = '';
  let isOnline = false;
  let isHost = true;
  let myId = 'local';
  let tierConfig = App.Chips.TABLE_TIERS.low;
  let selectedIds = new Set();
  let lastWinnerId = null;

  const $ = (id) => document.getElementById(id);

  function clearTimer() {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
    dealTimers.forEach((t) => clearTimeout(t));
    dealTimers = [];
  }

  function scheduleDeal(fn, delay) {
    const t = setTimeout(fn, delay);
    dealTimers.push(t);
    return t;
  }

  function start(opts) {
    clearTimer();
    selectedIds.clear();
    lastWinnerId = null;
    isOnline = Boolean(opts.online);
    isHost = !isOnline || opts.isHost;
    myId = isOnline ? App.MP.myId : 'local';
    tierConfig = App.Chips.TABLE_TIERS[opts.tier] || App.Chips.TABLE_TIERS.low;

    bindUI();

    if (isOnline && !isHost) {
      $('tl-table-info').textContent = `Tiến Lên 13 Lá • ${App.Chips.formatChips(tierConfig.tlStake)}/lá • Phòng ${App.MP.roomCode}`;
      return;
    }

    const seats = [];
    if (isOnline) {
      opts.players.slice(0, 4).forEach((p) => {
        seats.push({ id: p.id, name: p.name, isBot: false, hand: [], passed: false });
      });
    } else {
      seats.push({ id: 'local', name: App.getPlayerName(), isBot: false, hand: [], passed: false });
    }
    let b = 0;
    while (seats.length < 4) {
      seats.push({ id: `bot-${b}`, name: `AI ${BOT_NAMES[b % BOT_NAMES.length]}`, isBot: true, hand: [], passed: false });
      b++;
    }

    state = {
      seats,
      stake: tierConfig.tlStake,
      turnIdx: 0,
      lastPlay: null, // { cards, combo, ownerId, ownerName }
      isFirstTurnOfFirstGame: true,
      roundOver: false,
      dealing: false,
      statusText: 'Chia bài Tiến Lên 13 lá...',
      results: null,
    };

    dealRound();
  }

  function dealRound() {
    clearTimer();
    selectedIds.clear();
    seenHandIds.clear();
    lastPlayStamp = '';
    const deck = App.Cards.shuffle(App.Cards.createDeck(1));
    const hands = [
      deck.slice(0, 13),
      deck.slice(13, 26),
      deck.slice(26, 39),
      deck.slice(39, 52),
    ];

    state.seats.forEach((p) => {
      p.hand = [];
      p.passed = false;
    });
    state.lastPlay = null;
    state.roundOver = false;
    state.dealing = true;
    state.results = null;
    state.statusText = 'Đang chia 13 lá bài...';
    syncAndRender();

    // Deal 1 card to each player per tick (13 ticks * 95ms ≈ 1.24s)
    for (let round = 0; round < 13; round++) {
      scheduleDeal(() => {
        state.seats.forEach((p, i) => {
          p.hand.push(hands[i][round]);
        });
        if (App.Sound) App.Sound.playCard();
        syncAndRender();
      }, (round + 1) * 95);
    }

    scheduleDeal(() => {
      state.seats.forEach((p) => {
        p.hand = App.Cards.sortTienLenCards(p.hand);
      });
      state.dealing = false;

      // Check instant win (Tới trắng)
      for (const p of state.seats) {
        const iw = App.Cards.checkTienLenInstantWin(p.hand);
        if (iw) {
          finishRound(p, iw);
          return;
        }
      }

      if (lastWinnerId) {
        const wIdx = state.seats.findIndex((p) => p.id === lastWinnerId);
        state.turnIdx = wIdx >= 0 ? wIdx : 0;
        state.isFirstTurnOfFirstGame = false;
      } else {
        const starter = state.seats.findIndex((p) => p.hand.some((c) => c.rank === '3' && c.suit === 's'));
        state.turnIdx = starter >= 0 ? starter : 0;
        state.isFirstTurnOfFirstGame = true;
      }

      state.statusText = state.isFirstTurnOfFirstGame
        ? `${state.seats[state.turnIdx].name} giữ 3♠ — đi trước!`
        : `${state.seats[state.turnIdx].name} đi trước!`;

      syncAndRender();
      scheduleBot();
    }, 14 * 95 + 80);
  }

  function handleAction(actorId, payload) {
    if (!isHost || !state) return;
    if (payload.type === 'new_round' && state.roundOver) {
      dealRound();
      return;
    }
    if (state.roundOver) return;
    const p = state.seats[state.turnIdx];
    if (!p || p.id !== actorId) return;

    if (payload.type === 'pass') {
      if (!state.lastPlay) return;
      p.passed = true;
      if (App.Sound) App.Sound.playClick();
      state.statusText = `${p.name} bỏ lượt.`;
      advanceTurn();
      return;
    }

    if (payload.type === 'play') {
      const cardIds = new Set(payload.cardIds || []);
      const chosen = p.hand.filter((c) => cardIds.has(c.id));
      const combo = App.Cards.analyzeTienLenCombo(chosen);
      if (!combo) return;

      if (state.isFirstTurnOfFirstGame && !state.lastPlay) {
        if (!chosen.some((c) => c.rank === '3' && c.suit === 's')) {
          if (actorId === myId) App.toast('Lượt đầu tiên phải đánh có lá 3♠!', 'error');
          return;
        }
      }

      if (!App.Cards.canBeatTienLen(combo, state.lastPlay ? state.lastPlay.combo : null)) {
        if (actorId === myId) App.toast('Bộ bài này không chặn được bài trên bàn!', 'error');
        return;
      }

      // Check chop (chặt heo / hàng)
      const isChop = state.lastPlay && (
        (state.lastPlay.combo.type === 'single' && state.lastPlay.combo.rank === 12) ||
        (state.lastPlay.combo.type === 'pair' && state.lastPlay.combo.rank === 12)
      ) && (combo.type === 'four_of_a_kind' || combo.type === 'pair_straight');

      p.hand = p.hand.filter((c) => !cardIds.has(c.id));
      state.lastPlay = { cards: App.Cards.sortTienLenCards(chosen), combo, ownerId: p.id, ownerName: p.name };
      state.isFirstTurnOfFirstGame = false;
      if (App.Sound) App.Sound.playCard();

      if (isChop) {
        App.toast(`🔥 ${p.name} chặt bằng ${combo.label}!`, 'success');
      }

      if (p.hand.length === 0) {
        finishRound(p, 'Về nhất!');
        return;
      }

      state.statusText = `${p.name} đánh ${combo.label}`;
      advanceTurn();
    }
  }

  function advanceTurn() {
    const ownerIdx = state.lastPlay ? state.seats.findIndex((p) => p.id === state.lastPlay.ownerId) : -1;
    let next = (state.turnIdx + 1) % 4;
    let loops = 0;

    while (loops < 4) {
      if (next === ownerIdx) {
        // Everyone else passed -> new trick!
        state.seats.forEach((pl) => { pl.passed = false; });
        state.lastPlay = null;
        state.turnIdx = ownerIdx;
        state.statusText = `Vòng mới! Tới lượt ${state.seats[ownerIdx].name}`;
        syncAndRender();
        scheduleBot();
        return;
      }
      if (!state.seats[next].passed) {
        state.turnIdx = next;
        syncAndRender();
        scheduleBot();
        return;
      }
      next = (next + 1) % 4;
      loops++;
    }
    syncAndRender();
  }

  function finishRound(winner, reason) {
    clearTimer();
    state.roundOver = true;
    lastWinnerId = winner.id;

    let totalWin = 0;
    const summary = [];

    state.seats.forEach((p) => {
      if (p.id === winner.id) return;
      const twos = p.hand.filter((c) => c.rank === '2').length;
      const penaltyCards = p.hand.length + twos * 3;
      const loss = penaltyCards * state.stake;
      totalWin += loss;
      summary.push(`${p.name}: -${App.Chips.formatChips(loss)} (${p.hand.length} lá${twos ? `, thối ${twos} heo` : ''})`);
      if (p.id === myId) {
        App.Chips.addChips(-loss);
      }
    });

    if (winner.id === myId) {
      App.Chips.addChips(totalWin);
      if (App.Sound) App.Sound.playWin();
      state.statusText = `🏆 Bạn thắng (${reason}) +${App.Chips.formatChips(totalWin)} chip!`;
    } else {
      if (App.Sound) App.Sound.playLose();
      state.statusText = `${winner.name} thắng (${reason}) +${App.Chips.formatChips(totalWin)} chip.`;
    }
    state.results = summary;
    syncAndRender();
  }

  // ===== Simple AI for Tien Len =====
  function findAIPlay(hand, tableCombo, mustInclude3s) {
    const sorted = App.Cards.sortTienLenCards(hand);
    const candidates = [];

    // Singles
    sorted.forEach((c) => candidates.push([c]));

    // Pairs / Triples / Quads
    const byRank = {};
    sorted.forEach((c) => {
      const r = App.Cards.TL_RANK_VALUE[c.rank];
      if (!byRank[r]) byRank[r] = [];
      byRank[r].push(c);
    });
    Object.values(byRank).forEach((grp) => {
      if (grp.length >= 2) candidates.push(grp.slice(0, 2));
      if (grp.length >= 3) candidates.push(grp.slice(0, 3));
      if (grp.length === 4) candidates.push(grp.slice(0, 4));
    });

    // Straights (length 3..6)
    const uniqueRanks = Object.keys(byRank).map(Number).filter((r) => r < 12).sort((a, b) => a - b);
    for (let i = 0; i < uniqueRanks.length; i++) {
      const run = [byRank[uniqueRanks[i]][0]];
      for (let j = i + 1; j < uniqueRanks.length; j++) {
        if (uniqueRanks[j] === uniqueRanks[j - 1] + 1) {
          run.push(byRank[uniqueRanks[j]][0]);
          if (run.length >= 3) candidates.push(run.slice());
        } else break;
      }
    }

    const valid = candidates
      .filter((cards) => {
        if (mustInclude3s && !cards.some((c) => c.rank === '3' && c.suit === 's')) return false;
        const combo = App.Cards.analyzeTienLenCombo(cards);
        return App.Cards.canBeatTienLen(combo, tableCombo);
      })
      .map((cards) => ({ cards, combo: App.Cards.analyzeTienLenCombo(cards) }));

    if (valid.length === 0) return null;

    if (!tableCombo) {
      // Lead: prefer longest straight/pair/triple first, else lowest single
      valid.sort((a, b) => {
        if (mustInclude3s) return b.cards.length - a.cards.length || a.combo.strength - b.combo.strength;
        if (b.cards.length !== a.cards.length && a.combo.rank < 11 && b.combo.rank < 11) {
          return b.cards.length - a.cards.length;
        }
        return a.combo.strength - b.combo.strength;
      });
      return valid[0];
    }

    // Follow: play weakest beating combo
    valid.sort((a, b) => a.combo.strength - b.combo.strength);
    return valid[0];
  }

  function scheduleBot() {
    if (!isHost || !state || state.roundOver) return;
    const p = state.seats[state.turnIdx];
    if (!p || !p.isBot) return;

    aiTimer = setTimeout(() => {
      const must3s = state.isFirstTurnOfFirstGame && !state.lastPlay;
      const play = findAIPlay(p.hand, state.lastPlay ? state.lastPlay.combo : null, must3s);
      if (play) {
        handleAction(p.id, { type: 'play', cardIds: play.cards.map((c) => c.id) });
      } else {
        handleAction(p.id, { type: 'pass' });
      }
    }, 650 + Math.random() * 500);
  }

  function makeViewFor(viewerId) {
    return {
      seats: state.seats.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        passed: p.passed,
        count: p.hand.length,
        hand: p.id === viewerId || state.roundOver ? p.hand : [],
      })),
      stake: state.stake,
      turnIdx: state.turnIdx,
      lastPlay: state.lastPlay,
      roundOver: state.roundOver,
      dealing: state.dealing,
      statusText: state.statusText,
      results: state.results,
    };
  }

  function syncAndRender() {
    render(makeViewFor(myId));
    if (isOnline && isHost) {
      App.MP.players.forEach((pl) => {
        if (pl.id !== myId) {
          App.MP.sendTo(pl.id, { type: 'GAME_STATE', state: makeViewFor(pl.id) });
        }
      });
    }
  }

  function onRemoteState(viewState) {
    state = viewState;
    render(viewState);
  }

  function onRemoteAction(peerId, payload) {
    handleAction(peerId, payload);
  }

  function render(view) {
    if (!view) return;
    $('tl-table-info').textContent = `Tiến Lên 13 Lá • ${App.Chips.formatChips(view.stake)}/lá${isOnline ? ` • Phòng ${App.MP.roomCode}` : ''}`;
    const cur = view.seats[view.turnIdx];
    $('tl-turn-badge').textContent = view.roundOver ? 'Kết thúc ván' : `Lượt: ${cur ? cur.name : ''}`;
    $('tl-status-text').textContent = view.statusText;

    const myIdx = Math.max(0, view.seats.findIndex((p) => p.id === myId));
    const me = view.seats[myIdx];

    // Opponents: right (myIdx+1), top (myIdx+2), left (myIdx+3)
    const oppMap = [
      { id: 'tl-seat-right', seat: view.seats[(myIdx + 1) % 4], idx: (myIdx + 1) % 4 },
      { id: 'tl-seat-top', seat: view.seats[(myIdx + 2) % 4], idx: (myIdx + 2) % 4 },
      { id: 'tl-seat-left', seat: view.seats[(myIdx + 3) % 4], idx: (myIdx + 3) % 4 },
    ];

    oppMap.forEach(({ id, seat, idx }) => {
      const el = $(id);
      const active = !view.roundOver && idx === view.turnIdx;
      el.className = `tl-opponent ${id.replace('tl-seat-', 'tl-')}${active ? ' active-turn' : ''}${seat.passed ? ' passed' : ''}`;
      el.innerHTML = `
        <div class="seat-name">${seat.name}</div>
        <div class="tl-opp-count">🃏 ${seat.count} lá</div>
        ${seat.passed ? '<div class="seat-status">Bỏ lượt</div>' : ''}
      `;
    });

    // Center pile
    const lastOwner = $('tl-last-owner');
    const tableCards = $('tl-table-cards');
    const comboLabel = $('tl-combo-label');
    if (view.lastPlay) {
      const stamp = `${view.lastPlay.ownerId}:${view.lastPlay.cards.map((c) => c.id).join(',')}`;
      const isNewPlay = stamp !== lastPlayStamp;
      lastPlayStamp = stamp;
      lastOwner.textContent = `${view.lastPlay.ownerName} đánh:`;
      tableCards.innerHTML = view.lastPlay.cards.map((c) => App.Cards.renderCardHTML(c, { playAnim: isNewPlay })).join('');
      comboLabel.textContent = view.lastPlay.combo.label;
      comboLabel.classList.remove('hidden');
    } else {
      lastPlayStamp = '';
      lastOwner.textContent = view.roundOver ? 'Kết thúc ván' : view.dealing ? 'Đang chia bài...' : 'Vòng mới — tự do đánh';
      tableCards.innerHTML = '';
      comboLabel.classList.add('hidden');
    }

    // Player hand
    if (view.dealing && me.hand.length === 0) seenHandIds.clear();
    $('tl-player-name').textContent = `${me.name} (${me.count} lá)`;
    const handEl = $('tl-player-hand');
    handEl.innerHTML = me.hand.map((c) => {
      const isNew = !seenHandIds.has(c.id);
      seenHandIds.add(c.id);
      return App.Cards.renderCardHTML(c, {
        className: 'selectable',
        selected: selectedIds.has(c.id),
        dataId: c.id,
        animate: isNew,
      });
    }).join('');

    handEl.querySelectorAll('.card[data-card-id]').forEach((cardEl) => {
      cardEl.addEventListener('click', () => {
        const cid = cardEl.dataset.cardId;
        if (selectedIds.has(cid)) selectedIds.delete(cid);
        else selectedIds.add(cid);
        if (App.Sound) App.Sound.playClick();
        render(view);
      });
    });

    // Selected preview
    const chosen = me.hand.filter((c) => selectedIds.has(c.id));
    const prevEl = $('tl-selected-preview');
    const playBtn = $('tl-btn-play');
    const passBtn = $('tl-btn-pass');
    const nextBtn = $('tl-btn-next');

    const isMyTurn = !view.roundOver && !view.dealing && myIdx === view.turnIdx;
    playBtn.classList.toggle('hidden', !isMyTurn);
    passBtn.classList.toggle('hidden', !isMyTurn || !view.lastPlay);
    nextBtn.classList.toggle('hidden', !(view.roundOver && isHost));

    if (chosen.length > 0) {
      const combo = App.Cards.analyzeTienLenCombo(chosen);
      const valid = combo && App.Cards.canBeatTienLen(combo, view.lastPlay ? view.lastPlay.combo : null);
      prevEl.classList.remove('hidden');
      prevEl.classList.toggle('invalid', !valid);
      prevEl.textContent = combo ? `${combo.label}${valid ? ' ✓' : ' (Không chặn được)'}` : 'Bộ bài không hợp lệ';
      playBtn.disabled = !valid;
    } else {
      prevEl.classList.add('hidden');
      playBtn.disabled = true;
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

    $('tl-btn-sort').addEventListener('click', () => {
      if (!state) return;
      const me = state.seats.find((p) => p.id === myId);
      if (me && me.hand) me.hand = App.Cards.sortTienLenCards(me.hand);
      render(isHost ? makeViewFor(myId) : state);
    });
    $('tl-btn-pass').addEventListener('click', () => {
      selectedIds.clear();
      sendAction({ type: 'pass' });
    });
    $('tl-btn-play').addEventListener('click', () => {
      const ids = [...selectedIds];
      selectedIds.clear();
      sendAction({ type: 'play', cardIds: ids });
    });
    $('tl-btn-next').addEventListener('click', () => {
      if (isHost) dealRound();
    });
  }

  function stop() {
    clearTimer();
  }

  App.TienLen = { start, stop, onRemoteState, onRemoteAction };
})(window.CasinoApp);
