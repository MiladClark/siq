#!/usr/bin/env node
/**
 * Fetches & verifies the prebuilt native AI noise suppression assets for @siq/desktop-native:
 *  1. deep_filter_ladspa.dll — Official Rikorose/DeepFilterNet v0.5.6 Windows x64 LADSPA DLL
 *  2. rnnoise_weights.bin    — Official Xiph RNNoise v0.2 binary weights (model 0a8755f8...)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outArgIdx = args.indexOf("--out-dir");
const resDir =
  outArgIdx >= 0 && args[outArgIdx + 1]
    ? resolve(args[outArgIdx + 1])
    : resolve(here, "..", "src-tauri", "resources");
const vendorSrcDir = resolve(here, "..", "src-tauri", "vendor", "rnnoise", "src");
mkdirSync(resDir, { recursive: true });

const DF3_SHA256 = "f97e34275eb884b6076a96d261683d2a43c6b2d97ddf9e346bc06f7c8057eb04";
const RNNOISE_SHA256 = "1b99898350e75656c77d068162fea402afe51eff15dc751989b1e9f53b98bf91";
const RNNOISE_MODEL_HASH = "0a8755f8e2d834eff6a54714ecc7d75f9932e845df35f8b59bc52a7cfe6e8b37";

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex").toLowerCase();
}

async function downloadFile(url, dst) {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(180_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} downloading ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dst));
}

// 1. DeepFilterNet 3 DLL
const df3Dst = resolve(resDir, "deep_filter_ladspa.dll");
if (!args.includes("--rnnoise-only")) {
  if (!existsSync(df3Dst) || sha256File(df3Dst) !== DF3_SHA256) {
    const urls = [
      "https://github.com/Rikorose/DeepFilterNet/releases/download/v0.5.6/deep_filter_ladspa-0.5.6-x86_64-pc-windows-msvc.dll",
      "https://github.com/MiladClark/siq/releases/latest/download/deep_filter_ladspa.dll",
    ];
    let ok = false;
    for (const url of urls) {
      try {
        console.log(`Downloading DeepFilterNet 3 DLL from ${url}...`);
        await downloadFile(url, df3Dst);
        if (sha256File(df3Dst) === DF3_SHA256) {
          ok = true;
          break;
        }
        console.warn("SHA-256 mismatch on deep_filter_ladspa.dll, trying next mirror...");
      } catch (e) {
        console.warn(`Failed (${e.message}), trying next mirror...`);
      }
    }
    if (!ok) throw new Error("Failed to fetch verified deep_filter_ladspa.dll");
    console.log(`Verified ${df3Dst}`);
  } else {
    console.log(`Already verified: ${df3Dst}`);
  }
}

// 2. Xiph RNNoise v0.2 binary weights
const rnnDst = resolve(resDir, "rnnoise_weights.bin");
if (!existsSync(rnnDst) || sha256File(rnnDst) !== RNNOISE_SHA256) {
  let ok = false;
  // Fast path: already uploaded to GitHub Release (skipped when --force-build is passed)
  if (!args.includes("--force-build")) {
    try {
      const relUrl = "https://github.com/MiladClark/siq/releases/latest/download/rnnoise_weights.bin";
      console.log("Checking GitHub Release for rnnoise_weights.bin...");
      await downloadFile(relUrl, rnnDst);
      if (sha256File(rnnDst) === RNNOISE_SHA256) {
        ok = true;
      }
    } catch {
      // Fall back to building directly from official Xiph tarball
    }
  }

  if (!ok) {
    console.log("Building rnnoise_weights.bin from official Xiph RNNoise v0.2 model tarball...");
    const tmpDir = mkdtempSync(join(os.tmpdir(), "siq-rnnoise-"));
    try {
      const tgz = join(tmpDir, "rnnoise_data.tar.gz");
      const cachedTgz = join(os.tmpdir(), `rnnoise_data-${RNNOISE_MODEL_HASH}.tar.gz`);
      if (existsSync(cachedTgz)) {
        copyFileSync(cachedTgz, tgz);
      } else {
        await downloadFile(
          `https://media.xiph.org/rnnoise/models/rnnoise_data-${RNNOISE_MODEL_HASH}.tar.gz`,
          tgz
        );
      }
      execFileSync("tar", ["-xzf", tgz, "-C", tmpDir], { stdio: "inherit" });

      const dumperC = join(tmpDir, "dump_blob.c");
      writeFileSync(
        dumperC,
        `#include <stdio.h>
#include <string.h>
#include <stddef.h>
#include "nnet.h"
#include "arch.h"

#undef HAVE_CONFIG_H
#ifdef USE_WEIGHTS_FILE
#undef USE_WEIGHTS_FILE
#endif
#ifndef DUMP_BINARY_WEIGHTS
#define DUMP_BINARY_WEIGHTS
#endif
#include "rnnoise_data.c"

int main(int argc, char **argv) {
  const char *out_path = argc > 1 ? argv[1] : "rnnoise_weights.bin";
  FILE *f = fopen(out_path, "wb");
  if (!f) { perror("fopen"); return 1; }
  unsigned char zeros[WEIGHT_BLOCK_SIZE] = {0};
  for (int i = 0; rnnoise_arrays[i].name != NULL; i++) {
    WeightHead h;
    memset(&h, 0, sizeof(h));
    memcpy(h.head, "DNNw", 4);
    h.version = WEIGHT_BLOB_VERSION;
    h.type = rnnoise_arrays[i].type;
    h.size = rnnoise_arrays[i].size;
    h.block_size = (h.size + WEIGHT_BLOCK_SIZE - 1) / WEIGHT_BLOCK_SIZE * WEIGHT_BLOCK_SIZE;
    strncpy(h.name, rnnoise_arrays[i].name, sizeof(h.name) - 1);
    fwrite(&h, 1, WEIGHT_BLOCK_SIZE, f);
    fwrite(rnnoise_arrays[i].data, 1, (size_t)h.size, f);
    int pad = h.block_size - h.size;
    if (pad > 0) fwrite(zeros, 1, (size_t)pad, f);
  }
  fclose(f);
  return 0;
}
`
      );
      const dumperExe = join(tmpDir, "dump_blob.exe");
      const dataInc = join(tmpDir, "src");

      if (process.platform === "win32") {
        let compiled = false;
        try {
          execFileSync(
            "cl.exe",
            [
              "/nologo",
              "/O1",
              "/DDUMP_BINARY_WEIGHTS",
              `/I${dataInc}`,
              `/I${vendorSrcDir}`,
              dumperC,
              `/Fe:${dumperExe}`,
            ],
            { cwd: tmpDir, stdio: "inherit" }
          );
          compiled = true;
        } catch {
          const vswhere = "C:\\Program Files (x86)\\Microsoft Visual Studio\\Installer\\vswhere.exe";
          if (existsSync(vswhere)) {
            const vsPath = execFileSync(
              vswhere,
              [
                "-latest",
                "-products",
                "*",
                "-requires",
                "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
                "-property",
                "installationPath",
              ],
              { encoding: "utf8" }
            ).trim();
            const vcvars = join(vsPath, "VC", "Auxiliary", "Build", "vcvars64.bat");
            if (vsPath && existsSync(vcvars)) {
              // Write a dedicated .bat file so cmd.exe never mangles quoted paths with spaces
              const batPath = join(tmpDir, "build_blob.bat");
              writeFileSync(
                batPath,
                [
                  "@echo off",
                  `call "${vcvars}"`,
                  "if errorlevel 1 exit /b 1",
                  `cl.exe /nologo /O1 /DDUMP_BINARY_WEIGHTS /I"${dataInc}" /I"${vendorSrcDir}" "${dumperC}" /Fe:"${dumperExe}"`,
                ].join("\r\n") + "\r\n"
              );
              execFileSync("cmd.exe", ["/d", "/c", batPath], { cwd: tmpDir, stdio: "inherit" });
              compiled = true;
            }
          }
        }
        if (!compiled) {
          execFileSync(
            "gcc",
            ["-O1", "-DDUMP_BINARY_WEIGHTS", `-I${dataInc}`, `-I${vendorSrcDir}`, dumperC, "-o", dumperExe],
            { cwd: tmpDir, stdio: "inherit" }
          );
        }
      } else {
        execFileSync(
          "cc",
          ["-O1", "-DDUMP_BINARY_WEIGHTS", `-I${dataInc}`, `-I${vendorSrcDir}`, dumperC, "-o", dumperExe],
          { cwd: tmpDir, stdio: "inherit" }
        );
      }
      execFileSync(dumperExe, [rnnDst], { stdio: "inherit" });
      const actualHash = sha256File(rnnDst);
      if (actualHash !== RNNOISE_SHA256) {
        throw new Error(
          `rnnoise_weights.bin SHA-256 mismatch: expected ${RNNOISE_SHA256}, got ${actualHash}`
        );
      }
      ok = true;
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
  if (!ok) throw new Error("Failed to obtain rnnoise_weights.bin");
  console.log(`Verified ${rnnDst}`);
} else {
  console.log(`Already verified: ${rnnDst}`);
}
