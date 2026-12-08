// Compila la app de Android (Trusted Web Activity) con @bubblewrap/core, sin preguntas.
// La corre «logbook.sh apk» dentro de un contenedor con JDK 17 y el SDK de Android (ver android/Dockerfile).
// Variables: URL_PUBLICA, APK_VERSION (número entero), APK_CLAVE (clave del almacén de llaves), APK_PAQUETE.
// Entrada/salida en /trabajo: firma/logbook.keystore (se crea la primera vez) y salida/{logbook.apk, app.json, assetlinks.json}.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { TwaManifest, TwaGenerator, ConsoleLog, Config, JdkHelper, AndroidSdkTools, GradleWrapper } from '@bubblewrap/core';

const URL_PUBLICA = String(process.env.URL_PUBLICA || 'https://logbook.ocloudev.lat').replace(/\/+$/, '');
const VERSION = Number(process.env.APK_VERSION || 1);
const CLAVE = process.env.APK_CLAVE;
const PAQUETE = process.env.APK_PAQUETE || 'lat.ocloudev.logbook';
const JDK = process.env.JAVA_HOME || '/opt/java/openjdk';
const SDK = process.env.ANDROID_HOME || '/opt/android-sdk';
const BASE = process.env.TRABAJO || '/trabajo';
const ALIAS = 'logbook';
if (!CLAVE || CLAVE.length < 12) throw new Error('Falta APK_CLAVE (12+ caracteres).');

const log = new ConsoleLog('apk');
const firma = path.join(BASE, 'firma', 'logbook.keystore');
const proyecto = path.join(BASE, 'proyecto');
const salida = path.join(BASE, 'salida');
fs.mkdirSync(path.dirname(firma), { recursive: true });
fs.mkdirSync(salida, { recursive: true });

// 1. Llave de firma: se crea una sola vez y se guarda con copia de seguridad (si se pierde, no se puede actualizar la app instalada)
if (!fs.existsSync(firma)) {
  log.info('Creando la llave de firma (solo la primera vez)…');
  execFileSync(path.join(JDK, 'bin', 'keytool'), ['-genkeypair', '-v', '-keystore', firma, '-alias', ALIAS, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000',
    '-storepass', CLAVE, '-keypass', CLAVE, '-dname', 'CN=Logbook, OU=Mantenimiento, O=Ocloudev, L=Valledupar, C=CO'], { stdio: 'inherit' });
}
const huella = execFileSync(path.join(JDK, 'bin', 'keytool'), ['-list', '-v', '-keystore', firma, '-alias', ALIAS, '-storepass', CLAVE]).toString()
  .match(/SHA256:\s*([0-9A-F:]{95})/)?.[1];
if (!huella) throw new Error('No se pudo leer la huella SHA-256 de la llave.');

// 2. Proyecto Android generado desde el manifiesto web publicado (nombre, íconos, colores)
const m = await TwaManifest.fromWebManifest(`${URL_PUBLICA}/manifest.webmanifest`);
m.packageId = PAQUETE;
m.name = 'Logbook';
m.launcherName = 'Logbook';
m.startUrl = `/?apk=${VERSION}`; // la web sabe qué versión del APK la abrió (aviso de actualización)
m.appVersionCode = VERSION;
m.appVersionName = `1.${VERSION}`;
m.enableNotifications = true; // avisos del celular con la app cerrada (delegación de notificaciones)
m.signingKey = { path: firma, alias: ALIAS };
m.fallbackType = 'customtabs';
m.fingerprints = [{ name: 'firma', value: huella }];
fs.rmSync(proyecto, { recursive: true, force: true });
await new TwaGenerator().createTwaProject(proyecto, m, log);
fs.writeFileSync(path.join(proyecto, 'twa-manifest.json'), JSON.stringify(m.toJson(), null, 2));

// 3. Compilar, alinear y firmar
const config = new Config(JDK, SDK);
const jdk = new JdkHelper(process, config);
const sdk = await AndroidSdkTools.create(process, config, jdk, log);
await new GradleWrapper(process, sdk, proyecto).assembleRelease();
const sinFirma = path.join(proyecto, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
const alineado = path.join(proyecto, 'alineado.apk');
await sdk.zipalign(sinFirma, alineado);
const apk = path.join(salida, 'logbook.apk');
await sdk.apksigner(firma, CLAVE, ALIAS, CLAVE, alineado, apk);

// 4. Lo que publica el servidor: el APK, su ficha y el Digital Asset Links (para abrir sin barra de dirección)
const tam = fs.statSync(apk).size;
fs.writeFileSync(path.join(salida, 'app.json'), JSON.stringify({ version: `1.${VERSION}`, versionCode: VERSION, fecha: new Date().toISOString().slice(0, 10),
  archivo: '/descargas/logbook.apk', tamano: `${(tam / 1048576).toFixed(1).replace('.', ',')} MB`, paquete: PAQUETE }, null, 2));
fs.writeFileSync(path.join(salida, 'assetlinks.json'), JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'],
  target: { namespace: 'android_app', package_name: PAQUETE, sha256_cert_fingerprints: [huella] } }], null, 2));
log.info(`Listo: logbook.apk ${(tam / 1048576).toFixed(1)} MB, versión 1.${VERSION}, huella ${huella}`);
