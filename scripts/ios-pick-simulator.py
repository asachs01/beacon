#!/usr/bin/env python3
"""Print the UDID of an available iOS Simulator matching name + OS.

Used by .github/workflows/ios-xcode27-verify.yml. Reads SIM_DEVICE_NAME and
SIM_OS from the environment (for example name=iPhone 18 Pro, OS=27.2).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys


def main() -> int:
    name = os.environ.get("SIM_DEVICE_NAME", "").strip()
    os_ver = os.environ.get("SIM_OS", "").strip()
    if not name or not os_ver:
        print("SIM_DEVICE_NAME and SIM_OS are required", file=sys.stderr)
        return 2

    raw = subprocess.check_output(
        ["xcrun", "simctl", "list", "devices", "available", "-j"],
        text=True,
    )
    data = json.loads(raw)
    needle = f"iOS-{os_ver.replace('.', '-')}"

    for runtime, devices in data.get("devices", {}).items():
        # Keys look like com.apple.CoreSimulator.SimRuntime.iOS-27-2
        if needle not in runtime.replace(".", "-") and needle not in runtime:
            continue
        for device in devices:
            if device.get("name") == name and device.get("isAvailable", True):
                print(device["udid"])
                return 0

    print(
        f"No available simulator named {name!r} for iOS {os_ver}",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
