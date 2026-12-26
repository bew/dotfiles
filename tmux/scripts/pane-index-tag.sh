#!/usr/bin/env bash

# Render a single pane-index tag inside a floating pane.
#
# This is the per-float worker: pane-index-flash.sh spawns one per overlay pane
# (N times a flash), and bash re-parses this file on every float start, so it is
# kept small -- the parse is part of the flash latency. It draws the tag once,
# then idles: the flash manager feeds single bytes over the pane's pty to re-arm
# the idle timer and, only when the active pane changes, repaint in place (an
# in-place repaint, never a clear or respawn, is what keeps a rapid run of
# flashes from flickering).
#
# Usage: pane-index-tag.sh <index> <sgr-active> <sgr-inactive> <secs> <a|i> <block|line>
#   index         pane index to draw, e.g. `2` or `10`
#   sgr-active    ANSI SGR background code for the active pane's tag
#   sgr-inactive  ANSI SGR background code for an inactive pane's tag
#   secs          idle seconds before the tag dismisses itself
#   a|i           whether this tag sits over the active pane
#   block|line    shape: a 5-row block, or a one-row chip
#
# vim:set sw=2:

set -euo pipefail # Safe, strict script execution

index="${1:?index required}"
sgr_active="${2:?active sgr required}"
sgr_inactive="${3:?inactive sgr required}"
duration="${4:?duration required}"
role="${5:-i}"
layout="${6:-block}"

# 5-row block font; '#' is a filled cell, ' ' an empty one. Sets the global
# `glyph_rows` rather than printing, so a payload costs no subshell.
glyph_rows=()
digit_rows() {
  case "$1" in
    0) glyph_rows=( '###' '# #' '# #' '# #' '###' ) ;;
    1) glyph_rows=( ' # ' '## ' ' # ' ' # ' '###' ) ;;
    2) glyph_rows=( '###' '  #' '###' '#  ' '###' ) ;;
    3) glyph_rows=( '###' '  #' '###' '  #' '###' ) ;;
    4) glyph_rows=( '# #' '# #' '###' '  #' '  #' ) ;;
    5) glyph_rows=( '###' '#  ' '###' '  #' '###' ) ;;
    6) glyph_rows=( '###' '#  ' '###' '# #' '###' ) ;;
    7) glyph_rows=( '###' '  #' '  #' '  #' '  #' ) ;;
    8) glyph_rows=( '###' '# #' '###' '# #' '###' ) ;;
    9) glyph_rows=( '###' '# #' '###' '  #' '###' ) ;;
    *) glyph_rows=( '   ' '   ' '   ' '   ' '   ' ) ;;
  esac
}

# Build the rendered payload for one index string in one background SGR code.
# `layout` picks the shape: `block` (5-row glyphs, 2 cols per font pixel) or
# `line` (a compact chip: just the digits, one row).
payload_for() {
  local sgr="$2" shape="${3:-block}"
  if [[ "$shape" == "line" ]]; then
    # Compact chip: draw the digits in the role colour as FOREGROUND with no
    # background -- a solid role-coloured background reads poorly at one row.
    local fg
    case "$sgr" in
      48\;5\;*) fg="38;5;${sgr#48;5;}" ;;
      4*)       fg="3${sgr#4}" ;;
      *)        fg="$sgr" ;;
    esac
    printf '\033[1;%sm%s\033[0m' "$fg" "$1"
    return
  fi
  local -a row_lines
  local d r c digit cell_filled cell_empty out
  cell_filled=$'\033['"$sgr"$'m  \033[0m'
  cell_empty='  '
  for ((r = 0; r < 5; r++)); do
    row_lines[r]=""
  done
  for ((d = 0; d < ${#index}; d++)); do
    digit="${index:d:1}"
    digit_rows "$digit"
    for ((r = 0; r < 5; r++)); do
      for ((c = 0; c < ${#glyph_rows[r]}; c++)); do
        if [[ "${glyph_rows[r]:c:1}" == '#' ]]; then
          row_lines[r]+="$cell_filled"
        else
          row_lines[r]+="$cell_empty"
        fi
      done
    done
  done
  out=""
  for ((r = 0; r < 5; r++)); do
    out+="${row_lines[r]}"
    if [[ "$r" -lt 4 ]]; then
      out+=$'\n'
    fi
  done
  printf '%s' "$out"
}

render() { printf '\033[H'; payload_for "$index" "$1" "$layout"; }

# Draw the tag before anything else: the float pane is already on screen, so
# this first paint is what closes the gap between the pane appearing and its
# number landing.
current="$sgr_active"
if [[ "$role" == 'i' ]]; then
  current="$sgr_inactive"
fi
render "$current"

# Read the pane's input without echo or line buffering, so the bytes the manager
# sends are controls, not echoed text. `stty` is an external fork, so it waits
# until after that first paint.
stty -echo -icanon 2>/dev/null || true

# A byte that does not change the role is a no-op. Reprinting identical cells
# makes tmux re-send them, which reads as a flash, so skip unchanged bytes.
while IFS= read -t "$duration" -r -n1 ch; do
  case "$ch" in
    a) next="$sgr_active" ;;
    i) next="$sgr_inactive" ;;
    *) continue ;;
  esac
  if [[ "$next" == "$current" ]]; then
    continue
  fi
  current="$next"
  render "$current"
done
exit 0
