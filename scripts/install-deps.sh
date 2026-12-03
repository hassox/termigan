#!/usr/bin/env bash
set -euo pipefail

ROC_VERSION="0.1.0"
INSTALL_BIN_DIR="${HOME}/.local/bin"
CHECK_ONLY=0

if [ "${1:-}" = "--check" ]; then
    CHECK_ONLY=1
fi

export PATH="${INSTALL_BIN_DIR}:${PATH}"

find_chromium() {
    if [ -n "${CHROMIUM_BIN:-}" ] && [ -x "${CHROMIUM_BIN}" ]; then
        printf '%s\n' "${CHROMIUM_BIN}"
        return 0
    fi
    for candidate in google-chrome chromium chromium-browser; do
        if command -v "${candidate}" >/dev/null 2>&1; then
            command -v "${candidate}"
            return 0
        fi
    done
    return 1
}

roc_asset_name() {
    local os arch
    os="$(uname -s)"
    arch="$(uname -m)"
    case "${os}:${arch}" in
        Linux:x86_64) printf 'roc-linux_x86_64-%s.tar.gz\n' "${ROC_VERSION}" ;;
        Linux:aarch64|Linux:arm64) printf 'roc-linux_arm64-%s.tar.gz\n' "${ROC_VERSION}" ;;
        Darwin:arm64) printf 'roc-macos_apple_silicon-%s.tar.gz\n' "${ROC_VERSION}" ;;
        Darwin:x86_64) printf 'roc-macos_x86_64-%s.tar.gz\n' "${ROC_VERSION}" ;;
        *) return 1 ;;
    esac
}

install_roc() {
    local asset url tmp_dir roc_bin
    asset="$(roc_asset_name)" || {
        printf 'Unsupported platform for automatic Roc install: %s %s\n' "$(uname -s)" "$(uname -m)" >&2
        return 1
    }
    url="https://github.com/roc-lang/roc/releases/download/${ROC_VERSION}/${asset}"
    tmp_dir="$(mktemp -d)"
    trap 'rm -rf "${tmp_dir}"' RETURN
    printf 'Installing Roc %s from %s\n' "${ROC_VERSION}" "${url}"
    curl -fL "${url}" -o "${tmp_dir}/${asset}"
    tar -xzf "${tmp_dir}/${asset}" -C "${tmp_dir}"
    roc_bin="$(find "${tmp_dir}" -maxdepth 3 -type f -name roc | head -n 1)"
    if [ -z "${roc_bin}" ]; then
        printf 'Failed to locate roc binary inside %s\n' "${asset}" >&2
        return 1
    fi
    mkdir -p "${INSTALL_BIN_DIR}"
    install -m 0755 "${roc_bin}" "${INSTALL_BIN_DIR}/roc.tmp"
    mv -f "${INSTALL_BIN_DIR}/roc.tmp" "${INSTALL_BIN_DIR}/roc"
}

install_everystate() {
    if command -v npm >/dev/null 2>&1; then
        printf 'Installing everystate via npm\n'
        npm install -g everystate
        return 0
    fi
    if command -v cargo >/dev/null 2>&1; then
        printf 'Installing everystate via cargo\n'
        cargo install everystate
        return 0
    fi
    printf 'Cannot install everystate automatically: neither npm nor cargo is installed\n' >&2
    return 1
}

missing=()

if command -v roc >/dev/null 2>&1; then
    printf 'ok: roc (%s) -> %s\n' "$(roc --version | head -n 1)" "$(command -v roc)"
elif [ "${CHECK_ONLY}" -eq 1 ]; then
    missing+=("roc ${ROC_VERSION}")
else
    if command -v curl >/dev/null 2>&1 && command -v tar >/dev/null 2>&1; then
        install_roc
        printf 'ok: roc (%s) -> %s\n' "$(roc --version | head -n 1)" "$(command -v roc)"
    else
        missing+=("roc ${ROC_VERSION} (requires curl and tar)")
    fi
fi

if command -v everystate >/dev/null 2>&1; then
    printf 'ok: everystate (%s) -> %s\n' "$(everystate --version | head -n 1)" "$(command -v everystate)"
elif [ "${CHECK_ONLY}" -eq 1 ]; then
    missing+=("everystate")
else
    if install_everystate && command -v everystate >/dev/null 2>&1; then
        printf 'ok: everystate (%s) -> %s\n' "$(everystate --version | head -n 1)" "$(command -v everystate)"
    else
        missing+=("everystate")
    fi
fi

for tool in clang node python3; do
    if command -v "${tool}" >/dev/null 2>&1; then
        printf 'ok: %s -> %s\n' "${tool}" "$(command -v "${tool}")"
    else
        missing+=("${tool}")
    fi
done

if chrome_path="$(find_chromium)"; then
    printf 'ok: chromium -> %s\n' "${chrome_path}"
else
    missing+=("chromium (or google-chrome)")
fi

if [ "${#missing[@]}" -gt 0 ]; then
    printf '\nMissing required tools:\n' >&2
    for item in "${missing[@]}"; do
        printf '  - %s\n' "${item}" >&2
    done
    exit 1
fi

printf 'All required tools are ready.\n'
