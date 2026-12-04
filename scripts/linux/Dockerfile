# The Linux desktop `bun run linux` runs the dev app in: Ubuntu with Tauri's
# build dependencies (as CI installs them), Rust, Bun and Node, an X display
# (Xvfb) with a window manager, and a VNC server. Ubuntu's own fonts make the
# app's system-ui text look as it does on a real Ubuntu desktop.
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    TZ=Europe/London \
    DISPLAY=:99 \
    DBUS_SESSION_BUS_ADDRESS=unix:path=/tmp/dbus.sock

RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential curl wget file ca-certificates git rsync unzip pkg-config \
      libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libxdo-dev libssl-dev patchelf \
      xvfb x11-utils x11-xserver-utils x11vnc xfwm4 xdotool imagemagick dbus-x11 at-spi2-core \
      adwaita-icon-theme gnome-themes-extra \
      fonts-ubuntu fonts-noto-core fonts-noto-color-emoji fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:/root/.bun/bin:$PATH
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable

# Kept in step with packageManager in package.json by `bun run linux up`
ARG BUN_VERSION
RUN curl -fsSL https://bun.sh/install | bash -s "bun-v${BUN_VERSION}"

COPY desktop.sh /usr/local/bin/desktop.sh
CMD ["/usr/local/bin/desktop.sh"]
