#!/usr/bin/env bash
# The `bun run linux` container's main process: an X display (:99, set in the
# Dockerfile) with a window manager, a session bus, and a VNC server on port
# 5900 (password "astro"). Runs until the container stops.
set -euo pipefail

rm -f /tmp/.X99-lock
Xvfb :99 -screen 0 2560x1600x24 -nolisten tcp &
for _ in $(seq 50); do xdpyinfo >/dev/null 2>&1 && break; sleep 0.1; done

dbus-daemon --session --address="$DBUS_SESSION_BUS_ADDRESS" --fork --nopidfile
xsetroot -solid '#3c3c3c'
xfwm4 --compositor=off &
mkdir -p /root/.vnc && x11vnc -storepasswd astro /root/.vnc/passwd >/dev/null
x11vnc -display :99 -forever -shared -rfbauth /root/.vnc/passwd -rfbport 5900 -quiet &

wait
