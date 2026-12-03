#!/usr/bin/env python3
"""Test de non-régression responsivité : scrollWidth == innerWidth.

Vérifie qu'aucune page publique de l'app ne déborde horizontalement,
sur plusieurs viewports, contre un SERVEUR LOCAL (build de prod local).

Usage:
    python scripts/responsive-ci.py --font-cache <dossier-préparé>

Pages couvertes (celles où le bug Navbar a été mesuré en prod <=360px) :
    /catalogue, /, /suivi, /login
Viewports couverts : 320, 360, 390, 414.

Sort : exit code 0 si toutes les combinaisons passent, sinon exit code 1
et la liste des échecs (avec l'élément coupable en débordement).
"""

from urllib.parse import urljoin, urlsplit

from playwright.sync_api import Error, expect, sync_playwright

PAGES = ["/catalogue", "/", "/suivi", "/login"]
VIEWPORTS = [320, 360, 390, 414]

JS_SCAN = """
() => {
  const iw = window.innerWidth;
  const docW = document.documentElement.scrollWidth;
  if (!(docW > iw + 1)) {
    return { innerW: iw, scrollW: docW, hasOverflow: false, offenders: [] };
  }
  const offenders = [];
  document.querySelectorAll('*').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.right > iw + 1 || r.left < -1) {
      offenders.push({
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || '').trim().slice(0, 40),
        cls: (typeof el.className === 'string') ? el.className.slice(0, 100) : String(el.className),
        left: Math.round(r.left),
        right: Math.round(r.right),
        w: Math.round(r.width),
      });
    }
  });
  const seen = new Set();
  const uniq = [];
  for (const o of offenders) {
    const k = o.tag + '|' + o.cls;
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(o);
  }
  return { innerW: iw, scrollW: docW, hasOverflow: true, offenders: uniq.slice(0, 20) };
}
"""


def _safe(s: str) -> str:
    return s.encode("ascii", "backslashreplace").decode("ascii")


STUDY_PATH = "/v1/catalog/study/typologies"
DEMO_TYPOLOGIES = [
    {"type": "STUDIO", "surface": 28},
    {"type": "T2", "surface": {"min": 46.5, "max": 52}},
    {"type": "T3", "surface": {"min": 64, "max": 69}},
    {"type": "T4", "surface": None},
    {"type": "T5", "surface": 105},
]
DENIED_HOSTS = ("immo-les-terrasse.com", "api.immo-les-terrasse.com")


def origin(url):
    parsed = urlsplit(url)
    return parsed.scheme, parsed.netloc


class NetworkPolicy:
    def __init__(self, base_url, api_url, fonts):
        self.origins = {origin(base_url), origin(api_url)}
        for url in (base_url, api_url):
            parsed = urlsplit(url)
            if parsed.scheme != "http" or not parsed.port or parsed.netloc != f"127.0.0.1:{parsed.port}":
                raise ValueError("Le serveur Web et l’API de recette doivent utiliser 127.0.0.1.")
        self.fonts = fonts
        self.denied = set()

    def install(self, context):
        context.on("request", self.observe)
        context.route("**/*", self.handle)
        context.route_web_socket("**/*", self.deny_websocket)

    def permitted(self, url):
        return origin(url) in self.origins or url in self.fonts

    def observe(self, request):
        if not self.permitted(request.url):
            self.denied.add(("requête", urlsplit(request.url).hostname or "(sans hôte)"))

    def deny_websocket(self, socket):
        self.denied.add(("WebSocket", urlsplit(socket.url).hostname or "(sans hôte)"))
        socket.close()

    def handle(self, route):
        url = route.request.url
        if url in self.fonts:
            mime, data = self.fonts[url]
            route.fulfill(content_type=mime, headers={"Access-Control-Allow-Origin": "*"}, body=data)
        elif not self.permitted(url):
            self.denied.add(("requête", urlsplit(url).hostname or "(sans hôte)"))
            route.abort()
        else:
            response = route.fetch(max_redirects=0, timeout=15000)
            location = response.headers.get("location")
            if 300 <= response.status < 400 and location:
                destination = urljoin(url, location)
                if not self.permitted(destination):
                    self.denied.add(("redirection", urlsplit(destination).hostname or "(sans hôte)"))
                    route.abort()
                    return
            route.fulfill(response=response)

    def assert_clean(self):
        if self.denied:
            raise RuntimeError(f"Accès réseau interdits pendant la recette : {sorted(self.denied)}")


def verify_browser_guard(browser, base_url, api_url):
    with browser.new_context(service_workers="block") as context:
        policy = NetworkPolicy(base_url, api_url, {})
        policy.install(context)
        page = context.new_page()
        for target in (f"https://{DENIED_HOSTS[0]}/", f"{api_url}/__ci_redirect"):
            try:
                page.goto(target, timeout=5000)
            except Error:
                pass  # Le contrôle porte sur l’enregistrement du refus, pas sur le timeout.
        assert policy.denied == {("requête", DENIED_HOSTS[0]), ("redirection", DENIED_HOSTS[1])}, policy.denied
        try:
            policy.assert_clean()
        except RuntimeError as error:
            print(f"Sonde Chromium attendue — {error}")
        else:
            raise AssertionError("Une tentative interdite doit faire échouer le contrôle.")


def open_page(page, base_url, api_url, path):
    if path in ("/", "/catalogue"):
        with page.expect_response(lambda response: response.url == api_url + STUDY_PATH) as pending:
            page.goto(base_url + path, wait_until="networkidle", timeout=45000)
        response = pending.value
        assert response.ok and response.json() == {"status": "available", "typologies": DEMO_TYPOLOGIES}
        grid = page.get_by_role("group", name="Typologies envisagées")
        expect(grid.locator("article")).to_have_count(5)
        expect(grid.get_by_role("heading")).to_have_text(
            ["Studio", "Appartement T2", "Appartement T3", "Appartement T4", "Appartement T5"],
        )
        expect(grid.get_by_text("Surface indicative · 46,5 à 52 m²")).to_be_visible()
        if path == "/catalogue":
            grid.get_by_role("button", name="Découvrir cette typologie — Appartement T2").click()
            dialog = page.get_by_role("dialog", name="Appartement T2")
            expect(dialog.get_by_text("Surface indicative · 46,5 à 52 m²")).to_be_visible()
            dialog.get_by_role("button", name="Fermer la fiche").click()
            expect(dialog).to_have_count(0)
    elif path == "/suivi":
        with page.expect_response(lambda response: response.url == api_url + "/v1/portal/dashboard") as pending:
            page.goto(base_url + path, wait_until="networkidle", timeout=45000)
        assert pending.value.ok
        expect(page.get_by_text("Bonjour Client de recette", exact=False)).to_be_visible()
        expect(page.locator("main").get_by_role("link", name="Donnez votre avis").first).to_have_attribute("href", "/avis")
    else:
        page.goto(base_url + path, wait_until="networkidle", timeout=45000)
    assert page.url == base_url + path
    counts = page.evaluate("""async () => {
      const loaded = await Promise.all(['Inter', 'Fraunces', 'IBM Plex Mono']
        .map(font => document.fonts.load('400 16px "' + font + '"')));
      return loaded.map(faces => faces.length);
    }""")
    assert all(counts), "Les polices de production doivent être servies par le cache de recette."


def run_responsive(base_url, api_url, fonts, channel=None):
    failures = []
    total = 0
    passed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel=channel, args=[
            "--no-sandbox",
            "--disable-background-networking",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        ])
        try:
            with browser.new_context(service_workers="block") as context:
                policy = NetworkPolicy(base_url, api_url, fonts)
                policy.install(context)
                page = context.new_page()
                try:
                    for page_path in PAGES:
                        for wp in VIEWPORTS:
                            total += 1
                            page.set_viewport_size({"width": wp, "height": 844})
                            open_page(page, base_url, api_url, page_path)
                            page.wait_for_timeout(1800)
                            policy.assert_clean()
                            result = page.evaluate(JS_SCAN)
                            if result["hasOverflow"]:
                                failures.append({"page": page_path, "viewport": wp, **result})
                            else:
                                passed += 1
                            print(f"{page_path:>10} @ {wp:>3}px -> scrollW={result['scrollW']} innerW={result['innerW']} "
                                  f"{'FAIL' if result['hasOverflow'] else 'ok'}")
                    assert not context.service_workers, "Aucun service worker ne doit contourner le routage de test."
                finally:
                    policy.assert_clean()
            verify_browser_guard(browser, base_url, api_url)
        finally:
            browser.close()

    print(f"\n{passed}/{total} combinaisons OK")
    if failures:
        print(f"\nECHEC : {len(failures)} combinaison(s) en debit horizontal :")
        for f in failures:
            print(f"  - {f['page']} @ {f['viewport']}px (scrollW={f['scrollW']} innerW={f['innerW']})")
            for o in f["offenders"]:
                print(f"       <{o['tag']}> left={o['left']} right={o['right']} w={o['w']} "
                      f"text={_safe(o['text'])} cls={_safe(o['cls'])}")
        return 1
    print("OK : aucune page ne deborde horizontalement.")
    return 0
