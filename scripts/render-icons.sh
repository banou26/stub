#!/usr/bin/env sh
# Renders the manifest icons, Apple touch icon and favicon from public/icons/icon.svg.
# Needs rsvg-convert and ImageMagick 7, on NixOS:
#   nix shell nixpkgs#librsvg nixpkgs#imagemagick -c npm run icons:render
set -eu
cd "$(dirname "$0")/.."

for size in 192 512; do
  rsvg-convert -w "$size" -h "$size" public/icons/icon.svg -o "public/icons/icon-$size.png"
done

# iOS rounds the corners itself. Extend the ticket's background to the square edges.
rsvg-convert -w 180 -h 180 --background-color='#ff5c39' public/icons/icon.svg -o public/apple-touch-icon.png

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for size in 16 32 48; do
  rsvg-convert -w "$size" -h "$size" public/icons/icon.svg -o "$tmp/$size.png"
done
magick "$tmp/16.png" "$tmp/32.png" "$tmp/48.png" public/favicon.ico
