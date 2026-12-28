/* ==========================================================================
   js/sync.js — Modular Real-Time Multiplayer Sync Layer
   Supports:
     1. Local Multi-Tab Sync (Default): BroadcastChannel + localStorage
        -> Works immediately with zero config across multiple browser tabs!
     2. Firebase Realtime Database (Cloud Sync): Drop in your databaseURL
        below (or use the in-app "Cloud Sync Config" modal) to play online
        across different phones/devices using Firebase's REST + SSE API.
   ========================================================================== */
(function (global) {
  'use strict';

  const IPLHC = (global.IPLHC = global.IPLHC || {});

  /* ------------------------------------------------------------------------
     FIREBASE CONFIG PLACEHOLDER
     Replace databaseURL with your Firebase Realtime Database URL to enable
     internet multiplayer by default.
     Example: 'https://my-hand-cricket-default-rtdb.firebaseio.com'
     ------------------------------------------------------------------------ */
  const FIREBASE_CONFIG = {
    databaseURL: 'https://ipl-hand-cricket-simulator-default-rtdb.asia-southeast1.firebasedatabase.app',
    apiKey: '',
    projectId: 'ipl-hand-cricket-simulator'
  };

  const LS_FB_KEY = 'iplhc_firebase_url_v1';
  const LS_ROOM_PREFIX = 'iplhc_room_';
  const CHANNEL_NAME = 'ipl_hand_cricket_v1';

  function getSavedFirebaseUrl() {
    try {
      const saved = localStorage.getItem(LS_FB_KEY);
      if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
    } catch (_) {}
    if (FIREBASE_CONFIG.databaseURL && FIREBASE_CONFIG.databaseURL.trim()) {
      return FIREBASE_CONFIG.databaseURL.trim().replace(/\/+$/, '');
    }
    return '';
  }

  function setSavedFirebaseUrl(url) {
    const clean = (url || '').trim().replace(/\/+$/, '');
    try {
      if (clean) localStorage.setItem(LS_FB_KEY, clean);
      else localStorage.removeItem(LS_FB_KEY);
    } catch (_) {}
    return clean;
  }

  function uid() {
    return 'p_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function getOrCreateClientId() {
    // Use sessionStorage so separate browser tabs act as distinct players!
    try {
      let id = sessionStorage.getItem('iplhc_client_id');
      if (!id) {
        id = uid();
        sessionStorage.setItem('iplhc_client_id', id);
      }
      return id;
    } catch (_) {
      return uid();
    }
  }

  /* ------------------------------------------------------------------------
     SyncService: Unified API over Local (BroadcastChannel) or Firebase RTDB
     ------------------------------------------------------------------------ */
  class SyncService {
    constructor() {
      this.clientId = getOrCreateClientId();
      this.firebaseUrl = getSavedFirebaseUrl();
      this.roomCode = null;
      this.isHost = false;
      this.channel = null;
      this.eventSource = null;
      this.pollTimer = null;
      this.seenIntentIds = new Set();
      this.seenReactionIds = new Set();
      this.handlers = {
        onState: null,
        onIntent: null,
        onReaction: null,
        onRoomClosed: null
      };

      // Bind window storage event as backup to BroadcastChannel
      this._onStorage = (e) => {
        if (!this.roomCode || this.isCloudMode()) return;
        if (e.key === LS_ROOM_PREFIX + this.roomCode && e.newValue && !this.isHost) {
          try {
            const state = JSON.parse(e.newValue);
            this.handlers.onState && this.handlers.onState(state);
          } catch (_) {}
        }
      };
      global.addEventListener('storage', this._onStorage);
    }

    isCloudMode() {
      return Boolean(this.firebaseUrl);
    }

    getModeLabel() {
      return this.isCloudMode() ? 'CLOUD' : 'LOCAL';
    }

    setFirebaseUrl(url) {
      this.firebaseUrl = setSavedFirebaseUrl(url);
      return this.isCloudMode();
    }

    configureHandlers(handlers) {
      this.handlers = Object.assign({}, this.handlers, handlers);
    }

    _ensureLocalChannel() {
      if (!this.channel && typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (ev) => this._handleLocalMessage(ev.data);
      }
    }

    _handleLocalMessage(msg) {
      if (!msg || !this.roomCode || msg.roomCode !== this.roomCode) return;
      if (msg.senderId === this.clientId) return;

      if (msg.type === 'STATE' && !this.isHost) {
        this.handlers.onState && this.handlers.onState(msg.payload);
      } else if (msg.type === 'INTENT' && this.isHost) {
        if (msg.id && this.seenIntentIds.has(msg.id)) return;
        if (msg.id) this.seenIntentIds.add(msg.id);
        this.handlers.onIntent && this.handlers.onIntent(msg.payload);
      } else if (msg.type === 'REACTION') {
        if (msg.id && this.seenReactionIds.has(msg.id)) return;
        if (msg.id) this.seenReactionIds.add(msg.id);
        this.handlers.onReaction && this.handlers.onReaction(msg.payload);
      } else if (msg.type === 'ROOM_CLOSED' && !this.isHost) {
        this.handlers.onRoomClosed && this.handlers.onRoomClosed();
      } else if (msg.type === 'REQUEST_STATE' && this.isHost) {
        this.handlers.onIntent && this.handlers.onIntent({ type: 'SYNC_REQUEST', playerId: msg.senderId });
      }
    }

    _localReadRoom(code) {
      try {
        const raw = localStorage.getItem(LS_ROOM_PREFIX + code);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    _localWriteRoom(code, state) {
      try {
        localStorage.setItem(LS_ROOM_PREFIX + code, JSON.stringify(state));
      } catch (_) {}
    }

    /* ---------------------- Firebase RTDB REST helpers ---------------------- */
    async _fbFetch(path, options) {
      const url = `${this.firebaseUrl}/${path}.json`;
      const res = await fetch(url, options);
      if (!res.ok) {
        throw new Error(`Firebase HTTP ${res.status}`);
      }
      if (res.status === 204) return null;
      return res.json();
    }

    _stopCloudListeners() {
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }

    _startCloudStream(code) {
      this._stopCloudListeners();

      const processState = (state) => {
        if (!state) return;
        if (!this.isHost && this.handlers.onState) {
          this.handlers.onState(state);
        }
      };

      const pollOnce = async () => {
        if (!this.roomCode) return;
        try {
          if (this.isHost) {
            const intents = await this._fbFetch(`rooms/${code}/intents`);
            if (intents && typeof intents === 'object') {
              const keys = Object.keys(intents);
              for (const k of keys) {
                if (!this.seenIntentIds.has(k)) {
                  this.seenIntentIds.add(k);
                  const intent = intents[k];
                  if (intent && this.handlers.onIntent) {
                    this.handlers.onIntent(intent);
                  }
                }
                // Best-effort cleanup of consumed intent
                this._fbFetch(`rooms/${code}/intents/${k}`, { method: 'DELETE' }).catch(() => {});
              }
            }
          } else {
            const state = await this._fbFetch(`rooms/${code}/state`);
            processState(state);
          }

          const rx = await this._fbFetch(`rooms/${code}/reactions`);
          if (rx && typeof rx === 'object') {
            const now = Date.now();
            Object.keys(rx).forEach((k) => {
              const item = rx[k];
              if (!item || this.seenReactionIds.has(k)) return;
              this.seenReactionIds.add(k);
              if (now - (item.ts || 0) < 6000) {
                this.handlers.onReaction && this.handlers.onReaction(item);
              }
            });
          }
        } catch (_) {}
      };

      // Use Firebase SSE stream for instant state updates for non-hosts
      if (!this.isHost && typeof EventSource !== 'undefined') {
        try {
          const es = new EventSource(`${this.firebaseUrl}/rooms/${code}/state.json`);
          this.eventSource = es;
          es.addEventListener('put', (e) => {
            try {
              const msg = JSON.parse(e.data);
              if (msg.path === '/' && msg.data) {
                processState(msg.data);
              } else {
                // Partial patch — fetch full state snapshot safely
                pollOnce();
              }
            } catch (_) {}
          });
        } catch (_) {}
      }

      // Fast polling loop for intents (host), reactions (all), and SSE fallback
      this.pollTimer = setInterval(pollOnce, this.isHost ? 450 : 900);
      pollOnce();
    }

    /* --------------------------- Public API --------------------------- */
    async createRoom(code, initialState) {
      this.roomCode = code;
      this.isHost = true;
      this.seenIntentIds.clear();
      this.seenReactionIds.clear();

      if (this.isCloudMode()) {
        await this._fbFetch(`rooms/${code}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: initialState, createdAt: Date.now() })
        });
        this._startCloudStream(code);
      } else {
        this._ensureLocalChannel();
        this._localWriteRoom(code, initialState);
      }
      return initialState;
    }

    async joinRoom(code) {
      const upper = code.toUpperCase().trim();
      this.roomCode = upper;
      this.isHost = false;
      this.seenIntentIds.clear();
      this.seenReactionIds.clear();

      if (this.isCloudMode()) {
        const state = await this._fbFetch(`rooms/${upper}/state`);
        if (!state) {
          this.roomCode = null;
          throw new Error(`Room "${upper}" not found on cloud database.`);
        }
        this._startCloudStream(upper);
        return state;
      } else {
        this._ensureLocalChannel();
        const existing = this._localReadRoom(upper);
        if (!existing) {
          this.roomCode = null;
          throw new Error(`Room "${upper}" not found. Open the host room in another tab on this device, or enable Cloud Sync.`);
        }
        // Ask host for fresh snapshot
        if (this.channel) {
          this.channel.postMessage({
            type: 'REQUEST_STATE',
            roomCode: upper,
            senderId: this.clientId
          });
        }
        return existing;
      }
    }

    async publishState(state) {
      if (!this.roomCode || !this.isHost) return;
      state.updatedAt = Date.now();
      if (this.isCloudMode()) {
        this._fbFetch(`rooms/${this.roomCode}/state`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state)
        }).catch(() => {});
      } else {
        this._localWriteRoom(this.roomCode, state);
        this._ensureLocalChannel();
        if (this.channel) {
          this.channel.postMessage({
            type: 'STATE',
            roomCode: this.roomCode,
            senderId: this.clientId,
            payload: state
          });
        }
      }
    }

    async sendIntent(intent) {
      if (!this.roomCode) return;
      const wrapped = Object.assign({ playerId: this.clientId, ts: Date.now() }, intent);
      const id = uid();

      if (this.isHost) {
        // Handle immediately in-process
        this.handlers.onIntent && this.handlers.onIntent(wrapped);
        return;
      }

      if (this.isCloudMode()) {
        await this._fbFetch(`rooms/${this.roomCode}/intents/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(wrapped)
        }).catch(() => {});
      } else {
        this._ensureLocalChannel();
        if (this.channel) {
          this.channel.postMessage({
            type: 'INTENT',
            id,
            roomCode: this.roomCode,
            senderId: this.clientId,
            payload: wrapped
          });
        }
      }
    }

    async sendReaction(emoji, senderName) {
      if (!this.roomCode) return;
      const id = uid();
      const payload = { id, emoji, senderName: senderName || 'Fan', ts: Date.now() };
      this.seenReactionIds.add(id);
      // Display locally right away
      this.handlers.onReaction && this.handlers.onReaction(payload);

      if (this.isCloudMode()) {
        this._fbFetch(`rooms/${this.roomCode}/reactions/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).catch(() => {});
      } else {
        this._ensureLocalChannel();
        if (this.channel) {
          this.channel.postMessage({
            type: 'REACTION',
            id,
            roomCode: this.roomCode,
            senderId: this.clientId,
            payload
          });
        }
      }
    }

    leave() {
      const code = this.roomCode;
      if (code && this.isHost && !this.isCloudMode()) {
        if (this.channel) {
          this.channel.postMessage({
            type: 'ROOM_CLOSED',
            roomCode: code,
            senderId: this.clientId
          });
        }
      }
      this._stopCloudListeners();
      this.roomCode = null;
      this.isHost = false;
      this.seenIntentIds.clear();
      this.seenReactionIds.clear();
    }
  }

  IPLHC.Sync = new SyncService();
  IPLHC.FIREBASE_CONFIG = FIREBASE_CONFIG;
})(window);
