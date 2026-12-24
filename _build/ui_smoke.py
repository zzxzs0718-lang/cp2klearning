"""Offline browser checks for the learning workspace (requires Playwright).

Usage: python _build/ui_smoke.py [--browser /path/to/chrome-headless-shell]
        [--screenshots /path/to/output]
No network or CP2K calculations are performed.
"""
import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / "index.html").as_uri()


def verify(condition, message):
    if not condition:
        raise AssertionError(message)


def viewport_fits(page, name):
    sizes = page.evaluate("""() => ({ viewport: innerWidth,
        root: document.documentElement.scrollWidth,
        main: document.querySelector(".content").scrollWidth,
        inner: document.querySelector(".content").clientWidth })""")
    verify(sizes["root"] <= sizes["viewport"] + 1, f"{name} document overflows: {sizes}")
    verify(sizes["main"] <= sizes["inner"] + 1, f"{name} reading area overflows: {sizes}")


def go(page, route):
    page.goto(URL + "#/" + route, wait_until="load")
    page.locator("#view h1").wait_for()
    verify("页面不存在" not in page.locator("#view h1").inner_text(), route)


def shot(page, directory, name):
    if directory:
        page.screenshot(path=str(directory / name), animations="disabled")


def test_workspace(browser, viewport, label, screenshots):
    page = browser.new_page(viewport=viewport, device_scale_factor=1, color_scheme="light")
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    go(page, "")
    verify(page.locator(".route-card").count() == 7, "7 course modules")
    verify(page.locator(".route-links a").count() == 17, "17 direct chapter links")
    viewport_fits(page, label + " home")
    shot(page, screenshots, f"CP2K-{label}-home.png")

    # Menu and navigation at the actual mobile viewport.
    if label == "mobile":
        page.locator("#menu-btn").click()
        verify(page.locator("#menu-btn").get_attribute("aria-expanded") == "true", "menu state")
        page.locator('#sidebar a[href="#/ch01"]').click()
        page.wait_for_function("location.hash === '#/ch01'")
        verify(page.locator("#menu-btn").get_attribute("aria-expanded") == "false", "menu closes on navigation")
    else:
        page.locator(".primary-action").click()
        page.wait_for_function("location.hash === '#/ch01'")

    # Quiz + reading progress persisted through reload.
    page.locator(".q .opt").first.click()
    verify(page.locator(".q.answered").count() == 1, "quiz response")
    verify("已答 1/" in page.locator(".quiz-score").inner_text(), "quiz progress")
    go(page, "board")
    verify(page.locator(".bcard").count() == 17, "board chapter count")
    page.locator('#board-filter [data-f="done"]').click()
    verify(page.locator(".bcard:not(.hide)").count() == 1, "board filter")
    page.reload(wait_until="load")
    verify(page.locator(".bcard.done").count() == 1, "progress survived reload")

    # Search via keyboard, deep link, then keyword query routing.
    page.keyboard.press("Control+k")
    verify(page.locator("#search-overlay").is_visible(), "search overlay")
    page.locator("#search-input").fill("13.7 密度剖面与界面")
    page.locator('#search-results a[href="#/ch13/13-7"]').wait_for()
    page.locator("#search-input").press("Enter")
    page.wait_for_function("location.hash === '#/ch13/13-7'")
    page.wait_for_function("document.getElementById('13-7').getBoundingClientRect().top < 180")
    verify(not page.locator("#search-overlay").is_visible(), "search closes")
    viewport_fits(page, label + " deep-link")
    shot(page, screenshots, f"CP2K-{label}-chapter.png")

    if label == "mobile":
        page.locator("#toc-btn").click()
        verify(page.locator(".toc").is_visible(), "mobile chapter outline")
        page.locator('a[data-toc="13.2"]').click()
        page.wait_for_function("location.hash === '#/ch13/13-2'")
        verify(page.locator("#toc-btn").get_attribute("aria-expanded") == "false", "outline closes")
    else:
        verify(page.locator(".toc").is_visible(), "desktop persistent outline")

    # Source text round trip for every code block, content and width for all 17 lessons.
    total = 0
    for i in range(1, 18):
        ident = f"ch{i:02d}"
        go(page, ident)
        actual = page.evaluate("""id => {
          const data = window.CONTENT[id];
          const expected = data.sections.flatMap(s => s.blocks.filter(b=>b.type==="code").map(b=>Array.isArray(b.text)?b.text.join("\\n"):String(b.text||"")));
          const actual = Array.from(document.querySelectorAll(".sec > .code pre code"), node=>node.textContent);
          return {sections:document.querySelectorAll(".sec").length,expectedSections:data.sections.length,
            count:expected.length,match:JSON.stringify(expected)===JSON.stringify(actual)};
        }""", ident)
        verify(actual["sections"] == actual["expectedSections"], f"{ident} sections")
        verify(actual["match"], f"{ident} copied code differs from source: {actual}")
        total += actual["count"]
        viewport_fits(page, label + " " + ident)
    verify(total == 135, f"135 source code blocks, got {total}")

    go(page, "reference?q=CUTOFF")
    page.locator(".ref-row").first.wait_for()
    verify(page.locator("#refq").input_value() == "CUTOFF", "keyword query prefilled")
    verify("CUTOFF" in page.locator(".ref-row .rk").first.inner_text(), "filtered keyword result")
    viewport_fits(page, label + " reference")
    for route in ("map", "units", "glossary", "scripts", "tools", "about"):
        go(page, route)
        viewport_fits(page, label + " " + route)
    for demo in ("inputbuilder", "grid", "scf", "md", "units"):
        go(page, "tools/" + demo)
        verify(page.locator(".demo-body").count() >= 1, "demo page mounted " + demo)
        verify("演示加载失败" not in page.locator("#view").inner_text(), "demo failed " + demo)
        viewport_fits(page, label + " demo " + demo)
    go(page, "tools/inputbuilder")
    page.locator('select[data-k="task"]').select_option("MD")
    verify("RUN_TYPE MD" in page.locator("[data-out]").inner_text(), "input builder changes input")

    go(page, "ch13/13-7")
    page.locator("#theme-btn").click()
    verify(page.locator("html").get_attribute("data-theme") == "dark", "dark theme")
    shot(page, screenshots, f"CP2K-{label}-dark.png")
    page.reload(wait_until="load")
    verify(page.locator("html").get_attribute("data-theme") == "dark", "dark theme persisted")
    viewport_fits(page, label + " dark")

    page.locator("#search-btn").click()
    page.locator("#search-close").click()
    verify(not page.locator("#search-overlay").is_visible(), "search close button")
    verify(not errors, f"{label} browser errors: {errors}")
    print(f"{label}: {viewport['width']}px, all 17 chapters / 135 code blocks, navigation, progress, quiz, search, 5 demos, dark theme and overflow checks passed")
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    options = {"headless": True}
    if args.browser:
        options["executable_path"] = args.browser
    with sync_playwright() as p:
        browser = p.chromium.launch(**options)
        test_workspace(browser, {"width": 1440, "height": 1000}, "desktop", args.screenshots)
        test_workspace(browser, {"width": 390, "height": 844}, "mobile", args.screenshots)
        browser.close()
