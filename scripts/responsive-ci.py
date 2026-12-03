#!/usr/bin/env python3
"""Build and run the responsive check with a local synthetic HTTP API."""

import argparse
import concurrent.futures
import json
import os
import re
import runpy
import subprocess
import tempfile
import threading
import time
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
NEXT = WEB / "node_modules/next/dist/bin/next"
NODE_GUARD = ROOT / "scripts/ci-local-network.cjs"
FONT_HOSTS = ("fonts.googleapis.com", "fonts.gstatic.com")
FONT_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"


class NoFontRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def font_asset(url, host):
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != host:
        raise ValueError(f"Origine de police interdite : {parsed.hostname}")
    request = Request(url, headers={"User-Agent": FONT_AGENT})
    opener = build_opener(ProxyHandler({}), NoFontRedirects())
    with opener.open(request, timeout=20) as response:
        return response.headers.get_content_type(), response.read()


def prepare_fonts(cache):
    layout = (WEB / "app/layout.tsx").read_text(encoding="utf-8")
    (css_url,) = re.findall(r'href="(https://fonts\.googleapis\.com/css2\?[^"]+)"', layout)
    css_mime, css = font_asset(css_url, FONT_HOSTS[0])
    if css_mime != "text/css":
        raise RuntimeError("La feuille de styles des polices est indisponible.")
    urls = sorted(set(re.findall(r"""url\(['"]?([^)'"]+)""", css.decode("utf-8"))))
    if not urls:
        raise RuntimeError("La feuille de styles ne contient aucune police.")
    cache.mkdir(parents=True, exist_ok=True)
    records = {css_url: (css_mime, css)}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        for url, asset in zip(urls, executor.map(lambda url: font_asset(url, FONT_HOSTS[1]), urls)):
            records[url] = asset
    index = {}
    for number, (url, (mime, data)) in enumerate(records.items()):
        filename = f"font-{number}"
        (cache / filename).write_bytes(data)
        index[url] = [mime, filename]
    (cache / "index.json").write_text(json.dumps(index), encoding="utf-8")
    print(f"{len(records)} ressources de typographie préparées sans redirection extérieure.")


def start_fixture(web_url, study_path, demo_typologies, denied_api):
    responses = {
        "/v1/auth/me": {
            "id": "client-recette-fictif", "role": "ACHETEUR",
            "fullName": "Client de recette", "email": "client@example.invalid", "kycStatus": "NON_SOUMIS",
        },
        "/v1/portal/dashboard": [],
        "/v1/portal/documents": [],
        "/v1/portal/kyc": {"kycStatus": "NON_SOUMIS", "latestDocument": None, "versoDocument": None},
        study_path: {"status": "available", "typologies": demo_typologies},
    }
    unexpected = []

    class Fixture(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/__ci_redirect":
                # Sonde contrôlée : aucun serveur de production ne reçoit cette requête.
                self.send_response(307)
                self.send_header("Location", f"https://{denied_api}/")
                self.end_headers()
                return
            if self.path not in responses:
                unexpected.append(urlsplit(self.path).path)
                self.send_error(404)
                return
            body = json.dumps(responses[self.path]).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", web_url)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, unexpected


def guard_env(api_url, report):
    return {
        **os.environ,
        "CI": "true",
        # Next ne lance pas ses rappels interactifs avec une politique
        # explicite en CI. Les dépendances sont déjà installées avec pnpm.
        "__NEXT_AGENT_UPGRADE": "security",
        "NODE_ENV": "production",
        "NODE_OPTIONS": f'--require="{NODE_GUARD.as_posix()}"',
        "CI_NETWORK_VIOLATIONS": str(report),
        "NEXT_PUBLIC_API_URL": api_url,
        "NEXT_PUBLIC_MARKET_STUDY_MODE": "true",
        "NEXT_PUBLIC_SURVEY_FUNNEL_ENABLED": "false",
        "NEXT_TELEMETRY_DISABLED": "1",
    }


def assert_no_node_traffic(report):
    if report.exists() and report.stat().st_size:
        raise RuntimeError(report.read_text(encoding="utf-8").strip())


def verify_node_guard(api_url, folder, denied_hosts):
    report = folder / "node-negative.log"
    source = """
    const [direct, redirect, guard] = process.argv.slice(1);
    // Failsafe indépendant pour cette sonde, y compris en recette Windows.
    const dns = require('node:dns');
    const lookup = dns.lookup;
    dns.lookup = function (host, ...args) {
      if (host !== '127.0.0.1') {
        process.exitCode = 1;
        throw new Error('Résolution réelle désactivée pour la sonde');
      }
      return lookup.call(this, host, ...args);
    };
    require(guard);
    (async () => {
      for (const url of [direct, redirect]) {
        try {
          await fetch(url);
          process.exitCode = 1;
        } catch { /* La preuve est contrôlée dans le fichier de refus. */ }
      }
    })();
    """
    env = guard_env(api_url, report)
    env.pop("NODE_OPTIONS")
    subprocess.run(
        ["node", "-e", source, f"https://{denied_hosts[0]}/", f"{api_url}/__ci_redirect", str(NODE_GUARD)],
        env=env, check=True, timeout=10,
    )
    lines = report.read_text(encoding="utf-8").splitlines()
    assert lines == [f"Node network denied: {json.dumps(host)}" for host in denied_hosts], lines
    print("Sonde Node attendue : connexion directe et redirection interdites avant ouverture de socket.")


def await_web(port, process):
    for _ in range(80):
        if process.poll() is not None:
            raise RuntimeError("Next.js s’est arrêté avant la recette.")
        connection = HTTPConnection("127.0.0.1", port, timeout=1)
        try:
            connection.request("GET", "/login")
            if connection.getresponse().status == 200:
                return
        except OSError:
            pass
        finally:
            connection.close()
        time.sleep(0.5)
    raise RuntimeError("Next.js n’est pas devenu accessible sur la boucle locale.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font-cache", type=Path, required=True)
    parser.add_argument("--prepare-fonts", action="store_true")
    parser.add_argument("--web-port", type=int, default=3000)
    parser.add_argument("--channel", help="Canal Playwright, pour la recette locale seulement.")
    args = parser.parse_args()
    if args.prepare_fonts:
        prepare_fonts(args.font_cache)
        return 0

    index = json.loads((args.font_cache / "index.json").read_text(encoding="utf-8"))
    fonts = {url: (mime, (args.font_cache / filename).read_bytes()) for url, (mime, filename) in index.items()}
    checks = runpy.run_path(str(ROOT / "scripts/responsive-overflow.py"))
    web_url = f"http://127.0.0.1:{args.web_port}"
    server, unexpected = start_fixture(
        web_url, checks["STUDY_PATH"], checks["DEMO_TYPOLOGIES"], checks["DENIED_HOSTS"][1],
    )
    with server, tempfile.TemporaryDirectory(prefix="terrasses-responsive-") as directory:
        folder = Path(directory)
        api_url = f"http://127.0.0.1:{server.server_port}"
        report = folder / "node-network.log"
        env = guard_env(api_url, report)
        try:
            verify_node_guard(api_url, folder, checks["DENIED_HOSTS"])
            subprocess.run(["node", str(NEXT), "build"], cwd=WEB, env=env, check=True)
            assert_no_node_traffic(report)
            with (folder / "web.log").open("w+", encoding="utf-8") as log:
                process = subprocess.Popen(
                    ["node", str(NEXT), "start", "-H", "127.0.0.1", "-p", str(args.web_port)],
                    cwd=WEB, env=env, stdout=log, stderr=subprocess.STDOUT,
                )
                try:
                    await_web(args.web_port, process)
                    result = checks["run_responsive"](web_url, api_url, fonts, args.channel)
                    if unexpected:
                        raise RuntimeError(f"Routes de fixture non prévues : {sorted(set(unexpected))}")
                    return result
                except Exception:
                    log.seek(0)
                    print(log.read())
                    raise
                finally:
                    if process.poll() is None:
                        process.terminate()
                    process.wait(timeout=10)
        finally:
            server.shutdown()
            assert_no_node_traffic(report)


if __name__ == "__main__":
    raise SystemExit(main())
