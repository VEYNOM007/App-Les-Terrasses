"""Teste les deux builds locaux du catalogue avec des données de démonstration interceptées."""

import argparse
import re
import struct
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


API_PORT = 3111
TYPES = ("Studio", "T2", "T3", "T4", "T5")
VIEWPORTS = {
    "ordinateur": (1440, 900), "tablette": (768, 1024), "mobile": (390, 844),
    "compact-767": (767, 1024), "tablette-820": (820, 1180), "tablette-1024": (1024, 768),
}
TITLES = {kind: kind if kind == "Studio" else f"Appartement {kind}" for kind in TYPES}
CTA = "Participez à notre étude de marché"
MISSING = "Surface indicative à préciser"
NOTICE = "Les surfaces, la distribution intérieure et les caractéristiques architecturales sont indicatives"


def demo_unit(key, kind, surface, price="15000000", block="Bloc A démo"):
    return {
        "id": key, "type": kind, "surface": surface, "price": price, "status": "DISPONIBLE",
        "currency": "XOF", "blockName": block, "blockFrontage": "", "floor": 2, "hasRendu3D": False,
        "block": {"name": block, "frontage": ""}, "planImage": None, "virtualTourUrl": None,
        "marketingDescription": None, "highlights": [],
        "media": [{"id": "demo-photo", "url": "/masterplan-les-terrasses.jpg",
                   "altText": "Image témoin du mode commercial", "type": "PHOTO", "sortOrder": 0}],
    }


def demo_project(key, name, units, views=None):
    return {
        "id": key, "name": name, "location": "Gbodjomé · Togo", "description": None,
        "siteMapImageUrl": None, "marketingInfo": None, "views": views,
        "blocks": [{"id": key + "-bloc", "name": "Bloc A démo", "views": None,
                    "units": [{field: unit[field] for field in ("id", "type", "status")} for unit in units]}],
    }


def install_fixtures(context, app_url, fonts_dir, commercial=False):
    """Intercepte tout accès réseau. Seul le serveur Next.js local reste joignable."""
    app = urlparse(app_url)
    if app.scheme != "http" or app.hostname != "127.0.0.1" or not app.port:
        raise ValueError("Le serveur doit être une adresse HTTP locale sur 127.0.0.1.")
    units = [
        demo_unit("demo-studio", "STUDIO", 28),
        demo_unit("demo-t2-a", "T2", 46.5),
        demo_unit("demo-t2-b", "T2", 52),
        demo_unit("demo-t3-a", "T3", 64),
        demo_unit("demo-t3-b", "T3", 69),
        demo_unit("demo-t5", "T5", 105),
        demo_unit("demo-commerce", "COMMERCE", 80),
    ]
    foreign = demo_unit("autre-studio", "STUDIO", 412, "40000000", "Bloc extérieur démo")
    views = [{
        "id": "demo-aerial", "title": "Vue d’ensemble de démonstration", "category": "aerial",
        "imageUrl": "/masterplan-les-terrasses.jpg",
        "hotspots": [{"id": "demo-spot", "label": "Accès au logement démo",
                      "targetType": "UNIT", "targetId": units[0]["id"], "top": "45%", "left": "55%"}],
    }]
    own = demo_project("demo-terrasses", "Résidence Les Terrasses", units, views)
    other = demo_project("demo-autre", "Autre résidence", [foreign])
    groups = []
    for kind in ("STUDIO", "T2", "T3", "T5", "COMMERCE"):
        entries = [unit for unit in [*units, foreign] if unit["type"] == kind]
        groups.append({"type": kind, "totalUnits": len(entries), "availableUnits": len(entries),
                       "minPrice": entries[0]["price"], "units": entries})
    calls = []
    state = {"unavailable": False, "fail_surfaces": False, "signed_in": False, "accept_survey": False}
    fonts = {"Fraunces.ttf": "Fraunces", "Inter.ttf": "Inter"}
    headers = {"Access-Control-Allow-Origin": app_url, "Access-Control-Allow-Credentials": "true",
               "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "content-type"}

    def handle(route):
        request = route.request
        url = urlparse(request.url)
        if (url.scheme, url.hostname, url.port) == ("http", "127.0.0.1", app.port):
            route.continue_()
        elif url.hostname == "fonts.googleapis.com" and fonts_dir:
            css = "\n".join(f"@font-face {{ font-family: '{name}'; font-weight: 100 900; "
                            f"src: url('http://127.0.0.1:{API_PORT}/demo-fonts/{file}') format('truetype'); }}"
                            for file, name in fonts.items())
            route.fulfill(content_type="text/css", body=css)
        elif (url.scheme, url.hostname, url.port) == ("http", "127.0.0.1", API_PORT):
            if request.method == "OPTIONS":
                route.fulfill(status=204, headers=headers)
                return
            calls.append((request.method, url.path))
            if url.path.startswith("/demo-fonts/") and fonts_dir:
                file = url.path.rsplit("/", 1)[-1]
                if file in fonts:
                    route.fulfill(status=200, headers=headers, content_type="font/ttf",
                                  body=(fonts_dir / file).read_bytes())
                    return
            if request.method == "POST" and url.path == "/v1/survey" and state["accept_survey"]:
                state["survey_payload"] = request.post_data_json
                route.fulfill(status=201, headers=headers, json={"id": "recette-synthetique"})
                return
            if request.method != "GET":
                route.fulfill(status=401, headers=headers, json={"message": "Écriture désactivée pendant le test"})
                return
            if url.path == "/v1/catalog/study/typologies":
                surfaces = [28, {"min": 46.5, "max": 52}, {"min": 64, "max": 69}, None, 105]
                if state["fail_surfaces"]:
                    route.fulfill(status=503, headers=headers, json={"message": "Défaillance simulée"})
                    return
                route.fulfill(headers=headers, json={
                    "status": "unavailable" if state["unavailable"] else "available",
                    "typologies": [{"type": kind.upper(), "surface": None if state["unavailable"] else surface}
                                   for kind, surface in zip(TYPES, surfaces)],
                })
            elif url.path == "/v1/auth/me" and state["signed_in"]:
                route.fulfill(headers=headers, json={
                    "id": "demo-client", "fullName": "Client de démonstration",
                    "email": "client@example.invalid", "role": "ACHETEUR", "kycStatus": "NON_SOUMIS",
                })
            elif url.path == "/v1/portal/dashboard" and state["signed_in"]:
                route.fulfill(headers=headers, json=[])
            elif not commercial and (url.path.startswith("/v1/catalog/") or url.path.startswith("/v1/construction/")):
                route.fulfill(status=403, headers=headers, json={"message": "Indisponible en mode étude"})
            elif url.path == "/v1/catalog/projects":
                route.fulfill(headers=headers, json=[own, other])
            elif url.path == "/v1/catalog/typologies":
                route.fulfill(headers=headers, json=groups)
            elif url.path == "/v1/catalog/units/demo-studio/payment-preview":
                route.fulfill(headers=headers, json={"unitId": "demo-studio", "unitType": "STUDIO",
                              "totalAmount": "15000000", "currency": "XOF",
                              "downPaymentPercent": 20, "installments": []})
            elif url.path.startswith("/v1/catalog/units/"):
                unit = next((unit for unit in [*units, foreign] if unit["id"] == url.path.rsplit("/", 1)[-1]), None)
                route.fulfill(status=200 if unit else 404, headers=headers, json=unit or {})
            else:
                route.fulfill(status=401, headers=headers, json={"message": "Session de test anonyme"})
        else:
            route.abort()

    context.route("**/*", handle)
    return calls, state


def screenshot(page, path, width=None, height=None, full_page=False):
    page.evaluate("document.fonts.ready")
    page.screenshot(path=path, full_page=full_page, animations="disabled", scale="css")
    actual_width, actual_height = struct.unpack(">II", path.read_bytes()[16:24])
    if width is not None:
        assert actual_width == width and actual_height == height, path


def contrast(locator):
    return locator.evaluate("""el => {
      const rgb = color => color.match(/[\\d.]+/g).map(Number);
      const luminance = ([r,g,b]) => [r,g,b].map(n => n / 255)
        .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
        .reduce((sum,n,i) => sum + n * [.2126,.7152,.0722][i], 0);
      const color = rgb(getComputedStyle(el).color);
      let bg;
      for (let node=el; node; node=node.parentElement) {
        const candidate = rgb(getComputedStyle(node).backgroundColor);
        if (candidate.length === 3 || candidate[3] === 1) { bg=candidate; break; }
      }
      const [dark,light] = [luminance(color),luminance(bg)].sort((a,b) => a-b);
      return (light + .05) / (dark + .05);
    }""")


def assert_conceptual(area):
    assert area.locator("img, iframe, canvas, video").count() == 0
    absent = r"\b(?:Bloc [A-Z]|Étage|FCFA|Disponible|Réserver|Paiement|Local commercial|lot N°)\b"
    assert not re.search(absent, area.inner_text(), re.IGNORECASE)


def study_scenario(browser, args, device, width, height):
    context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1,
                                  locale="fr-FR", service_workers="block")
    calls, state = install_fixtures(context, args.study, args.fonts_dir)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(args.study + "/catalogue", wait_until="networkidle")
    expect(page.get_by_role("link", name="Typologies", exact=True).first).to_be_visible()
    expect(page.get_by_role("link", name="Catalogue 3D", exact=True)).to_have_count(0)
    section = page.locator("#grille-biens")
    grid = section.get_by_role("group", name="Typologies envisagées")
    filters = section.get_by_role("group", name="Filtrer les typologies")
    rows = grid.locator("article")
    expect(rows).to_have_count(5)
    assert rows.get_by_role("heading").all_text_contents() == list(TITLES.values())
    expect(rows.nth(0)).to_contain_text("28 m²")
    expect(rows.nth(1)).to_contain_text("46,5 à 52 m²")
    expect(rows.nth(2)).to_contain_text("64 à 69 m²")
    expect(rows.nth(3)).to_contain_text(MISSING)
    expect(rows.nth(4)).to_contain_text("105 m²")
    expect(section.get_by_text(NOTICE, exact=False)).to_be_visible()
    all_filter = filters.get_by_role("button", name="Toutes les typologies", exact=True)
    expect(all_filter).to_have_attribute("aria-pressed", "true")
    assert_conceptual(section)
    assert contrast(section.get_by_role("link", name=CTA)) >= 4.5
    assert contrast(rows.first.get_by_text("Surface indicative · 28 m²")) >= 4.5
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    nav = page.get_by_role("navigation", name="Navigation principale")
    expect(nav.get_by_role("link", name="Donnez votre avis")).to_have_count(1)
    if width < 1024:
        menu = nav.get_by_role("button", name="Ouvrir le menu")
        menu.click()
        expect(nav.get_by_role("link", name="Connexion")).to_be_visible()
        expect(nav.get_by_role("link", name="Donnez votre avis")).to_have_count(1)
        if args.captures and device == "tablette":
            screenshot(page, args.captures / "menu-tablette.png", width, height)
        nav.get_by_role("button", name="Fermer le menu").click()
    else:
        expect(nav.get_by_role("link", name="Connexion")).to_be_visible()
    if width >= 640:
        assert grid.evaluate("""element => {
          const box = element.getBoundingClientRect();
          const cards = [...element.children].map(card => card.getBoundingClientRect());
          const lastRow = cards.filter(card => card.top === cards.at(-1).top);
          return Math.abs((lastRow[0].left + lastRow.at(-1).right) / 2 - (box.left + box.right) / 2) < 2
            && cards.every(card => Math.abs(card.width - cards[0].width) < 2);
        }""")
    if args.captures:
        screenshot(page, args.captures / f"catalogue-{device}.png", width, height)
        screenshot(page, args.captures / f"catalogue-complet-{device}.png", full_page=True)
    for kind in TYPES:
        title = TITLES[kind]
        button = filters.get_by_role("button", name=kind, exact=True)
        button.press("Enter")
        expect(button).to_have_attribute("aria-pressed", "true")
        expect(rows).to_have_count(1)
        expect(rows.first.get_by_role("heading", name=title, exact=True)).to_be_visible()
        opener = grid.get_by_role("button", name=f"Découvrir cette typologie — {title}", exact=True)
        surface = rows.first.locator("p").last.inner_text()
        opener.focus()
        opener.press("Enter")
        dialog = page.get_by_role("dialog", name=title, exact=True)
        expect(dialog).to_be_visible()
        expect(dialog.get_by_text(surface, exact=True)).to_be_visible()
        assert_conceptual(dialog)
        expect(dialog.get_by_role("button", name="Fermer la fiche")).to_be_focused()
        page.keyboard.press("Tab")
        expect(dialog.get_by_role("link", name=CTA)).to_be_focused()
        assert contrast(dialog.get_by_role("link", name=CTA)) >= 4.5
        if args.captures and kind in ("Studio", "T3", "T5"):
            screenshot(page, args.captures / f"fiche-{kind.lower()}-{device}.png", width, height)
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(opener).to_be_focused()
    all_filter.click()
    expect(rows).to_have_count(5)

    page.goto(args.study + "/i/instagram", wait_until="networkidle")
    expect(page).to_have_url(re.compile(r"/avis\?src=instagram-bio$"))
    page.wait_for_function("document.cookie.includes('lt_src=instagram-bio')")
    page.goto(args.study, wait_until="networkidle")
    preview = page.locator("#catalogue")
    expect(preview.locator("article")).to_have_count(5)
    expect(preview.get_by_text("Surface indicative · 46,5 à 52 m²")).to_be_visible()
    expect(preview.get_by_text(MISSING)).to_be_visible()
    assert_conceptual(preview)
    assert not re.search(r"\d\s+logements?\b", preview.inner_text())
    expect(page.get_by_text("Environ 3 minutes", exact=False).first).to_be_visible()
    assert page.locator("img[src='/masterplan-les-terrasses.jpg']").count() > 0
    if args.captures:
        preview.evaluate("element => element.scrollIntoView({block:'start', behavior:'instant'})")
        screenshot(page, args.captures / f"accueil-typologies-{device}.png", width, height)
    preview.get_by_role("link", name="Découvrir les typologies").click()
    expect(page).to_have_url(re.compile(r"/catalogue$"))
    section.get_by_role("link", name=CTA).click()
    expect(page).to_have_url(re.compile(r"/avis$"))
    assert any(c["name"] == "lt_src" and c["value"] == "instagram-bio" for c in context.cookies())

    page.goto(args.study + "/catalogue?unit=demo-studio&block=demo-terrasses#grille-biens",
              wait_until="networkidle")
    expect(rows).to_have_count(5)
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.evaluate("document.fonts.ready")
    expect(rows.get_by_text("Surface indicative · 28 m²")).to_be_visible()
    assert section.get_by_role("heading", level=1).evaluate(
        "title => title.getBoundingClientRect().top >= document.querySelector('nav').getBoundingClientRect().bottom")
    assert {path for _, path in calls if path.startswith(("/v1/catalog/", "/v1/construction/"))} == {
        "/v1/catalog/study/typologies"}
    assert not any(path.startswith("/v1/survey") for method, path in calls if method == "POST")
    if device == "ordinateur":
        state["unavailable"] = True
        page.reload(wait_until="networkidle")
        expect(section.get_by_role("status")).to_contain_text("momentanément indisponibles")
        expect(grid.get_by_text(MISSING)).to_have_count(5)
        state["unavailable"] = False
        state["fail_surfaces"] = True
        page.reload(wait_until="networkidle")
        expect(section.get_by_role("status")).to_contain_text("momentanément indisponibles")
        expect(grid.get_by_text(MISSING)).to_have_count(5)
    state["signed_in"] = True
    page.goto(args.study + "/suivi", wait_until="networkidle")
    expect(page).to_have_url(args.study + "/suivi")
    expect(page.locator("main").get_by_role("link", name="Donnez votre avis").first).to_have_attribute("href", "/avis")
    assert ("GET", "/v1/portal/dashboard") in calls
    assert {path for _, path in calls if path.startswith(("/v1/catalog/", "/v1/construction/"))} == {
        "/v1/catalog/study/typologies"}
    assert not errors, errors
    context.close()
    print(f"{device} {width}×{height} : cinq fiches, clavier, filtres, contrastes, accueil, accès direct et attribution OK.")


def survey_scenario(browser, args):
    email = "recette@example.invalid"
    for consent in (False, True):
        context = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        calls, state = install_fixtures(context, args.study, args.fonts_dir)
        state["accept_survey"] = True
        page = context.new_page()
        page.goto(args.study + "/i/instagram", wait_until="networkidle")
        page.get_by_role("button", name="Commencer").click()
        progress = page.get_by_role("progressbar")
        steps = int(progress.get_attribute("aria-valuemax"))
        selected = {}
        for step in range(1, steps):
            expect(progress).to_have_attribute("aria-valuenow", str(step))
            choice = page.locator("fieldset input:is([type=radio],[type=checkbox])").first
            if choice.count() > 0:
                choice.locator("..").click()
            option = page.locator("select").first
            if option.count() > 0:
                selected[option.get_attribute("id")] = option.select_option(index=1)[0]
            page.get_by_role("button", name="Suivant").click()
        expect(progress).to_have_attribute("aria-valuenow", str(steps))
        page.get_by_label("E-mail (facultatif)").fill(email)
        if consent:
            page.get_by_role("checkbox", name=re.compile("J'accepte")).check()
        page.get_by_role("button", name="Envoyer", exact=True).click()
        expect(page.get_by_role("heading", name="Merci !")).to_be_visible()
        payload = state["survey_payload"]
        assert payload["source"] == "instagram-bio"
        assert set(selected) == {"acquisitionHorizon", "livingArea", "financingMode"}
        assert all(payload[key] == value for key, value in selected.items())
        assert payload["contact"] == ({"email": email, "whatsapp": None, "consent": True} if consent else None)
        assert [(method, path) for method, path in calls if method == "POST"] == [("POST", "/v1/survey")]
        context.close()
    print(f"Questionnaire : {steps} étapes, options facultatives, consentement, source Instagram et envois simulés vérifiés.")


def commercial_scenario(browser, args):
    context = browser.new_context(viewport={"width": 1440, "height": 900}, service_workers="block")
    calls, _ = install_fixtures(context, args.commercial, args.fonts_dir, commercial=True)
    page = context.new_page()
    page.goto(args.commercial + "/catalogue", wait_until="networkidle")
    grid = page.locator("#grille-biens")
    expect(page.get_by_role("link", name="Catalogue 3D", exact=True).first).to_be_visible()
    expect(grid.get_by_text("FCFA", exact=False).first).to_be_visible()
    expect(grid.get_by_text("Bloc A démo · Étage 2").first).to_be_visible()
    expect(grid.get_by_role("button", name="Local Commercial", exact=True)).to_be_visible()
    expect(grid.locator("img").first).to_be_visible()
    grid.get_by_role("button", name="Fiche", exact=True).first.click()
    expect(page.get_by_role("button", name="Fermer la fiche")).to_be_visible()
    expect(page.get_by_text("Studio · Étage 2", exact=True)).to_be_visible()
    page.get_by_role("button", name="Échéancier de paiement").click()
    expect(page.get_by_role("heading", name="Simulateur Financier VEFA")).to_be_visible()
    expect(page.get_by_text("Apport à la réservation", exact=False)).to_be_visible()
    assert ("GET", "/v1/catalog/units/demo-studio/payment-preview") in calls
    page.get_by_role("button", name="Fermer la fiche").click()
    grid.get_by_role("button", name="Réserver", exact=True).first.click()
    expect(page.get_by_role("heading", name="Connexion requise")).to_be_visible()
    assert ("GET", "/v1/catalog/units/demo-studio") in calls
    assert not any(method == "POST" and path.startswith("/v1/survey") for method, path in calls)
    context.close()
    print("Commercial : compteurs de lots, prix, filtre Commerce, médias, fiche individuelle, simulateur et action de réservation conservés.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--study", default="http://127.0.0.1:3112")
    parser.add_argument("--commercial", default="http://127.0.0.1:3113")
    parser.add_argument("--captures", type=Path)
    parser.add_argument("--fonts-dir", type=Path)
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True, exist_ok=True)
    print("Données de démonstration interceptées, sans connexion à une API de production.", flush=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=args.channel, headless=True)
        try:
            for name, dimensions in VIEWPORTS.items():
                study_scenario(browser, args, name, *dimensions)
            survey_scenario(browser, args)
            commercial_scenario(browser, args)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
