# Toolchain for OpenCode's Rune web build (`packages/desktop/scripts/web.ps1`), for machines without Rust or
# PowerShell. `script/build.ts` passes the wasm-bindgen version upstream's Cargo.lock pins.
FROM rust:1-bookworm
ARG BINDGEN
RUN apt-get update && apt-get install -y --no-install-recommends nodejs curl ca-certificates libicu72 \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://github.com/PowerShell/PowerShell/releases/download/v7.5.4/powershell-7.5.4-linux-x64.tar.gz -o /tmp/pwsh.tgz \
 && mkdir -p /opt/pwsh && tar -xzf /tmp/pwsh.tgz -C /opt/pwsh && chmod +x /opt/pwsh/pwsh && ln -s /opt/pwsh/pwsh /usr/local/bin/pwsh \
 && rm /tmp/pwsh.tgz
# The channel upstream's rust-toolchain.toml pins, with the components it lists: rustup would otherwise try to
# install them at build time, as a user who cannot write the toolchain directory.
RUN rustup toolchain install 1.99.1 --profile minimal --component clippy,rustfmt \
 && rustup target add wasm32-unknown-unknown --toolchain 1.99.1 \
 && cargo +1.99.1 install wasm-bindgen-cli --version "$BINDGEN" --locked
