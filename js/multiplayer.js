window.CasinoApp = window.CasinoApp || {};

(function (App) {
  const PREFIX = 'royal-casino-v1-';
  const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function genCode() {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CHARS[Math.floor(Math.random() * CHARS.length)];
    }
    return code;
  }

  const MP = {
    peer: null,
    isHost: false,
    roomCode: '',
    myId: '',
    myName: 'Người chơi',
    config: null,
    players: [],
    conns: {},
    hostConn: null,
    callbacks: {},

    reset() {
      Object.values(this.conns).forEach((c) => { try { c.close(); } catch (e) {} });
      if (this.hostConn) { try { this.hostConn.close(); } catch (e) {} }
      if (this.peer) { try { this.peer.destroy(); } catch (e) {} }
      this.peer = null;
      this.isHost = false;
      this.roomCode = '';
      this.myId = '';
      this.players = [];
      this.conns = {};
      this.hostConn = null;
    },

    isActive() {
      return Boolean(this.peer && this.roomCode);
    },

    createRoom(hostName, config, callbacks) {
      this.reset();
      this.callbacks = callbacks || {};
      this.isHost = true;
      this.myName = hostName || 'Chủ phòng';
      this.config = config;

      if (typeof window.Peer === 'undefined') {
        if (this.callbacks.onError) {
          this.callbacks.onError('Không tải được thư viện PeerJS (cần kết nối Internet để chơi Online).');
        }
        return;
      }

      const code = genCode();
      this.roomCode = code;
      this.peer = new window.Peer(PREFIX + code);

      this.peer.on('open', (id) => {
        this.myId = id;
        this.players = [{ id, name: this.myName, isHost: true, chips: App.Chips.getBankroll() }];
        if (this.callbacks.onRoomOpen) this.callbacks.onRoomOpen(code, this.players, this.config);
      });

      this.peer.on('connection', (conn) => {
        conn.on('open', () => {
          this.conns[conn.peer] = conn;
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'JOIN') {
            const maxSeats = this.config.game === 'poker' ? 6 : 4;
            if (this.players.length >= maxSeats) {
              conn.send({ type: 'ERROR', message: 'Phòng đã đầy!' });
              setTimeout(() => conn.close(), 300);
              return;
            }
            const existing = this.players.find((p) => p.id === conn.peer);
            if (!existing) {
              this.players.push({
                id: conn.peer,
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
          } else if (msg.type === 'GAME_ACTION') {
            if (this.callbacks.onGameAction) this.callbacks.onGameAction(conn.peer, msg.payload);
          }
        });

        conn.on('close', () => {
          delete this.conns[conn.peer];
          this.players = this.players.filter((p) => p.id !== conn.peer);
          this.broadcast({
            type: 'LOBBY_UPDATE',
            roomCode: this.roomCode,
            config: this.config,
            players: this.players,
          });
          if (this.callbacks.onPlayersChange) this.callbacks.onPlayersChange(this.players);
          if (this.callbacks.onPeerLeave) this.callbacks.onPeerLeave(conn.peer);
        });
      });

      this.peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          this.createRoom(hostName, config, callbacks);
          return;
        }
        if (this.callbacks.onError) {
          this.callbacks.onError(`Lỗi kết nối phòng: ${err.message || err.type}`);
        }
      });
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
      if (typeof window.Peer === 'undefined') {
        if (this.callbacks.onError) {
          this.callbacks.onError('Không tải được thư viện PeerJS (cần kết nối Internet để chơi Online).');
        }
        return;
      }

      this.roomCode = code;
      this.peer = new window.Peer();

      this.peer.on('open', (id) => {
        this.myId = id;
        const conn = this.peer.connect(PREFIX + code, { reliable: true });
        this.hostConn = conn;

        conn.on('open', () => {
          conn.send({
            type: 'JOIN',
            name: this.myName,
            chips: App.Chips.getBankroll(),
          });
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'LOBBY_UPDATE') {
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
            if (this.callbacks.onError) this.callbacks.onError(msg.message);
          }
        });

        conn.on('close', () => {
          if (this.callbacks.onError) this.callbacks.onError('Đã ngắt kết nối với chủ phòng.');
        });
      });

      this.peer.on('error', (err) => {
        if (this.callbacks.onError) {
          this.callbacks.onError(
            err.type === 'peer-unavailable'
              ? `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.`
              : `Lỗi kết nối: ${err.message || err.type}`
          );
        }
      });
    },

    broadcast(msg) {
      if (!this.isHost) return;
      Object.values(this.conns).forEach((conn) => {
        if (conn.open) conn.send(msg);
      });
    },

    sendTo(peerId, msg) {
      if (!this.isHost) return;
      const conn = this.conns[peerId];
      if (conn && conn.open) conn.send(msg);
    },

    sendAction(payload) {
      if (this.isHost) {
        if (this.callbacks.onGameAction) this.callbacks.onGameAction(this.myId, payload);
      } else if (this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'GAME_ACTION', payload });
      }
    },
  };

  App.MP = MP;
})(window.CasinoApp);
