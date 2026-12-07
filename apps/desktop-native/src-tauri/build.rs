use std::env;
use std::fs;
use std::path::PathBuf;

fn build_rnnoise() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let rn_root = manifest_dir.join("vendor").join("rnnoise");
    let rn_inc = rn_root.join("include");
    let rn_src = rn_root.join("src");
    let rn_x86 = rn_src.join("x86");

    println!("cargo:rerun-if-changed=vendor/rnnoise");

    let target_arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap_or_default();
    let is_x86_64 = target_arch == "x86_64";

    let mut base = cc::Build::new();
    base.include(&rn_inc)
        .include(&rn_src)
        .define("USE_WEIGHTS_FILE", None)
        .define("RNNOISE_BUILD", None)
        .define("_CRT_SECURE_NO_WARNINGS", None)
        .static_crt(true)
        .opt_level(2)
        .warnings(false);

    for file in [
        "denoise.c",
        "rnn.c",
        "pitch.c",
        "kiss_fft.c",
        "celt_lpc.c",
        "nnet.c",
        "nnet_default.c",
        "parse_lpcnet_weights.c",
        "rnnoise_data.c",
        "rnnoise_tables.c",
    ] {
        base.file(rn_src.join(file));
    }

    if is_x86_64 {
        base.define("RNN_ENABLE_X86_RTCD", None)
            .define("CPU_INFO_BY_C", None)
            .file(rn_x86.join("x86cpu.c"))
            .file(rn_x86.join("x86_dnn_map.c"));
    }

    base.compile("siq_rnnoise_base");

    if is_x86_64 {
        let mut sse = cc::Build::new();
        sse.include(&rn_inc)
            .include(&rn_src)
            .define("USE_WEIGHTS_FILE", None)
            .define("RNNOISE_BUILD", None)
            .define("RNN_ENABLE_X86_RTCD", None)
            .define("__SSE4_1__", None)
            .define("_CRT_SECURE_NO_WARNINGS", None)
            .static_crt(true)
            .opt_level(2)
            .warnings(false)
            .file(rn_x86.join("nnet_sse4_1.c"));
        sse.compile("siq_rnnoise_sse41");

        let mut avx2 = cc::Build::new();
        avx2.include(&rn_inc)
            .include(&rn_src)
            .define("USE_WEIGHTS_FILE", None)
            .define("RNNOISE_BUILD", None)
            .define("RNN_ENABLE_X86_RTCD", None)
            .define("_CRT_SECURE_NO_WARNINGS", None)
            .flag_if_supported("/arch:AVX2")
            .flag_if_supported("-mavx2")
            .flag_if_supported("-mfma")
            .static_crt(true)
            .opt_level(2)
            .warnings(false)
            .file(rn_x86.join("nnet_avx2.c"));
        avx2.compile("siq_rnnoise_avx2");
    }
}

fn stage_ai_resources() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let res_dir = manifest_dir.join("resources");
    println!("cargo:rerun-if-changed=resources");

    let Ok(out_dir) = env::var("OUT_DIR") else {
        return;
    };
    // OUT_DIR is target/<profile>/build/<pkg-hash>/out — walk up 3 levels to target/<profile>
    let Some(profile_dir) = PathBuf::from(out_dir)
        .ancestors()
        .nth(3)
        .map(PathBuf::from)
    else {
        return;
    };

    for name in ["deep_filter_ladspa.dll", "rnnoise_weights.bin"] {
        let src = res_dir.join(name);
        if !src.exists() {
            continue;
        }
        let dst = profile_dir.join(name);
        let needs_copy = match (fs::metadata(&src), fs::metadata(&dst)) {
            (Ok(sm), Ok(dm)) => sm.len() != dm.len(),
            (Ok(_), Err(_)) => true,
            _ => false,
        };
        if needs_copy {
            let _ = fs::copy(&src, &dst);
        }
    }
}

fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        build_rnnoise();
        stage_ai_resources();
    }
    tauri_build::build()
}
