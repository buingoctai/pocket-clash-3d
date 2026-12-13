// Lớp mạng Zero-Backend dùng MQTT 5.0 over Secure WebSockets (WSS).
// Hỗ trợ tạo/vào phòng 6 số, khóa tối đa 2 người, LWT presence, và tự hủy sau 3h không hoạt động.

export const DEFAULT_BROKER = 'wss://broker.hivemq.com:8884/mqtt';
export const DEFAULT_TTL_MS = 3 * 60 * 60 * 1000; // 10800000 ms (3 giờ)
export const TOPIC_PREFIX = 'pocket-clash-3d/v1/rooms';
export const META_TOUCH_THROTTLE_MS = 30000;
export const ROOM_PROBE_MS = 450;
export const MAX_CREATE_ATTEMPTS = 5;

const QOS0_TYPES = new Set(['aim', 'place_preview']);

export function normalizeRoomCode(raw) {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 6);
}

export function isValidRoomCode(code) {
  return /^\d{6}$/.test(String(code ?? ''));
}

export function formatRoomCode(code) {
  const clean = normalizeRoomCode(code);
  return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
}

export function generateRoomCode(rng = Math.random) {
  return String(100000 + Math.floor(rng() * 900000));
}

export function roomTopics(room) {
  const base = `${TOPIC_PREFIX}/${room}`;
  return {
    base,
    meta: `${base}/meta`,
    host: `${base}/host`,
    events: `${base}/events`,
    inbox: (clientId) => `${base}/inbox/${clientId}`,
    presence: (clientId) => `${base}/presence/${clientId}`,
    presenceWildcard: `${base}/presence/+`,
  };
}

export function resolveBrokerUrl(search = typeof window !== 'undefined' ? window.location.search : '') {
  try {
    const p = new URLSearchParams(search || '');
    const b = p.get('broker');
    if (b && /^wss?:\/\//i.test(b.trim())) return b.trim();
  } catch { /* bỏ qua */ }
  return DEFAULT_BROKER;
}

export function resolveTtlMs(search = typeof window !== 'undefined' ? window.location.search : '') {
  try {
    const p = new URLSearchParams(search || '');
    const raw = p.get('ttlMs');
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 100) return Math.floor(n);
    }
  } catch { /* bỏ qua */ }
  return DEFAULT_TTL_MS;
}

export function getOrCreateClientId(storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  const key = 'pc3d_client_id';
  try {
    if (storage) {
      const existing = storage.getItem(key);
      if (existing && existing.length >= 6) return existing;
    }
  } catch { /* bỏ qua */ }
  let id = '';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    id = 'p_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  } else {
    id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }
  try {
    if (storage) storage.setItem(key, id);
  } catch { /* bỏ qua */ }
  return id;
}

export function isMetaExpired(meta, now = Date.now(), ttlMs = DEFAULT_TTL_MS) {
  if (!meta || typeof meta !== 'object') return true;
  if (typeof meta.lastActiveAt !== 'number' || !Number.isFinite(meta.lastActiveAt)) return true;
  return now - meta.lastActiveAt >= ttlMs;
}

export function normalizeRoomRules(rules) {
  return {
    allowAimAssist: rules?.allowAimAssist !== false,
  };
}

export function buildMetaPayload({ room, hostId, guestId = null, status = 'waiting', rules, createdAt, lastActiveAt }) {
  const now = Date.now();
  return {
    v: 1,
    room,
    hostId,
    guestId,
    status,
    rules: normalizeRoomRules(rules),
    createdAt: createdAt ?? now,
    lastActiveAt: lastActiveAt ?? now,
  };
}

export function serializeBalls(balls) {
  return balls.map((b) => ({
    id: b.id,
    x: b.x,
    y: b.y,
    z: b.z,
    vx: b.vx,
    vy: b.vy,
    vz: b.vz,
    wx: b.wx,
    wy: b.wy,
    wz: b.wz,
    state: b.state,
    pocket: b.pocket,
    sink: b.sink,
  }));
}

export function deserializeBalls(arr) {
  if (!Array.isArray(arr) || arr.length !== 16) return null;
  return arr.map((b, idx) => ({
    id: typeof b.id === 'number' ? b.id : idx,
    x: Number(b.x) || 0,
    y: Number(b.y) || 0,
    z: Number(b.z) || 0,
    vx: Number(b.vx) || 0,
    vy: Number(b.vy) || 0,
    vz: Number(b.vz) || 0,
    wx: Number(b.wx) || 0,
    wy: Number(b.wy) || 0,
    wz: Number(b.wz) || 0,
    state: b.state || 'off',
    pocket: Number.isFinite(b.pocket) ? b.pocket : -1,
    sink: Number(b.sink) || 0,
  }));
}

export function serializeState(st) {
  if (!st) return null;
  return {
    current: st.current,
    groups: [st.groups?.[0] ?? null, st.groups?.[1] ?? null],
    isBreak: Boolean(st.isBreak),
    ballInHand: Boolean(st.ballInHand),
    winner: st.winner ?? null,
    winReason: st.winReason || '',
    potted: [
      Array.isArray(st.potted?.[0]) ? [...st.potted[0]] : [],
      Array.isArray(st.potted?.[1]) ? [...st.potted[1]] : [],
    ],
  };
}

export function deserializeState(st) {
  if (!st || typeof st !== 'object') return null;
  return {
    current: st.current === 1 ? 1 : 0,
    groups: [st.groups?.[0] ?? null, st.groups?.[1] ?? null],
    isBreak: Boolean(st.isBreak),
    ballInHand: Boolean(st.ballInHand),
    winner: st.winner === 0 || st.winner === 1 ? st.winner : null,
    winReason: String(st.winReason || ''),
    potted: [
      Array.isArray(st.potted?.[0]) ? [...st.potted[0]] : [],
      Array.isArray(st.potted?.[1]) ? [...st.potted[1]] : [],
    ],
  };
}

async function loadMqttConnect() {
  try {
    const mod = await import('mqtt');
    if (mod?.connect) return mod.connect;
    if (mod?.default?.connect) return mod.default.connect;
  } catch { /* thử CDN trực tiếp */ }
  const mod = await import('https://cdn.jsdelivr.net/npm/mqtt@5/+esm');
  return mod.connect || mod.default?.connect;
}

function parseJson(raw) {
  try {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    if (!text || !text.trim()) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export class RoomNet {
  constructor(opts = {}) {
    this.brokerUrl = opts.brokerUrl || resolveBrokerUrl();
    this.ttlMs = opts.ttlMs ?? resolveTtlMs();
    this.clientId = opts.clientId || getOrCreateClientId(opts.storage);
    this.mqttConnect = opts.mqttConnect || null;
    this.probeMs = opts.probeMs ?? ROOM_PROBE_MS;
    this.metaTimeoutMs = opts.metaTimeoutMs ?? 3000;
    this.joinTimeoutMs = opts.joinTimeoutMs ?? 6000;
    this.nowFn = opts.nowFn || (() => Date.now());
    this.rng = opts.rng || Math.random;

    this.cb = new Map();
    this.client = null;
    this.room = null;
    this.topics = null;
    this.role = null; // 0 = Host, 1 = Guest
    this.meta = null;
    this.connected = false;
    this.opponentId = null;
    this.opponentOnline = false;
    this.lastActivityAt = 0;
    this.lastMetaTouchAt = 0;
    this.idleTimer = null;
    this.closed = false;
    this.getSyncSnapshot = opts.getSyncSnapshot || null;
    this._joinQueue = Promise.resolve();
  }

  on(event, fn) {
    this.cb.set(event, fn);
    return this;
  }

  emit(event, data) {
    const fn = this.cb.get(event);
    if (fn) fn(data);
  }

  setSnapshotProvider(fn) {
    this.getSyncSnapshot = fn;
  }

  setTtlMs(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 100) throw new Error('ttlMs không hợp lệ');
    this.ttlMs = Math.floor(n);
    if (this.client && !this.closed) {
      this._startIdleWatcher();
      if (this.role === 0 && this.meta) {
        this._publishMeta(true);
      }
    }
  }

  _expirySeconds() {
    return Math.max(1, Math.ceil(this.ttlMs / 1000));
  }

  _touchActivity(forceMeta = false) {
    const now = this.nowFn();
    this.lastActivityAt = now;
    if (this.role === 0 && this.meta && !this.closed) {
      if (forceMeta || now - this.lastMetaTouchAt >= META_TOUCH_THROTTLE_MS) {
        this.meta.lastActiveAt = now;
        this._publishMeta(true);
      }
    }
  }

  _publish(topic, payloadObj, opts = {}) {
    if (!this.client || this.closed) return Promise.resolve();
    const body = payloadObj === '' ? '' : JSON.stringify(payloadObj);
    const pubOpts = { qos: opts.qos ?? 1, retain: Boolean(opts.retain) };
    if (opts.expiry) {
      pubOpts.properties = { messageExpiryInterval: this._expirySeconds() };
    }
    return new Promise((resolve) => {
      try {
        this.client.publish(topic, body, pubOpts, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  _subscribe(topic, qos = 1) {
    if (!this.client) return Promise.reject(new Error('Chưa kết nối MQTT'));
    return new Promise((resolve, reject) => {
      this.client.subscribe(topic, { qos }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  _publishMeta(updateTimestamp = false) {
    if (!this.meta || !this.topics || this.role !== 0 || this.closed) return Promise.resolve();
    if (updateTimestamp) {
      const now = this.nowFn();
      this.meta.lastActiveAt = now;
      this.lastMetaTouchAt = now;
    }
    return this._publish(this.topics.meta, this.meta, { qos: 1, retain: true, expiry: true });
  }

  _publishPresence(online) {
    if (!this.topics || !this.client) return Promise.resolve();
    return this._publish(
      this.topics.presence(this.clientId),
      { clientId: this.clientId, online: Boolean(online), ts: this.nowFn() },
      { qos: 1, retain: true, expiry: true }
    );
  }

  async _connectClient(room) {
    const connectFn = this.mqttConnect || (await loadMqttConnect());
    const topics = roomTopics(room);
    const willPayload = JSON.stringify({
      clientId: this.clientId,
      online: false,
      ts: this.nowFn(),
    });
    const mqttClientId = `pc3d_${this.clientId}_${Math.random().toString(36).slice(2, 7)}`;
    const client = connectFn(this.brokerUrl, {
      clientId: mqttClientId,
      protocolVersion: 5,
      clean: true,
      reconnectPeriod: 2000,
      connectTimeout: 8000,
      will: {
        topic: topics.presence(this.clientId),
        payload: willPayload,
        qos: 1,
        retain: true,
        properties: { messageExpiryInterval: this._expirySeconds() },
      },
    });

    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { client.end(true); } catch { /* bỏ qua */ }
          reject(new Error('Kết nối máy chủ MQTT quá thời gian'));
        }
      }, 9000);

      client.once('connect', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      });
      client.once('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          try { client.end(true); } catch { /* bỏ qua */ }
          reject(err || new Error('Lỗi kết nối MQTT'));
        }
      });
    });

    return client;
  }

  _bindClientEvents(client) {
    client.on('connect', () => {
      if (this.closed) return;
      this.connected = true;
      this._publishPresence(true);
      this.emit('connection', { connected: true });
    });
    client.on('reconnect', () => {
      if (this.closed) return;
      this.connected = false;
      this.emit('connection', { connected: false });
    });
    client.on('offline', () => {
      if (this.closed) return;
      this.connected = false;
      this.emit('connection', { connected: false });
    });
    client.on('close', () => {
      if (this.closed) return;
      this.connected = false;
      this.emit('connection', { connected: false });
    });
    client.on('error', (err) => {
      if (this.closed) return;
      this.emit('error', err);
    });
  }

  _startIdleWatcher() {
    clearInterval(this.idleTimer);
    const intervalMs = Math.min(5000, Math.max(100, Math.floor(this.ttlMs / 5)));
    this.idleTimer = setInterval(() => {
      if (this.closed || !this.client) return;
      if (this.nowFn() - this.lastActivityAt >= this.ttlMs) {
        this._handleLocalExpiry();
      }
    }, intervalMs);
  }

  async _handleLocalExpiry() {
    if (this.closed) return;
    const topics = this.topics;
    const client = this.client;
    const role = this.role;
    this.closed = true;
    clearInterval(this.idleTimer);
    this.idleTimer = null;
    if (client && topics) {
      try {
        await new Promise((r) => client.publish(topics.events, JSON.stringify({ type: 'room_expired', senderId: this.clientId, ts: this.nowFn() }), { qos: 1 }, () => r()));
        if (role === 0) {
          await new Promise((r) => client.publish(topics.meta, '', { qos: 1, retain: true }, () => r()));
        }
        await new Promise((r) => client.publish(topics.presence(this.clientId), '', { qos: 1, retain: true }, () => r()));
      } catch { /* bỏ qua */ }
      try { client.end(true); } catch { /* bỏ qua */ }
    }
    this.client = null;
    this.connected = false;
    this.emit('expired', { msg: 'Phòng đã tự động đóng sau 3 giờ không hoạt động' });
  }

  async createRoom({ rules } = {}) {
    this.destroy();
    this.closed = false;
    const roomRules = normalizeRoomRules(rules);

    for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
      const room = generateRoomCode(this.rng);
      const topics = roomTopics(room);
      const client = await this._connectClient(room);

      // Dò meta trong ~450ms để tránh trùng mã phòng đang hoạt động
      let collision = false;
      const probeHandler = (topic, raw) => {
        if (topic !== topics.meta) return;
        const m = parseJson(raw);
        if (m && m.status !== 'closed' && !isMetaExpired(m, this.nowFn(), this.ttlMs)) {
          collision = true;
        }
      };
      client.on('message', probeHandler);
      await new Promise((resolve, reject) => {
        client.subscribe(topics.meta, { qos: 1 }, (err) => (err ? reject(err) : resolve()));
      });
      await new Promise((r) => setTimeout(r, this.probeMs));
      client.removeListener('message', probeHandler);
      try { client.unsubscribe(topics.meta); } catch { /* bỏ qua */ }

      if (collision) {
        try { client.end(true); } catch { /* bỏ qua */ }
        continue;
      }

      // Chiếm phòng thành công
      this.client = client;
      this.room = room;
      this.topics = topics;
      this.role = 0;
      this.connected = true;
      this.opponentId = null;
      this.opponentOnline = false;
      const now = this.nowFn();
      this.lastActivityAt = now;
      this.lastMetaTouchAt = now;
      this.meta = buildMetaPayload({
        room,
        hostId: this.clientId,
        guestId: null,
        status: 'waiting',
        rules: roomRules,
        createdAt: now,
        lastActiveAt: now,
      });

      this._bindClientEvents(client);
      client.on('message', (topic, raw) => this._onMessage(topic, raw));

      await this._subscribe(topics.host, 1);
      await this._subscribe(topics.events, 1);
      await this._subscribe(topics.presenceWildcard, 1);
      await this._publishMeta(false);
      await this._publishPresence(true);
      this._startIdleWatcher();

      return {
        room,
        clientId: this.clientId,
        role: 0,
        rules: { ...this.meta.rules },
        meta: { ...this.meta },
      };
    }

    throw new Error('Không thể tạo mã phòng duy nhất, vui lòng thử lại');
  }

  async joinRoom(rawCode) {
    const room = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(room)) {
      throw new Error('Mã phòng phải gồm đúng 6 chữ số');
    }

    this.destroy();
    this.closed = false;

    const topics = roomTopics(room);
    const client = await this._connectClient(room);
    this.client = client;
    this.room = room;
    this.topics = topics;
    this.role = 1;
    this.connected = true;

    try {
      // Đăng ký inbox trước để vừa nhận retained meta vừa hỗ trợ hỏi chủ phòng (meta_req) nếu broker chậm retained
      await this._subscribe(topics.inbox(this.clientId), 1);

      const meta = await new Promise((resolve, reject) => {
        let done = false;
        const cleanup = () => {
          clearTimeout(timer);
          clearTimeout(reqTimer);
          client.removeListener('message', onMeta);
        };
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            cleanup();
            reject(new Error('Không tìm thấy phòng hoặc phòng đã đóng'));
          }
        }, this.metaTimeoutMs);

        const reqDelay = Math.min(450, Math.max(80, Math.floor(this.metaTimeoutMs / 3)));
        const reqTimer = setTimeout(() => {
          if (done || this.closed) return;
          this._publish(topics.host, {
            type: 'meta_req',
            clientId: this.clientId,
            ts: this.nowFn(),
          }, { qos: 1 });
        }, reqDelay);

        const onMeta = (topic, raw) => {
          if (done) return;
          if (topic === topics.meta) {
            done = true;
            cleanup();
            resolve(parseJson(raw));
            return;
          }
          if (topic === topics.inbox(this.clientId)) {
            const msg = parseJson(raw);
            if (msg?.type === 'meta_res' && msg.meta) {
              done = true;
              cleanup();
              resolve(msg.meta);
            }
          }
        };
        client.on('message', onMeta);
        client.subscribe(topics.meta, { qos: 1 }, (err) => {
          if (err && !done) {
            done = true;
            cleanup();
            reject(err);
          }
        });
      });

      if (!meta || meta.status === 'closed') {
        throw new Error('Phòng không tồn tại hoặc đã đóng');
      }
      if (isMetaExpired(meta, this.nowFn(), this.ttlMs)) {
        await this._publish(topics.meta, '', { qos: 1, retain: true });
        throw new Error('Phòng đã tự động đóng sau 3 giờ không hoạt động');
      }
      if (meta.hostId === this.clientId) {
        throw new Error('Bạn đang là chủ phòng này');
      }
      if (meta.guestId && meta.guestId !== this.clientId) {
        throw new Error('Phòng đã đầy (tối đa 2 người)');
      }

      this.meta = { ...meta, rules: normalizeRoomRules(meta.rules) };
      this.opponentId = meta.hostId;

      this._bindClientEvents(client);
      client.on('message', (topic, raw) => this._onMessage(topic, raw));

      // Đăng ký kênh sự kiện và hiện diện trước khi gửi join_req (inbox đã đăng ký ở trên)
      const ackPromise = new Promise((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            client.removeListener('message', onAck);
            reject(new Error('Chủ phòng không phản hồi'));
          }
        }, this.joinTimeoutMs);

        const onAck = (topic, raw) => {
          if (topic !== topics.inbox(this.clientId) || done) return;
          const msg = parseJson(raw);
          if (!msg || msg.type !== 'join_ack') return;
          done = true;
          clearTimeout(timer);
          client.removeListener('message', onAck);
          resolve(msg);
        };
        client.on('message', onAck);
      });

      await this._subscribe(topics.events, 1);
      await this._subscribe(topics.presence(meta.hostId), 1);

      await this._publishPresence(true);
      await this._publish(topics.host, {
        type: 'join_req',
        clientId: this.clientId,
        ts: this.nowFn(),
      }, { qos: 1 });

      const ack = await ackPromise;
      if (!ack.ok) {
        throw new Error(ack.msg || 'Không thể vào phòng');
      }

      const rules = normalizeRoomRules(ack.rules ?? this.meta.rules);
      this.meta.rules = rules;
      this.lastActivityAt = this.nowFn();
      this.opponentOnline = true;
      this._startIdleWatcher();

      return {
        room,
        clientId: this.clientId,
        role: 1,
        hostId: ack.hostId || meta.hostId,
        reconnect: Boolean(ack.reconnect),
        rules,
        balls: ack.balls || null,
        st: ack.st || null,
      };
    } catch (err) {
      this.destroy();
      throw err;
    }
  }

  _onMessage(topic, raw) {
    if (this.closed || !this.topics) return;
    const msg = parseJson(raw);

    // Presence (bao gồm cả LWT)
    if (topic.startsWith(`${this.topics.base}/presence/`)) {
      const cid = topic.slice(`${this.topics.base}/presence/`.length);
      if (!msg || cid === this.clientId) return;
      if (this.role === 0 && this.meta?.guestId && cid !== this.meta.guestId) return;
      if (this.role === 1 && this.opponentId && cid !== this.opponentId) return;
      this.opponentId = cid;
      this.opponentOnline = Boolean(msg.online);
      this.emit('presence', { clientId: cid, online: this.opponentOnline, ts: msg.ts });
      return;
    }

    if (!msg || !msg.type) return;

    // Meta update (theo dõi từ phía khách)
    if (topic === this.topics.meta) {
      if (this.role === 1 && msg.status === 'closed') {
        this._handleRemoteClosed(msg.hostId);
      }
      return;
    }

    // Tin nhắn gửi tới Host
    if (topic === this.topics.host && this.role === 0) {
      if (msg.type === 'meta_req') {
        if (
          msg.clientId &&
          msg.clientId !== this.clientId &&
          this.meta &&
          this.meta.status !== 'closed' &&
          !isMetaExpired(this.meta, this.nowFn(), this.ttlMs)
        ) {
          this._publish(this.topics.inbox(msg.clientId), {
            type: 'meta_res',
            meta: { ...this.meta, rules: normalizeRoomRules(this.meta.rules) },
          }, { qos: 1 });
        }
        return;
      }
      if (msg.type === 'join_req') {
        this._joinQueue = this._joinQueue.then(() => this._handleJoinReq(msg));
        return;
      }
      if (msg.type === 'rematch_req') {
        this._touchActivity(true);
        this.emit('message', msg);
        return;
      }
      if (msg.type === 'leave') {
        if (msg.clientId === this.meta?.guestId) {
          this.opponentOnline = false;
          this.emit('presence', { clientId: msg.clientId, online: false, left: true, ts: msg.ts });
          this.emit('message', msg);
        }
        return;
      }
    }

    // Sự kiện chung trong phòng
    if (topic === this.topics.events) {
      if (msg.senderId === this.clientId) return;
      if (msg.type === 'room_expired') {
        this._handleRemoteExpired();
        return;
      }
      if (msg.type === 'room_closed') {
        this._handleRemoteClosed(msg.by);
        return;
      }
      if (msg.type === 'leave') {
        this.opponentOnline = false;
        this.emit('presence', { clientId: msg.clientId, online: false, left: true, ts: msg.ts });
      }
      const isMinor = QOS0_TYPES.has(msg.type);
      this._touchActivity(!isMinor && this.role === 0);
      this.emit('message', msg);
    }
  }

  async _handleJoinReq(req) {
    if (this.closed || this.role !== 0 || !this.meta) return;
    const now = this.nowFn();
    const cid = req.clientId;
    if (!cid || cid === this.clientId) return;
    const rules = normalizeRoomRules(this.meta.rules);

    if (this.meta.status === 'closed' || isMetaExpired(this.meta, now, this.ttlMs)) {
      await this._publish(this.topics.inbox(cid), {
        type: 'join_ack',
        ok: false,
        code: 'ROOM_CLOSED',
        msg: 'Phòng đã đóng hoặc hết hạn',
      }, { qos: 1 });
      return;
    }

    if (!this.meta.guestId) {
      this.meta.guestId = cid;
      this.meta.status = 'playing';
      this.opponentId = cid;
      this.opponentOnline = true;
      this._touchActivity(true);
      await this._publish(this.topics.inbox(cid), {
        type: 'join_ack',
        ok: true,
        reconnect: false,
        room: this.room,
        role: 1,
        hostId: this.clientId,
        rules,
      }, { qos: 1 });
      this.emit('guestJoined', { guestId: cid, reconnect: false });
      return;
    }

    if (this.meta.guestId === cid) {
      this.meta.status = 'playing';
      this.opponentId = cid;
      this.opponentOnline = true;
      this._touchActivity(true);
      const snap = this.getSyncSnapshot ? this.getSyncSnapshot() : {};
      await this._publish(this.topics.inbox(cid), {
        type: 'join_ack',
        ok: true,
        reconnect: true,
        room: this.room,
        role: 1,
        hostId: this.clientId,
        rules,
        balls: snap.balls || null,
        st: snap.st || null,
      }, { qos: 1 });
      this.emit('guestJoined', { guestId: cid, reconnect: true });
      return;
    }

    await this._publish(this.topics.inbox(cid), {
      type: 'join_ack',
      ok: false,
      code: 'ROOM_FULL',
      msg: 'Phòng đã đầy (tối đa 2 người)',
    }, { qos: 1 });
  }

  _handleRemoteClosed(by) {
    if (this.closed) return;
    this.destroy();
    this.emit('closed', { by, msg: 'Chủ phòng đã đóng phòng' });
  }

  _handleRemoteExpired() {
    if (this.closed) return;
    this.destroy();
    this.emit('expired', { msg: 'Phòng đã tự động đóng sau 3 giờ không hoạt động' });
  }

  sendEvent(type, data = {}) {
    if (!this.client || this.closed || !this.topics) return Promise.resolve();
    const qos = QOS0_TYPES.has(type) ? 0 : 1;
    this._touchActivity(qos === 1);
    return this._publish(this.topics.events, {
      type,
      ...data,
      senderId: this.clientId,
      ts: this.nowFn(),
    }, { qos });
  }

  sendAim(data) { return this.sendEvent('aim', data); }
  sendPlacePreview(data) { return this.sendEvent('place_preview', data); }
  sendPlaceConfirm(data) { return this.sendEvent('place_confirm', data); }
  sendShot(data) { return this.sendEvent('shot', data); }
  sendShotResult(data) { return this.sendEvent('shot_result', data); }

  sendMatchStart(data = {}) {
    const rules = normalizeRoomRules(data?.rules ?? this.meta?.rules);
    return this.sendEvent('match_start', { ...data, rules });
  }

  sendChat(rawText) {
    const text = String(rawText ?? '').trim().slice(0, 200).trim();
    if (!text) return Promise.reject(new Error('Tin nhắn không được để trống'));
    return this.sendEvent('chat', { text });
  }

  sendEmoji(rawEmoji) {
    const emoji = String(rawEmoji ?? '').trim();
    if (!emoji || emoji.length > 8) return Promise.reject(new Error('Biểu cảm không hợp lệ'));
    return this.sendEvent('emoji', { emoji });
  }

  sendRematchReq(data = {}) {
    if (!this.client || this.closed || !this.topics) return Promise.resolve();
    this._touchActivity(true);
    if (this.role === 1) {
      return this._publish(this.topics.host, {
        type: 'rematch_req',
        clientId: this.clientId,
        ...data,
        ts: this.nowFn(),
      }, { qos: 1 });
    }
    return this.sendEvent('rematch_req', data);
  }

  async leaveRoom() {
    if (this.closed || !this.client || !this.topics) {
      this.destroy();
      return;
    }
    const client = this.client;
    const topics = this.topics;
    const role = this.role;
    this.closed = true;
    clearInterval(this.idleTimer);
    this.idleTimer = null;

    try {
      if (role === 0) {
        if (this.meta) this.meta.status = 'closed';
        await new Promise((r) => client.publish(topics.events, JSON.stringify({ type: 'room_closed', by: this.clientId, senderId: this.clientId, ts: this.nowFn() }), { qos: 1 }, () => r()));
        await new Promise((r) => client.publish(topics.meta, '', { qos: 1, retain: true }, () => r()));
      } else {
        const leavePayload = JSON.stringify({ type: 'leave', clientId: this.clientId, senderId: this.clientId, ts: this.nowFn() });
        await new Promise((r) => client.publish(topics.host, leavePayload, { qos: 1 }, () => r()));
        await new Promise((r) => client.publish(topics.events, leavePayload, { qos: 1 }, () => r()));
      }
      await new Promise((r) => client.publish(topics.presence(this.clientId), '', { qos: 1, retain: true }, () => r()));
    } catch { /* bỏ qua */ }

    try { client.end(false); } catch { /* bỏ qua */ }
    this.client = null;
    this.connected = false;
    this.opponentOnline = false;
  }

  destroy() {
    this.closed = true;
    clearInterval(this.idleTimer);
    this.idleTimer = null;
    if (this.client) {
      try { this.client.end(true); } catch { /* bỏ qua */ }
      this.client = null;
    }
    this.connected = false;
    this.opponentOnline = false;
  }
}
