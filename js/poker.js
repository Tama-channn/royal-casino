window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const BOT_NAMES = ['Minh', 'Tuấn', 'Linh', 'Hùng', 'Trang', 'Khoa'];
  const STAGES = { PREFLOP: 'Pre-Flop', FLOP: 'Flop', TURN: 'Turn', RIVER: 'River', SHOWDOWN: 'Showdown' };

  const SEAT_POSITIONS = {
    2: [[50, 84], [50, 12]],
    3: [[50, 84], [14, 30], [86, 30]],
    4: [[50, 84], [10, 50], [50, 10], [90, 50]],
    5: [[50, 84], [12, 62], [24, 14], [76, 14], [88, 62]],
    6: [[50, 84], [12, 66], [12, 26], [50, 10], [88, 26], [88, 66]],
  };

  let state = null;
  let aiTimer = null;
  let dealTimers = [];
  let seenCards = new Set();
  let isOnline = false;
  let isHost = true;
  let myId = 'local';
  let tierConfig = App.Chips.TABLE_TIERS.low;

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
    isOnline = Boolean(opts.online);
    isHost = !isOnline || opts.isHost;
    myId = isOnline ? App.MP.myId : 'local';
    tierConfig = App.Chips.TABLE_TIERS[opts.tier] || App.Chips.TABLE_TIERS.low;

    bindUI();

    if (isOnline && !isHost) {
      $('poker-table-info').textContent = `Texas Hold'em • ${tierConfig.pokerSB}/${tierConfig.pokerBB} • Phòng ${App.MP.roomCode}`;
      $('poker-stage-badge').textContent = 'Đang đồng bộ...';
      return;
    }

    const seats = [];
    const defaultStack = Math.max(tierConfig.minBuyIn * 2, Math.min(App.Chips.getBankroll(), tierConfig.pokerBB * 100));

    if (isOnline) {
      opts.players.forEach((p, idx) => {
        const stack = p.id === myId ? Math.max(tierConfig.pokerBB * 10, App.Chips.getBankroll()) : Math.max(tierConfig.pokerBB * 20, p.chips || defaultStack);
        seats.push({
          id: p.id,
          name: p.name,
          isBot: false,
          chips: stack,
          hand: [],
          bet: 0,
          totalBet: 0,
          folded: false,
          allIn: false,
          acted: false,
          lastAction: '',
          winner: false,
        });
      });
      if (opts.fillAI) {
        const target = Math.max(4, seats.length);
        let bIdx = 0;
        while (seats.length < target && seats.length < 6) {
          seats.push({
            id: `bot-${bIdx}`,
            name: `AI ${BOT_NAMES[bIdx % BOT_NAMES.length]}`,
            isBot: true,
            chips: tierConfig.pokerBB * 80,
            hand: [],
            bet: 0,
            totalBet: 0,
            folded: false,
            allIn: false,
            acted: false,
            lastAction: '',
            winner: false,
          });
          bIdx++;
        }
      }
    } else {
      const count = opts.seatCount || 4;
      seats.push({
        id: 'local',
        name: App.getPlayerName(),
        isBot: false,
        chips: Math.max(tierConfig.pokerBB * 10, App.Chips.getBankroll()),
        hand: [],
        bet: 0,
        totalBet: 0,
        folded: false,
        allIn: false,
        acted: false,
        lastAction: '',
        winner: false,
      });
      for (let i = 0; i < count - 1; i++) {
        seats.push({
          id: `bot-${i}`,
          name: `AI ${BOT_NAMES[i % BOT_NAMES.length]}`,
          isBot: true,
          chips: tierConfig.pokerBB * 80,
          hand: [],
          bet: 0,
          totalBet: 0,
          folded: false,
          allIn: false,
          acted: false,
          lastAction: '',
          winner: false,
        });
      }
    }

    state = {
      deck: [],
      seats,
      community: [],
      pot: 0,
      stage: STAGES.PREFLOP,
      dealerIdx: -1,
      currentIdx: 0,
      currentBet: 0,
      minRaise: tierConfig.pokerBB,
      statusText: 'Chuẩn bị chia bài...',
      sb: tierConfig.pokerSB,
      bb: tierConfig.pokerBB,
      roundOver: false,
      dealing: false,
    };

    startHand();
  }

  function startHand() {
    clearTimer();
    seenCards.clear();
    const s = state;
    // Top up busted bots; warn human
    s.seats.forEach((p) => {
      if (p.isBot && p.chips < s.bb * 2) p.chips = s.bb * 80;
      if (!p.isBot && p.id === myId) {
        const bank = App.Chips.getBankroll();
        if (bank < s.bb * 2) {
          App.toast('Bạn không đủ chip! Hãy nhấn "+5,000 Chip" để tiếp tục.', 'error');
          p.chips = 0;
        } else {
          p.chips = bank;
        }
      }
    });

    const active = s.seats.filter((p) => p.chips > 0);
    if (active.length < 2) {
      s.statusText = 'Không đủ người chơi có chip để bắt đầu ván mới.';
      s.roundOver = true;
      s.dealing = false;
      syncAndRender();
      return;
    }

    s.deck = App.Cards.shuffle(App.Cards.createDeck(1));
    s.community = [];
    s.pot = 0;
    s.stage = STAGES.PREFLOP;
    s.currentBet = s.bb;
    s.minRaise = s.bb;
    s.roundOver = false;
    s.dealing = true;

    s.seats.forEach((p) => {
      p.hand = [];
      p.bet = 0;
      p.totalBet = 0;
      p.folded = p.chips <= 0;
      p.allIn = false;
      p.acted = false;
      p.lastAction = '';
      p.winner = false;
    });

    s.dealerIdx = nextActiveIdx(s.dealerIdx);
    const sbIdx = active.length === 2 ? s.dealerIdx : nextActiveIdx(s.dealerIdx);
    const bbIdx = nextActiveIdx(sbIdx);

    postBlind(s.seats[sbIdx], s.sb, 'SB');
    postBlind(s.seats[bbIdx], s.bb, 'BB');

    s.currentIdx = nextActiveIdx(bbIdx);
    s.statusText = 'Đang chia bài...';
    syncAndRender();

    // Build round-robin deal queue (2 rounds across active seats)
    const queue = [];
    for (let r = 0; r < 2; r++) {
      for (let i = 1; i <= s.seats.length; i++) {
        const idx = (sbIdx - 1 + i) % s.seats.length;
        if (s.seats[idx].chips > 0 || s.seats[idx].allIn) {
          if (!s.seats[idx].folded) queue.push(idx);
        }
      }
    }

    queue.forEach((seatIdx, step) => {
      scheduleDeal(() => {
        s.seats[seatIdx].hand.push(s.deck.pop());
        if (App.Sound) App.Sound.playCard();
        syncAndRender();
      }, (step + 1) * 160);
    });

    scheduleDeal(() => {
      s.dealing = false;
      s.statusText = `Ván mới! Tới lượt ${s.seats[s.currentIdx].name}`;
      syncAndRender();
      scheduleBotIfNeeded();
    }, (queue.length + 1) * 160 + 80);
  }

  function postBlind(p, amount, label) {
    const pay = Math.min(p.chips, amount);
    p.chips -= pay;
    p.bet = pay;
    p.totalBet = pay;
    state.pot += pay;
    if (p.chips === 0) p.allIn = true;
    p.lastAction = `${label} ${App.Chips.formatChips(pay)}`;
    if (!p.isBot && p.id === myId) App.Chips.setBankroll(p.chips);
  }

  function nextActiveIdx(fromIdx) {
    const n = state.seats.length;
    for (let i = 1; i <= n; i++) {
      const idx = (fromIdx + i) % n;
      if (!state.seats[idx].folded && !state.seats[idx].allIn && state.seats[idx].chips >= 0) {
        return idx;
      }
    }
    return fromIdx;
  }

  function activeInHand() {
    return state.seats.filter((p) => !p.folded);
  }

  function canActPlayers() {
    return state.seats.filter((p) => !p.folded && !p.allIn);
  }

  function applyAction(actorId, action) {
    if (!isHost || !state || state.roundOver) return;
    const p = state.seats[state.currentIdx];
    if (!p || p.id !== actorId) return;

    const toCall = Math.max(0, state.currentBet - p.bet);

    if (action.type === 'fold') {
      p.folded = true;
      p.acted = true;
      p.lastAction = 'Fold';
      if (App.Sound) App.Sound.playClick();
    } else if (action.type === 'call') {
      const pay = Math.min(p.chips, toCall);
      p.chips -= pay;
      p.bet += pay;
      p.totalBet += pay;
      state.pot += pay;
      p.acted = true;
      if (p.chips === 0) {
        p.allIn = true;
        p.lastAction = 'All-In';
      } else {
        p.lastAction = pay === 0 ? 'Check' : `Call ${App.Chips.formatChips(pay)}`;
      }
      if (App.Sound) App.Sound.playChip();
    } else if (action.type === 'raise') {
      let targetBet = Math.floor(action.amount || 0);
      const maxBet = p.bet + p.chips;
      const minTarget = state.currentBet + state.minRaise;
      targetBet = Math.min(maxBet, Math.max(targetBet, Math.min(maxBet, minTarget)));
      const pay = Math.max(0, targetBet - p.bet);
      const raiseSize = targetBet - state.currentBet;
      if (raiseSize > 0) {
        state.minRaise = Math.max(state.minRaise, raiseSize);
        state.seats.forEach((other) => { if (other.id !== p.id && !other.folded && !other.allIn) other.acted = false; });
      }
      p.chips -= pay;
      p.bet += pay;
      p.totalBet += pay;
      state.pot += pay;
      state.currentBet = Math.max(state.currentBet, p.bet);
      p.acted = true;
      if (p.chips === 0) {
        p.allIn = true;
        p.lastAction = 'All-In';
      } else {
        p.lastAction = `Raise ${App.Chips.formatChips(p.bet)}`;
      }
      if (App.Sound) App.Sound.playChip();
    }

    if (!p.isBot && p.id === myId) App.Chips.setBankroll(p.chips);

    advanceAfterAction();
  }

  function advanceAfterAction() {
    const alive = activeInHand();
    if (alive.length === 1) {
      const winner = alive[0];
      winner.chips += state.pot;
      winner.winner = true;
      if (!winner.isBot && winner.id === myId) {
        App.Chips.setBankroll(winner.chips);
        if (App.Sound) App.Sound.playWin();
      } else if (App.Sound) {
        App.Sound.playLose();
      }
      state.statusText = `${winner.name} thắng ${App.Chips.formatChips(state.pot)} chip (đối thủ bỏ bài)!`;
      state.pot = 0;
      state.roundOver = true;
      state.stage = STAGES.SHOWDOWN;
      syncAndRender();
      return;
    }

    const actors = canActPlayers();
    const roundDone = actors.every((p) => p.acted && p.bet === state.currentBet);

    if (roundDone || actors.length <= 1 && actors.every((p) => p.bet >= state.currentBet)) {
      nextStage();
      return;
    }

    state.currentIdx = nextActiveIdx(state.currentIdx);
    state.statusText = `Tới lượt ${state.seats[state.currentIdx].name}`;
    syncAndRender();
    scheduleBotIfNeeded();
  }

  function nextStage() {
    state.seats.forEach((p) => { p.bet = 0; p.acted = false; });
    state.currentBet = 0;
    state.minRaise = state.bb;

    let cardsToDeal = 0;
    if (state.stage === STAGES.PREFLOP) {
      state.stage = STAGES.FLOP;
      cardsToDeal = 3;
    } else if (state.stage === STAGES.FLOP) {
      state.stage = STAGES.TURN;
      cardsToDeal = 1;
    } else if (state.stage === STAGES.TURN) {
      state.stage = STAGES.RIVER;
      cardsToDeal = 1;
    } else {
      resolveShowdown();
      return;
    }

    state.dealing = true;
    state.statusText = `Đang mở bài ${state.stage}...`;
    syncAndRender();

    const stepMs = cardsToDeal === 3 ? 240 : 260;
    for (let i = 0; i < cardsToDeal; i++) {
      scheduleDeal(() => {
        state.community.push(state.deck.pop());
        if (App.Sound) App.Sound.playCard();
        syncAndRender();
      }, (i + 1) * stepMs);
    }

    scheduleDeal(() => {
      state.dealing = false;
      if (canActPlayers().length <= 1) {
        syncAndRender();
        aiTimer = setTimeout(() => nextStage(), 700);
        return;
      }
      state.currentIdx = nextActiveIdx(state.dealerIdx);
      state.statusText = `${state.stage} — Tới lượt ${state.seats[state.currentIdx].name}`;
      syncAndRender();
      scheduleBotIfNeeded();
    }, (cardsToDeal + 1) * stepMs);
  }

  function resolveShowdown() {
    state.stage = STAGES.SHOWDOWN;
    state.roundOver = true;
    const alive = activeInHand();
    const evaluated = alive.map((p) => ({
      player: p,
      handEval: App.Cards.evaluatePokerHand([...p.hand, ...state.community]),
    }));

    // Side-pot distribution by totalBet tiers
    const tiers = [...new Set(state.seats.filter((p) => p.totalBet > 0).map((p) => p.totalBet))].sort((a, b) => a - b);
    let prev = 0;
    const winMessages = [];
    const totalPaid = new Map();

    for (const tier of tiers) {
      let sidePot = 0;
      state.seats.forEach((p) => {
        const contrib = Math.max(0, Math.min(p.totalBet, tier) - prev);
        sidePot += contrib;
      });
      prev = tier;
      if (sidePot <= 0) continue;

      const eligible = evaluated.filter((e) => e.player.totalBet >= tier);
      if (eligible.length === 0) continue;

      eligible.sort((a, b) => App.Cards.comparePokerHands(b.handEval, a.handEval));
      const best = eligible[0].handEval;
      const winners = eligible.filter((e) => App.Cards.comparePokerHands(e.handEval, best) === 0);
      const share = Math.floor(sidePot / winners.length);
      let rem = sidePot - share * winners.length;

      winners.forEach((w) => {
        const gain = share + (rem > 0 ? 1 : 0);
        rem = Math.max(0, rem - 1);
        w.player.chips += gain;
        w.player.winner = true;
        totalPaid.set(w.player.name, (totalPaid.get(w.player.name) || 0) + gain);
        if (!w.player.isBot && w.player.id === myId) App.Chips.setBankroll(w.player.chips);
      });
    }

    evaluated.forEach((e) => {
      e.player.lastAction = e.handEval.name;
    });

    totalPaid.forEach((amt, name) => {
      winMessages.push(`${name} +${App.Chips.formatChips(amt)}`);
    });

    const mySeat = state.seats.find((p) => p.id === myId);
    if (mySeat && mySeat.winner && App.Sound) App.Sound.playWin();
    else if (App.Sound) App.Sound.playLose();

    state.statusText = `Showdown! Thắng: ${winMessages.join(', ')}`;
    state.pot = 0;
    syncAndRender();
  }

  function scheduleBotIfNeeded() {
    if (!isHost || !state || state.roundOver) return;
    const p = state.seats[state.currentIdx];
    if (!p || !p.isBot) return;

    aiTimer = setTimeout(() => {
      const toCall = Math.max(0, state.currentBet - p.bet);
      const strength = estimateStrength(p.hand, state.community);
      const rnd = Math.random();

      if (toCall === 0) {
        if (strength > 0.65 && rnd < 0.55) {
          applyAction(p.id, { type: 'raise', amount: state.currentBet + state.bb * (2 + Math.floor(rnd * 3)) });
        } else {
          applyAction(p.id, { type: 'call' });
        }
      } else {
        const potOdds = toCall / Math.max(1, state.pot + toCall);
        if (strength > 0.72 && rnd < 0.5) {
          applyAction(p.id, { type: 'raise', amount: state.currentBet + Math.max(state.minRaise, Math.floor(state.pot * 0.6)) });
        } else if (strength >= potOdds * 0.85 || (toCall <= state.bb * 2 && rnd < 0.55)) {
          applyAction(p.id, { type: 'call' });
        } else {
          applyAction(p.id, { type: 'fold' });
        }
      }
    }, 650 + Math.random() * 550);
  }

  function estimateStrength(hand, community) {
    if (!hand || hand.length < 2) return 0.2;
    if (community.length === 0) {
      const v1 = App.Cards.POKER_RANK_VALUE[hand[0].rank];
      const v2 = App.Cards.POKER_RANK_VALUE[hand[1].rank];
      const hi = Math.max(v1, v2);
      const lo = Math.min(v1, v2);
      const suited = hand[0].suit === hand[1].suit ? 0.08 : 0;
      if (v1 === v2) return 0.55 + (hi / 14) * 0.4;
      return Math.min(0.85, (hi + lo) / 34 + suited + (hi - lo <= 2 ? 0.06 : 0));
    }
    const ev = App.Cards.evaluatePokerHand([...hand, ...community]);
    return Math.min(0.99, 0.2 + ev.rank * 0.14);
  }

  function makeViewStateFor(viewerId) {
    return {
      seats: state.seats.map((p) => ({
        ...p,
        hand: p.id === viewerId || state.stage === STAGES.SHOWDOWN ? p.hand : p.hand.map(() => null),
      })),
      community: state.community,
      pot: state.pot,
      stage: state.stage,
      dealerIdx: state.dealerIdx,
      currentIdx: state.currentIdx,
      currentBet: state.currentBet,
      minRaise: state.minRaise,
      statusText: state.statusText,
      sb: state.sb,
      bb: state.bb,
      roundOver: state.roundOver,
      dealing: state.dealing,
    };
  }

  function syncAndRender() {
    render(makeViewStateFor(myId));
    if (isOnline && isHost) {
      App.MP.players.forEach((pl) => {
        if (pl.id !== myId) {
          App.MP.sendTo(pl.id, {
            type: 'GAME_STATE',
            state: makeViewStateFor(pl.id),
          });
        }
      });
    }
  }

  function onRemoteState(viewState) {
    state = viewState;
    const me = state.seats.find((p) => p.id === myId);
    if (me && Number.isFinite(me.chips)) App.Chips.setBankroll(me.chips);
    render(viewState);
  }

  function onRemoteAction(peerId, payload) {
    if (!isHost) return;
    if (payload.type === 'next_hand') {
      if (state.roundOver) startHand();
      return;
    }
    applyAction(peerId, payload);
  }

  function render(view) {
    if (!view) return;
    $('poker-table-info').textContent = `Texas Hold'em • ${App.Chips.formatChips(view.sb)}/${App.Chips.formatChips(view.bb)}${isOnline ? ` • Phòng ${App.MP.roomCode}` : ''}`;
    $('poker-stage-badge').textContent = view.stage;
    $('poker-status-text').textContent = view.statusText;
    $('poker-pot-amount').textContent = App.Chips.formatChips(view.pot);
    $('poker-pot-chips').innerHTML = App.Chips.renderChipStack(view.pot);

    if (view.stage === STAGES.PREFLOP && view.community.length === 0 && view.seats.every((s) => s.hand.length === 0)) {
      seenCards.clear();
    }

    $('poker-community').innerHTML = view.community.map((c, idx) => {
      const key = `comm-${idx}-${c ? c.id : 'back'}`;
      const isNew = !seenCards.has(key);
      seenCards.add(key);
      return App.Cards.renderCardHTML(c, { animate: isNew });
    }).join('');

    const mySeatIdx = Math.max(0, view.seats.findIndex((p) => p.id === myId));
    const mySeat = view.seats[mySeatIdx];

    // Hand strength pill
    const hsEl = $('poker-hand-strength');
    if (mySeat && mySeat.hand && mySeat.hand.length === 2 && !mySeat.folded) {
      const ev = App.Cards.evaluatePokerHand([...mySeat.hand, ...view.community]);
      hsEl.textContent = `Bài của bạn: ${ev.name}`;
      hsEl.classList.remove('hidden');
    } else {
      hsEl.classList.add('hidden');
    }

    // Rotate seats so viewer is always at bottom (index 0 position)
    const count = view.seats.length;
    const positions = SEAT_POSITIONS[count] || SEAT_POSITIONS[4];
    const seatsEl = $('poker-seats');
    seatsEl.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const seatIdx = (mySeatIdx + i) % count;
      const p = view.seats[seatIdx];
      const [left, top] = positions[i];
      const isTurn = !view.roundOver && seatIdx === view.currentIdx;
      const isDealer = seatIdx === view.dealerIdx;
      const cardsHTML = p.hand.length > 0 && !p.folded
        ? p.hand.map((c, cIdx) => {
            const key = `seat-${seatIdx}-${cIdx}-${c ? c.id : 'back'}`;
            const isNew = !seenCards.has(key);
            seenCards.add(key);
            return App.Cards.renderCardHTML(c, { small: i !== 0, faceDown: !c, animate: isNew });
          }).join('')
        : '';

      const betHTML = p.bet > 0
        ? `<div class="seat-bet-pill">${App.Chips.renderChipStack(p.bet)}<span>${App.Chips.formatChips(p.bet)}</span></div>`
        : '';

      const div = document.createElement('div');
      div.className = `poker-seat${isTurn ? ' active-turn' : ''}${p.folded ? ' folded' : ''}${p.winner ? ' winner' : ''}`;
      div.style.left = `${left}%`;
      div.style.top = `${top}%`;
      div.innerHTML = `
        ${i !== 0 ? betHTML : ''}
        <div class="seat-cards">${cardsHTML}</div>
        <div class="seat-box">
          <div class="seat-name">
            ${p.name}
            ${isDealer ? '<span class="badge-dealer">D</span>' : ''}
          </div>
          <div class="seat-chips">${App.Chips.formatChips(p.chips)}</div>
          ${p.lastAction ? `<div class="seat-status">${p.lastAction}</div>` : ''}
        </div>
        ${i === 0 ? betHTML : ''}
      `;
      seatsEl.appendChild(div);
    }

    // Controls
    const isMyTurn = !view.roundOver && !view.dealing && view.seats[view.currentIdx] && view.seats[view.currentIdx].id === myId;
    const betControls = $('poker-bet-controls');
    const foldBtn = $('poker-btn-fold');
    const callBtn = $('poker-btn-call');
    const raiseBtn = $('poker-btn-raise');
    const nextBtn = $('poker-btn-next');

    foldBtn.classList.toggle('hidden', !isMyTurn);
    callBtn.classList.toggle('hidden', !isMyTurn);
    raiseBtn.classList.toggle('hidden', !isMyTurn);
    betControls.classList.toggle('hidden', !isMyTurn);
    nextBtn.classList.toggle('hidden', !(view.roundOver && isHost));

    if (isMyTurn && mySeat) {
      const toCall = Math.max(0, view.currentBet - mySeat.bet);
      callBtn.textContent = toCall === 0 ? 'Check' : `Call ${App.Chips.formatChips(Math.min(toCall, mySeat.chips))}`;

      const maxBet = mySeat.bet + mySeat.chips;
      const minRaiseTo = Math.min(maxBet, view.currentBet + view.minRaise);
      const canRaise = mySeat.chips > toCall;
      raiseBtn.disabled = !canRaise;
      betControls.classList.toggle('hidden', !canRaise);

      const slider = $('poker-raise-slider');
      const num = $('poker-raise-input');
      slider.min = String(minRaiseTo);
      slider.max = String(maxBet);
      slider.step = String(Math.max(10, view.sb));
      slider.value = String(minRaiseTo);
      num.min = String(minRaiseTo);
      num.max = String(maxBet);
      num.value = String(minRaiseTo);
      raiseBtn.textContent = view.currentBet === 0 ? `Bet ${App.Chips.formatChips(minRaiseTo)}` : `Raise ${App.Chips.formatChips(minRaiseTo)}`;
    }
  }

  let uiBound = false;
  function bindUI() {
    if (uiBound) return;
    uiBound = true;

    const slider = $('poker-raise-slider');
    const num = $('poker-raise-input');
    const raiseBtn = $('poker-btn-raise');

    const updateRaiseLabel = (val) => {
      const v = Math.floor(Number(val) || 0);
      raiseBtn.textContent = state && state.currentBet === 0 ? `Bet ${App.Chips.formatChips(v)}` : `Raise ${App.Chips.formatChips(v)}`;
    };

    slider.addEventListener('input', () => {
      num.value = slider.value;
      updateRaiseLabel(slider.value);
    });
    num.addEventListener('input', () => {
      slider.value = num.value;
      updateRaiseLabel(num.value);
    });

    document.querySelectorAll('#poker-bet-controls [data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state) return;
        const me = state.seats.find((p) => p.id === myId);
        if (!me) return;
        const maxBet = me.bet + me.chips;
        const minTo = Math.min(maxBet, state.currentBet + state.minRaise);
        const type = btn.dataset.preset;
        let val = minTo;
        if (type === 'half') val = Math.max(minTo, Math.floor(state.currentBet + state.pot * 0.5));
        if (type === 'pot') val = Math.max(minTo, state.currentBet + state.pot);
        if (type === 'allin') val = maxBet;
        val = Math.min(maxBet, val);
        slider.value = String(val);
        num.value = String(val);
        updateRaiseLabel(val);
      });
    });

    $('poker-btn-fold').addEventListener('click', () => sendAction({ type: 'fold' }));
    $('poker-btn-call').addEventListener('click', () => sendAction({ type: 'call' }));
    $('poker-btn-raise').addEventListener('click', () => {
      sendAction({ type: 'raise', amount: parseInt(num.value, 10) });
    });
    $('poker-btn-next').addEventListener('click', () => {
      if (isHost) startHand();
    });
  }

  function sendAction(payload) {
    if (isOnline && !isHost) App.MP.sendAction(payload);
    else applyAction(myId, payload);
  }

  function stop() {
    clearTimer();
  }

  App.Poker = { start, stop, onRemoteState, onRemoteAction };
})(window.CasinoApp);
