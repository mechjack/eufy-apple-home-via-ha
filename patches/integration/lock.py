# Derived from ha-eufy-sdk custom_components/eufy_sdk/lock.py (v0.7.0)
# Copyright (c) 2026 mega-yfue — MIT License (see LICENSE.ha-eufy-sdk.MIT in this folder).
# Modified (community local patch v4): lock-state confirmation changes marked "LOCAL PATCH" below.
"""
Lock platform — the `lock` capability's dedicated lock()/unlock() actions.

Unlike a writable bool property, a eufy lock has no reachable `device.set` path
(see `locked` in the SDK: `writtenElsewhere` points at these two actions, not a
sibling property) — so this bypasses `switch.py`'s generic property routing
entirely and calls `client.action()` directly.

LOCAL PATCH (community fix, merged onto upstream 0.7.0): see the comment block above
LOCK_SETTLE_SECS for how command results are shown and when reported data overrides them.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from homeassistant.components import persistent_notification
from homeassistant.components.lock import LockEntity
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_call_later

from .const import EVENT_TYPE
from .entity import EufySdkDeviceEntity, has_capability

LOCK_OWNED_PROPS = frozenset({"locked"})

if TYPE_CHECKING:
    from homeassistant.core import Event, HomeAssistant
    from homeassistant.helpers.entity_platform import AddEntitiesCallback

    from .coordinator import EufySdkDataUpdateCoordinator
    from .data import EufySdkConfigEntry

# LOCAL PATCH v4: none of these locks reliably push their
# state, and the eufy cloud often never registers a change, so HA had nothing trustworthy to confirm
# a command with. The lock's ff09 reply (bridge ACK) proves the lock received the command (it carries
# no success code), so:
#   * unlock → shown Unlocked as soon as the lock answers;
#   * lock   → shown Locked LOCK_SETTLE_SECS after the lock answers (bolt travel time);
#   * that result stands until real data says otherwise: a live lockState push, or a cloud value that
#     CHANGED since the command was sent (an unchanged old value is stale and ignored). If such data
#     contradicts the result, HA shows the reported state and posts a notification.
LOCK_SETTLE_SECS = 5


async def async_setup_entry(
    hass: HomeAssistant,  # noqa: ARG001
    entry: EufySdkConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Create a Lock entity per device that declares the `lock` capability."""
    coordinator = entry.runtime_data.coordinator
    entities = [
        EufySdkLock(coordinator, sn)
        for sn, dev in coordinator.data.items()
        if has_capability(dev, "lock")
    ]
    async_add_entities(entities)


class EufySdkLock(EufySdkDeviceEntity, LockEntity):
    """A eufy smart lock, driven by the SDK's `lock`/`unlock` actions."""

    def __init__(self, coordinator: EufySdkDataUpdateCoordinator, sn: str) -> None:
        """Bind to a lock-capable device serial."""
        super().__init__(coordinator, sn)
        self._attr_unique_id = f"{sn}_lock"
        # Marker read by the "Eufy - lock patch check" automation (packages/eufy_monitoring.yaml)
        self._attr_extra_state_attributes = {"local_patch": "2026-11-26-v4"}
        self._pushed_locked: bool | None = None
        self._pending_target: bool | None = None
        self._settle_unsub = None
        self._assumed: bool | None = None  # result of the last command the lock answered
        self._snap_at_send: bool | None = None  # cloud value when that command was sent

    @property
    def _snapshot(self) -> bool | None:
        """The coordinator snapshot's lock value (may be stale)."""
        v = self.device.get("state", {}).get("locked")
        return None if v is None else bool(v)

    @property
    def _reported(self) -> bool | None:
        """Last answered command result while the cloud hasn't changed since; else the reported state."""
        snap = self._snapshot
        if self._assumed is not None and (snap is None or snap is self._snap_at_send):
            return self._assumed
        return self._pushed_locked if snap is None else snap

    @property
    def is_locked(self) -> bool | None:
        """The lock's state (see _reported)."""
        return self._reported

    @property
    def is_locking(self) -> bool:
        """True while a lock command is in flight."""
        return self._pending_target is True

    @property
    def is_unlocking(self) -> bool:
        """True while an unlock command is in flight."""
        return self._pending_target is False

    async def async_added_to_hass(self) -> None:
        """Subscribe to the bridge's decoded lock-state reports."""
        await super().async_added_to_hass()
        self.async_on_remove(self.hass.bus.async_listen(EVENT_TYPE, self._handle_event))

    @callback
    def _handle_event(self, event: Event) -> None:
        """A live lockState report always wins."""
        data = event.data
        if data.get("event") != "lockState" or data.get("deviceSn") != self._sn:
            return
        locked = data.get("locked")
        if not isinstance(locked, bool):
            return
        self._pushed_locked = locked
        if self._pending_target is not None:
            # A command is in flight: an agreeing report settles it now; a disagreeing one is most
            # likely the previous command's late report, so it doesn't cancel the new command.
            if self._pending_target is locked:
                self._cancel_timer()
                self._pending_target = None
                self._assumed = None
                self.device.setdefault("state", {})["locked"] = locked
                self._snap_at_send = locked
                self.coordinator.async_update_listeners()
            return
        contradicts = self._assumed is not None and locked is not self._assumed
        self._assumed = None
        self.device.setdefault("state", {})["locked"] = locked
        if contradicts:
            self._notify(f"reports {'locked' if locked else 'UNLOCKED'} after the last command")
        self.coordinator.async_update_listeners()

    async def async_lock(self, **_: Any) -> None:
        """Lock the deadbolt/door."""
        await self._actuate(locked=True)

    async def async_unlock(self, **_: Any) -> None:
        """Unlock the deadbolt/door."""
        await self._actuate(locked=False)

    async def _actuate(self, *, locked: bool) -> None:
        """Send the action; show the result once the lock answers."""
        if self._pending_target is locked:
            return  # same command already in progress (repeat tap / retry)
        if self._pending_target is None and self._reported is locked:
            return  # already in that state and nothing pending
        self._cancel_timer()
        self._snap_at_send = self._snapshot
        self._assumed = None
        self._pending_target = locked
        self.async_write_ha_state()
        try:
            await self.client.action(self._sn, "lock" if locked else "unlock")
        except Exception as err:
            if self._pending_target is locked:
                self._pending_target = None
                self.async_write_ha_state()
            msg = f"{self.device.get('name', self._sn)}: {'lock' if locked else 'unlock'} failed — {err}"
            raise HomeAssistantError(msg) from err
        if self._pending_target is not locked:
            return  # superseded by a newer command, or a push already settled it
        if not locked:
            self._settle(False)
        else:
            self._settle_unsub = async_call_later(self.hass, LOCK_SETTLE_SECS, self._settle_lock)

    @callback
    def _settle_lock(self, _now: Any) -> None:
        self._settle_unsub = None
        if self._pending_target is True:
            self._settle(True)

    @callback
    def _settle(self, locked: bool) -> None:
        """The lock answered: show the commanded result."""
        self._pending_target = None
        self._assumed = locked
        self.async_write_ha_state()

    @callback
    def _cancel_timer(self) -> None:
        if self._settle_unsub is not None:
            self._settle_unsub()
            self._settle_unsub = None

    @callback
    def _notify(self, what: str) -> None:
        name = self.device.get("name", self._sn)
        persistent_notification.async_create(
            self.hass,
            f"{name} {what}. Check the door.",
            title="Eufy lock state changed",
            notification_id=f"eufy_sdk_lock_{self._sn}",
        )

    @callback
    def _handle_coordinator_update(self) -> None:
        """New cloud data: if it CHANGED since the last command and disagrees, show it and tell the user."""
        snap = self._snapshot
        if self._assumed is not None and snap is not None and snap is not self._snap_at_send:
            if snap is not self._assumed:
                self._notify(f"is now reported {'locked' if snap else 'UNLOCKED'} by the eufy cloud")
            self._assumed = None
        super()._handle_coordinator_update()

    async def async_will_remove_from_hass(self) -> None:
        """Cancel a pending settle timer when the entity goes away."""
        self._cancel_timer()
        await super().async_will_remove_from_hass()
