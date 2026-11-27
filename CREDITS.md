# Credits & license notes

## Projects this builds on
| Project | Author / maintainers | License | How it's used here |
|---|---|---|---|
| [eufy-sdk](https://github.com/mega-yfue/eufy-sdk) | [mega-yfue](https://github.com/mega-yfue) and [contributors](https://github.com/mega-yfue/eufy-sdk/graphs/contributors) | Apache-2.0 | `patches/bridge/patch.mjs` modifies its built `dist/index.js` (v0.5.0) at image build time |
| [ha-eufy-sdk-bridge](https://github.com/mega-yfue/ha-eufy-sdk-bridge) | mega-yfue and [contributors](https://github.com/mega-yfue/ha-eufy-sdk-bridge/graphs/contributors) | Apache-2.0 | Runs unmodified inside the add-on image |
| [ha-eufy-sdk-addon](https://github.com/mega-yfue/ha-eufy-sdk-addon) | mega-yfue and [contributors](https://github.com/mega-yfue/ha-eufy-sdk-addon/graphs/contributors) | MIT | `patches/bridge/Dockerfile` builds FROM its published image |
| [ha-eufy-sdk](https://github.com/mega-yfue/ha-eufy-sdk) | mega-yfue and [contributors](https://github.com/mega-yfue/ha-eufy-sdk/graphs/contributors) | MIT | `patches/integration/lock.py` is a modified copy of its `lock.py` (v0.7.0); `entity.py.diff` patches its `entity.py` |
| [eufy-security-client](https://github.com/bropat/eufy-security-client) | [bropat](https://github.com/bropat) and contributors | MIT | Prior art / protocol knowledge (not included) |
| [homebridge-eufy-security](https://github.com/homebridge-plugins/homebridge-eufy-security) | Homebridge plugin maintainers and contributors | Apache-2.0 | Prior art for Eufy → HomeKit (not included) |
| [Home Assistant](https://github.com/home-assistant/core) | Home Assistant contributors | Apache-2.0 | HomeKit Bridge integration (used, not modified) |
| [go2rtc](https://github.com/AlexxIT/go2rtc), [WebRTC Camera](https://github.com/AlexxIT/WebRTC) | [AlexxIT](https://github.com/AlexxIT) | MIT | Optional dashboard live view (used, not modified) |

## Derived code
- **`patches/bridge/patch.mjs`** — modifications to eufy-sdk © mega-yfue and contributors, licensed **Apache-2.0**.
  The changes are distributed under the same license; each change is marked in the file.
- **`patches/integration/lock.py`** and **`entity.py.diff`** — modifications to ha-eufy-sdk © mega-yfue and contributors,
  licensed **MIT** (original copyright notice applies).
- Everything else in this repo (docs, examples, templates) is MIT — see [LICENSE](LICENSE).

If you're an upstream author and want anything changed in how your work is credited or shared, please open an issue —
it will be fixed right away.
