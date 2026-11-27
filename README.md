# Eufy locks & doorbells with no HomeKit/Matter → Apple Home, via Home Assistant (reliably)

Many Eufy devices — e.g. the **Smart Lock C30 / C33**, **Video Smart Lock E330** and **Video Doorbell E340** — have no
HomeKit and no Matter support, so they can't be added to Apple Home directly. This repo documents a working, reliable way
to get them into the Apple **Home** app using **Home Assistant** as the bridge, plus the fixes that made lock control
fast and trustworthy.

It stands entirely on the work of the **[eufy-sdk project by mega-yfue and contributors](#credits)** — please read the
credits and star their repos.

> **Status:** running daily on one install since Nov 2026 (2× C30, 1× C33, 1× E330, 1× E340 battery doorbell, no
> HomeBase; HA OS). **Tested versions:** eufy-sdk bridge add-on **0.8.2** (ha-eufy-sdk-addon) with **eufy-sdk 0.5.0**,
> integration **ha-eufy-sdk 0.7.0** — the local patches match exactly these; newer releases may already include fixes.
> Best-effort documentation — no support promised, but [contributions are very welcome](#call-for-collaboration).
> 💬 Questions & discussion: [HA Community thread](https://community.home-assistant.io/t/eufy-locks-doorbells-with-no-homekit-matter-apple-home-via-home-assistant-c30-c33-e330-e340-guide-fixes/1036927).

## Is this for you?

- ✅ Your Eufy device has **no HomeKit/Matter**, and you run Home Assistant (or are willing to).
- 🛒 **Buying new?** Several newer Eufy locks (e.g. E30, E31, C34) support **Matter** and pair with Apple Home natively —
  no bridge needed.
- 📹 **Need HomeKit Secure Video** for a Eufy camera? This route can't do that (HA's HomeKit Bridge doesn't support HKSV).
  Look at the Homebridge [eufy-security plugin](https://github.com/homebridge-plugins/homebridge-eufy-security) (its new
  v5 lists HKSV; check its current status).

## How it fits together

```
Eufy cloud / devices ──► eufy-sdk bridge (HA add-on) ──► ha-eufy-sdk integration (HACS) ──► HA HomeKit Bridge ──► Apple Home
```

| Piece | Project | Role |
|---|---|---|
| Bridge add-on | [mega-yfue/ha-eufy-sdk-addon](https://github.com/mega-yfue/ha-eufy-sdk-addon) running [ha-eufy-sdk-bridge](https://github.com/mega-yfue/ha-eufy-sdk-bridge) | Logs in to Eufy, talks to devices (cloud MQTT + P2P), local API + RTSP |
| SDK | [mega-yfue/eufy-sdk](https://github.com/mega-yfue/eufy-sdk) | The device protocol library inside the bridge |
| Integration | [mega-yfue/ha-eufy-sdk](https://github.com/mega-yfue/ha-eufy-sdk) (HACS) | HA entities: `lock.*`, `camera.*`, sensors |
| Apple Home | [HA HomeKit Bridge](https://www.home-assistant.io/integrations/homekit/) | Publishes chosen entities to the Home app |
| Dashboards (optional) | [go2rtc](https://github.com/AlexxIT/go2rtc) + [WebRTC Camera](https://github.com/AlexxIT/WebRTC) | Fast live view in HA |

## Step by step

### 1. Bridge + integration
1. Add the [ha-eufy-sdk-addon](https://github.com/mega-yfue/ha-eufy-sdk-addon) repository to the add-on store, install
   the **eufy-sdk bridge**, enter your Eufy login in its options, start it.
   *Tip:* a second Eufy account shared from your main one (with admin rights) keeps the bridge from signing your phone out.
2. Install **ha-eufy-sdk** from HACS, restart HA, accept the discovered integration (approve 2FA/captcha if asked).

### 2. Close the bridge's open ports (important)
By default the add-on publishes its control API and RTSP restream on your LAN **without authentication** — any device on
your network could send lock commands or watch the doorbell. In the add-on's **Network** settings clear both host ports,
then use the integration's **Reconfigure** to point it at the add-on's internal hostname (shown on the add-on's info page,
e.g. `xxxxxxxx-eufy-sdk-bridge`), port `3000`, RTSP `8554`. Anything else that used the old ports (go2rtc, the HomeKit
`stream_source`) must use the hostname too. The integration keeps a pinned working host across restarts
([ha-eufy-sdk#142](https://github.com/mega-yfue/ha-eufy-sdk/issues/142)).

### 3. Apple Home via HomeKit Bridge
Locks and cameras must each be their **own accessory-mode** HomeKit instance. Full example:
[`examples/homekit_eufy.yaml`](examples/homekit_eufy.yaml). Key points:
- One instance per device, unique `port`, `mode: accessory`, `include_entities` with just that entity.
- YAML instances are only imported at **startup** → restart HA, then pair in the Home app (Add Accessory → scan the QR
  code from HA's notification).
- **Never rename an instance after pairing** (HA may treat it as a new accessory). Rename tiles in the Home app instead.
- Doorbell: link the ring / person / battery sensors; force **RTSP over TCP** (the bridge refuses UDP — the fallback costs
  seconds) and re-encode to the size Apple requests:
  `stream_source: "-rtsp_transport tcp -i rtsp://<bridge-hostname>:8554/<DOORBELL_SERIAL> -vf scale=-2:720 -preset ultrafast -tune zerolatency -g 30"`
  with `video_codec: libx264`, `max_fps: 15`, `support_audio: false`.

### 4. Battery doorbell tips
- **Snapshots without waking it:** the bridge serves the doorbell's last saved picture, so Apple Home's frequent snapshot
  polling never wakes the camera (an earlier setup that took live snapshots drained the battery fast).
- **Live view** wakes it (~5–7 s from sleep, ~1 s if awake). The bridge's optional `prewarm` opens the connection for
  ~28 s on a ring/person/package, so live view right after a visitor is near-instant — costs a bit of battery per event.

## Making it reliable

Out of the box, lock commands took 30–60 s or failed, and the lock state in Apple Home flip-flopped. Findings, root causes
and code are in two upstream reports:

- **Bridge / SDK** — MQTT client-ID collisions, no command queue, route memory lost on restart, sweep order:
  [eufy-sdk#716](https://github.com/mega-yfue/eufy-sdk/issues/716) · code: [`patches/bridge/`](patches/bridge)
- **HA integration** — how to show lock state when these locks almost never push it, a bug where *Unlock → Lock* quickly
  could leave the door unlocked, and the battery doorbell going "unavailable" after 6 quiet hours:
  [ha-eufy-sdk#208](https://github.com/mega-yfue/ha-eufy-sdk/issues/208) · code: [`patches/integration/`](patches/integration)

Until these are handled upstream, they run as local patches (how-to in [`patches/README.md`](patches/README.md)).
Result: commands reach the lock on the first try (~1–2 s); Apple Home shows unlock in ~2 s and lock in ~5–10 s; if the
lock or the Eufy cloud later reports otherwise (e.g. a jam), HA switches to that and notifies you.

> ⚠️ **Know the trade-off:** the lock's reply only proves it *received* the command — not that the bolt actually moved
> (the reply carries no success code). The patch shows *Locked* ~5 s after that reply. If a door **jams silently** and
> neither the lock nor the Eufy cloud reports a change, Apple Home can show **Locked when it isn't**. Waiting for real
> confirmation instead is safer but means 1–2.5 minutes of "Locking…" with these locks — choose deliberately.

**Safety nets** (alert-only, nothing controls a lock) — [`examples/eufy_monitoring.yaml`](examples/eufy_monitoring.yaml):
bridge health every 5 min, locks/doorbell offline alerts, "local patch was overwritten by an update", doorbell battery drain.

## Honest limits
- **No HomeKit Secure Video, no two-way talk**, no package detection in Apple Home.
- **E330 camera**: not supported by the SDK yet ([eufy-sdk#292](https://github.com/mega-yfue/eufy-sdk/issues/292)) — only its lock goes to Apple Home.
- **Manual changes** (key, thumb-turn, inside lever, keypad) on these locks aren't pushed live; they appear with the bridge's
  cloud check — run it every 60 s (integration option) and Apple Home catches up within about a minute.
- **HACS updates overwrite local integration patches** — keep the "patch overwritten" alert.

## Lessons learned
- Keep Apple Home as the everyday control surface; add devices to HA without touching existing Apple Home pairings.
- Test locks **with someone at the door**.
- The lock's reply proves it *received* a command, not that it *succeeded* (no result code).
- Most of the "flaky lock" feeling came from **state confirmation**, not the lock itself.
- Anything that must survive add-on restarts belongs in the add-on's `/data` volume.

## Call for collaboration
If you found this while searching — you can help make Eufy-in-Apple-Home better for everyone:
1. **Device reports:** which Eufy models work through this route? → open a
   [device report](../../issues/new?template=device-report.yml).
2. **Lock behavior data:** does *your* lock ever push live state (`push in: lockState` in the bridge log)? Ours almost never do.
3. **Help upstream:** test the patches and comment on [eufy-sdk#716](https://github.com/mega-yfue/eufy-sdk/issues/716) /
   [ha-eufy-sdk#208](https://github.com/mega-yfue/ha-eufy-sdk/issues/208) so the fixes can land upstream and local patches
   become unnecessary.
4. **Gaps:** E330 camera, two-way talk, HKSV ideas.

See [CONTRIBUTING.md](CONTRIBUTING.md). Discussion: [Home Assistant Community thread](https://community.home-assistant.io/t/eufy-locks-doorbells-with-no-homekit-matter-apple-home-via-home-assistant-c30-c33-e330-e340-guide-fixes/1036927).

## Credits
This is documentation and small patches on top of other people's work. **All the hard parts are theirs:**
- **[mega-yfue](https://github.com/mega-yfue)** and **all contributors** to
  [eufy-sdk](https://github.com/mega-yfue/eufy-sdk/graphs/contributors),
  [ha-eufy-sdk](https://github.com/mega-yfue/ha-eufy-sdk/graphs/contributors),
  [ha-eufy-sdk-bridge](https://github.com/mega-yfue/ha-eufy-sdk-bridge) and
  [ha-eufy-sdk-addon](https://github.com/mega-yfue/ha-eufy-sdk-addon) — the SDK, bridge, add-on and integration this all runs on.
- The reporters whose issues pointed the way, especially
  [#456](https://github.com/mega-yfue/eufy-sdk/issues/456) (C30 ff09 over MQTT),
  [#562](https://github.com/mega-yfue/eufy-sdk/issues/562) (level-2 key derivation),
  [#706](https://github.com/mega-yfue/eufy-sdk/pull/706) (E330 over secure MQTT),
  [#292](https://github.com/mega-yfue/eufy-sdk/issues/292) (E330 camera) and
  [ha-eufy-sdk#142](https://github.com/mega-yfue/ha-eufy-sdk/issues/142) (pinned host).
- **[bropat/eufy-security-client](https://github.com/bropat/eufy-security-client)** and its community — years of Eufy
  protocol reverse-engineering that earlier integrations (and much of today's knowledge) were built on.
- The **[Homebridge eufy-security plugin](https://github.com/homebridge-plugins/homebridge-eufy-security)** maintainers and
  community — the original Eufy-to-HomeKit path.
- **[Home Assistant](https://www.home-assistant.io/)** (HomeKit Bridge), **[AlexxIT](https://github.com/AlexxIT)**
  (go2rtc, WebRTC Camera) and **[HACS](https://hacs.xyz/)**.

See [CREDITS.md](CREDITS.md) for license notes on the derived code.

---
*Written with help from an AI assistant (Claude); everything here runs on a real install. License: [MIT](LICENSE) for
this repo's own content; derived code keeps its upstream license (see CREDITS.md).*
