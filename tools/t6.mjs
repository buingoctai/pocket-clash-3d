import assert from 'node:assert/strict';
import {
  DEFAULT_BROKER,
  DEFAULT_TTL_MS,
  META_TOUCH_THROTTLE_MS,
  RoomNet,
  normalizeRoomCode,
  isValidRoomCode,
  formatRoomCode,
  generateRoomCode,
  roomTopics,
  resolveBrokerUrl,
  resolveTtlMs,
  getOrCreateClientId,
  isMetaExpired,
  serializeBalls,
  deserializeBalls,
  serializeState,
  deserializeState,
} from '../src/net.js';
import { rackBalls } from '../src/training.js';
import { newMatchState, evaluateShot, applyResult } from '../src/rules.js';
import { World, applyShot, runUntilStill, cloneBalls } from '../src/physics.js';

// ----------------------------------------------------------------- Mock MQTT 5.0 Broker
class MockBroker {
  constructor() {
    this.retained = new Map(); // topic -> { payload, properties }
    this.clients = new Set();
  }
  matchTopic(filter, topic) {
    if (filter === topic) return true;
    const fp = filter.split('/'), tp = topic.split('/');
    if (fp.length !== tp.length) return false;
    return fp.every((seg, i) => seg === '+' || seg === tp[i]);
  }
  connect(url, opts = {}) {
    const c = new MockClient(this, url, opts);
    this.clients.add(c);
    queueMicrotask(() => {
      if (!c.ended) c._emit('connect');
    });
    return c;
  }
  publish(sender, topic, payload, opts = {}) {
    const buf = typeof payload === 'string' ? payload : String(payload);
    if (opts.retain) {
      if (buf === '') this.retained.delete(topic);
      else this.retained.set(topic, { payload: buf, properties: opts.properties || {} });
    }
    if (buf === '' && opts.retain) return; // xóa retained không phát payload rỗng giả
    for (const c of this.clients) {
      if (c.ended) continue;
      for (const sub of c.subs) {
        if (this.matchTopic(sub, topic)) {
          queueMicrotask(() => {
            if (!c.ended) c._emit('message', topic, buf);
          });
          break;
        }
      }
    }
  }
  subscribe(client, topic) {
    client.subs.add(topic);
    for (const [t, rec] of this.retained.entries()) {
      if (this.matchTopic(topic, t)) {
        queueMicrotask(() => {
          if (!client.ended) client._emit('message', t, rec.payload);
        });
      }
    }
  }
}

class MockClient {
  constructor(broker, url, opts) {
    this.broker = broker;
    this.url = url;
    this.opts = opts;
    this.subs = new Set();
    this.listeners = new Map();
    this.ended = false;
  }
  on(ev, fn) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev).add(fn);
    return this;
  }
  once(ev, fn) {
    const wrap = (...a) => { this.removeListener(ev, wrap); fn(...a); };
    return this.on(ev, wrap);
  }
  removeListener(ev, fn) {
    this.listeners.get(ev)?.delete(fn);
    return this;
  }
  _emit(ev, ...args) {
    const set = this.listeners.get(ev);
    if (!set) return;
    for (const fn of [...set]) fn(...args);
  }
  subscribe(topic, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    this.broker.subscribe(this, topic);
    if (cb) queueMicrotask(() => cb(null));
  }
  unsubscribe(topic) { this.subs.delete(topic); }
  publish(topic, payload, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    this.broker.publish(this, topic, payload, opts);
    if (cb) queueMicrotask(() => cb(null));
  }
  end() {
    this.ended = true;
    this.broker.clients.delete(this);
  }
  simulateCrash() {
    this.ended = true;
    this.broker.clients.delete(this);
    if (this.opts.will) {
      const w = this.opts.will;
      this.broker.publish(this, w.topic, w.payload, { qos: w.qos, retain: w.retain, properties: w.properties });
    }
  }
}

// ----------------------------------------------------------------- 1. Unit tests
{
  assert.equal(DEFAULT_BROKER, 'wss://broker.hivemq.com:8884/mqtt');
  assert.equal(DEFAULT_TTL_MS, 10800000);
  assert.equal(normalizeRoomCode('482 913abc'), '482913');
  assert.equal(formatRoomCode('482913'), '482 913');
  assert.equal(isValidRoomCode('100000'), true);
  assert.equal(isValidRoomCode('999999'), true);
  assert.equal(isValidRoomCode('12345'), false);
  assert.equal(isValidRoomCode('12345a'), false);

  for (let i = 0; i < 100; i++) {
    const c = generateRoomCode();
    assert.ok(isValidRoomCode(c) && Number(c) >= 100000 && Number(c) <= 999999);
  }

  assert.equal(resolveBrokerUrl(''), DEFAULT_BROKER);
  assert.equal(resolveBrokerUrl('?broker=wss://broker.emqx.io:8084/mqtt'), 'wss://broker.emqx.io:8084/mqtt');
  assert.equal(resolveTtlMs(''), DEFAULT_TTL_MS);
  assert.equal(resolveTtlMs('?ttlMs=2500'), 2500);

  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const id1 = getOrCreateClientId(store);
  const id2 = getOrCreateClientId(store);
  assert.equal(id1, id2);
  assert.ok(id1.startsWith('p_'));

  const t0 = 1_000_000;
  assert.equal(isMetaExpired({ lastActiveAt: t0 }, t0 + DEFAULT_TTL_MS - 1, DEFAULT_TTL_MS), false);
  assert.equal(isMetaExpired({ lastActiveAt: t0 }, t0 + DEFAULT_TTL_MS, DEFAULT_TTL_MS), true);
  assert.equal(isMetaExpired(null, t0, DEFAULT_TTL_MS), true);

  // Serialization roundtrip
  const balls = rackBalls(() => 0.42);
  const st = newMatchState();
  const w = new World(cloneBalls(balls));
  applyShot(w, { angle: 0.02, power: 0.85, a: 0.1, b: 0.2, elev: 0 });
  runUntilStill(w, 20);
  const res = evaluateShot(w.log, st, balls);
  applyResult(st, res);

  const serB = serializeBalls(w.balls);
  const deB = deserializeBalls(serB);
  assert.equal(deB.length, 16);
  assert.deepEqual(deB[0], w.balls[0]);
  assert.deepEqual(deB[8], w.balls[8]);

  const serS = serializeState(st);
  const deS = deserializeState(serS);
  assert.deepEqual(deS, st);
  console.log('t6 unit checks: OK');
}

// ----------------------------------------------------------------- 2. Collision retry + MQTT 5 options + Max 2 Players + Reconnect + LWT + TTL + meta_req fallback
async function runMockIntegration() {
  const broker = new MockBroker();
  const mqttConnect = (u, o) => broker.connect(u, o);
  let now = 1_700_000_000_000;
  const nowFn = () => now;

  // Pre-seed collision on first code (0.0 -> '100000'), free on second (0.5 -> '550000')
  const rngVals = [0.0, 0.5];
  const host = new RoomNet({
    mqttConnect,
    probeMs: 30,
    nowFn,
    clientId: 'host_1',
    rng: () => rngVals.shift() ?? 0.5,
  });
  broker.retained.set(roomTopics('100000').meta, {
    payload: JSON.stringify({ v: 1, room: '100000', hostId: 'other', guestId: null, status: 'waiting', createdAt: now, lastActiveAt: now }),
    properties: { messageExpiryInterval: 10800 },
  });

  const created = await host.createRoom();
  assert.equal(created.room, '550000');
  assert.equal(host.client.opts.protocolVersion, 5);
  assert.equal(host.client.opts.clean, true);
  assert.equal(host.client.opts.reconnectPeriod, 2000);
  assert.equal(host.client.opts.connectTimeout, 8000);
  assert.equal(host.client.opts.will.topic, roomTopics('550000').presence('host_1'));

  const retainedMeta = broker.retained.get(roomTopics('550000').meta);
  assert.ok(retainedMeta);
  assert.equal(retainedMeta.properties.messageExpiryInterval, 10800);

  // Guest 1 joins
  let guestJoinedCount = 0;
  host.on('guestJoined', () => { guestJoinedCount++; });
  const guest1 = new RoomNet({ mqttConnect, nowFn, clientId: 'guest_1' });
  const joined1 = await guest1.joinRoom('550 000');
  assert.equal(joined1.room, '550000');
  assert.equal(joined1.role, 1);
  assert.equal(joined1.reconnect, false);
  assert.equal(guestJoinedCount, 1);

  // Guest 2 rejected by pre-check
  const guest2 = new RoomNet({ mqttConnect, nowFn, clientId: 'guest_2' });
  await assert.rejects(() => guest2.joinRoom('550000'), /tối đa 2 người/);

  // Guest 3 races directly on host topic -> rejected by host authoritative guard
  let rejectAck = null;
  const raceClient = broker.connect(DEFAULT_BROKER, { protocolVersion: 5 });
  raceClient.subscribe(roomTopics('550000').inbox('guest_3'), { qos: 1 });
  raceClient.on('message', (t, raw) => {
    if (t === roomTopics('550000').inbox('guest_3')) rejectAck = JSON.parse(raw);
  });
  raceClient.publish(roomTopics('550000').host, JSON.stringify({ type: 'join_req', clientId: 'guest_3', ts: now }), { qos: 1 });
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(rejectAck && rejectAck.ok === false && rejectAck.code === 'ROOM_FULL');
  raceClient.end();

  // Guest 1 disconnects unexpectedly -> LWT fires -> Host sees opponentOnline = false
  let hostPresenceOff = false;
  host.on('presence', (p) => { if (!p.online) hostPresenceOff = true; });
  guest1.client.simulateCrash();
  guest1.destroy();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(hostPresenceOff, true);
  assert.equal(host.opponentOnline, false);

  // Guest 1 reconnects with same clientId -> receives { balls, st } snapshot
  const snapBalls = serializeBalls(rackBalls());
  const snapSt = serializeState(newMatchState());
  snapSt.current = 1;
  host.setSnapshotProvider(() => ({ balls: snapBalls, st: snapSt }));
  const guest1Re = new RoomNet({ mqttConnect, nowFn, clientId: 'guest_1' });
  const rejoined = await guest1Re.joinRoom('550000');
  assert.equal(rejoined.reconnect, true);
  assert.equal(rejoined.st.current, 1);
  assert.equal(rejoined.balls.length, 16);

  // Aim throttling (30s) vs shot immediate meta update
  const metaT1 = JSON.parse(broker.retained.get(roomTopics('550000').meta).payload).lastActiveAt;
  now += 1000;
  await host.sendAim({ angle: 0.5, power: 0.2, a: 0, b: 0, elev: 0 });
  const metaT2 = JSON.parse(broker.retained.get(roomTopics('550000').meta).payload).lastActiveAt;
  assert.equal(metaT2, metaT1); // throttled under 30s
  now += META_TOUCH_THROTTLE_MS;
  await host.sendAim({ angle: 0.6, power: 0.2, a: 0, b: 0, elev: 0 });
  const metaT3 = JSON.parse(broker.retained.get(roomTopics('550000').meta).payload).lastActiveAt;
  assert.equal(metaT3, now);

  // Active meta_req fallback when broker fails to deliver retained meta
  const hostNoRet = new RoomNet({ mqttConnect, probeMs: 20, nowFn, clientId: 'host_nr', rng: () => 0.7 });
  const createdNr = await hostNoRet.createRoom();
  broker.retained.delete(roomTopics(createdNr.room).meta);
  const guestNoRet = new RoomNet({ mqttConnect, nowFn, clientId: 'guest_nr', metaTimeoutMs: 600 });
  const joinedNr = await guestNoRet.joinRoom(createdNr.room);
  assert.equal(joinedNr.room, createdNr.room);
  assert.equal(joinedNr.role, 1);
  hostNoRet.destroy();
  guestNoRet.destroy();

  // 3h TTL expiry watcher test using short ttlMs
  let hostExpired = false, guestExpired = false;
  host.on('expired', () => { hostExpired = true; });
  guest1Re.on('expired', () => { guestExpired = true; });
  host.setTtlMs(200);
  now += 250;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(hostExpired, true);
  assert.equal(guestExpired, true);
  assert.equal(broker.retained.has(roomTopics('550000').meta), false);

  // Expired retained meta rejected on join & cleared
  const expRoom = '777888';
  broker.retained.set(roomTopics(expRoom).meta, {
    payload: JSON.stringify({ v: 1, room: expRoom, hostId: 'h_old', guestId: null, status: 'waiting', createdAt: 1000, lastActiveAt: 1000 }),
    properties: {},
  });
  const guestExp = new RoomNet({ mqttConnect, nowFn, clientId: 'g_exp' });
  await assert.rejects(() => guestExp.joinRoom(expRoom), /3 giờ|hết hạn/);
  assert.equal(broker.retained.has(roomTopics(expRoom).meta), false);

  host.destroy();
  guest1Re.destroy();
  guest2.destroy();
  guestExp.destroy();
  console.log('t6 mock integration checks: OK');
}

// ----------------------------------------------------------------- 3. Live MQTT 5.0 over WSS test (DEFAULT_BROKER)
function encodeVarInt(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 128;
    out.push(b);
  } while (n > 0);
  return Buffer.from(out);
}
function encodeStr(s) {
  const b = Buffer.from(s, 'utf8');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length, 0);
  return Buffer.concat([len, b]);
}
function pktConnect5(clientId) {
  const vh = Buffer.concat([
    encodeStr('MQTT'),
    Buffer.from([5, 0x02, 0, 30, 0]), // v5, clean start, keepalive 30s, 0 prop len
  ]);
  const pl = encodeStr(clientId);
  const rem = Buffer.concat([vh, pl]);
  return Buffer.concat([Buffer.from([0x10]), encodeVarInt(rem.length), rem]);
}
function pktSubscribe5(pid, topic) {
  const vh = Buffer.alloc(3);
  vh.writeUInt16BE(pid, 0);
  vh[2] = 0; // prop len 0
  const pl = Buffer.concat([encodeStr(topic), Buffer.from([0x01])]); // QoS 1
  const rem = Buffer.concat([vh, pl]);
  return Buffer.concat([Buffer.from([0x82]), encodeVarInt(rem.length), rem]);
}
function pktPublish5(topic, body, { retain = false, qos = 1, pid = 1, expirySec = 0 } = {}) {
  const flags = (qos << 1) | (retain ? 1 : 0);
  const props = expirySec > 0
    ? Buffer.from([5, 0x02, (expirySec >>> 24) & 255, (expirySec >>> 16) & 255, (expirySec >>> 8) & 255, expirySec & 255])
    : Buffer.from([0]);
  const parts = [encodeStr(topic)];
  if (qos > 0) {
    const pb = Buffer.alloc(2);
    pb.writeUInt16BE(pid, 0);
    parts.push(pb);
  }
  parts.push(props, Buffer.from(body, 'utf8'));
  const rem = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x30 | flags]), encodeVarInt(rem.length), rem]);
}

function connectRawMqtt5(url, clientId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, 'mqtt');
    ws.binaryType = 'arraybuffer';
    const handlers = [];
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('Live MQTT timeout')); }, 7000);
    ws.onopen = () => ws.send(pktConnect5(clientId));
    ws.onerror = (e) => { clearTimeout(timer); reject(e.error || new Error('WS error')); };
    ws.onmessage = (ev) => {
      const buf = Buffer.from(ev.data);
      const type = buf[0] >> 4;
      if (type === 2) { // CONNACK
        clearTimeout(timer);
        resolve({
          ws,
          send: (b) => ws.send(b),
          onPacket: (fn) => handlers.push(fn),
          close: () => new Promise((r) => {
            if (ws.readyState >= 2) { r(); return; }
            const done = setTimeout(r, 1000);
            ws.onclose = () => { clearTimeout(done); r(); };
            try { ws.send(Buffer.from([0xe0, 0x00])); ws.close(); } catch { clearTimeout(done); r(); }
          }),
        });
      } else {
        for (const h of handlers) h(type, buf);
      }
    };
  });
}

async function runLiveBrokerCheck() {
  if (process.env.SKIP_LIVE_MQTT === '1' || process.argv.includes('--offline')) {
    console.log('t6 live broker check skipped (offline mode)');
    return;
  }

  const expirySec = Math.ceil(DEFAULT_TTL_MS / 1000); // 10800s (3h TTL)
  assert.equal(expirySec, 10800);

  const room = `99${String(Date.now()).slice(-4)}`;
  const metaTopic = roomTopics(room).meta;
  let hostWs, guestWs;
  try {
    hostWs = await connectRawMqtt5(DEFAULT_BROKER, `t6_h_${Date.now()}`);
    guestWs = await connectRawMqtt5(DEFAULT_BROKER, `t6_g_${Date.now()}`);

    const metaBody = JSON.stringify({ v: 1, room, hostId: 't6h', guestId: null, status: 'waiting', createdAt: Date.now(), lastActiveAt: Date.now() });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Did not receive PUBACK for retained meta')), 5000);
      hostWs.onPacket((type) => {
        if (type === 4) { // PUBACK
          clearTimeout(t);
          resolve();
        }
      });
      hostWs.send(pktPublish5(metaTopic, metaBody, { retain: true, qos: 1, pid: 1, expirySec }));
    });

    const got = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Did not receive retained meta from ${DEFAULT_BROKER}`)), 5000);
      guestWs.onPacket((type, buf) => {
        if (type === 3 && buf.toString('utf8').includes(`"room":"${room}"`)) {
          clearTimeout(t);
          resolve(true);
        }
      });
      guestWs.send(pktSubscribe5(2, metaTopic));
    });
    assert.equal(got, true);

    console.log(`t6 live broker (${DEFAULT_BROKER}) MQTT 5.0 check (expiry ${expirySec}s): OK`);
  } finally {
    if (hostWs) {
      try {
        hostWs.send(pktPublish5(metaTopic, '', { retain: true, qos: 1, pid: 3 }));
        await new Promise((r) => setTimeout(r, 200));
      } catch { /* bỏ qua */ }
    }
    await Promise.all([hostWs?.close(), guestWs?.close()]);
  }
}

await runMockIntegration();
await runLiveBrokerCheck();
