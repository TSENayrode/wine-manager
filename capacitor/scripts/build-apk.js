#!/usr/bin/env node
/*
 * Wine Manager — compile l’APK debug (nécessite android/ créé par « cap add android » et un JDK 21).
 * Usage : node scripts/build-apk.js
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const CAP_DIR = path.resolve(__dirname, "..");
const ANDROID_DIR = path.join(CAP_DIR, "android");

if (!fs.existsSync(ANDROID_DIR)) {
  console.error("android/ introuvable : lancez d’abord « npm run sync:web », « npm run add:android » puis « npm run sync ».");
  process.exit(1);
}
const isWin = process.platform === "win32";
const gradlew = path.join(ANDROID_DIR, isWin ? "gradlew.bat" : "gradlew");
const res = spawnSync(gradlew, ["assembleDebug", "--no-daemon"], { cwd: ANDROID_DIR, stdio: "inherit", shell: isWin });
if (res.error) { console.error("Exécution de gradlew impossible : " + res.error.message); process.exit(1); }
if (res.status !== 0) process.exit(res.status || 1);
const apk = path.join(ANDROID_DIR, "app", "build", "outputs", "apk", "debug", "app-debug.apk");
if (fs.existsSync(apk)) console.log("APK généré : " + apk);
else console.warn("Compilation terminée mais APK introuvable : " + apk);
