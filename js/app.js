window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const GAME_LABELS = {
    poker: "Texas Hold'em Poker",
    blackjack: 'American Blackjack',
    tienlen: 'Tiến Lên Miền Nam (13 Lá)',
  };

  let selectedGame = 'poker';
  let selectedTier = 'low';
  let selectedMode = 'offline';
  let activeGame = null;

  const $ = (id) => document.getElementById(id);

  function toast(message, type) {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type || ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function getPlayerName() {
    const val = ($('player-name-input').value || '').trim();
    return val || 'Người chơi';
  }

  function updateBankrollUI(amount) {
    $('bankroll-amount').textContent = App.Chips.formatChips(amount);
    $('btn-refill-chips').classList.toggle('hidden', amount >= 2000);
  }

  function showView(viewId) {
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    $(viewId).classList.add('active');
    $('btn-back-lobby').classList.toggle('hidden', viewId === 'lobby-view');
  }

  function returnToLobby() {
    if (App.Poker) App.Poker.stop();
    if (App.Blackjack) App.Blackjack.stop();
    if (App.TienLen) App.TienLen.stop();
    if (App.MP && App.MP.isActive()) {
      App.MP.reset();
      resetOnlineLobbyUI();
    }
    activeGame = null;
    showView('lobby-view');
  }

  function updateStakeLabels() {
    Object.values(App.Chips.TABLE_TIERS).forEach((t) => {
      const el = document.querySelector(`[data-stake-text="${t.id}"]`);
      if (!el) return;
      if (selectedGame === 'poker') {
        el.textContent = `Blind: ${App.Chips.formatChips(t.pokerSB)} / ${App.Chips.formatChips(t.pokerBB)}`;
      } else if (selectedGame === 'blackjack') {
        el.textContent = `Cược: ${App.Chips.formatChips(t.bjMin)} – ${App.Chips.formatChips(t.bjMax)}`;
      } else {
        el.textContent = `Mức cược: ${App.Chips.formatChips(t.tlStake)} chip/lá`;
      }
      const card = el.closest('.stake-card');
      const minEl = card.querySelector('.stake-min');
      if (minEl) minEl.textContent = `Tối thiểu: ${App.Chips.formatChips(t.minBuyIn)} chip`;
    });

    $('poker-bots-row').classList.toggle('hidden', selectedGame !== 'poker');
  }

  function launchGame(config, onlineOpts) {
    const viewMap = {
      poker: 'poker-view',
      blackjack: 'blackjack-view',
      tienlen: 'tienlen-view',
    };
    activeGame = config.game;
    showView(viewMap[config.game]);

    const opts = {
      tier: config.tier,
      seatCount: parseInt($('poker-seat-count').value, 10) || 4,
      online: Boolean(onlineOpts),
      isHost: onlineOpts ? onlineOpts.isHost : true,
      players: onlineOpts ? onlineOpts.players : [],
      fillAI: onlineOpts ? onlineOpts.fillAI : true,
    };

    if (config.game === 'poker') App.Poker.start(opts);
    else if (config.game === 'blackjack') App.Blackjack.start(opts);
    else if (config.game === 'tienlen') App.TienLen.start(opts);
  }

  function renderOnlineRoom(code, players, config) {
    $('online-entry').classList.add('hidden');
    $('online-room-lobby').classList.remove('hidden');
    $('room-code-display').textContent = code;
    $('room-game-name').textContent = GAME_LABELS[config.game] || config.game;
    $('room-tier-name').textContent = App.Chips.TABLE_TIERS[config.tier].label;
    $('room-role-name').textContent = App.MP.isHost ? 'Chủ phòng (Host)' : 'Thành viên';
    $('room-player-count').textContent = String(players.length);

    const list = $('room-players-list');
    list.innerHTML = players
      .map((p) => `<li>${p.isHost ? '👑 ' : '🎮 '}${p.name}</li>`)
      .join('');

    $('room-host-controls').classList.toggle('hidden', !App.MP.isHost);
    $('room-guest-waiting').classList.toggle('hidden', App.MP.isHost);
  }

  function resetOnlineLobbyUI() {
    $('online-entry').classList.remove('hidden');
    $('online-room-lobby').classList.add('hidden');
    $('online-status').textContent = '';
  }

  function renderChipLegend() {
    const el = $('lobby-chip-legend');
    el.innerHTML = [...App.Chips.CHIP_DENOMS]
      .reverse()
      .map((d) => `<span class="legend-item"><span class="mini-chip ${d.cls}"></span>${App.Chips.formatChips(d.value)} (${d.name})</span>`)
      .join('');
  }

  function init() {
    // Player name
    const savedName = localStorage.getItem('casino_player_name') || 'Người chơi';
    $('player-name-input').value = savedName;
    $('player-name-input').addEventListener('change', () => {
      const n = getPlayerName();
      localStorage.setItem('casino_player_name', n);
      toast(`Đã đổi tên thành "${n}"`, 'success');
    });

    // Bankroll
    App.Chips.onChange(updateBankrollUI);
    updateBankrollUI(App.Chips.getBankroll());

    $('btn-refill-chips').addEventListener('click', () => {
      App.Chips.addChips(5000);
      if (App.Sound) App.Sound.playWin();
      toast('Đã nhận +5,000 chip miễn phí!', 'success');
    });

    // Sound
    const soundBtn = $('btn-sound-toggle');
    soundBtn.textContent = App.Sound.isMuted() ? '🔇' : '🔊';
    soundBtn.addEventListener('click', () => {
      const muted = App.Sound.toggle();
      soundBtn.textContent = muted ? '🔇' : '🔊';
    });

    // Navigation
    $('btn-back-lobby').addEventListener('click', returnToLobby);
    $('btn-brand-home').addEventListener('click', returnToLobby);

    // Chip legend
    renderChipLegend();

    // Game cards
    document.querySelectorAll('.game-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.game-card').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedGame = btn.dataset.game;
        updateStakeLabels();
        if (App.Sound) App.Sound.playClick();
      });
    });

    // Stake cards
    document.querySelectorAll('.stake-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.stake-card').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedTier = btn.dataset.tier;
        if (App.Sound) App.Sound.playClick();
      });
    });

    // Mode toggle
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedMode = btn.dataset.mode;
        $('offline-panel').classList.toggle('hidden', selectedMode !== 'offline');
        $('online-panel').classList.toggle('hidden', selectedMode !== 'online');
        if (App.Sound) App.Sound.playClick();
      });
    });

    // Start Offline
    $('btn-start-offline').addEventListener('click', () => {
      const tier = App.Chips.TABLE_TIERS[selectedTier];
      if (App.Chips.getBankroll() < tier.minBuyIn) {
        toast(`Bàn này yêu cầu tối thiểu ${App.Chips.formatChips(tier.minBuyIn)} chip. Bạn có thể chọn bàn thấp hơn hoặc nhận thêm chip!`, 'error');
      }
      launchGame({ game: selectedGame, tier: selectedTier }, null);
    });

    // Online: Create Room
    $('btn-create-room').addEventListener('click', () => {
      const config = { game: selectedGame, tier: selectedTier };
      $('online-status').textContent = 'Đang khởi tạo phòng Online...';
      App.MP.createRoom(getPlayerName(), config, {
        onRoomOpen(code, players, cfg) {
          $('online-status').textContent = `Đã tạo phòng ${code}! Hãy gửi mã này cho bạn bè.`;
          renderOnlineRoom(code, players, cfg);
          toast(`Tạo phòng thành công: ${code}`, 'success');
        },
        onPlayersChange(players) {
          renderOnlineRoom(App.MP.roomCode, players, config);
        },
        onGameAction(peerId, payload) {
          if (activeGame === 'poker') App.Poker.onRemoteAction(peerId, payload);
          else if (activeGame === 'blackjack') App.Blackjack.onRemoteAction(peerId, payload);
          else if (activeGame === 'tienlen') App.TienLen.onRemoteAction(peerId, payload);
        },
        onError(msg) {
          $('online-status').textContent = msg;
          toast(msg, 'error');
        },
      });
    });

    // Online: Join Room
    $('btn-join-room').addEventListener('click', () => {
      const code = $('join-code-input').value.trim().toUpperCase();
      $('online-status').textContent = `Đang kết nối tới phòng ${code}...`;
      App.MP.joinRoom(code, getPlayerName(), {
        onLobbyUpdate(roomCode, players, cfg) {
          $('online-status').textContent = `Đã vào phòng ${roomCode}!`;
          renderOnlineRoom(roomCode, players, cfg);
        },
        onGameStart(cfg) {
          launchGame(cfg, { isHost: false, players: App.MP.players, fillAI: false });
        },
        onGameState(viewState) {
          if (activeGame === 'poker') App.Poker.onRemoteState(viewState);
          else if (activeGame === 'blackjack') App.Blackjack.onRemoteState(viewState);
          else if (activeGame === 'tienlen') App.TienLen.onRemoteState(viewState);
        },
        onError(msg) {
          $('online-status').textContent = msg;
          toast(msg, 'error');
        },
      });
    });

    $('btn-copy-code').addEventListener('click', () => {
      const code = App.MP.roomCode;
      if (navigator.clipboard && code) {
        navigator.clipboard.writeText(code).then(() => toast(`Đã sao chép mã: ${code}`, 'success'));
      }
    });

    $('btn-leave-room').addEventListener('click', () => {
      App.MP.reset();
      resetOnlineLobbyUI();
      toast('Đã rời phòng.');
    });

    $('btn-start-online').addEventListener('click', () => {
      if (!App.MP.isHost) return;
      const cfg = App.MP.config;
      const fillAI = $('chk-fill-ai').checked;
      App.MP.broadcast({ type: 'START_GAME', config: cfg });
      launchGame(cfg, { isHost: true, players: App.MP.players, fillAI });
    });

    updateStakeLabels();
  }

  App.toast = toast;
  App.getPlayerName = getPlayerName;

  document.addEventListener('DOMContentLoaded', init);
})(window.CasinoApp);
