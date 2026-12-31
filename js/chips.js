window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const STORAGE_KEY = 'casino_bankroll';
  const DEFAULT_BANKROLL = 10000;

  const CHIP_DENOMS = [
    { value: 5000, label: '5K', color: '#d97706', cls: 'chip-c5000', name: 'Vàng' },
    { value: 1000, label: '1K', color: '#7c3aed', cls: 'chip-c1000', name: 'Tím' },
    { value: 500, label: '500', color: '#18181b', cls: 'chip-c500', name: 'Đen' },
    { value: 100, label: '100', color: '#16a34a', cls: 'chip-c100', name: 'Xanh lá' },
    { value: 50, label: '50', color: '#2563eb', cls: 'chip-c50', name: 'Xanh dương' },
    { value: 25, label: '25', color: '#dc2626', cls: 'chip-c25', name: 'Đỏ' },
    { value: 10, label: '10', color: '#e5e7eb', cls: 'chip-c10', name: 'Trắng' },
  ];

  const TABLE_TIERS = {
    low: {
      id: 'low',
      label: 'Bàn Tập Sự (Low)',
      minBuyIn: 200,
      pokerSB: 10,
      pokerBB: 20,
      bjMin: 10,
      bjMax: 500,
      tlStake: 25,
    },
    medium: {
      id: 'medium',
      label: 'Bàn Phổ Thông (Med)',
      minBuyIn: 1000,
      pokerSB: 50,
      pokerBB: 100,
      bjMin: 50,
      bjMax: 2500,
      tlStake: 100,
    },
    high: {
      id: 'high',
      label: 'Bàn Cao Thủ (High)',
      minBuyIn: 5000,
      pokerSB: 250,
      pokerBB: 500,
      bjMin: 250,
      bjMax: 10000,
      tlStake: 500,
    },
    vip: {
      id: 'vip',
      label: 'Bàn VIP (High Roller)',
      minBuyIn: 20000,
      pokerSB: 1000,
      pokerBB: 2000,
      bjMin: 1000,
      bjMax: 50000,
      tlStake: 2000,
    },
  };

  let listeners = [];

  function getBankroll() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      localStorage.setItem(STORAGE_KEY, String(DEFAULT_BANKROLL));
      return DEFAULT_BANKROLL;
    }
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : DEFAULT_BANKROLL;
  }

  function setBankroll(val) {
    const next = Math.max(0, Math.round(val));
    localStorage.setItem(STORAGE_KEY, String(next));
    listeners.forEach((fn) => fn(next));
    return next;
  }

  function addChips(delta) {
    return setBankroll(getBankroll() + delta);
  }

  function formatChips(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function amountToChips(amount, maxIcons) {
    let rem = Math.max(0, Math.floor(amount));
    const result = [];
    const limit = maxIcons || 6;
    for (const d of CHIP_DENOMS) {
      while (rem >= d.value && result.length < limit) {
        result.push(d);
        rem -= d.value;
      }
    }
    return result;
  }

  function renderChipStack(amount) {
    if (!amount || amount <= 0) return '';
    return amountToChips(amount, 6)
      .map((d) => `<span class="chip chip-sm ${d.cls}" title="${formatChips(d.value)} chip"></span>`)
      .join('');
  }

  function renderChipTray(container, onChipClick, maxAffordable) {
    container.innerHTML = '';
    const ordered = [...CHIP_DENOMS].reverse();
    ordered.forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip chip-btn ${d.cls}`;
      btn.textContent = d.label;
      btn.title = `${d.name}: ${formatChips(d.value)} chip`;
      btn.disabled = maxAffordable < d.value;
      btn.addEventListener('click', () => {
        if (App.Sound) App.Sound.playChip();
        onChipClick(d.value);
      });
      container.appendChild(btn);
    });
  }

  App.Chips = {
    CHIP_DENOMS,
    TABLE_TIERS,
    getBankroll,
    setBankroll,
    addChips,
    formatChips,
    amountToChips,
    renderChipStack,
    renderChipTray,
    onChange(fn) {
      listeners.push(fn);
    },
  };
})(window.CasinoApp);
