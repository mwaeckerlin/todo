FROM mwaeckerlin/very-base AS shared-browser
RUN $PKG_INSTALL rust cargo rust-wasm gcc g++ musl-dev pkgconf jq
WORKDIR /app
RUN $ALLOW_BUILD /app
COPY --chown=coder:coder Cargo.toml Cargo.lock ./
COPY --chown=coder:coder vendor vendor
COPY --chown=coder:coder src src
COPY --chown=coder:coder tests/markdown.rs tests/renderer.rs tests/
USER coder
ENV CARGO_BUILD_JOBS=2
RUN --mount=type=cache,target=/home/coder/.cargo,uid=101,gid=1001 \
    WBG="$(cargo metadata --locked --format-version 1 | jq -r '.packages[] | select(.name == "wasm-bindgen") | .version')" && \
    test -n "$WBG" && cargo install wasm-bindgen-cli --locked --version "$WBG" --root /home/coder/tools && \
    cargo build --locked --release -p mrw-ui --target wasm32-unknown-unknown && \
    /home/coder/tools/bin/wasm-bindgen --target web --out-dir /app/pkg target/wasm32-unknown-unknown/release/mrw_ui.wasm && \
    ASSETS="$(cargo metadata --locked --format-version 1 | jq -r '.packages[] | select(.name == "mrw-assets") | .manifest_path')" && \
    TREE="$(cargo metadata --locked --format-version 1 | jq -r '.packages[] | select(.name == "mrw-tree") | .manifest_path')" && \
    mkdir /app/ui-assets && cp "$(dirname "$ASSETS")/tree-theme.css" "$(dirname "$ASSETS")"/react-*.tsx "$(dirname "$ASSETS")"/browser-*.ts /app/ui-assets/ && \
    cp -r "$(dirname "$TREE")/renderer" /app/tree-code

FROM mwaeckerlin/nodejs-build AS frontend
COPY --chown=coder:coder package.json package-lock.json ./
COPY --chown=coder:coder frontend/package.json frontend/package.json
USER coder
RUN test "$(id -u coder)" = 101 && test "$(id -g coder)" = 1001
RUN --mount=type=cache,target=/home/coder/.npm,uid=101,gid=1001 npm ci
COPY --chown=coder:coder frontend frontend
COPY --chown=coder:coder scripts/prepare-renderer.mjs scripts/library-assets.mjs scripts/
COPY --from=shared-browser --chown=coder:coder /app/pkg frontend/public/pkg
COPY --from=shared-browser --chown=coder:coder /app/ui-assets /app/ui-assets
COPY --from=shared-browser --chown=coder:coder /app/tree-code /app/tree-code
RUN MRW_UI_ASSETS=/app/ui-assets MRW_TREE_CODE=/app/tree-code node scripts/prepare-renderer.mjs
RUN NODE_ENV=production npm run build -w @mwaeckerlin/todo-ui

FROM mwaeckerlin/very-base AS backend
RUN $PKG_INSTALL rust cargo gcc g++ musl-dev pkgconf
WORKDIR /app
RUN $ALLOW_BUILD /app
COPY --chown=coder:coder Cargo.toml Cargo.lock ./
COPY --chown=coder:coder vendor vendor
USER coder
# Cargo reads the package targets before it downloads; empty stand-ins let the download depend on the manifests alone.
RUN mkdir -p src tests && touch src/lib.rs src/main.rs tests/markdown.rs tests/renderer.rs
RUN --mount=type=cache,target=/home/coder/.cargo,uid=101,gid=1001 cargo fetch --locked
COPY --chown=coder:coder src src
COPY --chown=coder:coder tests/markdown.rs tests/renderer.rs tests/
COPY --chown=coder:coder tests/fixtures tests/fixtures
COPY --chown=coder:coder frontend/src/locales frontend/src/locales
COPY --from=frontend --chown=coder:coder /app/frontend/dist frontend/dist
ENV CARGO_BUILD_JOBS=2
RUN --mount=type=cache,target=/home/coder/.cargo,uid=101,gid=1001 --mount=type=cache,target=/app/target,uid=101,gid=1001 TARGET=$(rustc -vV | sed -n 's/host: //p') && RUSTFLAGS="-C target-feature=+crt-static" cargo build --release --locked --target "$TARGET" && cp "target/$TARGET/release/todo" /app/todo

FROM mwaeckerlin/scratch
ENV CONTAINERNAME="todo" RUST_LOG="info"
WORKDIR /app
EXPOSE 8080
COPY licenses /usr/share/licenses/todo/
COPY --from=shared-browser /app/tree-code/fonts/LICENSE /usr/share/licenses/todo/NotoSans-OFL.txt
COPY --from=backend /app/todo /usr/bin/todo
ENTRYPOINT ["/usr/bin/todo"]
