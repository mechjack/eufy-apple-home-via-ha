# Local patches (until the fixes land upstream)

Details and reasoning: [eufy-sdk#716](https://github.com/mega-yfue/eufy-sdk/issues/716) (bridge) and
[ha-eufy-sdk#208](https://github.com/mega-yfue/ha-eufy-sdk/issues/208) (integration). Tested against **eufy-sdk 0.5.0 /
bridge add-on 0.8.2** and **ha-eufy-sdk 0.7.0** — check versions before applying; newer releases may already include fixes.

## Bridge (`patches/bridge/`)
Build a *local* copy of the official add-on that applies `patch.mjs` to the bundled SDK:
1. In `/addons/<your-local-addon>/`, copy the official add-on's `config.yaml` from
   [mega-yfue/ha-eufy-sdk-addon](https://github.com/mega-yfue/ha-eufy-sdk-addon); give it a different `name`, `slug` and
   a version like `0.8.2-local1`, and remove the `image:` line so it builds locally.
2. Add this folder's `Dockerfile`, `build.yaml` and `patch.mjs` next to it.
3. Settings → Add-ons → Add-on store → ⋮ → Check for updates → install the local add-on; stop the official one first.
`patch.mjs` fails loudly if an anchor isn't found (i.e. the upstream bundle changed) — the build then stops instead of
producing a half-patched image. Remembered lock routes are stored in the add-on's `/data/ff09-routes.json`.

## Integration (`patches/integration/`)
- Replace `custom_components/eufy_sdk/lock.py` with `lock.py`, and apply `entity.py.diff`
  (`git apply entity.py.diff` from your HA config folder), then restart HA.
- A **HACS update overwrites both**. The lock entity carries a `local_patch` attribute; the "patch overwritten" automation in
  [`examples/eufy_monitoring.yaml`](../examples/eufy_monitoring.yaml) alerts you when it disappears.
