#!/usr/bin/env python3
"""Render the README screenshots from the module's real template, view builder, and CSS.

The generator is fully self-contained: it serves the repository over a local HTTP
server, renders synthetic sample data in headless Chromium via Playwright, and
writes docs/images/{ledger,phantoms,endings}.png at the standard 800x922 Foundry
window size (device scale factor 1.25).
"""

from __future__ import annotations

import argparse
import contextlib
import functools
import http.server
import os
from pathlib import Path
import socketserver
import sys
import threading

try:
    from playwright.sync_api import sync_playwright
except ImportError as error:  # pragma: no cover - dependency hint
    raise SystemExit("Playwright is required: pip install playwright && playwright install chromium") from error


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "docs" / "images"
VIEWS = ("ledger", "phantoms", "endings")
WINDOW_SIZE = {"width": 800, "height": 922}
DEVICE_SCALE_FACTOR = 1.25


class ScreenshotRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Serve .mjs and font files with the correct content types."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
        ".js": "text/javascript",
        ".css": "text/css",
        ".hbs": "text/plain; charset=utf-8",
        ".json": "application/json",
        ".woff2": "font/woff2",
        ".webp": "image/webp",
        ".png": "image/png",
    }

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        if os.environ.get("SCREENSHOT_DEBUG"):
            super().log_message(format, *args)


class LocalServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


@contextlib.contextmanager
def serve_repository(root: Path):
    handler = functools.partial(ScreenshotRequestHandler, directory=str(root))
    server = LocalServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def capture(out_dir: Path, browser_executable: str | None = None, timeout_ms: int = 30000) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []
    with serve_repository(REPO_ROOT) as base_url, sync_playwright() as playwright:
        launch_options = {"headless": True, "args": ["--no-sandbox", "--force-color-profile=srgb"]}
        if browser_executable:
            launch_options["executable_path"] = browser_executable
        browser = playwright.chromium.launch(**launch_options)
        try:
            context = browser.new_context(
                viewport=WINDOW_SIZE,
                device_scale_factor=DEVICE_SCALE_FACTOR,
                locale="en-US",
                color_scheme="light",
            )
            page = context.new_page()
            errors: list[str] = []
            page.on("console", lambda message: errors.append(f"[console:{message.type}] {message.text}") if message.type == "error" else None)
            page.on("pageerror", lambda error: errors.append(f"[pageerror] {error}"))
            for view in VIEWS:
                page.goto(f"{base_url}/tools/screenshots/harness.html?view={view}", wait_until="domcontentloaded")
                page.wait_for_function("() => window.__screenshotReady === true", timeout=timeout_ms)
                render_error = page.evaluate("() => window.__screenshotError || null")
                if render_error:
                    raise RuntimeError(f"Screenshot harness failed for {view}: {render_error}\n" + "\n".join(errors))
                output = out_dir / f"{view}.png"
                page.locator("#campaign-window").screenshot(path=str(output), animations="disabled")
                outputs.append(output)
            if errors:
                print("Screenshot browser warnings/errors:", file=sys.stderr)
                for error in errors:
                    print(f"  {error}", file=sys.stderr)
            context.close()
        finally:
            browser.close()
    return outputs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output directory (default: docs/images)")
    parser.add_argument("--browser", default=os.environ.get("SCREENSHOT_BROWSER") or None, help="Optional Chromium executable path")
    args = parser.parse_args(argv)
    out_dir = args.out if args.out.is_absolute() else (REPO_ROOT / args.out)
    outputs = capture(out_dir, browser_executable=args.browser)
    for output in outputs:
        print(f"Saved {output.relative_to(REPO_ROOT) if output.is_relative_to(REPO_ROOT) else output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
