set lazy # eval variable value lazily, on first need
set unstable # allow the (still-unstable) 'lists' setting below
set lists # enables the 'which' function used by 'just_exe'

# Use full path to exe if just isn't in $PATH, or 'just' otherwise
just_exe := if which("just") == "" { just_executable() } else { "just" }

CURRENT_HOME := ```
  CURRENT_HOME_NAME_PATH=./current-home-name

  if ! [[ -f "$CURRENT_HOME_NAME_PATH" ]]; then
    >&2 echo "!! Cannot use this action: File '$CURRENT_HOME_NAME_PATH' does not exist / is not readable"
    exit 1
  fi
  home_name=$(head -n1 "$CURRENT_HOME_NAME_PATH")
  >&2 echo ":: Current home name: $home_name (found in '$CURRENT_HOME_NAME_PATH')"
  >&2 echo # blank line

  echo "$home_name"
```

_default:
  @{{just_exe}} --list

# Eval any home (even for different system)
doeval-home NAME *ARGS:
  nix eval .#homeConfig."{{ NAME }}".activationPackage {{ ARGS }}

# Eval current home (useful to check without build)
reeval-home *ARGS:
  nix eval .#homeConfig."{{ CURRENT_HOME }}".activationPackage {{ ARGS }}

rebuild *ARGS:
  nix build .#homeConfig."{{ CURRENT_HOME }}".activationPackage {{ ARGS }}

# Build the current home config (monitored by `rom`) WITHOUT switching to it
rebuild-and-diff *ARGS:
  #!/usr/bin/env bash
  set -euo pipefail

  # Build the home activation package, monitored by `rom` unless disabled.
  installable='.#homeConfig."{{ CURRENT_HOME }}".activationPackage'
  if [[ -n "${NIX_NOT_ROM:-}${OPENCODE:-}" ]]; then
    nix build "$installable" {{ ARGS }}
  else
    rom build "$installable" -- {{ ARGS }}
  fi
  echo # blank line

  diff_tool=dix
  if ! command -v "$diff_tool" 2>/dev/null; then
    >&2 echo "ERROR: Cannot diff home, '$diff_tool' not in \$PATH"
    exit 1
  fi

  CURRENT_HOME_MANAGER_PATH="${XDG_STATE_HOME:-$HOME/.local/state}/nix/profiles/home-manager"
  BUILT_HOME_MANAGER_PATH="./result"

  DIFF_FILE="./.nix-lastBuild-homeDiff.txt"
  $diff_tool diff --color=always "$CURRENT_HOME_MANAGER_PATH" "$BUILT_HOME_MANAGER_PATH" | tee $DIFF_FILE
  # cleanup ANSI sequences from diff file
  # (depends on ansifilter & moreutils (for 'sponge'))
  ( ansifilter "$DIFF_FILE" || cat "$DIFF_FILE" ) | sponge "$DIFF_FILE"

# Build the current home config AND switch to it
reswitch *ARGS: (rebuild ARGS)
  cd {{ justfile_directory() }}
  ./result/activate
