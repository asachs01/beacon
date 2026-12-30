#!/usr/bin/env python3
"""Patch App-target build settings for manual Distribution signing.

Used by .github/workflows/ios-testflight.yml. The workflow embeds a base64
copy of this file so a checkout of an older tag (for example v1.80.2) still
gets the patch without relying on tree contents. Keep the workflow blob in
sync: the readiness test compares them.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

path = Path("ios/App/App.xcodeproj/project.pbxproj")
text = path.read_text()
team = os.environ["APPLE_TEAM_ID"]
profile = os.environ["PROFILE_NAME"]
bundle = "PRODUCT_BUNDLE_IDENTIFIER = com.sachshaus.beacon;"
esc = profile.replace("\\", "\\\\").replace('"', '\\"')
settings = {
    "CODE_SIGN_STYLE": "Manual",
    "CODE_SIGN_IDENTITY": '"Apple Distribution"',
    "DEVELOPMENT_TEAM": team,
    "PROVISIONING_PROFILE_SPECIFIER": '"%s"' % esc,
}


def patch_block(match: re.Match[str]) -> str:
    block = match.group(0)
    if bundle not in block:
        return block
    for key, value in settings.items():
        if re.search(r"\b%s = " % re.escape(key), block):
            block = re.sub(
                r"%s = [^;]*;" % re.escape(key),
                "%s = %s;" % (key, value),
                block,
                count=1,
            )
        else:
            block = block.replace(
                bundle,
                "%s = %s;\n\t\t\t\t%s" % (key, value, bundle),
                1,
            )
    return block


new_text, count = re.subn(r"buildSettings = \{[^{}]*\}", patch_block, text)
if count < 1 or bundle not in new_text:
    raise SystemExit(
        "Could not find App target buildSettings with com.sachshaus.beacon"
    )
path.write_text(new_text)
print("Patched App-target manual signing in", path)
