'use strict';
const http = require('http');
const MCV = '1.21.1';
let optBase;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const { makeZip } = require('./helpers');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-opti-'));

// "optifine.net" falso: página de descargas → página del archivo (con el enlace directo) → el .jar
const jarOk = path.join(tmp, 'ok.jar'); makeZip(jarOk, { 'optifine/Installer.class': 'CAFEBABE', 'optifine/Patcher.class': 'x' });
const jarBytes = fs.readFileSync(jarOk);
let mode = 'ok', hits = [];
const srv = http.createServer((req, res) => {
  hits.push(req.url);
  const send = (_code, b, ct = 'text/html') => { res.writeHead(200, { 'Content-Type': ct, 'Content-Length': Buffer.byteLength(b) }); res.end(b); };
  if (req.url === '/downloads') return send(200, `<table>
    <a href="https://optifine.net/adloadx?f=OptiFine_1.21.1_HD_U_J1.jar&amp;x=aa11">(Mirror)</a>
    <a href="http://adfoc.us/serve/sitelink/?id=1&url=http://optifine.net/adloadx?f=OptiFine_1.21.1_HD_U_J1.jar">Download</a>
    <a href="adloadx?f=preview_OptiFine_1.21.1_HD_U_J2_pre1.jar&x=bb22">(Mirror)</a>
    <a href="adloadx?f=OptiFine_1.21.1_HD_U_J1_pre3.jar&x=cc33">(Mirror)</a>
    <a href="adloadx?f=OptiFine_1.21.10_HD_U_J7.jar&x=dd44">(Mirror)</a>
    <a href="adloadx?f=OptiFine_1.20.1_HD_U_I6.jar&x=ee55">(Mirror)</a></table>`);
  if (req.url.startsWith('/adloadx?f=OptiFine_1.21.1_HD_U_J1.jar')) {
    if (mode === 'pagechange') return send(200, '<html>nada de enlaces aquí</html>');
    return send(200, `<td><a href='downloadx?f=OptiFine_1.21.1_HD_U_J1.jar&x=f47812fa11337c62da26e22ee051c9ca'>Download</a></td>`);
  }
  if (req.url.startsWith('/downloadx?f=OptiFine_1.21.1_HD_U_J1.jar')) {
    if (mode === 'html') return send(200, '<html>Página de anuncios, no un jar</html>');
    res.writeHead(200, { 'Content-Type': 'application/java-archive', 'Content-Length': jarBytes.length }); return res.end(jarBytes);
  }
  res.writeHead(404).end();
});
let of;
test.before(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  optBase = 'http://127.0.0.1:' + srv.address().port;
  process.env.AETHERIA_TEST_OPTIFINE_BASE = optBase;
  of = require('../src/main/core/optifine');
});
test.after(() => srv.close());

test('OptiFine oficial: elige la versión estable correcta, descarga y valida el .jar', async () => {
  let bytes = 0;
  const r = await of.downloadOfficial({ mcVersion: MCV, dir: path.join(tmp, 'c1'), onBytes: (b) => { bytes += b; } });
  assert.strictEqual(r.name, 'OptiFine_1.21.1_HD_U_J1.jar'); // no la preview, no 1.21.10, no 1.20.1
  assert.strictEqual(bytes, jarBytes.length); assert.ok(!r.cached);
  assert.deepStrictEqual(fs.readFileSync(r.file), jarBytes);
  hits = [];
  const r2 = await of.downloadOfficial({ mcVersion: MCV, dir: path.join(tmp, 'c1') });
  assert.ok(r2.cached && !hits.some((u) => u.startsWith('/downloadx')), 'la segunda vez usa la copia local');
});
test('OptiFine oficial: errores claros', async () => {
  mode = 'pagechange';
  await assert.rejects(of.downloadOfficial({ mcVersion: MCV, dir: path.join(tmp, 'c2') }), (e) => e.code === 'OPTIFINE_PAGE');
  mode = 'html';
  await assert.rejects(of.downloadOfficial({ mcVersion: MCV, dir: path.join(tmp, 'c3') }), /no es un OptiFine válido/);
  assert.ok(!fs.existsSync(path.join(tmp, 'c3', 'OptiFine_1.21.1_HD_U_J1.jar')), 'no deja basura');
  mode = 'ok';
  await assert.rejects(of.downloadOfficial({ mcVersion: '1.19.9', dir: path.join(tmp, 'c4') }), (e) => e.code === 'NO_OPTIFINE');
});
test('OptiFine: detecta compatibilidad leyendo la web oficial', async () => {
  const c = await of.check(MCV);
  assert.ok(c.available && c.stable && c.versions.includes('OptiFine_1.21.1_HD_U_J1.jar'));
  assert.strictEqual((await of.check('1.19.9')).available, false);
});

// ---- Instalación silenciosa: requiere un JDK para compilar OptiFines simulados (si no hay, se omite)
const hasJdk = (() => { try { return spawnSync('java', ['--list-modules'], { encoding: 'utf8' }).stdout.includes('jdk.compiler'); } catch { return false; } })();
const compile = (name, src) => {
  const d = path.join(tmp, 'src-' + name, 'optifine'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'Installer.java'), src);
  const out = path.join(tmp, 'out-' + name); fs.mkdirSync(out, { recursive: true });
  const r = spawnSync('java', ['-m', 'jdk.compiler/com.sun.tools.javac.Main', '-source', '17', '-target', '17', '-d', out, path.join(d, 'Installer.java')], { encoding: 'utf8' });
  assert.ok(fs.existsSync(path.join(out, 'optifine', 'Installer.class')), r.stderr);
  const jar = path.join(tmp, `OptiFine_1.21.1_${name}.jar`);
  makeZip(jar, { 'optifine/Installer.class': fs.readFileSync(path.join(out, 'optifine', 'Installer.class')) }, false);
  return jar;
};
test('instalación silenciosa: llama a doInstall, y maneja los fallos', { skip: !hasJdk && 'no hay JDK para compilar el OptiFine simulado' }, async () => {
  const good = compile('GOOD', 'package optifine; import java.io.File; import java.nio.file.*; public class Installer { public static void doInstall(File d) throws Exception { File v = new File(d, "versions/1.21.1-OptiFine_HD_U_J1"); v.mkdirs(); Files.write(new File(v, "1.21.1-OptiFine_HD_U_J1.json").toPath(), "{}".getBytes()); } }');
  const gd = path.join(tmp, 'gd'); fs.mkdirSync(gd);
  const r = await of.installSilent({ javaExe: 'java', jar: good, gameDir: gd, helperDir: path.join(tmp, 'helper') });
  assert.ok(r.ok, r.output);
  assert.deepStrictEqual(of.installed(gd, MCV), ['1.21.1-OptiFine_HD_U_J1']);
  const bad = compile('BAD', 'package optifine; import java.io.File; public class Installer { public static void doInstall(File d) throws Exception { throw new Exception("boom"); } }');
  const rb = await of.installSilent({ javaExe: 'java', jar: bad, gameDir: gd, helperDir: path.join(tmp, 'helper') });
  assert.ok(!rb.ok && rb.code === 2 && /boom/.test(rb.output));
  const nodo = compile('NODO', 'package optifine; public class Installer { public static void main(String[] a) {} }');
  const rn = await of.installSilent({ javaExe: 'java', jar: nodo, gameDir: gd, helperDir: path.join(tmp, 'helper') });
  assert.ok(!rn.ok && rn.code === 3 && /NO_DOINSTALL/.test(rn.output));
  const rj = await of.installSilent({ javaExe: path.join(tmp, 'no-existe-java'), jar: good, gameDir: gd, helperDir: path.join(tmp, 'helper') });
  assert.ok(!rj.ok);
});
