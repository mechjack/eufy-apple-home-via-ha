// Patches the built dist/index.js of @mega-yfue/eufy-sdk 0.5.0 — Copyright mega-yfue and contributors,
// licensed under the Apache License 2.0 (see LICENSE.eufy-sdk.Apache-2.0 in this folder). This file states and
// applies modifications to that work; each change is labelled below (A–D, v4, v5).
// Local fix patch for @mega-yfue/eufy-sdk 0.5.0 (bundled in eufy-sdk bridge add-on 0.8.2 / bridge 0.7.2).
// Applied at image build time; every replacement must match exactly once or the build fails.
//
// A) Level-2 key (E330 lock / E340 doorbell, "level-2 key derivation failed"): the SDK only tries the
//    cipher's RSA key when the cloud returns NO ECC key. These stations' cipher carries both and the ECC
//    unwrap fails, so fall back to RSA when ECC does not unwrap GATEWAYINFO.
// B) ff09 over MQTT (C30 T85D0C / C33 T85L0, eufy-sdk #456/#257): several broker instances grant
//    SUBSCRIBE but only one routes to the device, and the C30 listens on topic pn "T85D0" (model letter
//    suffix stripped), not "T85D0C". Verified live 2026-11-01: C30 lock+unlock physically, C33 acked,
//    via one specific broker instance. Sweep instances × topic variants until the device acks on /res, remember the
//    winner per device in /data/ff09-routes.json (add-on persistent volume), and try it first next time. A command the device
//    never acknowledges now FAILS instead of reporting success.
// C) Other ff09 MQTT calls (auto-lock settings) reuse the remembered instance for the device.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
let src = readFileSync(file, "utf8");

function replaceOnce(label, from, to) {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`patch anchor "${label}" matched ${n} times (expected 1) — wrong SDK version?`);
  src = src.replace(from, () => to);
  console.log(`[patch] applied: ${label}`);
}

// ── A: RSA fallback when the ECC unwrap fails ──
replaceOnce(
  "A1 rsa key always available",
  `        const rsaPrivKey = eccPrivHex ? void 0 : keys?.rsa;`,
  `        const rsaPrivKey = keys?.rsa;`,
);
replaceOnce(
  "A2 ecc then rsa derivation",
  `        const key = eccPrivHex ? deriveLevel2KeyFromGatewayInfo(gwPayload, eccPrivHex) : deriveLevel2KeyFromRsaGatewayInfo(gwPayload, rsaPrivKey);
        if (!key) {`,
  `        let key = eccPrivHex ? deriveLevel2KeyFromGatewayInfo(gwPayload, eccPrivHex) : void 0;
        let viaRsa = false;
        if (!key && rsaPrivKey) {
          key = deriveLevel2KeyFromRsaGatewayInfo(gwPayload, rsaPrivKey);
          viaRsa = !!key;
          console.log(\`[patch] \${this.cfg.stationSn} cipher_id \${cipherId}: \${eccPrivHex ? "ECC unwrap failed, " : ""}RSA unwrap \${key ? "OK ✔" : "failed"}\`);
        } else if (!key && eccPrivHex) {
          console.log(\`[patch] \${this.cfg.stationSn} cipher_id \${cipherId}: ECC unwrap failed and the cloud gave no RSA key\`);
        }
        if (!key) {`,
);
replaceOnce(
  "A3 branch on the key that worked",
  `        if (eccPrivHex) {
          this.setLevel2Key(key);`,
  `        if (!viaRsa) {
          this.setLevel2Key(key);`,
);

// ── C: ensureSecurityMqttFor prefers the remembered instance for the device ──
replaceOnce(
  "C1 ensureSecurityMqttFor remembered instance",
  `    const winner = results.find((res) => res.granted);
    if (!winner) {
      throw new Error(\`ensureSecurityMqttFor(\${dev.sn}): no broker instance currently holds this device's session (probed`,
  `    const remembered = this.patchRoutes().get(dev.sn)?.ip;
    const winner = (remembered && results.find((res) => res.granted && res.ip === remembered)) || results.find((res) => res.granted);
    if (!winner) {
      throw new Error(\`ensureSecurityMqttFor(\${dev.sn}): no broker instance currently holds this device's session (probed`,
);
replaceOnce(
  "C2 ensureSecurityMqttFor probes all instances when a route is remembered",
  `      stopOnFirstGrant: true,`,
  `      stopOnFirstGrant: !this.patchRoutes().get(dev.sn),`,
);

// ── B: dispatchFf09Actuate → remembered route first, then sweep ──
replaceOnce(
  "B1 dispatchFf09Actuate uses the sweep",
  `      shortUserId: cmd.shortUserId
    });
    const { mqtt, instanceIp } = await this.ensureSecurityMqttFor(dev);
    try {
      await mqtt.subscribeDevice(dev);`,
  `      shortUserId: cmd.shortUserId
    });
    if (process.env.PATCH_FF09_SWEEP !== "0") {
      await this.patchFf09Actuate(dev, sn, cmd, trans);
      return;
    }
    const { mqtt, instanceIp } = await this.ensureSecurityMqttFor(dev);
    try {
      await mqtt.subscribeDevice(dev);`,
);
replaceOnce(
  "B2 add route memory + sweep",
  `  async dispatchFf09Actuate(sn, cmd) {`,
  `  patchRoutes() {
    if (!this._patchRoutes) {
      this._patchRoutes = new Map();
      try {
        const saved = JSON.parse(readFileSyncPatch(PATCH_ROUTES_FILE, "utf8"));
        for (const [sn, r] of Object.entries(saved)) this._patchRoutes.set(sn, r);
        console.log(\`[patch] loaded \${this._patchRoutes.size} remembered ff09 route(s)\`);
      } catch {}
    }
    return this._patchRoutes;
  }
  patchRemember(sn, route) {
    this.patchRoutes().set(sn, route);
    try {
      writeFileSyncPatch(PATCH_ROUTES_FILE, JSON.stringify(Object.fromEntries(this.patchRoutes()), null, 1));
    } catch (e) {
      console.log(\`[patch] could not save ff09 routes: \${e?.message ?? e}\`);
    }
  }
  async patchFf09Try(dev, sn, cmd, trans, creds, clientIdFor, ip, pn) {
    const m = new SecureMqtt({ credentials: creds, clientId: clientIdFor(), instanceIp: ip, reconnectPeriod: 0, logger: this.deps.logger });
    m.on("error", (e) => console.log(\`[patch] ff09 \${sn} \${ip} mqtt error: \${e?.message ?? e}\`));
    try {
      await m.connect();
      await m.subscribeDevice({ ...dev, model: pn });
      const ackPromise = this.waitForMqttMessage(m, (msg) => msg.topic?.endsWith(\`/\${sn}/res\`) ? true : void 0, _MqttCommandRouter.FF09_ACK_TIMEOUT_MS);
      const envelope = buildFf09MqttEnvelope({ trans, clientId: m.id, accountId: cmd.adminUserId, deviceSn: sn });
      await m.publish(ff09MqttTopic(pn, sn), envelope, { qos: 1 });
      const acked = await ackPromise ?? false;
      console.log(\`[patch] ff09 \${sn} engage=\${cmd.engage} via \${ip} topic-pn=\${pn}: \${acked ? "ACKED ✔" : "no /res"}\`);
      return acked;
    } catch (e) {
      console.log(\`[patch] ff09 \${sn} via \${ip} topic-pn=\${pn} failed: \${e?.message ?? e}\`);
      return "error";
    } finally {
      await m.disconnect().catch(() => {});
    }
  }
  // v4 (2026-11-26): one lock command at a time — concurrent commands opened same-second MQTT
  // connections with identical client IDs and AWS IoT dropped the older one ("Connection closed").
  patchFf09Actuate(dev, sn, cmd, trans) {
    const run = () => this.patchFf09ActuateInner(dev, sn, cmd, trans);
    const p = (this._patchQueue ?? Promise.resolve()).then(run, run);
    this._patchQueue = p.catch(() => {});
    return p;
  }
  patchNextTs() {
    const now = Math.floor(Date.now() / 1e3);
    this._patchLastTs = Math.max(now, (this._patchLastTs ?? 0) + 1);
    return this._patchLastTs;
  }
  async patchFf09ActuateInner(dev, sn, cmd, trans) {
    const creds = await this.deps.mega.getUserMqttInfo("eufy_security");
    const mqttUuid = mqttUuidFrom(this.deps.mega.openudid);
    // v4: unique, increasing timestamp per connection (same app-shaped format)
    const clientIdFor = () => buildAppShapedClientId({ appName: "eufy_security", uid: creds.user_id ?? "", mqttUuid, timestamp: this.patchNextTs() });
    // v5: base model topic first (T85D0 before T85D0C) — that is what every lock here answers on
    const models = [...new Set([dev.model.replace(/[A-Z]+$/, ""), dev.model].filter(Boolean))];
    const known = this.patchRoutes().get(sn);
    let knownResult = null;
    if (known) {
      knownResult = await this.patchFf09Try(dev, sn, cmd, trans, creds, clientIdFor, known.ip, known.pn);
      if (knownResult === "error") {
        console.log(\`[patch] ff09 \${sn}: remembered route \${known.ip}/\${known.pn} connection error — retrying it once\`);
        knownResult = await this.patchFf09Try(dev, sn, cmd, trans, creds, clientIdFor, known.ip, known.pn);
      }
      if (knownResult === true) {
        this.deps.onCommandAck({ sn, kind: "ff09-actuate", acked: true, instanceIp: known.ip });
        return;
      }
      console.log(\`[patch] ff09 \${sn}: remembered route \${known.ip}/\${known.pn} did not ack — re-sweeping\`);
    }
    const results = await discoverReachableInstance({
      hostname: creds.endpoint_addr,
      port: creds.endpoint_port,
      certificate_pem: creds.certificate_pem,
      private_key: creds.private_key,
      aws_root_ca1_pem: creds.aws_root_ca1_pem
    }, {
      clientIdFor,
      topic: secureTopic(dev, "res"),
      candidateIps: _MqttCommandRouter.KNOWN_AIOT_BROKER_IPS,
      stopOnFirstGrant: false,
      perAttemptTimeoutMs: 8e3
    });
    // v5: try the broker instance other locks already answer on first
    const usual = [...this.patchRoutes().values()].map((r) => r.ip);
    const rank = (ip) => -usual.filter((u) => u === ip).length;
    const granted = results.filter((r) => r.granted).map((r) => r.ip).sort((a, b) => rank(a) - rank(b));
    console.log(\`[patch] ff09 \${sn} (\${dev.model}) granted instances: \${granted.join(" ") || "none"}\`);
    for (const ip of granted) {
      for (const pn of models) {
        // v4: only skip the remembered route if it answered the connection but not the command
        if (known && ip === known.ip && pn === known.pn && knownResult === false) continue;
        if ((await this.patchFf09Try(dev, sn, cmd, trans, creds, clientIdFor, ip, pn)) === true) {
          this.patchRemember(sn, { ip, pn, at: new Date().toISOString() });
          console.log(\`[patch] ff09 \${sn}: remembered route \${ip}/\${pn}\`);
          this.deps.onCommandAck({ sn, kind: "ff09-actuate", acked: true, instanceIp: ip });
          return;
        }
      }
    }
    this.deps.onCommandAck({ sn, kind: "ff09-actuate", acked: false, instanceIp: granted[0] ?? "none" });
    throw new Error(\`ff09 \${sn}: the lock did not acknowledge on any broker instance (\${granted.length} granted) or topic (\${models.join("/")})\`);
  }
  async dispatchFf09Actuate(sn, cmd) {`,
);

// fs helpers for the route memory (the bundle is ESM; import at the top of the module)
replaceOnce(
  "B3 fs import",
  `var __defProp = Object.defineProperty;`,
  `import { readFileSync as readFileSyncPatch, writeFileSync as writeFileSyncPatch, existsSync as existsSyncPatch } from "node:fs";
// v5: keep remembered lock routes in the add-on's persistent /data volume (was /app/data, lost on every restart)
const PATCH_ROUTES_FILE = existsSyncPatch("/data") ? "/data/ff09-routes.json" : "/app/data/ff09-routes.json";
var __defProp = Object.defineProperty;`,
);

// ── D: P2P-routed locks (E330 T8531) fall back to the ff09 MQTT route when P2P fails ──
// The ff09 frame is transport-neutral; when the P2P level-2 key cannot be negotiated (eufy-sdk #562) the
// same command can still reach the lock over secure MQTT. Once MQTT works, the route is remembered and
// used first, skipping the ~30 s P2P key timeout.
replaceOnce(
  "D1 ff09 P2P→MQTT fallback",
  `      const dev = this.registry.require(sn);
      if (P2PCommandRouter.claimsDevice(dev))
        return this.p2p.dispatchCommand(sn, cmd);`,
  `      const dev = this.registry.require(sn);
      if (P2PCommandRouter.claimsDevice(dev) && cmd.kind === "ff09-actuate" && process.env.PATCH_FF09_SWEEP !== "0") {
        if (this.mqtt.patchRoutes().get(sn))
          return this.mqtt.dispatchCommand(sn, cmd);
        return this.p2p.dispatchCommand(sn, cmd).catch((e) => {
          console.log(\`[patch] \${sn}: P2P ff09 failed (\${e?.message ?? e}) — trying the MQTT route\`);
          return this.mqtt.dispatchCommand(sn, cmd);
        });
      }
      if (P2PCommandRouter.claimsDevice(dev))
        return this.p2p.dispatchCommand(sn, cmd);`,
);

writeFileSync(file, src);
console.log("[patch] all replacements applied OK");
