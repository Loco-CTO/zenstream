"""Run Apple's native Safari through the standard WebDriver HTTP protocol."""
import contextlib
import json
import os
import platform
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

DRIVER = "http://127.0.0.1:49713"
WEB = "http://127.0.0.1:49712"
ELEMENT = "element-6066-11e4-a52e-4f735466cecf"
HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


# These controls are native buttons. The icon-only playback buttons have an
# aria-label but no text node; navigation/menu buttons can have visible text.
FIND_BUTTONS = r"""
    const scope = arguments[0];
    const normalize = value => (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
    return [...document.querySelectorAll(scope + ' button')].filter(button => {
        const name = button.getAttribute('aria-label') || button.innerText;
        const style = getComputedStyle(button);
        return normalize(name) === normalize(arguments[1]) &&
            !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
            button.getAttribute('aria-busy') !== 'true' &&
            !button.closest('[inert], [aria-hidden="true"]') &&
            style.visibility === 'visible' && button.getClientRects().length > 0;
    });
"""

# Return only fixed booleans/counts, never page text, the route ID, cookies,
# session values, or media URLs. This distinguishes a route/auth/scan problem
# from an enabled-control locator problem on the hosted Safari runner.
ALBUM_STATE = r"""
    const buttons = [...document.querySelectorAll('section button')];
    const actions = buttons.filter(button => button.getAttribute('aria-label') === 'Play all');
    const trackLabels = ['Play 01 Direct', 'Play 02 Transcoded'];
    return {
        routeMatched: location.pathname === arguments[0],
        loginForm: Boolean(document.querySelector('input[autocomplete="current-password"]')),
        albumHeading: [...document.querySelectorAll('h1')].some(heading =>
            heading.textContent.trim() === 'Fixture Album'),
        tracks: trackLabels.filter(label =>
            document.querySelector('button[aria-label="' + label + '"]')).length,
        playAllControls: actions.length,
        enabledPlayAllControls: actions.filter(button => !button.disabled).length,
    };
"""


def wait_for(predicate, label, timeout=25, diagnostics=None):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(0.15)
    if diagnostics is not None:
        try:
            state = diagnostics()
        except (DriverError, urllib.error.URLError):
            state = {"probe": "unavailable"}
        label += "; " + json.dumps(state, sort_keys=True, separators=(",", ":"))
    raise RuntimeError(label)


def request(method, route, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        DRIVER + route, data=data, method=method, headers={"Content-Type": "application/json"}
    )
    try:
        with HTTP.open(req, timeout=30) as response:
            return json.load(response).get("value")
    except urllib.error.HTTPError as error:
        payload = json.load(error).get("value", {})
        code = payload.get("error", "unknown error") if isinstance(payload, dict) else "unknown error"
        # A driver message can contain page details; use only the W3C error code.
        raise DriverError(code) from None


class DriverError(RuntimeError):
    pass


class Safari:
    def __init__(self):
        data = request("POST", "/session", {"capabilities": {"alwaysMatch": {"browserName": "safari"}}})
        self.session = data["sessionId"]
        self.capabilities = data["capabilities"]
        if self.capabilities.get("browserName", "").lower() != "safari" or platform.system() != "Darwin":
            raise RuntimeError("The driver did not start native macOS Safari")

    def command(self, method, route, body=None):
        return request(method, "/session/" + self.session + route, body)

    def navigate(self, path):
        self.command("POST", "/url", {"url": WEB + path})

    def js(self, code, *args):
        return self.command("POST", "/execute/sync", {"script": code, "args": args})

    def find(self, selector):
        elements = self.command("POST", "/elements", {"using": "css selector", "value": selector})
        return elements[0][ELEMENT] if elements else None

    def element(self, selector):
        return wait_for(lambda: self.find(selector), "Missing control: " + selector)

    def click(self, element):
        self.command("POST", "/element/" + element + "/click", {})

    def click_button(self, label, scope="body", diagnostics=None):
        def click_if_unique():
            matches = self.js(FIND_BUTTONS, scope, label)
            if len(matches) != 1:
                return False
            try:
                self.click(matches[0][ELEMENT])
            except DriverError as error:
                if str(error) != "stale element reference":
                    raise
                return False
            return True

        wait_for(click_if_unique, "Missing unique enabled button: " + label, diagnostics=diagnostics)

    def type(self, selector, value):
        self.command("POST", "/element/" + self.element(selector) + "/value", {"text": value})


@contextlib.contextmanager
def native_safari():
    with subprocess.Popen(["/usr/bin/safaridriver", "--port", "49713"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as driver:
        safari = None
        try:
            def available():
                try:
                    return request("GET", "/status").get("ready")
                except urllib.error.URLError:
                    return False

            wait_for(available, "SafariDriver did not become ready on the hosted macOS runner", timeout=12)
            safari = Safari()
            yield safari
        finally:
            if safari is not None:
                with contextlib.suppress(Exception):
                    safari.command("DELETE", "")
            driver.terminate()
            try:
                driver.wait(timeout=5)
            except subprocess.TimeoutExpired:
                driver.kill()


def media(browser, kind):
    return browser.js(
        r"""
        const item = document.querySelector(arguments[0]);
        if (!item) return null;
        const url = item.currentSrc || item.src;
        return {
            hls: /\.m3u8(?:[?#]|$)/i.test(url),
            direct: /\/stream(?:[?#]|$)/i.test(url),
            playing: !item.paused && !item.error && item.readyState >= 2,
            time: item.currentTime,
            height: item.videoHeight || 0,
            muted: item.muted,
        };
        """,
        kind,
    )


def running(browser, name, delivery, after=0.3):
    state = media(browser, name)
    if state and state[delivery] and state["playing"] and state["time"] > after:
        return state
    return None


def force_native_hls(browser):
    # Desktop Safari may ordinarily use MSE. This controlled check explicitly
    # selects the app's native branch without changing its UA or player code.
    supported = browser.js(
        """
        const native = document.createElement('video').canPlayType('application/vnd.apple.mpegurl');
        Object.defineProperty(window, 'MediaSource', {configurable:true, value:undefined});
        return Boolean(native) && typeof window.MediaSource === 'undefined';
        """
    )
    if not supported:
        raise RuntimeError("This desktop Safari instance did not expose native HLS")


def test_player(browser):
    lab = Path(os.environ["ZEN_SAFARI_LAB"])
    ids = json.loads((lab / "ids.json").read_text(encoding="utf-8"))
    browser.navigate("/settings")
    browser.type('input[autocomplete="username"]', "safari-fixture-user")
    browser.type('input[autocomplete="current-password"]', os.environ["ZEN_SAFARI_PASSWORD"])
    browser.click(browser.element('form button[type="submit"]'))
    browser.click_button("Playback", 'nav[aria-label="Settings"]')
    browser.click(browser.element('[role="switch"][aria-label="Music Data Saver"]'))
    browser.element('[role="switch"][aria-label="Music Data Saver"][aria-checked="true"]')

    album_path = "/album/" + ids["album"]
    browser.navigate(album_path)

    def album_state():
        return browser.js(ALBUM_STATE, album_path)

    def playable_album():
        state = album_state()
        return (
            state["routeMatched"] and not state["loginForm"] and state["albumHeading"]
            and state["tracks"] == 2 and state["enabledPlayAllControls"] == 1
        )

    wait_for(playable_album, "Authenticated synthetic album was not ready", diagnostics=album_state)
    force_native_hls(browser)
    browser.click_button("Play all", "section", diagnostics=album_state)
    audio_started = wait_for(
        lambda: running(browser, "audio", "direct") or browser.find('[aria-label="Resume audio"]'),
        "The first direct MP3 did not play or expose Safari's autoplay recovery control",
    )
    if isinstance(audio_started, str):
        browser.click(audio_started)
        wait_for(lambda: running(browser, "audio", "direct"), "The direct MP3 did not play after a real Resume click")
    wait_for(lambda: running(browser, "audio", "hls"), "The queue did not advance to playable native AAC HLS without a second click", timeout=35)
    print("PASS: direct MP3 then native AAC HLS in the same queue, with media time advancing.")

    browser.navigate("/play/" + ids["movie"] + "?audio=1&subtitle=off")
    # The video route starts automatically; on a default Safari autoplay block,
    # a real WebDriver click on the in-player control supplies the required gesture.
    wait_for(lambda: (media(browser, "video") or {}).get("direct"), "Default quality did not attach the direct MP4")
    if not running(browser, "video", "direct"):
        button = browser.find('[data-video-playback-frame] button[aria-label="Play"]')
        if button:
            browser.click(button)
    wait_for(lambda: running(browser, "video", "direct"), "The direct MP4 did not decode and advance")
    force_native_hls(browser)
    browser.js("document.querySelector('video').dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));")
    browser.click(browser.element('[data-video-playback-frame] button[aria-label="Settings"]'))
    browser.click_button("Quality", "[data-video-playback-frame]")
    browser.click_button("1 Mbps", "[data-video-playback-frame]")
    wait_for(lambda: (media(browser, "video") or {}).get("hls"), "Lower quality did not attach a native HLS manifest", timeout=35)
    if not running(browser, "video", "hls"):
        browser.js("document.querySelector('video').dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));")
        button = browser.find('[data-video-playback-frame] button[aria-label="Play"]')
        if button:
            browser.click(button)
    first = wait_for(lambda: running(browser, "video", "hls"), "The native HLS video did not decode and advance")["time"]
    wait_for(lambda: running(browser, "video", "hls", after=first + 0.25), "Native HLS video stalled after its first frame")
    print("PASS: direct MP4 and native HLS video both decoded and advanced in desktop Safari.")


def main():
    try:
        with native_safari() as browser:
            version = browser.capabilities.get("browserVersion", "unknown")
            print(f"Native desktop Safari WebDriver started: Safari {version} / macOS {platform.mac_ver()[0]} / {platform.machine()}.")
            if "--preflight" not in sys.argv:
                test_player(browser)
    except (RuntimeError, urllib.error.URLError, KeyError, ValueError) as error:
        print(f"::error::{type(error).__name__}: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
