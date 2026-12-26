#!/usr/bin/env bash

# Flash pane indices as centred block overlays.
#
# Since tmux 3.8 `display-panes` became a pane mode, and any key while it is
# active is consumed by the mode (never forwarded to the pane). This helper
# replaces that indicator with non-modal floating panes: it draws each pane's
# index as a block or chip (the active one highlighted, the rest dimmed), then they
# disappear on their own, while all keys keep flowing to the pane underneath.
#
# The floats are driven by the sibling worker `pane-index-tag.sh` (one exec per
# pane); a rapid run of flashes repaints a tag in place rather than wiping and
# redrawing it (which would read as a flicker). This script only decides what to
# draw.
#
# Usage: pane-index-flash.sh [target]
#   target  Optional tmux target (window/pane) whose panes are overlaid.
#           Defaults to the current window.
#
# Usage: pane-index-flash.sh --clear
#   Kill overlay floats whose recorded geometry no longer matches the pane
#   under them (run from the window-layout-changed hook).
#
# vim:set sw=2:

function echo_err() {
  echo >&2 "$*"
}

set -euo pipefail # Safe, strict script execution

# Title prefix marking our transient overlay panes. The full title encodes the
# pane index and geometry, so a repeated flash can find and drive the very float
# already over a given pane instead of killing and recreating it.
readonly TAG_TITLE='@panetag'

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  echo_err "Usage: $0 [target]"
  echo_err
  echo_err "  Flash pane indices as centred overlays: a block, or a smaller chip"
  echo_err "  when a pane is too small for the full block."
  echo_err "  target: optional tmux target (pane/window), defaults to current."
  echo_err "  Inactive panes are dimmed unless @mycfg-pane-index-tags-show-inactive is false."
  exit 0
fi

# Internal `--clear` mode: drop overlay floats whose recorded geometry no longer
# matches the pane under them. A window layout change moves/resizes panes but
# leaves the floats in place, so this runs from the window-layout-changed hook.
# It keys on staleness rather than on "any layout change" on purpose: creating a
# float itself fires window-layout-changed, and a fresh tag matches the layout,
# so a tag is never killed by its own creation.
#
# Usage: pane-index-flash.sh --clear
if [[ "${1:-}" == "--clear" ]]; then
  panes="$(tmux list-panes -a -F $'#{pane_id}\t#{window_id}\t#{pane_index}\t#{pane_left}\t#{pane_top}\t#{pane_width}\t#{pane_height}\t#{pane_floating_flag}\t#{pane_title}' 2>/dev/null || true)"

  # Current geometry of every real (non-floating) pane, keyed by window + index.
  declare -A geom
  while IFS=$'\t' read -r _pane_id win_id pane_index pane_left pane_top pane_width pane_height pane_float _title; do
    if [[ -n "$win_id" && "$pane_float" != '1' ]]; then
      geom["$win_id|$pane_index"]="$pane_left|$pane_top|$pane_width|$pane_height"
    fi
  done <<< "$panes"

  # Kill each overlay whose recorded geometry differs from that pane's now.
  declare -a kills=()
  while IFS=$'\t' read -r pane_id win_id pane_index pane_left pane_top pane_width pane_height pane_float title; do
    [[ "$title" == "$TAG_TITLE"* ]] || continue
    key="${title#"$TAG_TITLE|"}"
    IFS='|' read -r k_win k_idx k_left k_top k_w k_h _k_layout _k_ver <<< "$key"
    if [[ "${geom["$k_win|$k_idx"]:-}" != "$k_left|$k_top|$k_w|$k_h" ]]; then
      if ((${#kills[@]})); then
        kills+=(';')
      fi
      kills+=(kill-pane -t "$pane_id")
    fi
  done <<< "$panes"

  if ((${#kills[@]})); then
    tmux "${kills[@]}"
  fi
  exit 0
fi

target="${1:-}"

tmux_target_args=()
if [[ -n "$target" ]]; then
  tmux_target_args=(-t "$target")
fi

# Absolute path to this script and its sibling worker, so a spawned float can
# run the worker even though the two live side by side.
case "${BASH_SOURCE[0]}" in
  /*) self_path="${BASH_SOURCE[0]}" ;;
  *)  self_path="$PWD/${BASH_SOURCE[0]}" ;;
esac
worker_path="${self_path%/*}/pane-index-tag.sh"

# Serialise concurrent flashes (rapid `-r` repeats launch `run-shell` in
# parallel), so the snapshot/create sequence below cannot interleave.
if command -v flock >/dev/null 2>&1; then
  exec 9>"${TMPDIR:-/tmp}/pane-index-flash.lock"
  flock 9
fi

# One read covering everything a flash needs: every pane on the server (with its
# window context) plus the colour, timing and toggle options.  Folding them into
# a single client round-trip keeps the flash fast, since each tmux invocation
# costs a fixed ~13ms.  Pane lines are tab-separated with the title LAST: the
# title is the only field that can be empty (or contain a tab), so keeping it
# last cannot shift the fixed fields before it.  The option values follow and are
# classified apart below.  The `@mycfg-...` show is last: `show -gv` on an unset
# option can error and abort the command list, and nothing follows it.
options_out="$(tmux \
  list-panes -a -F $'#{pane_id}\t#{window_id}\t#{window_active}\t#{window_zoomed_flag}\t#{pane_index}\t#{pane_active}\t#{pane_left}\t#{pane_top}\t#{pane_width}\t#{pane_height}\t#{pane_floating_flag}\t#{pane_title}' \; \
  show -gv display-panes-active-colour \; \
  show -gv display-panes-colour \; \
  show -gv display-panes-time \; \
  show -gv @mycfg-pane-index-tags-show-inactive 2>/dev/null || true)"

panes_all=''
declare -a opts=()
while IFS= read -r line; do
  if [[ "$line" == *$'\t'* ]]; then
    panes_all+="$line"$'\n'
  elif [[ -n "$line" ]]; then
    opts+=("$line")
  fi
done <<< "$options_out"

# opts[] order follows the shows above; the last is absent when its option is unset.
active_colour="${opts[0]:-red}"
inactive_colour="${opts[1]:-}"
duration_ms="${opts[2]:-1000}"
show_inactive="${opts[3]:-true}"

# Index the overlay panes already on screen by their title key, so a repeated
# flash drives them in place instead of recreating them; a leftover from an
# interrupted run, a moved tag, or a tag on a window we left is reaped at the
# end.  The active window is our default target.
declare -A existing_ids
active_window=''
while IFS=$'\t' read -r pane_id win_id win_active _win_zoomed _pane_index \
    _pane_active _pane_left _pane_top _pane_width _pane_height _pane_float pane_title; do
  if [[ "$pane_title" == "$TAG_TITLE"* ]]; then
    existing_ids["$pane_title"]="$pane_id"
  fi
  if [[ "$win_active" == "1" ]]; then
    active_window="$win_id"
  fi
done <<< "$panes_all"

# Which window we label.  `#{window_active}` is set in every session, so a
# server-wide scan is ambiguous on a multi-session server; resolve the window
# from an explicit target when given, else from the invoking client.
if [[ "$target" == @* ]]; then
  target_window="$target"
elif [[ -n "$target" ]]; then
  target_window="$(tmux display-message -p -t "$target" '#{window_id}' 2>/dev/null || true)"
else
  target_window="$(tmux display-message -p '#{window_id}' 2>/dev/null || true)"
  target_window="${target_window:-$active_window}"
fi

# Keys (titles) we keep this run; anything else tagged is killed at the end.
declare -A used_keys

# Map a tmux colour name to an ANSI background SGR code, setting the global
# `bg_sgr` (avoids a subshell per colour).
sgr_bg_set() {
  case "$1" in
    black)   bg_sgr=40 ;;
    red)     bg_sgr=41 ;;
    green)   bg_sgr=42 ;;
    yellow)  bg_sgr=43 ;;
    blue)    bg_sgr=44 ;;
    magenta) bg_sgr=45 ;;
    cyan)    bg_sgr=46 ;;
    white)   bg_sgr=47 ;;
    grey|gray) bg_sgr="48;5;244" ;;
    colour*) bg_sgr="48;5;${1#colour}" ;;
    theme*)  sgr_bg_set "${1#theme}" ;;
    *)       bg_sgr=41 ;;
  esac
}

# Reuse the display-panes colours, so the overlay matches the old indicator; a
# black/default inactive block would be invisible on most terminals, so fall
# back to a dim grey (an explicit colour is honoured as-is).
case "${inactive_colour:-}" in
  ''|black|default) inactive_colour='grey' ;;
esac
sgr_bg_set "${active_colour:-red}"; bg_active="$bg_sgr"
sgr_bg_set "$inactive_colour";      bg_inactive="$bg_sgr"

# Flash duration, in milliseconds (reuses display-panes-time); format it as
# seconds without spawning awk.
duration_ms="${duration_ms:-1000}"
# The overlay only needs a quick glance, so clear it twice as fast as tmux's
# own display-panes timeout would (the option itself is left untouched).
duration_ms=$(( duration_ms / 2 ))
printf -v sleep_secs '%d.%03d' "$((duration_ms / 1000))" "$((duration_ms % 1000))"

# Build every tmux action for this flash into one command list, so it costs a
# single client round-trip instead of one per pane.
declare -a tc=()
add_cmd() {
  if ((${#tc[@]})); then
    tc+=(';')
  fi
  tc+=("$@")
}

# Two passes: the active pane first, so the marker you are looking for lands
# before the inactive floats are created; then the inactive panes.
for want_active in 1 0; do
  while IFS=$'\t' read -r _pane_id win_id _win_active win_zoomed pane_index \
      pane_active pane_left pane_top pane_width pane_height pane_float _pane_title; do
    if [[ "$win_id" != "$target_window" || "$pane_float" == "1" ]]; then
      continue
    fi
    if [[ "$pane_active" != "$want_active" ]]; then
      continue
    fi

    # The active pane always gets a block; inactive panes only when the window is
    # not zoomed (only the active pane is visible) and the toggle allows them.
    if [[ "$pane_active" == "1" ]]; then
      role='a'
    else
      if [[ "$win_zoomed" == "1" || "$show_inactive" == "false" ]]; then
        continue
      fi
      role='i'
    fi

    # Pick the shape that fits the pane: a full block, or a one-row chip when the
    # pane is too small for it; skip a pane too small for even the digits.
    len=${#pane_index}
    if ((pane_width >= 6 * len && pane_height >= 5)); then
      layout='block'; block_w=$((6 * len)); block_h=5
    elif ((pane_width >= len)); then
      layout='line'; block_w=$len; block_h=1
    else
      continue
    fi
    pos_x=$((pane_left + (pane_width - block_w) / 2))
    pos_y=$((pane_top + (pane_height - block_h) / 2))

    # `|v4` marks the current scheme (layout is part of the key); a title without
    # it is not matched here and is reaped below, so a byte is never sent to a
    # float that is not reading input.
    key="$TAG_TITLE|$win_id|$pane_index|$pane_left|$pane_top|$pane_width|$pane_height|$layout|v4"
    used_keys["$key"]=1

    # Drive an on-screen block in place: one byte over its pty re-arms the idle
    # timer and, only when the role changed, repaints it. Otherwise create one.
    if [[ -n "${existing_ids[$key]:-}" ]]; then
      add_cmd send-keys -t "${existing_ids[$key]}" -l "$role"
      continue
    fi
    inner_cmd="'$worker_path' '$pane_index' '$bg_active' '$bg_inactive' '$sleep_secs' '$role' '$layout'"
    add_cmd new-pane -d -A -B none -T "$key" "${tmux_target_args[@]}" \
      -x "$block_w" -y "$block_h" -X "$pos_x" -Y "$pos_y" "$inner_cmd"
  done <<< "$panes_all"
done

# Kill any tagged overlay in THIS window whose key we did not place this run: a
# pane that closed, a layout that moved a tag, or a stray from an interrupted
# flash.  Tags in other windows are left alone -- they are invisible anyway, and
# letting them linger keeps returning to that window a cheap reuse.  These run
# last, after the new blocks are on screen.
for pane_title in "${!existing_ids[@]}"; do
  if [[ -n "${used_keys[$pane_title]:-}" ]]; then
    continue
  fi
  tag_window="${pane_title#"$TAG_TITLE|"}"
  tag_window="${tag_window%%|*}"
  if [[ "$tag_window" != "$target_window" ]]; then
    continue
  fi
  add_cmd kill-pane -t "${existing_ids[$pane_title]}"
done

if ((${#tc[@]})); then
  tmux "${tc[@]}"
fi
