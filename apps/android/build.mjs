import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const android = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(android, "../..");
const client = join(root, "apps/desktop-native");
const assets = join(client, "build/android-ui");
const cache = join(root, "build/android-tools");
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const tools = sdk ? join(sdk, "build-tools/36.0.0") : join(cache, "tools/android-16");
const platform = join(sdk ? join(sdk, "platforms") : join(cache, "platform"), "android-36/android.jar");
const jdk = process.env.JAVA_HOME || (existsSync(cache) && readdirSync(cache).find(dir => dir.startsWith("jdk17.")));
const bin = jdk ? join(resolve(cache, jdk), "bin") : "";
const origin = new URL(process.env.SIQ_API_ORIGIN ?? "https://involved.ir");
if (origin.protocol !== "https:" || origin.href !== origin.origin + "/") throw Error("Expected an HTTPS origin");
if (!existsSync(platform) || !existsSync(tools)) throw Error("Install SDK 36 and Build Tools 36.0.0 and set ANDROID_HOME");
const run = (file, args, cwd = root) => execFileSync(file, args, { cwd, stdio: "inherit" });
const java = (jar, ...args) => run(join(bin, "java"), ["-jar", join(tools, "lib", jar + ".jar"), ...args]);
const aapt = (...args) => run(join(tools, "aapt2"), args);
const release = join(root, "release/android");
mkdirSync(release, { recursive: true });
mkdirSync(cache, { recursive: true });
const work = mkdtempSync(join(cache, "apk-"));
const at = name => join(work, name);
for (const dir of ["classes", "dex", "res/drawable-nodpi"]) mkdirSync(at(dir), { recursive: true });

if (!process.argv.includes("--reuse-ui")) {
  process.env.SIQ_ANDROID = "1";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  run(process.execPath, ["node_modules/next/dist/bin/next", "build"], client);
}
if (!readFileSync(join(assets, "index.html"), "utf8").includes("siq-android-host")) throw Error("Wrong UI");
run(process.execPath, ["packages/shared/scripts/sync-public-assets.mjs", assets]);
const icons = join(root, "apps/web/public/icons");
cpSync(icons, join(assets, "icons"), { recursive: true });
cpSync(join(icons, "icon-192.png"), at("res/drawable-nodpi/launcher.png"));
cpSync(join(icons, "badge-96.png"), at("res/drawable-nodpi/badge.png"));

aapt("compile", "--dir", at("res"), "-o", at("res.zip"));
aapt("link", "-I", platform, "--manifest", join(android, "AndroidManifest.xml"), "--java", work,
  "-o", at("base.apk"), at("res.zip"));
writeFileSync(at("Config.java"), 'package ir.involved.siqord; final class Config { static final String ORIGIN = '
  + JSON.stringify(origin.origin) + '; }');
const sources = readdirSync(join(android, "src")).filter(name => name.endsWith(".java"));
run(join(bin, "javac"), ["-encoding", "UTF-8", "-source", "8", "-target", "8",
  "-bootclasspath", [join(tools, "core-lambda-stubs.jar"), platform].join(delimiter),
  "-d", at("classes"), at("ir/involved/siqord/R.java"), at("Config.java"), ...sources.map(name => join(android, "src", name))]);
run(join(bin, "jar"), ["cf", at("classes.jar"), "-C", at("classes"), "."]);
run(join(bin, "java"), ["-cp", join(tools, "lib/d8.jar"), "com.android.tools.r8.D8",
  "--lib", platform, "--min-api", "26", "--output", at("dex"), at("classes.jar")]);
// aapt2 normally skips folders beginning with an underscore, including Next's _next.
cpSync(assets, at("assets"), { recursive: true, filter: src => src !== join(assets, "cosmetics") });
run(join(bin, "jar"), ["uf", at("base.apk"), "-C", at("dex"), "classes.dex", "-C", work, "assets"]);
run(join(tools, "zipalign"), ["-f", "4", at("base.apk"), at("aligned.apk")]);

const custom = process.env.SIQ_ANDROID_KEYSTORE;
const key = custom ? resolve(custom) : join(cache, "debug.keystore");
const apk = join(release, custom ? "siqord.apk" : "siqord-debug.apk");
if (!custom && !existsSync(key)) {
  run(join(bin, "keytool"), ["-genkeypair", "-keystore", key, "-storepass", "android", "-keypass", "android",
    "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
    "-dname", "CN=Android Debug,O=Android,C=US"]);
}
java("apksigner", "sign", "--ks", key, "--ks-pass", custom ? "env:SIQ_ANDROID_STORE_PASS" : "pass:android",
  ...(custom ? ["--ks-key-alias", process.env.SIQ_ANDROID_ALIAS, "--key-pass", "env:SIQ_ANDROID_KEY_PASS"] : []),
  "--out", apk, at("aligned.apk"));
java("apksigner", "verify", "--verbose", apk);
run(join(tools, "zipalign"), ["-c", "4", apk]);
console.log(apk);
