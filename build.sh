#!/bin/sh
# Builds the installable zip in the project folder.
set -e
cd "$(dirname "$0")"
gnome-extensions pack --force \
    --extra-source=history.js \
    --extra-source=popup.js \
    --extra-source=snippets.js \
    --extra-source=thumbnail.js \
    --extra-source=LICENSE \
    .
