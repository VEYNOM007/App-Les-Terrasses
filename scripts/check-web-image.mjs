import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Exécuter avec le USER de l'image, dans un conteneur de test sans réseau.
assert.equal(process.getuid(), 1000, "Le serveur doit tourner avec l'utilisateur node");

async function assets(directory, urlPrefix) {
  const files = [];

  async function visit(path, url) {
    const stat = await lstat(path);
    assert.ok(stat.isDirectory() || stat.isFile(), path);
    assert.equal(stat.uid, 0, path);
    assert.equal(stat.gid, 0, path);
    assert.equal(stat.mode & 0o7777, stat.isDirectory() ? 0o755 : 0o644, path);
    await assert.rejects(access(path, constants.W_OK), { code: "EACCES" }, path);

    if (stat.isDirectory()) {
      for (const name of await readdir(path)) {
        await visit(join(path, name), url + "/" + encodeURIComponent(name));
      }
    } else {
      files.push({ path, url });
    }
  }

  await visit(directory, urlPrefix);
  assert.ok(files.length > 0, directory + " ne contient aucun fichier");
  return files;
}

const publicFiles = await assets("/app/apps/web/public", "");
const staticFiles = await assets("/app/apps/web/.next/static", "/_next/static");
const origin = "http://127.0.0.1:3000";
const server = spawn(process.execPath, ["apps/web/server.js"], { stdio: "inherit" });

async function waitForServer(probe) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    assert.equal(server.exitCode, null, "Next.js s'est arrêté avant le test HTTP");
    try {
      await fetch(origin + probe, { method: "HEAD", signal: AbortSignal.timeout(1000) });
      return;
    } catch {
      await delay(250);
    }
  }
  assert.fail("Next.js ne répond pas sur son port local");
}

async function checkResponses(files, reportEach) {
  for (const { path, url } of files) {
    const response = await fetch(origin + url, {
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200, url);
    const body = Buffer.from(await response.arrayBuffer());
    assert.ok(body.equals(await readFile(path)), url + " ne renvoie pas le fichier attendu");
    if (reportEach) console.log("HTTP 200", url);
  }
}

try {
  await waitForServer(publicFiles[0].url);
  await checkResponses(publicFiles, true);
  await checkResponses(staticFiles, false);
  console.log(`Vérifiés : ${publicFiles.length} fichiers publics et ${staticFiles.length} fichiers statiques.`);
} finally {
  server.kill();
}
