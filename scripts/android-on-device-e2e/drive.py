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
import shlex
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import uiautomator2 as u2
from PIL import Image

from device_event_seed import device_event_window, timezone_from_prop

PKG = "com.sachshaus.beacon"
SHARE_PKG = "com.sachshaus.beacon.e2eshare"
ACTIVITY = "com.sachshaus.beacon/.MainActivity"
FAMILY_NAME = "E2E Family"
MEMBER_NAME = "Casey"
MEMBER_PIN = "2468"
ICS_FEED_NAME = "E2E Calendar"
EVENT_TITLE = "E2E Soccer Practice"
DEVICE_EVENT_TITLE = "E2E Device Practice"
DEVICE_EVENT_TITLE_EDITED = "E2E Device Practice Edited"
DEVICE_CAL_NAME = "Beacon E2E"
BACKUP_NAME = "beacon-e2e-backup.json"
# Dashboard after Try Demo shows demo members, not the Rivera family name
# (that name is only in the Calendar header).
DEMO_MEMBER = "Alex"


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
        self.d.implicitly_wait(2.0)
        self.d.set_orientation("n")

    def adb(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["adb", *args],
            check=False,
            text=True,
            capture_output=True,
        )

    def adb_shell(self, *args: str) -> subprocess.CompletedProcess[str]:
        # `adb shell` joins argv and the device shell splits on spaces and `&`.
        # Quote every argument so calendar names and content URIs stay intact.
        return self.adb("shell", shlex.join(args))

    def emulator_timezone_name(self) -> str:
        result = self.adb_shell("getprop", "persist.sys.timezone")
        line = (result.stdout or "").strip().splitlines()
        name = line[0].strip() if line else ""
        return name or "UTC"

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

    def has_text(self, text: str) -> bool:
        return bool(self.d(text=text).exists or self.d(textContains=text).exists)

    def has_desc(self, desc: str) -> bool:
        return bool(
            self.d(description=desc).exists or self.d(descriptionContains=desc).exists
        )

    def hide_keyboard(self) -> None:
        # Never send Back — that can leave the add-member form.
        try:
            self.d.set_fastinput_ime(True)
        except Exception:
            pass
        time.sleep(0.3)

    def edit_nodes(self):
        return self.d(className="android.widget.EditText")

    def _edit_dump_attrs(self) -> list[dict[str, str]]:
        """WebView placeholders land in accessibility `hint`. uiautomator2 `.info`
        often omits that key, so match against the hierarchy dump as well."""
        try:
            root = ET.fromstring(self.d.dump_hierarchy())
        except Exception:
            return []
        attrs: list[dict[str, str]] = []
        for node in root.iter("node"):
            if node.attrib.get("class") == "android.widget.EditText":
                attrs.append(node.attrib)
        return attrs

    @staticmethod
    def _bounds_key(bounds) -> str:
        if isinstance(bounds, dict):
            return (
                f"[{bounds.get('left')},{bounds.get('top')}]"
                f"[{bounds.get('right')},{bounds.get('bottom')}]"
            )
        return str(bounds or "")

    def find_edit(self, *, password: bool | None = None, hint_contains: str | None = None):
        nodes = self.edit_nodes()
        if not nodes.exists:
            return None
        dump_edits = self._edit_dump_attrs()
        dump_by_bounds = {attrs.get("bounds", ""): attrs for attrs in dump_edits}
        for i in range(nodes.count):
            info = nodes[i].info
            dump = dump_by_bounds.get(self._bounds_key(info.get("bounds"))) or (
                dump_edits[i] if i < len(dump_edits) else {}
            )
            hint = (
                (info.get("hint") or "")
                + (dump.get("hint") or "")
                + (info.get("contentDescription") or "")
                + (dump.get("content-desc") or "")
            )
            text = (info.get("text") or "") or (dump.get("text") or "")
            is_password = bool(info.get("password")) or dump.get("password") == "true"
            if password is True and not is_password and "****" not in text and "PIN" not in hint:
                continue
            if password is False and is_password:
                continue
            if hint_contains and hint_contains not in hint and hint_contains not in text:
                continue
            return nodes[i]
        return None

    def swipe_up(self) -> None:
        self.d.swipe(0.55, 0.78, 0.55, 0.28, 0.25)
        time.sleep(0.35)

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

    def wait_any_text(self, texts: list[str], timeout: float = 30.0) -> str:
        deadline = time.time() + timeout
        while time.time() < deadline:
            for text in texts:
                if self.has_text(text):
                    return text
            time.sleep(0.4)
        raise TimeoutError(f"Timed out waiting for any of: {texts!r}")

    def scroll_to_text(self, text: str, timeout: float = 30.0, swipes: int = 16):
        deadline = time.time() + timeout
        for _ in range(swipes + 1):
            if time.time() > deadline:
                break
            if self.has_text(text):
                return self.wait_text(text, timeout=2)
            self.swipe_up()
        return self.wait_text(text, timeout=max(1.0, deadline - time.time()))

    def choose_kid_display_member(self) -> None:
        # The Kid Display heading can be on-screen while the member picker is
        # still below the fold.
        self.scroll_to_text("Choose a member", timeout=40, swipes=20)
        spinner = self.d(className="android.widget.Spinner", textContains="Choose a member")
        if spinner.exists:
            spinner.click()
        else:
            self.tap_text("Choose a member")
        time.sleep(0.6)
        # Native <select> options include the avatar, e.g. "🧑 Casey".
        self.wait_text(MEMBER_NAME, timeout=10)
        self.tap_text(MEMBER_NAME)
        time.sleep(0.4)
        self.scroll_to_text("Start", timeout=15)

    def tap_node(self, node) -> None:
        """Send a real touch at the node center.

        WebView accessibility ACTION_CLICK can focus a button without firing
        its JS handler, which left onboarding stuck on Welcome.
        """
        info = node.info or {}
        bounds = info.get("bounds") or {}
        left = int(bounds.get("left") or 0)
        top = int(bounds.get("top") or 0)
        right = int(bounds.get("right") or 0)
        bottom = int(bounds.get("bottom") or 0)
        if right > left and bottom > top:
            self.d.click((left + right) // 2, (top + bottom) // 2)
        else:
            node.click()
        time.sleep(0.6)

    def tap_text(self, text: str, timeout: float = 30.0) -> None:
        self.tap_node(self.wait_text(text, timeout=timeout))

    def tap_clickable_label(self, text: str, timeout: float = 30.0) -> None:
        """Tap the clickable share-sheet row that contains `text`.

        Chooser labels are not themselves clickable. A center tap on the
        subtitle can land while the list is still rebuilding after direct-share
        targets arrive, and ChooserActivity then drops the gesture.
        """
        node = self.wait_text(text, timeout=timeout)
        try:
            root = ET.fromstring(self.d.dump_hierarchy())
        except Exception:
            self.tap_node(node)
            return
        match = None
        for candidate in root.iter("node"):
            label = candidate.attrib.get("text") or ""
            if label == text or text in label:
                match = candidate
                break
        if match is None:
            self.tap_node(node)
            return
        clickable = match
        parent = {child: ancestor for ancestor in root.iter("node") for child in ancestor}
        while clickable is not None and clickable.attrib.get("clickable") != "true":
            clickable = parent.get(clickable)
        bounds = (clickable if clickable is not None else match).attrib.get("bounds") or ""
        parsed = self._parse_bounds(bounds)
        if parsed is None:
            self.tap_node(node)
            return
        left, top, right, bottom = parsed
        self.d.click((left + right) // 2, (top + bottom) // 2)
        time.sleep(0.6)

    @staticmethod
    def _parse_bounds(bounds: str) -> tuple[int, int, int, int] | None:
        if not (bounds.startswith("[") and "][" in bounds):
            return None
        try:
            left_top, right_bottom = bounds.split("][")
            left, top = left_top.lstrip("[").split(",")
            right, bottom = right_bottom.rstrip("]").split(",")
            return int(left), int(top), int(right), int(bottom)
        except ValueError:
            return None

    def tap_text_scrolled(self, text: str, timeout: float = 30.0) -> None:
        self.tap_node(self.scroll_to_text(text, timeout=timeout))

    def tap_nav(self, label: str, timeout: float = 30.0) -> None:
        """Sidebar / settings nav items expose their label as text in the WebView."""
        deadline = time.time() + timeout
        while time.time() < deadline:
            if self.d(text=label).exists:
                self.tap_node(self.d(text=label))
                return
            if self.has_desc(label):
                node = self.d(description=label)
                if not node.exists:
                    node = self.d(descriptionContains=label)
                self.tap_node(node)
                return
            time.sleep(0.4)
        raise TimeoutError(f"Timed out waiting for nav: {label!r}")

    def set_edit(self, node, value: str) -> None:
        node.click()
        try:
            node.clear_text()
        except Exception:
            pass
        node.set_text(value)
        time.sleep(0.3)

    def set_field_near_placeholder(self, placeholder: str, value: str) -> None:
        if placeholder:
            try:
                self.tap_text(placeholder, timeout=5)
            except TimeoutError:
                pass
        nodes = self.d(className="android.widget.EditText")
        if not nodes.exists:
            raise RuntimeError(f"No EditText for {placeholder!r}")
        count = nodes.count
        target = nodes[0]
        for i in range(count):
            info = nodes[i].info
            text = info.get("text") or ""
            hint = info.get("hint") or ""
            if placeholder and (placeholder in text or placeholder in hint):
                target = nodes[i]
                break
            if not text or text == placeholder:
                target = nodes[i]
        self.set_edit(target, value)

    def dismiss_checklist_if_present(self) -> None:
        if self.d(text="Skip for now").exists:
            self.d(text="Skip for now").click()
            time.sleep(0.5)

    def webview_package_version(self) -> str:
        """Best-effort Android System WebView / Chrome version for the device."""
        for pkg in (
            "com.google.android.webview",
            "com.android.webview",
            "com.android.chrome",
        ):
            proc = self.adb("shell", "dumpsys", "package", pkg)
            out = proc.stdout or ""
            for line in out.splitlines():
                line = line.strip()
                if line.startswith("versionName="):
                    return f"{pkg} {line.split('=', 1)[1]}"
        update = self.adb("shell", "dumpsys", "webviewupdate")
        text = (update.stdout or "").strip()
        if text:
            first = text.splitlines()[0].strip()
            return first[:200]
        return "unknown"

    def assert_webview_reaches_nav_bar(self, *, tolerance_px: int = 8) -> str:
        """Fail if SystemBars double-pads: WebView must meet the nav bar.

        With EdgeToEdge + a single SystemBars inset, the WebView bottom sits at
        (or within a few px of) the system navigation bar top. A ~nav-height
        gap means the window already excluded the bar and SystemBars padded again.
        """
        wv = self.d(className="android.webkit.WebView")
        if not wv.exists:
            raise AssertionError("WebView not found")
        wv_bounds = wv.info.get("bounds") or {}
        wv_bottom = int(wv_bounds.get("bottom", 0))
        display = self.d.window_size()
        display_h = int(display[1] if isinstance(display, (tuple, list)) else display.get("height", 0))

        nav_top = None
        for rid in (
            "com.android.systemui:id/navigation_bar_frame",
            "com.android.systemui:id/navigation_bar",
            "com.android.systemui:id/nav_bar_frame",
        ):
            nav = self.d(resourceId=rid)
            if nav.exists:
                nav_top = int((nav.info.get("bounds") or {}).get("top", 0))
                break
        if nav_top is None:
            # 3-button nav is typically ~48–64dp; fall back to display bottom.
            nav_top = display_h

        gap = nav_top - wv_bottom
        version = self.webview_package_version()
        detail = (
            f"webview_bottom={wv_bottom} nav_top={nav_top} display_h={display_h} "
            f"gap={gap}px webview={version}"
        )
        print(f"    inset-check {detail}", flush=True)
        if gap > tolerance_px:
            raise AssertionError(
                f"WebView does not reach the nav bar ({detail}). "
                "Likely double system-bar inset (enable EdgeToEdge before SystemBars pad)."
            )
        return detail

    def webview_bottom(self) -> int:
        wv = self.d(className="android.webkit.WebView")
        if not wv.exists:
            raise AssertionError("WebView not found")
        return int((wv.info.get("bounds") or {}).get("bottom", 0))

    def assert_keyboard_resizes_webview(self, edit_node) -> str:
        """Focus a field and require the WebView to shrink for the IME.

        MainActivity uses adjustResize and Capacitor SystemBars pads the
        WebView parent with imeInsets.bottom while the keyboard is visible.
        """
        before = self.webview_bottom()
        edit_node.click()
        # IME show and the SystemBars inset land on later frames. Keep requiring
        # the WebView to shrink by more than 8px; only wait until that happens.
        deadline = time.time() + 8
        after = before
        ime_shown = False
        while True:
            after = self.webview_bottom()
            ime = self.adb("shell", "dumpsys", "input_method")
            ime_out = ime.stdout or ""
            ime_shown = (
                "mInputShown=true" in ime_out
                or "mIsInputViewShown=true" in ime_out
                or "isInputViewShown=true" in ime_out
            )
            if ime_shown and after < before - 8:
                break
            if time.time() >= deadline:
                break
            time.sleep(0.25)
        detail = f"webview_bottom before={before} after={after} ime_shown={ime_shown}"
        print(f"    keyboard-check {detail}", flush=True)
        if after >= before - 8:
            # Some emulators report IME without shrinking the WebView bounds;
            # still require evidence the soft input is up.
            if not ime_shown:
                raise AssertionError(
                    f"Keyboard did not resize the WebView and IME is not shown ({detail})"
                )
            raise AssertionError(
                f"Keyboard did not shrink the WebView ({detail}). "
                "Expected adjustResize + SystemBars IME pad."
            )
        return detail

    def assert_fab_clears_last_assignee(self) -> str:
        """Fail if the Omni-Add FAB overlaps a calendar task assignee badge."""
        path = self.shot_dir / "a-demo-fab-check.png"
        self.d.screenshot(str(path))
        im = Image.open(path).convert("RGB")
        w, h = im.size
        px = im.load()

        blues: list[tuple[int, int]] = []
        for y in range(max(0, h - 420), h - 80, 2):
            for x in range(max(0, w - 280), w - 8, 2):
                r, g, b = px[x, y]
                if b > 180 and r < 130 and 70 < g < 210:
                    blues.append((x, y))
        if not blues:
            raise AssertionError("Omni-Add FAB not found in calendar screenshot")
        fab_l = min(p[0] for p in blues)
        fab_t = min(p[1] for p in blues)
        fab_r = max(p[0] for p in blues)
        fab_b = max(p[1] for p in blues)

        def row_is_painted(top: int, bottom: int) -> bool:
            # WebView 83 still exposes clipped overflow nodes as visible.
            # A painted task row has dark title pixels left of the FAB.
            dark = 0
            total = 0
            y0 = max(0, top)
            y1 = min(h, bottom)
            x0 = max(0, w - 420)
            x1 = max(x0 + 1, fab_l - 8)
            for y in range(y0, y1, 2):
                for x in range(x0, x1, 3):
                    r, g, b = px[x, y]
                    total += 1
                    if r < 80 and g < 80 and b < 80:
                        dark += 1
            return total > 0 and dark >= 6

        overlapping: list[str] = []
        checked = 0
        skipped_clipped = 0
        for name in ("Alex", "Jordan", "Sam", "Riley"):
            nodes = self.d(text=name, className="android.widget.TextView")
            if not nodes.exists:
                continue
            for i in range(nodes.count):
                bounds = nodes[i].info.get("bounds") or {}
                top = int(bounds.get("top", 0))
                # Filter pills sit in the header; assignee names are in the
                # calendar Tasks list on the right.
                if top < 400:
                    continue
                bottom = int(bounds.get("bottom", 0))
                if not row_is_painted(top, bottom):
                    skipped_clipped += 1
                    continue
                left = int(bounds.get("left", 0)) - 36
                right = int(bounds.get("right", 0)) + 8
                pad_bottom = bottom + 8
                pad_top = top - 8
                checked += 1
                overlaps = not (
                    right <= fab_l
                    or left >= fab_r
                    or pad_bottom <= fab_t
                    or pad_top >= fab_b
                )
                if overlaps:
                    overlapping.append(f"{name}@{bounds}")

        detail = (
            f"fab=({fab_l},{fab_t})-({fab_r},{fab_b}) "
            f"assignees_checked={checked} clipped_skipped={skipped_clipped} "
            f"overlapping={overlapping or 'none'}"
        )
        print(f"    fab-check {detail}", flush=True)
        if checked == 0:
            raise AssertionError("No painted calendar task assignee badges found")
        if overlapping:
            raise AssertionError(
                f"Omni-Add FAB covers a task assignee badge ({detail})"
            )
        return detail

    def open_settings(self) -> None:
        self.dismiss_checklist_if_present()
        self.tap_nav("Settings")
        self.wait_any_text(["General", "Family Members", "Integrations"], timeout=20)

    def leave_settings(self) -> None:
        # Settings has a back control; otherwise tap Dashboard in the sidebar.
        if self.d(text="Dashboard").exists:
            self.tap_nav("Dashboard")
        elif self.d(description="Back").exists:
            self.d(description="Back").click()
            time.sleep(0.6)
        self.dismiss_checklist_if_present()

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

    def tap_kid_clock(self) -> None:
        # WebView exposes the clock aria-label as button text, not content-desc.
        deadline = time.time() + 30
        clock = None
        while time.time() < deadline:
            if self.d(text="Clock").exists:
                clock = self.d(text="Clock")
                break
            if self.d(description="Clock").exists:
                clock = self.d(description="Clock")
                break
            if self.d(descriptionContains="Clock").exists:
                clock = self.d(descriptionContains="Clock")
                break
            time.sleep(0.3)
        if clock is None:
            raise AssertionError("Kid Display Clock control not found")
        for _ in range(5):
            clock.click()
            time.sleep(0.15)

    def submit_pin(self, pin: str) -> None:
        self.wait_any_text(["Enter PIN", "PIN"], timeout=15)
        pin_field = (
            self.find_edit(password=True)
            or (self.d(description="PIN") if self.d(description="PIN").exists else None)
            or (self.d(className="android.widget.EditText") if self.d(className="android.widget.EditText").exists else None)
        )
        if pin_field is None:
            raise AssertionError("PIN field not found")
        self.set_edit(pin_field, pin)
        self.hide_keyboard()
        self.tap_text("Continue")

    def unlock_kid_display(self, pin: str) -> None:
        self.tap_kid_clock()
        self.submit_pin(pin)

    def backup_on_device(self) -> bool:
        check = self.adb("shell", "ls", f"/sdcard/Download/{BACKUP_NAME}")
        if check.returncode == 0 and BACKUP_NAME in (check.stdout or ""):
            return True
        find = self.adb(
            "shell",
            "find",
            "/sdcard",
            "/storage/emulated/0",
            "-name",
            BACKUP_NAME,
        )
        return BACKUP_NAME in (find.stdout or "")

    # ---- scenarios ----

    def scenario_demo(self) -> None:
        def run():
            self.launch_fresh()
            self.wait_text("Welcome to Beacon", timeout=60)
            self.shot("demo-onboarding")
            self.tap_text("Try Demo")
            # Reload into the dashboard. Family name Rivera is not on that screen.
            self.wait_any_text(
                [f"Filter chores for {DEMO_MEMBER}", DEMO_MEMBER, "Skip for now"],
                timeout=60,
            )
            self.dismiss_checklist_if_present()
            if not self.has_text(DEMO_MEMBER):
                raise AssertionError(f"Demo member {DEMO_MEMBER} not visible")
            self.tap_nav("Calendar")
            self.wait_text("Rivera", timeout=30)
            inset = self.assert_webview_reaches_nav_bar()
            fab = self.assert_fab_clears_last_assignee()
            return f"Demo loaded with Rivera family; {inset}; {fab}"

        self.step("a-demo", "Fresh install → Try Demo → demo loads", run)

    def scenario_on_device(self) -> None:
        def enter_on_device():
            self.launch_fresh()
            self.wait_text("Welcome to Beacon", timeout=60)
            self.tap_text("Use on this device (no server)")
            started = time.time()
            deadline = started + 60
            retried = False
            while time.time() < deadline:
                if self.has_text("Settings") or self.has_text("Skip for now"):
                    break
                if (
                    not retried
                    and time.time() - started >= 8
                    and self.has_text("Welcome to Beacon")
                ):
                    self.tap_text("Use on this device (no server)", timeout=5)
                    retried = True
                    continue
                time.sleep(0.5)
            self.dismiss_checklist_if_present()
            if not (self.has_text("Settings") or self.has_desc("Settings")):
                raise AssertionError("On-device dashboard did not load")
            return "On-device mode entered"

        self.step("b1-on-device", "Fresh install → Use on this device", enter_on_device)

        def setup_family():
            self.open_settings()
            self.tap_nav("General")
            self.wait_text("Family Name", timeout=20)
            edits = self.d(className="android.widget.EditText")
            if not edits.exists:
                raise RuntimeError("No family name field")
            keyboard = self.assert_keyboard_resizes_webview(edits[0])
            self.set_edit(edits[0], FAMILY_NAME)
            self.hide_keyboard()
            time.sleep(0.6)
            self.tap_nav("Family Members")
            self.wait_text("Add Member", timeout=20)
            self.tap_text("+ Add Member") if self.has_text("+ Add Member") else self.tap_text("Add Member")
            self.wait_text("Name", timeout=20)
            edits = self.d(className="android.widget.EditText")
            if not edits.exists:
                raise RuntimeError("No member name field")
            self.set_edit(edits[0], MEMBER_NAME)
            if self.has_text("Child"):
                self.tap_text("Child")
            self.hide_keyboard()
            self.scroll_to_text("Family PIN", timeout=25)
            # WebView maps aria-label to hint, not content-desc. The field also
            # exposes placeholder text "****".
            pin = self.find_edit(password=True, hint_contains="Family PIN")
            if pin is None:
                pin = self.find_edit(password=True)
            if pin is None and self.d(text="****").exists:
                pin = self.d(text="****")
            if pin is None:
                raise RuntimeError("Family PIN field not found")
            self.set_edit(pin, MEMBER_PIN)
            self.hide_keyboard()
            self.scroll_to_text("Add Member", timeout=20)
            buttons = self.d(text="Add Member")
            buttons[buttons.count - 1].click()
            time.sleep(1.2)
            if not self.has_text(MEMBER_NAME):
                raise AssertionError(f"Member {MEMBER_NAME} not listed")
            return f"Family {FAMILY_NAME} with {MEMBER_NAME} PIN set; {keyboard}"

        self.step("b2-family", "Set up a family with a PIN", setup_family)

        def add_ics():
            self.open_settings()
            self.tap_nav("Integrations")
            # Direct sign-in sits above the feed form. The placeholder is a
            # hint, not visible text, and the heading can be on screen while
            # the weather search box is the only EditText.
            try:
                self.scroll_to_text("Calendar feeds (ICS)", timeout=25)
            except TimeoutError:
                pass
            deadline = time.time() + 25
            name_field = None
            while time.time() < deadline:
                name_field = self.find_edit(hint_contains="Feed name")
                if name_field is not None:
                    break
                self.swipe_up()
            if name_field is None:
                raise RuntimeError("No ICS name field")
            self.set_edit(name_field, ICS_FEED_NAME)
            url_field = (
                self.find_edit(hint_contains="https://")
                or self.find_edit(hint_contains="ical")
                or self.find_edit(hint_contains="calendar.google")
            )
            if url_field is None:
                raise RuntimeError("No ICS URL field")
            self.set_edit(url_field, self.ics_url)
            self.hide_keyboard()
            self.scroll_to_text("Add feed", timeout=15)
            self.tap_text("Add feed")
            deadline = time.time() + 45
            while time.time() < deadline:
                if self.has_text(ICS_FEED_NAME) and not self.has_text("Could not add"):
                    break
                if self.has_text("Could not add"):
                    raise AssertionError("ICS add failed in UI")
                time.sleep(0.5)
            else:
                raise AssertionError(f"ICS feed {ICS_FEED_NAME} not listed after add")
            if self.has_text("Refresh feeds"):
                self.tap_text("Refresh feeds")
                time.sleep(3)
            self.leave_settings()
            self.tap_nav("Calendar")
            deadline = time.time() + 45
            while time.time() < deadline:
                if self.has_text(EVENT_TITLE):
                    return f"ICS event visible: {EVENT_TITLE}"
                time.sleep(0.5)
            raise AssertionError(f"ICS event {EVENT_TITLE!r} not visible on calendar")

        self.step("b3-ics", "Add https ICS feed and confirm events", add_ics)

        def seed_and_show_device_calendar():
            # Pre-grant so Settings does not need a system permission dialog.
            for perm in (
                "android.permission.READ_CALENDAR",
                "android.permission.WRITE_CALENDAR",
            ):
                self.adb("shell", "pm", "grant", PKG, perm)

            # Local calendar account + event via CalendarContract (no Google account).
            # Inserting a calendar is a sync-adapter write: the URI must carry
            # caller_is_syncadapter plus the account name and type.
            cal_uri = (
                "content://com.android.calendar/calendars"
                "?caller_is_syncadapter=true"
                "&account_name=beacon-e2e"
                "&account_type=LOCAL"
            )
            inserted = self.adb_shell(
                "content",
                "insert",
                "--uri",
                cal_uri,
                "--bind",
                "account_name:s:beacon-e2e",
                "--bind",
                "account_type:s:LOCAL",
                "--bind",
                f"name:s:{DEVICE_CAL_NAME}",
                "--bind",
                f"calendar_displayName:s:{DEVICE_CAL_NAME}",
                "--bind",
                "calendar_access_level:i:700",
                "--bind",
                "ownerAccount:s:beacon-e2e",
                "--bind",
                "calendar_color:i:-16776961",
                "--bind",
                "calendar_timezone:s:UTC",
                "--bind",
                "visible:i:1",
                "--bind",
                "sync_events:i:1",
            )
            if inserted.returncode != 0 or "Error" in (inserted.stderr or "") or "Exception" in (
                (inserted.stdout or "") + (inserted.stderr or "")
            ):
                raise AssertionError(
                    "Failed to seed local calendar: "
                    f"stdout={inserted.stdout!r} stderr={inserted.stderr!r}"
                )
            query = self.adb_shell(
                "content",
                "query",
                "--uri",
                "content://com.android.calendar/calendars",
                "--projection",
                "_id:calendar_displayName",
            )
            cal_id = None
            for line in (query.stdout or "").splitlines():
                if DEVICE_CAL_NAME in line and "_id=" in line:
                    # row: _id=3, calendar_displayName=Beacon E2E
                    for part in line.replace(",", " ").split():
                        if part.startswith("_id="):
                            cal_id = part.split("=", 1)[1].strip()
                            break
            if not cal_id:
                raise AssertionError(
                    f"Seeded calendar {DEVICE_CAL_NAME!r} not found: {query.stdout!r}"
                )

            # Today sidebar filters by the emulator's local calendar day.
            # Keep the seeded start on that day even near midnight.
            tz_name = self.emulator_timezone_name()
            local_tz = timezone_from_prop(tz_name)
            start, end = device_event_window(datetime.now(local_tz))
            start_ms = int(start.timestamp() * 1000)
            end_ms = int(end.timestamp() * 1000)
            insert = self.adb_shell(
                "content",
                "insert",
                "--uri",
                "content://com.android.calendar/events",
                "--bind",
                f"calendar_id:i:{cal_id}",
                "--bind",
                f"title:s:{DEVICE_EVENT_TITLE}",
                "--bind",
                f"dtstart:l:{start_ms}",
                "--bind",
                f"dtend:l:{end_ms}",
                "--bind",
                f"eventTimezone:s:{tz_name}",
                "--bind",
                "allDay:i:0",
            )
            if insert.returncode != 0 or "Error" in ((insert.stdout or "") + (insert.stderr or "")):
                raise AssertionError(
                    f"Failed to seed calendar event: stdout={insert.stdout!r} stderr={insert.stderr!r}"
                )

            self.open_settings()
            self.tap_nav("Integrations")
            self.wait_text("Calendars on this device", timeout=20)
            self.scroll_to_text("Use device calendars", timeout=20)
            if self.has_text("Use device calendars"):
                self.tap_text("Use device calendars")
                time.sleep(2)
            deadline = time.time() + 30
            while time.time() < deadline:
                if self.has_text(DEVICE_CAL_NAME) or self.has_text("Turn off device calendars"):
                    break
                time.sleep(0.5)
            else:
                raise AssertionError("Device calendars did not enable / list")

            # enable() auto-selects every calendar when the selection is empty.
            if not self.has_text(DEVICE_CAL_NAME):
                raise AssertionError(f"Seeded calendar {DEVICE_CAL_NAME!r} not listed after enable")

            if self.has_text("Refresh calendars"):
                self.tap_text("Refresh calendars")
                time.sleep(2)

            self.leave_settings()
            self.tap_nav("Calendar")
            deadline = time.time() + 45
            while time.time() < deadline:
                if self.has_text(DEVICE_EVENT_TITLE):
                    break
                time.sleep(0.5)
            else:
                raise AssertionError(f"Device event {DEVICE_EVENT_TITLE!r} not visible")

            # Week view opens the event details popover first. The title field
            # is on the editor, reached with Open / edit.
            self.d(textContains=DEVICE_EVENT_TITLE).click()
            self.wait_text("Open / edit", timeout=15)
            self.tap_text("Open / edit")
            deadline = time.time() + 15
            title = None
            while time.time() < deadline:
                title = self.find_edit(hint_contains="Event title") or self.find_edit()
                if title is not None:
                    break
                time.sleep(0.4)
            if title is None:
                raise RuntimeError("Event title field not found for device event edit")
            self.set_edit(title, DEVICE_EVENT_TITLE_EDITED)
            self.hide_keyboard()
            self.tap_text("Save")
            deadline = time.time() + 30
            while time.time() < deadline:
                if self.has_text(DEVICE_EVENT_TITLE_EDITED):
                    return f"Device calendar event seeded, shown, and edited ({DEVICE_EVENT_TITLE_EDITED})"
                time.sleep(0.5)
            raise AssertionError(
                f"Edited device event {DEVICE_EVENT_TITLE_EDITED!r} not visible"
            )

        self.step(
            "b3b-device-cal",
            "Seed device calendar event, show in Beacon, edit it",
            seed_and_show_device_calendar,
        )

        def pin_gates_kid_display():
            self.open_settings()
            self.tap_nav("Display")
            self.choose_kid_display_member()
            self.tap_text("Start")
            self.tap_kid_clock()
            self.submit_pin("0000")
            time.sleep(0.8)
            if self.has_text("Open Settings") or self.has_text("Exit Kid Display"):
                raise AssertionError("Wrong PIN should not unlock parent menu")
            if self.has_text("Enter PIN") or self.find_edit(password=True) is not None:
                self.submit_pin(MEMBER_PIN)
            else:
                self.unlock_kid_display(MEMBER_PIN)
            self.wait_text("Open Settings", timeout=15)
            if not self.has_text("Exit Kid Display"):
                raise AssertionError("Exit Kid Display missing after PIN")
            self.tap_text("Exit Kid Display")
            time.sleep(1)
            return "PIN gated Kid Display; correct PIN unlocked"

        self.step("b4-pin", "PIN gates Kid Display settings", pin_gates_kid_display)

        def persist_across_relaunch():
            self.relaunch()
            self.dismiss_checklist_if_present()
            deadline = time.time() + 45
            seen = False
            while time.time() < deadline:
                if self.has_text(FAMILY_NAME) or self.has_text(MEMBER_NAME):
                    seen = True
                    break
                time.sleep(0.4)
            if not seen:
                self.open_settings()
                self.tap_nav("Family Members")
                if not self.has_text(MEMBER_NAME):
                    raise AssertionError("Family data did not persist after relaunch")
            self.open_settings()
            self.tap_nav("Display")
            self.choose_kid_display_member()
            self.tap_text("Start")
            self.tap_kid_clock()
            self.submit_pin(MEMBER_PIN)
            self.wait_text("Open Settings", timeout=15)
            if self.has_text("Exit Kid Display"):
                self.tap_text("Exit Kid Display")
                time.sleep(1)
            return "Data and PIN persisted after force-stop/relaunch"

        self.step("b5-persist", "Force-stop/relaunch keeps data and PIN", persist_across_relaunch)

        def export_share():
            self.leave_settings()
            self.open_settings()
            self.tap_nav("Integrations")
            self.scroll_to_text("Export backup (JSON)", timeout=30)
            self.tap_text("Export backup (JSON)")
            deadline = time.time() + 30
            label = ""
            while time.time() < deadline:
                if self.has_text("Save to Downloads"):
                    label = "Save to Downloads"
                    break
                if self.has_text("Beacon E2E Share Catcher"):
                    label = "Beacon E2E Share Catcher"
                    break
                time.sleep(0.4)
            if not label:
                raise AssertionError("Share sheet did not show Save to Downloads target")
            # ChooserActivity rebuilds the list when Drive and other targets
            # resolve. Wait until that pass finishes before the first tap.
            time.sleep(2.5)
            if self.has_text("Save to Downloads"):
                label = "Save to Downloads"
            elif self.has_text("Beacon E2E Share Catcher"):
                label = "Beacon E2E Share Catcher"
            self.tap_clickable_label(label, timeout=10)
            retry_deadline = time.time() + 15
            while time.time() < retry_deadline:
                if self.backup_on_device():
                    return f"Backup shared to Downloads as {BACKUP_NAME}"
                if self.has_text("Save to Downloads"):
                    self.tap_clickable_label("Save to Downloads", timeout=5)
                elif self.has_text("Beacon E2E Share Catcher"):
                    self.tap_clickable_label("Beacon E2E Share Catcher", timeout=5)
                time.sleep(0.8)
            raise AssertionError("Backup file not found in shared storage after share")

        self.step("b6-export", "Export backup via real share sheet to Downloads", export_share)

        def clear_and_restore():
            self.adb("shell", "am", "force-stop", PKG)
            self.adb("shell", "pm", "clear", PKG)
            time.sleep(1)
            self.adb("shell", "am", "start", "-n", ACTIVITY)
            self.wait_text("Welcome to Beacon", timeout=60)
            self.tap_text("Use on this device (no server)")
            deadline = time.time() + 60
            while time.time() < deadline:
                if self.has_text("Settings") or self.has_text("Skip for now"):
                    break
                time.sleep(0.4)
            self.dismiss_checklist_if_present()
            self.open_settings()
            self.tap_nav("Integrations")
            self.scroll_to_text("Import backup (JSON)", timeout=30)
            self.tap_text("Import backup (JSON)")
            deadline = time.time() + 40
            picked = False
            while time.time() < deadline:
                if self.has_text(BACKUP_NAME):
                    self.tap_text(BACKUP_NAME)
                    picked = True
                    break
                for label in ("Downloads", "Download", "Show roots"):
                    if self.d(description="Show roots").exists:
                        self.d(description="Show roots").click()
                        time.sleep(0.5)
                        break
                    if self.has_text(label):
                        self.tap_text(label)
                        break
                time.sleep(0.4)
            if not picked:
                raise AssertionError("Could not pick backup in system file picker")
            time.sleep(3)
            deadline = time.time() + 60
            restored = False
            while time.time() < deadline:
                if self.has_text(FAMILY_NAME) or self.has_text(MEMBER_NAME):
                    restored = True
                    break
                if self.has_text("Skip for now"):
                    self.d(text="Skip for now").click()
                time.sleep(0.5)
            if not restored:
                self.open_settings()
                if self.has_text("Family Members"):
                    self.tap_nav("Family Members")
                if not self.has_text(MEMBER_NAME):
                    raise AssertionError("Restored family data not visible")
            return "Backup restored via system file picker; family data returned"

        self.step("b7-restore", "Clear app data and restore via system file picker", clear_and_restore)

    def finish(self) -> int:
        self.report.finished_at = datetime.now(timezone.utc).isoformat()
        self.report.ok = all(s.status == "pass" for s in self.report.steps) and bool(
            self.report.steps
        )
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
