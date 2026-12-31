window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const PREFIX = 'royal-casino-v2/';
  const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const BROKERS = [
    'wss://broker.emqx.io:8884/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];

  function genCode(len) {
    let code = '';
    const n = len || 6;
    for (let i = 0; i < n; i++) {
      code += CHARS[Math.floor(Math.random() * CHARS.length)];
    }
    return code;
  }

  function genClientId() {
    return `rc-${Date.now().toString(36)}-${genCode(6).toLowerCase()}`;
  }

  function topics(code) {
    const base = `${PREFIX}${code}`;
    return {
      toHost: `${base}/to-host`,
      toAll: `${base}/to-all`,
      toPeer: (peerId) => `${base}/to/${peerId}`,
    };
  }

  const MP = {
    client: null,
    isHost: false,
    roomCode: '',
    myId: '',
    myName: 'Người chơi',
    config: null,
    players: [],
    callbacks: {},
    joinTimer: null,
    connectAttempt: 0,

    clearJoinTimer() {
      if (this.joinTimer) {
        clearTimeout(this.joinTimer);
        this.joinTimer = null;
      }
    },

    reset() {
      this.connectAttempt++;
      this.clearJoinTimer();
      if (this.client) {
        try {
          if (!this.isHost && this.roomCode && this.client.connected) {
            this.client.publish(
              topics(this.roomCode).toHost,
              JSON.stringify({ from: this.myId, type: 'LEAVE' })
            );
          }
          this.client.end(true);
        } catch (e) {}
      }
      this.client = null;
      this.isHost = false;
      this.roomCode = '';
      this.myId = '';
      this.players = [];
    },

    isActive() {
      return Boolean(this.client && this.roomCode);
    },

    connectWithFallback(onConnected, onFail, brokerIdx) {
      const idx = brokerIdx || 0;
      const attemptId = this.connectAttempt;

      if (typeof window.mqtt === 'undefined') {
        if (onFail) onFail('Không tải được thư viện MQTT (cần kết nối Internet để chơi Online).');
        return;
      }
      if (idx >= BROKERS.length) {
        if (onFail) onFail('Không thể kết nối tới máy chủ Online. Vui lòng thử lại sau ít giây.');
        return;
      }

      const url = BROKERS[idx];
      let settled = false;
      const client = window.mqtt.connect(url, {
        clientId: this.myId,
        clean: true,
        connectTimeout: 6000,
        reconnectPeriod: 0,
      });

      const failTimer = setTimeout(() => {
        if (settled || attemptId !== this.connectAttempt) return;
        settled = true;
        try { client.end(true); } catch (e) {}
        this.connectWithFallback(onConnected, onFail, idx + 1);
      }, 6500);

      client.on('connect', () => {
        if (settled || attemptId !== this.connectAttempt) {
          try { client.end(true); } catch (e) {}
          return;
        }
        settled = true;
        clearTimeout(failTimer);
        this.client = client;
        onConnected(client);
      });

      client.on('error', () => {
        if (settled || attemptId !== this.connectAttempt) return;
        settled = true;
        clearTimeout(failTimer);
        try { client.end(true); } catch (e) {}
        this.connectWithFallback(onConnected, onFail, idx + 1);
      });
    },

    createRoom(hostName, config, callbacks) {
      this.reset();
      this.callbacks = callbacks || {};
      this.isHost = true;
      this.myName = hostName || 'Chủ phòng';
      this.config = config;
      this.myId = genClientId();

      const code = genCode(6);
      this.roomCode = code;
      const t = topics(code);

      this.connectWithFallback(
        (client) => {
          this.players = [{ id: this.myId, name: this.myName, isHost: true, chips: App.Chips.getBankroll() }];

          client.subscribe(t.toHost, (err) => {
            if (err) {
              if (this.callbacks.onError) this.callbacks.onError('Không thể đăng ký kênh phòng.');
              return;
            }
            if (this.callbacks.onRoomOpen) this.callbacks.onRoomOpen(code, this.players, this.config);
          });

          client.on('message', (topic, raw) => {
            if (topic !== t.toHost) return;
            let msg;
            try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
            if (!msg || typeof msg !== 'object' || !msg.from) return;

            if (msg.type === 'JOIN') {
              const maxSeats = this.config.game === 'poker' ? 6 : 4;
              const existing = this.players.find((p) => p.id === msg.from);
              if (!existing && this.players.length >= maxSeats) {
                this.sendTo(msg.from, { type: 'ERROR', message: 'Phòng đã đầy!' });
                return;
              }
              if (!existing) {
                this.players.push({
                  id: msg.from,
                  name: (msg.name || 'Khách').slice(0, 16),
                  isHost: false,
                  chips: msg.chips || App.Chips.TABLE_TIERS[this.config.tier].minBuyIn * 5,
                });
              }
              this.broadcast({
                type: 'LOBBY_UPDATE',
                roomCode: this.roomCode,
                config: this.config,
                players: this.players,
              });
              if (this.callbacks.onPlayersChange) this.callbacks.onPlayersChange(this.players);
            } else if (msg.type === 'LEAVE') {
              this.players = this.players.filter((p) => p.id !== msg.from);
              this.broadcast({
                type: 'LOBBY_UPDATE',
                roomCode: this.roomCode,
                config: this.config,
                players: this.players,
              });
              if (this.callbacks.onPlayersChange) this.callbacks.onPlayersChange(this.players);
              if (this.callbacks.onPeerLeave) this.callbacks.onPeerLeave(msg.from);
            } else if (msg.type === 'GAME_ACTION') {
              if (this.callbacks.onGameAction) this.callbacks.onGameAction(msg.from, msg.payload);
            }
          });
        },
        (errMsg) => {
          if (this.callbacks.onError) this.callbacks.onError(errMsg);
        }
      );
    },

    joinRoom(rawCode, guestName, callbacks) {
      this.reset();
      this.callbacks = callbacks || {};
      this.isHost = false;
      this.myName = guestName || 'Khách';
      const code = (rawCode || '').trim().toUpperCase();

      if (code.length !== 6) {
        if (this.callbacks.onError) this.callbacks.onError('Mã phòng phải gồm đúng 6 ký tự.');
        return;
      }

      this.myId = genClientId();
      this.roomCode = code;
      const t = topics(code);
      const myTopic = t.toPeer(this.myId);

      this.connectWithFallback(
        (client) => {
          let joined = false;

          client.on('message', (topic, raw) => {
            if (topic !== t.toAll && topic !== myTopic) return;
            let msg;
            try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
            if (!msg || typeof msg !== 'object') return;

            if (msg.type === 'LOBBY_UPDATE') {
              joined = true;
              this.clearJoinTimer();
              this.config = msg.config;
              this.players = msg.players;
              if (this.callbacks.onLobbyUpdate) {
                this.callbacks.onLobbyUpdate(msg.roomCode, msg.players, msg.config);
              }
            } else if (msg.type === 'START_GAME') {
              this.config = msg.config;
              if (this.callbacks.onGameStart) this.callbacks.onGameStart(msg.config);
            } else if (msg.type === 'GAME_STATE') {
              if (this.callbacks.onGameState) this.callbacks.onGameState(msg.state);
            } else if (msg.type === 'ERROR') {
              this.clearJoinTimer();
              if (this.callbacks.onError) this.callbacks.onError(msg.message);
            }
          });

          client.subscribe([t.toAll, myTopic], (err) => {
            if (err) {
              if (this.callbacks.onError) this.callbacks.onError('Không thể tham gia kênh phòng.');
              return;
            }
            client.publish(
              t.toHost,
              JSON.stringify({
                from: this.myId,
                type: 'JOIN',
                name: this.myName,
                chips: App.Chips.getBankroll(),
              })
            );

            this.clearJoinTimer();
            this.joinTimer = setTimeout(() => {
              if (!joined && this.roomCode === code) {
                if (this.callbacks.onError) {
                  this.callbacks.onError(`Không thấy phản hồi từ phòng "${code}". Hãy kiểm tra mã phòng hoặc chắc chắn chủ phòng đang mở màn hình phòng.`);
                }
              }
            }, 8000);
          });
        },
        (errMsg) => {
          if (this.callbacks.onError) this.callbacks.onError(errMsg);
        }
      );
    },

    broadcast(msg) {
      if (!this.isHost || !this.client || !this.client.connected || !this.roomCode) return;
      this.client.publish(topics(this.roomCode).toAll, JSON.stringify(msg));
    },

    sendTo(peerId, msg) {
      if (!this.isHost || !this.client || !this.client.connected || !this.roomCode) return;
      this.client.publish(topics(this.roomCode).toPeer(peerId), JSON.stringify(msg));
    },

    sendAction(payload) {
      if (this.isHost) {
        if (this.callbacks.onGameAction) this.callbacks.onGameAction(this.myId, payload);
      } else if (this.client && this.client.connected && this.roomCode) {
        this.client.publish(
          topics(this.roomCode).toHost,
          JSON.stringify({ from: this.myId, type: 'GAME_ACTION', payload })
        );
      }
    },
  };

  App.MP = MP;
})(window.CasinoApp);
