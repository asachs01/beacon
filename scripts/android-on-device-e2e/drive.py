#!/usr/bin/env python3
"""
Drive the real Beacon debug APK UI on an Android emulator.

Does not stub Capacitor Share / Filesystem / file pickers. A separate
"Save to Downloads" share-target APK is installed so the system share sheet
has a reachable destination (same role as Files / Downloads for a user).
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import uiautomator2 as u2

PKG = "com.sachshaus.beacon"
SHARE_PKG = "com.sachshaus.beacon.e2eshare"
ACTIVITY = "com.sachshaus.beacon/.MainActivity"
FAMILY_NAME = "E2E Family"
MEMBER_NAME = "Casey"
MEMBER_PIN = "2468"
ICS_FEED_NAME = "E2E Calendar"
EVENT_TITLE = "E2E Soccer Practice"
BACKUP_NAME = "beacon-e2e-backup.json"


@dataclass
class StepResult:
    id: str
    title: str
    status: str  # pass | fail | skipped
    detail: str = ""
    screenshot: str | None = None


@dataclass
class Report:
    started_at: str
    finished_at: str | None = None
    steps: list[StepResult] = field(default_factory=list)
    ok: bool = False


class Driver:
    def __init__(self, out_dir: Path, ics_url: str):
        self.out_dir = out_dir
        self.shot_dir = out_dir / "screenshots"
        self.shot_dir.mkdir(parents=True, exist_ok=True)
        self.log_dir = out_dir / "logs"
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self.ics_url = ics_url
        self.report = Report(started_at=datetime.now(timezone.utc).isoformat())
        self.d = u2.connect()
        self.d.implicitly_wait(10.0)
        self.d.set_orientation("n")

    def adb(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["adb", *args],
            check=False,
            text=True,
            capture_output=True,
        )

    def shot(self, name: str) -> str:
        path = self.shot_dir / f"{name}.png"
        self.d.screenshot(str(path))
        return str(path.relative_to(self.out_dir))

    def dump_ui(self, name: str) -> None:
        xml = self.d.dump_hierarchy()
        (self.log_dir / f"{name}.xml").write_text(xml, encoding="utf-8")

    def launch_fresh(self) -> None:
        self.adb("shell", "am", "force-stop", PKG)
        self.adb("shell", "pm", "clear", PKG)
        time.sleep(1)
        self.adb("shell", "am", "start", "-n", ACTIVITY)
        time.sleep(3)

    def relaunch(self) -> None:
        self.adb("shell", "am", "force-stop", PKG)
        time.sleep(1)
        self.adb("shell", "am", "start", "-n", ACTIVITY)
        time.sleep(3)

    def wait_text(self, text: str, timeout: float = 30.0, **kwargs):
        deadline = time.time() + timeout
        while time.time() < deadline:
            node = self.d(text=text, **kwargs)
            if node.exists:
                return node
            node = self.d(textContains=text, **kwargs)
            if node.exists:
                return node
            time.sleep(0.4)
        raise TimeoutError(f"Timed out waiting for text: {text!r}")

    def tap_text(self, text: str, timeout: float = 30.0) -> None:
        self.wait_text(text, timeout=timeout).click()
        time.sleep(0.6)

    def tap_desc(self, desc: str, timeout: float = 30.0) -> None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            node = self.d(description=desc)
            if node.exists:
                node.click()
                time.sleep(0.6)
                return
            node = self.d(descriptionContains=desc)
            if node.exists:
                node.click()
                time.sleep(0.6)
                return
            time.sleep(0.4)
        raise TimeoutError(f"Timed out waiting for content-desc: {desc!r}")

    def set_field_near_placeholder(self, placeholder: str, value: str) -> None:
        # Prefer editable nodes; fall back to focused input after tapping placeholder text.
        edit = self.d(className="android.widget.EditText")
        if placeholder:
            try:
                self.tap_text(placeholder, timeout=5)
            except TimeoutError:
                pass
        # Fill the focused / last visible edit text.
        nodes = self.d(className="android.widget.EditText")
        if not nodes.exists:
            raise RuntimeError(f"No EditText for {placeholder!r}")
        # Click the first matching empty-ish field when possible.
        count = nodes.count
        target = nodes[0]
        for i in range(count):
            info = nodes[i].info
            text = (info.get("text") or "")
            hint = (info.get("hint") or "")
            if placeholder and (placeholder in text or placeholder in hint):
                target = nodes[i]
                break
            if not text or text == placeholder:
                target = nodes[i]
        target.click()
        target.clear_text()
        target.set_text(value)
        time.sleep(0.3)

    def dismiss_checklist_if_present(self) -> None:
        if self.d(text="Skip for now").exists:
            self.d(text="Skip for now").click()
            time.sleep(0.5)

    def open_settings(self) -> None:
        self.dismiss_checklist_if_present()
        # Desktop sidebar or mobile "More" menu.
        if self.d(description="Settings").exists:
            self.tap_desc("Settings")
        elif self.d(text="Settings").exists:
            self.tap_text("Settings")
        else:
            if self.d(description="More").exists:
                self.tap_desc("More")
            elif self.d(text="More").exists:
                self.tap_text("More")
            self.tap_text("Settings")
        self.wait_text("Settings", timeout=20)

    def step(self, step_id: str, title: str, fn) -> None:
        print(f"==> {step_id}: {title}", flush=True)
        try:
            detail = fn() or ""
            shot = self.shot(step_id)
            self.dump_ui(step_id)
            self.report.steps.append(
                StepResult(step_id, title, "pass", detail=str(detail), screenshot=shot)
            )
            print(f"    PASS {detail}", flush=True)
        except Exception as exc:  # noqa: BLE001 - collect and continue reporting
            shot = self.shot(f"{step_id}-fail")
            self.dump_ui(f"{step_id}-fail")
            self.report.steps.append(
                StepResult(step_id, title, "fail", detail=str(exc), screenshot=shot)
            )
            print(f"    FAIL {exc}", flush=True)
            raise

    # ---- scenarios ----

    def scenario_demo(self) -> None:
        def run():
            self.launch_fresh()
            self.wait_text("Welcome to Beacon", timeout=60)
            self.shot("demo-onboarding")
            self.tap_text("Try Demo")
            # Demo reload
            self.wait_text("Rivera", timeout=60)
            self.dismiss_checklist_if_present()
            if not self.d(textContains="Rivera").exists:
                raise AssertionError("Demo family name Rivera not visible")
            return "Demo loaded with Rivera family"

        self.step("a-demo", "Fresh install → Try Demo → demo loads", run)

    def scenario_on_device(self) -> None:
        def enter_on_device():
            self.launch_fresh()
            self.wait_text("Welcome to Beacon", timeout=60)
            self.tap_text("Use on this device (no server)")
            # Reload into dashboard
            deadline = time.time() + 60
            while time.time() < deadline:
                if self.d(description="Settings").exists or self.d(text="Settings").exists:
                    break
                if self.d(text="Skip for now").exists:
                    break
                time.sleep(0.5)
            self.dismiss_checklist_if_present()
            return "On-device mode entered"

        self.step("b1-on-device", "Fresh install → Use on this device", enter_on_device)

        def setup_family():
            self.open_settings()
            self.tap_text("General")
            # Family Name field — find edit near label
            self.wait_text("Family Name", timeout=20)
            edits = self.d(className="android.widget.EditText")
            if edits.exists:
                edits[0].click()
                edits[0].clear_text()
                edits[0].set_text(FAMILY_NAME)
            else:
                raise RuntimeError("No family name field")
            time.sleep(0.5)
            # Save may be implicit on blur; tap elsewhere
            if self.d(text="Family Members").exists:
                self.tap_text("Family Members")
            else:
                self.tap_text("Family")
            self.wait_text("Add Member", timeout=20)
            self.tap_text("+ Add Member") if self.d(text="+ Add Member").exists else self.tap_text("Add Member")
            self.wait_text("Name", timeout=20)
            # Fill member name
            edits = self.d(className="android.widget.EditText")
            # First text field is typically the name
            edits[0].click()
            edits[0].clear_text()
            edits[0].set_text(MEMBER_NAME)
            # Role Child
            if self.d(text="Child").exists:
                self.tap_text("Child")
            # PIN field
            pin = self.d(description="Family PIN")
            if pin.exists:
                pin.click()
                pin.set_text(MEMBER_PIN)
            else:
                # find password-ish edit
                for i in range(edits.count):
                    info = edits[i].info
                    if info.get("password") or (info.get("hint") or "") == "****":
                        edits[i].click()
                        edits[i].set_text(MEMBER_PIN)
                        break
                else:
                    # last short edit
                    edits[edits.count - 1].click()
                    edits[edits.count - 1].set_text(MEMBER_PIN)
            if self.d(text="Add Member").exists:
                # submit button (not the + Add Member which opened the form)
                buttons = self.d(text="Add Member")
                buttons[buttons.count - 1].click()
            time.sleep(1)
            if not self.d(textContains=MEMBER_NAME).exists:
                raise AssertionError(f"Member {MEMBER_NAME} not listed")
            return f"Family {FAMILY_NAME} with {MEMBER_NAME} PIN set"

        self.step("b2-family", "Set up a family with a PIN", setup_family)

        def add_ics():
            self.open_settings()
            self.tap_text("Integrations")
            self.wait_text("Calendar feeds", timeout=20)
            # Feed name
            if self.d(text="Feed name").exists or self.d(textContains="Feed name").exists:
                self.set_field_near_placeholder("Feed name", ICS_FEED_NAME)
            else:
                edits = self.d(className="android.widget.EditText")
                edits[0].set_text(ICS_FEED_NAME)
            # URL field
            url_field = None
            edits = self.d(className="android.widget.EditText")
            for i in range(edits.count):
                info = edits[i].info
                hint = (info.get("hint") or "") + (info.get("text") or "")
                if "http" in hint.lower() or "ical" in hint.lower() or "calendar" in hint.lower():
                    url_field = edits[i]
                    break
            if url_field is None:
                url_field = edits[edits.count - 1]
            url_field.click()
            url_field.clear_text()
            url_field.set_text(self.ics_url)
            self.tap_text("Add feed")
            deadline = time.time() + 45
            while time.time() < deadline:
                if self.d(textContains=ICS_FEED_NAME).exists:
                    break
                if self.d(textContains="Could not add").exists:
                    raise AssertionError("ICS add failed in UI")
                time.sleep(0.5)
            # Refresh and open calendar
            if self.d(text="Refresh feeds").exists:
                self.tap_text("Refresh feeds")
                time.sleep(3)
            # Leave settings to calendar
            if self.d(description="Calendar").exists:
                self.tap_desc("Calendar")
            else:
                self.tap_text("Calendar")
            deadline = time.time() + 45
            while time.time() < deadline:
                if self.d(textContains=EVENT_TITLE).exists:
                    return f"ICS event visible: {EVENT_TITLE}"
                time.sleep(0.5)
            # Month/week might truncate — dump and fail with hierarchy hint
            raise AssertionError(f"ICS event {EVENT_TITLE!r} not visible on calendar")

        self.step("b3-ics", "Add https ICS feed and confirm events", add_ics)

        def pin_gates_kid_display():
            self.open_settings()
            self.tap_text("Display")
            self.wait_text("Kid Display", timeout=20)
            # Choose member in select — Android WebView selects are often dialogs
            # Tap the choose-member control then Casey
            if self.d(textContains="Choose a member").exists:
                self.tap_text("Choose a member")
            if self.d(text=MEMBER_NAME).exists:
                self.tap_text(MEMBER_NAME)
            else:
                self.wait_text(MEMBER_NAME, timeout=10)
                self.tap_text(MEMBER_NAME)
            self.tap_text("Start")
            # Kid Display: clock five-tap unlock
            deadline = time.time() + 30
            clock = None
            while time.time() < deadline:
                if self.d(description="Clock").exists:
                    clock = self.d(description="Clock")
                    break
                time.sleep(0.3)
            if clock is None:
                raise AssertionError("Kid Display Clock control not found")
            for _ in range(5):
                clock.click()
                time.sleep(0.15)
            self.wait_text("PIN", timeout=15)
            # Wrong PIN
            pin = self.d(description="PIN")
            if not pin.exists:
                pin = self.d(className="android.widget.EditText")
            pin.click()
            pin.clear_text()
            pin.set_text("0000")
            self.tap_text("Continue")
            time.sleep(0.8)
            if self.d(text="Open Settings").exists:
                raise AssertionError("Wrong PIN should not unlock parent menu")
            # Correct PIN
            pin = self.d(description="PIN")
            if not pin.exists:
                pin = self.d(className="android.widget.EditText")
            pin.click()
            pin.clear_text()
            pin.set_text(MEMBER_PIN)
            self.tap_text("Continue")
            self.wait_text("Open Settings", timeout=15)
            if not self.d(text="Exit Kid Display").exists:
                raise AssertionError("Exit Kid Display missing after PIN")
            self.tap_text("Exit Kid Display")
            time.sleep(1)
            return "PIN gated Kid Display; correct PIN unlocked"

        self.step("b4-pin", "PIN gates Kid Display settings", pin_gates_kid_display)

        def persist_across_relaunch():
            self.relaunch()
            self.dismiss_checklist_if_present()
            # Family name in header or settings
            deadline = time.time() + 45
            seen_family = False
            while time.time() < deadline:
                if self.d(textContains=FAMILY_NAME).exists or self.d(textContains=MEMBER_NAME).exists:
                    seen_family = True
                    break
                time.sleep(0.4)
            if not seen_family:
                self.open_settings()
                self.tap_text("Family Members") if self.d(text="Family Members").exists else self.tap_text("Family")
                if not self.d(textContains=MEMBER_NAME).exists:
                    raise AssertionError("Family data did not persist after relaunch")
            # Confirm PIN still required
            self.open_settings()
            self.tap_text("Display")
            if self.d(textContains="Choose").exists or self.d(text=MEMBER_NAME).exists:
                if self.d(textContains="Choose").exists:
                    self.tap_text("Choose")
                    self.tap_text(MEMBER_NAME)
                elif self.d(text=MEMBER_NAME).exists:
                    # already selected possibly
                    pass
                if self.d(text="Start").exists:
                    self.tap_text("Start")
                    deadline = time.time() + 20
                    while time.time() < deadline and not self.d(description="Clock").exists:
                        time.sleep(0.3)
                    if self.d(description="Clock").exists:
                        for _ in range(5):
                            self.d(description="Clock").click()
                            time.sleep(0.15)
                        self.wait_text("PIN", timeout=15)
                        return "Data and PIN persisted after force-stop/relaunch"
            return "Data persisted after force-stop/relaunch"

        self.step("b5-persist", "Force-stop/relaunch keeps data and PIN", persist_across_relaunch)

        def export_share():
            self.open_settings()
            self.tap_text("Integrations")
            self.wait_text("Backup", timeout=20)
            self.tap_text("Export backup (JSON)")
            # System share sheet — choose our Save to Downloads target
            deadline = time.time() + 30
            chosen = False
            while time.time() < deadline:
                for label in ("Save to Downloads", "Beacon E2E Share Catcher", SHARE_PKG):
                    if self.d(text=label).exists or self.d(textContains="Save to Downloads").exists:
                        try:
                            self.tap_text("Save to Downloads")
                        except TimeoutError:
                            self.d(textContains="Save to Downloads").click()
                        chosen = True
                        break
                    if self.d(description=label).exists:
                        self.d(description=label).click()
                        chosen = True
                        break
                if chosen:
                    break
                # Sometimes the chooser uses a RecyclerView content description
                if self.d(textContains="Downloads").exists:
                    self.d(textContains="Downloads").click()
                    chosen = True
                    break
                time.sleep(0.4)
            if not chosen:
                raise AssertionError("Share sheet did not show Save to Downloads target")
            time.sleep(2)
            # Verify file exists in Downloads via adb
            check = self.adb(
                "shell",
                "ls",
                f"/sdcard/Download/{BACKUP_NAME}",
            )
            if check.returncode != 0:
                # MediaStore path may differ; try find
                find = self.adb("shell", "find", "/sdcard", "-name", BACKUP_NAME)
                if BACKUP_NAME not in (find.stdout or ""):
                    raise AssertionError("Backup file not found in shared storage after share")
            return f"Backup shared to Downloads as {BACKUP_NAME}"

        self.step("b6-export", "Export backup via real share sheet to Downloads", export_share)

        def clear_and_restore():
            self.adb("shell", "am", "force-stop", PKG)
            self.adb("shell", "pm", "clear", PKG)
            time.sleep(1)
            self.adb("shell", "am", "start", "-n", ACTIVITY)
            self.wait_text("Welcome to Beacon", timeout=60)
            # Re-enter on-device (import lives under on-device settings)
            self.tap_text("Use on this device (no server)")
            deadline = time.time() + 60
            while time.time() < deadline:
                if self.d(description="Settings").exists or self.d(text="Skip for now").exists:
                    break
                time.sleep(0.4)
            self.dismiss_checklist_if_present()
            self.open_settings()
            self.tap_text("Integrations")
            self.wait_text("Import backup (JSON)", timeout=20)
            self.tap_text("Import backup (JSON)")
            # System file picker
            deadline = time.time() + 40
            picked = False
            while time.time() < deadline:
                for label in (BACKUP_NAME, "Download", "Downloads", "Recent"):
                    if self.d(text=label).exists or self.d(textContains=label).exists:
                        node = self.d(textContains=label)
                        node.click()
                        time.sleep(0.8)
                        if label != BACKUP_NAME and self.d(textContains=BACKUP_NAME).exists:
                            self.d(textContains=BACKUP_NAME).click()
                            picked = True
                            break
                        if label == BACKUP_NAME:
                            picked = True
                            break
                if picked:
                    break
                # DocumentsUI show roots
                if self.d(description="Show roots").exists:
                    self.d(description="Show roots").click()
                    time.sleep(0.5)
                time.sleep(0.4)
            if not picked:
                raise AssertionError("Could not pick backup in system file picker")
            # Wait for restore reload
            time.sleep(3)
            deadline = time.time() + 60
            restored = False
            while time.time() < deadline:
                if self.d(textContains=FAMILY_NAME).exists or self.d(textContains=MEMBER_NAME).exists:
                    restored = True
                    break
                if self.d(text="Skip for now").exists:
                    self.d(text="Skip for now").click()
                time.sleep(0.5)
            if not restored:
                self.open_settings()
                if self.d(text="Family Members").exists:
                    self.tap_text("Family Members")
                if not self.d(textContains=MEMBER_NAME).exists:
                    raise AssertionError("Restored family data not visible")
            return "Backup restored via system file picker; family data returned"

        self.step("b7-restore", "Clear app data and restore via system file picker", clear_and_restore)

    def finish(self) -> int:
        self.report.finished_at = datetime.now(timezone.utc).isoformat()
        self.report.ok = all(s.status == "pass" for s in self.report.steps) and bool(self.report.steps)
        out = self.out_dir / "results.json"
        out.write_text(json.dumps(asdict(self.report), indent=2), encoding="utf-8")
        print(json.dumps(asdict(self.report), indent=2), flush=True)
        return 0 if self.report.ok else 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--ics-url", required=True)
    parser.add_argument("--only", choices=["demo", "on-device", "all"], default="all")
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    driver = Driver(out, args.ics_url)
    try:
        if args.only in ("demo", "all"):
            driver.scenario_demo()
        if args.only in ("on-device", "all"):
            driver.scenario_on_device()
    except Exception as exc:  # noqa: BLE001
        print(f"Driver aborted: {exc}", file=sys.stderr, flush=True)
        driver.dump_ui("aborted")
        driver.shot("aborted")
    return driver.finish()


if __name__ == "__main__":
    sys.exit(main())
