window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const SUITS = ['s', 'c', 'd', 'h'];
  const SUIT_SYMBOLS = { s: '♠', c: '♣', d: '♦', h: '♥' };
  const SUIT_COLORS = { s: 'black', c: 'black', d: 'red', h: 'red' };
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

  const POKER_RANK_VALUE = {
    '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
    '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
  };

  // Tien Len Mien Nam: 3 is lowest (0), A is 11, 2 is highest (12)
  const TL_RANK_VALUE = {
    '3': 0, '4': 1, '5': 2, '6': 3, '7': 4, '8': 5,
    '9': 6, '10': 7, J: 8, Q: 9, K: 10, A: 11, '2': 12,
  };
  // Suit order: ♠(0) < ♣(1) < ♦(2) < ♥(3)
  const TL_SUIT_VALUE = { s: 0, c: 1, d: 2, h: 3 };

  const POKER_HAND_NAMES = [
    'Mậu thầu (High Card)',
    'Một đôi (Pair)',
    'Hai đôi (Two Pair)',
    'Sám cô (Three of a Kind)',
    'Sảnh (Straight)',
    'Thùng (Flush)',
    'Cù lũ (Full House)',
    'Tứ quý (Four of a Kind)',
    'Thùng phá sảnh (Straight Flush)',
    'Sảnh rồng (Royal Flush)',
  ];

  function createDeck(numDecks = 1) {
    const deck = [];
    for (let d = 0; d < numDecks; d++) {
      for (const s of SUITS) {
        for (const r of RANKS) {
          deck.push({ rank: r, suit: s, id: `${d}-${r}${s}` });
        }
      }
    }
    return deck;
  }

  function shuffle(deck) {
    const arr = deck.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function renderCardHTML(card, opts = {}) {
    const sizeCls = opts.small ? 'card-sm' : opts.large ? 'card-lg' : '';
    const animCls = opts.animate ? 'card-deal' : opts.playAnim ? 'card-play' : '';
    const extraCls = opts.className || '';
    if (!card || opts.faceDown) {
      return `<div class="card back ${sizeCls} ${animCls} ${extraCls}"></div>`;
    }
    const color = SUIT_COLORS[card.suit];
    const symbol = SUIT_SYMBOLS[card.suit];
    const selCls = opts.selected ? 'selected' : '';
    const dataAttr = opts.dataId ? `data-card-id="${opts.dataId}"` : '';
    return `
      <div class="card ${color} ${sizeCls} ${selCls} ${animCls} ${extraCls}" ${dataAttr}>
        <div class="card-corner">
          <span>${card.rank}</span>
          <span>${symbol}</span>
        </div>
        <div class="card-center-suit">${symbol}</div>
        <div class="card-corner card-corner-bottom">
          <span>${card.rank}</span>
          <span>${symbol}</span>
        </div>
      </div>`;
  }

  // ===== Blackjack Scoring =====
  function blackjackValue(cards) {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
      if (c.rank === 'A') {
        aces++;
        total += 11;
      } else if (['J', 'Q', 'K'].includes(c.rank)) {
        total += 10;
      } else {
        total += parseInt(c.rank, 10);
      }
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces--;
    }
    return { total, isSoft: aces > 0 && total <= 21 };
  }

  function blackjackCardPoints(card) {
    if (card.rank === 'A') return 11;
    if (['J', 'Q', 'K'].includes(card.rank)) return 10;
    return parseInt(card.rank, 10);
  }

  // ===== Poker 5-to-7 Card Evaluator =====
  function evaluate5(cards) {
    const vals = cards.map((c) => POKER_RANK_VALUE[c.rank]).sort((a, b) => b - a);
    const suits = cards.map((c) => c.suit);
    const isFlush = suits.every((s) => s === suits[0]);

    let isStraight = false;
    let straightHigh = vals[0];
    const unique = [...new Set(vals)];
    if (unique.length === 5) {
      if (unique[0] - unique[4] === 4) {
        isStraight = true;
        straightHigh = unique[0];
      } else if (unique[0] === 14 && unique[1] === 5 && unique[2] === 4 && unique[3] === 3 && unique[4] === 2) {
        isStraight = true;
        straightHigh = 5;
      }
    }

    const counts = {};
    vals.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
    const groups = Object.entries(counts)
      .map(([v, c]) => ({ val: parseInt(v, 10), count: c }))
      .sort((a, b) => b.count - a.count || b.val - a.val);

    if (isFlush && isStraight) {
      if (straightHigh === 14) return { rank: 9, name: POKER_HAND_NAMES[9], tiebreakers: [14] };
      return { rank: 8, name: POKER_HAND_NAMES[8], tiebreakers: [straightHigh] };
    }
    if (groups[0].count === 4) {
      return { rank: 7, name: POKER_HAND_NAMES[7], tiebreakers: [groups[0].val, groups[1].val] };
    }
    if (groups[0].count === 3 && groups[1].count === 2) {
      return { rank: 6, name: POKER_HAND_NAMES[6], tiebreakers: [groups[0].val, groups[1].val] };
    }
    if (isFlush) {
      return { rank: 5, name: POKER_HAND_NAMES[5], tiebreakers: vals };
    }
    if (isStraight) {
      return { rank: 4, name: POKER_HAND_NAMES[4], tiebreakers: [straightHigh] };
    }
    if (groups[0].count === 3) {
      return {
        rank: 3,
        name: POKER_HAND_NAMES[3],
        tiebreakers: [groups[0].val, groups[1].val, groups[2].val],
      };
    }
    if (groups[0].count === 2 && groups[1].count === 2) {
      return {
        rank: 2,
        name: POKER_HAND_NAMES[2],
        tiebreakers: [Math.max(groups[0].val, groups[1].val), Math.min(groups[0].val, groups[1].val), groups[2].val],
      };
    }
    if (groups[0].count === 2) {
      return {
        rank: 1,
        name: POKER_HAND_NAMES[1],
        tiebreakers: [groups[0].val, groups[1].val, groups[2].val, groups[3].val],
      };
    }
    return { rank: 0, name: POKER_HAND_NAMES[0], tiebreakers: vals };
  }

  function comparePokerHands(a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const len = Math.max(a.tiebreakers.length, b.tiebreakers.length);
    for (let i = 0; i < len; i++) {
      const diff = (a.tiebreakers[i] || 0) - (b.tiebreakers[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  function evaluatePokerHand(cards) {
    if (!cards || cards.length < 5) {
      if (cards && cards.length === 2) {
        const pair = cards[0].rank === cards[1].rank;
        return {
          rank: pair ? 1 : 0,
          name: pair ? `Đôi ${cards[0].rank}` : `Cao nhất ${cards.sort((a, b) => POKER_RANK_VALUE[b.rank] - POKER_RANK_VALUE[a.rank])[0].rank}`,
          tiebreakers: [],
        };
      }
      return { rank: 0, name: 'Chưa đủ bài', tiebreakers: [] };
    }
    let best = null;
    const n = cards.length;
    for (let i = 0; i < n - 4; i++) {
      for (let j = i + 1; j < n - 3; j++) {
        for (let k = j + 1; k < n - 2; k++) {
          for (let l = k + 1; l < n - 1; l++) {
            for (let m = l + 1; m < n; m++) {
              const ev = evaluate5([cards[i], cards[j], cards[k], cards[l], cards[m]]);
              if (!best || comparePokerHands(ev, best) > 0) best = ev;
            }
          }
        }
      }
    }
    return best;
  }

  // ===== Tien Len Mien Nam Rules =====
  function tlStrength(card) {
    return TL_RANK_VALUE[card.rank] * 4 + TL_SUIT_VALUE[card.suit];
  }

  function sortTienLenCards(cards) {
    return cards.slice().sort((a, b) => tlStrength(a) - tlStrength(b));
  }

  function analyzeTienLenCombo(rawCards) {
    if (!rawCards || rawCards.length === 0) return null;
    const cards = sortTienLenCards(rawCards);
    const n = cards.length;
    const vals = cards.map((c) => TL_RANK_VALUE[c.rank]);
    const high = cards[n - 1];
    const highVal = tlStrength(high);

    if (n === 1) {
      return {
        type: 'single',
        length: 1,
        rank: vals[0],
        strength: highVal,
        label: vals[0] === 12 ? `Heo (${high.rank}${SUIT_SYMBOLS[high.suit]})` : `Rác (${high.rank}${SUIT_SYMBOLS[high.suit]})`,
      };
    }

    const allSameRank = vals.every((v) => v === vals[0]);
    if (allSameRank) {
      if (n === 2) {
        return {
          type: 'pair',
          length: 2,
          rank: vals[0],
          strength: highVal,
          label: vals[0] === 12 ? 'Đôi Heo' : `Đôi ${high.rank}`,
        };
      }
      if (n === 3) {
        return {
          type: 'triple',
          length: 3,
          rank: vals[0],
          strength: highVal,
          label: `Sám cô ${high.rank}`,
        };
      }
      if (n === 4) {
        return {
          type: 'four_of_a_kind',
          length: 4,
          rank: vals[0],
          strength: highVal,
          label: `Tứ quý ${high.rank}`,
        };
      }
      return null;
    }

    // Straight (Sanh >= 3, no 2s allowed)
    if (n >= 3 && !vals.includes(12)) {
      let isSeq = true;
      for (let i = 1; i < n; i++) {
        if (vals[i] !== vals[i - 1] + 1) {
          isSeq = false;
          break;
        }
      }
      if (isSeq) {
        return {
          type: 'straight',
          length: n,
          rank: vals[n - 1],
          strength: highVal,
          label: `Sảnh ${n} lá (${cards[0].rank}→${high.rank})`,
        };
      }
    }

    // Pair Straight (Doi thong >= 3 pairs, no 2s allowed)
    if (n >= 6 && n % 2 === 0 && !vals.includes(12)) {
      let ok = true;
      for (let i = 0; i < n; i += 2) {
        if (vals[i] !== vals[i + 1]) { ok = false; break; }
        if (i >= 2 && vals[i] !== vals[i - 2] + 1) { ok = false; break; }
      }
      if (ok) {
        const pairs = n / 2;
        return {
          type: 'pair_straight',
          pairs,
          length: n,
          rank: vals[n - 1],
          strength: highVal,
          label: `${pairs} Đôi thông`,
        };
      }
    }

    return null;
  }

  function canBeatTienLen(playCombo, tableCombo) {
    if (!playCombo) return false;
    if (!tableCombo) return true;

    // Chopping (Chat heo / chat hang)
    if (tableCombo.type === 'single' && tableCombo.rank === 12) {
      if (playCombo.type === 'four_of_a_kind') return true;
      if (playCombo.type === 'pair_straight' && playCombo.pairs >= 3) return true;
    }
    if (tableCombo.type === 'pair' && tableCombo.rank === 12) {
      if (playCombo.type === 'four_of_a_kind') return true;
      if (playCombo.type === 'pair_straight' && playCombo.pairs >= 4) return true;
    }
    if (tableCombo.type === 'pair_straight' && tableCombo.pairs === 3) {
      if (playCombo.type === 'four_of_a_kind') return true;
      if (playCombo.type === 'pair_straight' && playCombo.pairs >= 4) return true;
    }
    if (tableCombo.type === 'four_of_a_kind') {
      if (playCombo.type === 'pair_straight' && playCombo.pairs >= 4) return true;
    }

    // Same type comparison
    if (playCombo.type === tableCombo.type && playCombo.length === tableCombo.length) {
      return playCombo.strength > tableCombo.strength;
    }
    return false;
  }

  function checkTienLenInstantWin(hand) {
    const counts = {};
    hand.forEach((c) => {
      const v = TL_RANK_VALUE[c.rank];
      counts[v] = (counts[v] || 0) + 1;
    });
    if (counts[12] === 4) return 'Tứ quý Heo (Tới trắng)!';
    const uniqueNonTwo = Object.keys(counts).map(Number).filter((v) => v < 12);
    if (uniqueNonTwo.length === 12) return 'Sảnh rồng 3→A (Tới trắng)!';
    let pairs = 0;
    Object.values(counts).forEach((c) => { pairs += Math.floor(c / 2); });
    if (pairs >= 6) return '6 Đôi (Tới trắng)!';
    return null;
  }

  App.Cards = {
    SUITS,
    SUIT_SYMBOLS,
    SUIT_COLORS,
    RANKS,
    POKER_RANK_VALUE,
    TL_RANK_VALUE,
    TL_SUIT_VALUE,
    createDeck,
    shuffle,
    renderCardHTML,
    blackjackValue,
    blackjackCardPoints,
    evaluatePokerHand,
    comparePokerHands,
    tlStrength,
    sortTienLenCards,
    analyzeTienLenCombo,
    canBeatTienLen,
    checkTienLenInstantWin,
  };
})(window.CasinoApp);
