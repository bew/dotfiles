{ pkgsets, lib, mypkglib, pkgs, kitConfigs, ... }:

let
  inherit (pkgsets) stable bleedingedge mypkgs;

  # NOTE: tentative at a global list of cli tools, referenced in other tools as needed..
  #
  # TODO: need to make a proper module, potentially at higher level than the home config?..
  #   (see comment above homeModules.withDefaults in </zsh/tool-configs.nix> for thoughts on bins deps propagation..)
  # FIXME: remove this! (but where to put that comment above??)
  cliPkgs = {
    fzf = mypkgs.fzf-bew;
    eza = mypkgs.eza-bew;
  };

in {
  imports = [
    ../../presets/home/cli-neovim.nix

    ../../presets/home/cli-direnv.nix
    ../../presets/home/cli-git-stuff.nix

    # FIXME: find a way to not have to import those here 🤔
    kitConfigs.zsh-bew.outputs.homeModules.withDefaults
    kitConfigs.tmux-bew.outputs.homeModules.withDefaults
  ];

  home.packages = [
    cliPkgs.eza # alternative ls, more colors!
    cliPkgs.fzf
    stable.bat
    stable.fd
    stable.jq
    stable.yq
    stable.sd # nicer sed for ~simple search/replace
    stable.ripgrep
    stable.tree
    stable.just
    (bleedingedge.leaf-markdown-viewer.overrideAttrs (prev: {
      # Patch `src` (instead of `patches`) so `cargoDeps` is vendored from the patched Cargo.lock too.
      src = stable.applyPatches {
        name = "${prev.pname}-${prev.version}-source";
        src = prev.src;
        patches = [
          (stable.fetchpatch {
            # Commit: fix: suspend with Ctrl-Z
            # PR: https://github.com/RivoLink/leaf/pull/355
            url = "https://patch-diff.githubusercontent.com/raw/RivoLink/leaf/pull/355.patch";
            hash = "sha256-b/XFMO02kS4xk41GGDGBid9Lb7FXdxmjt8Jqky894Rk=";
          })
        ];
      };
      cargoHash = "sha256-sWlY+vVwo1EWpqfmUdeRrRG+y4zzyubHnxm6QQoOsCk=";
    }))

    stable.eva # nice calculator

    stable.less

    stable.bats # Bash-based testing tool, useful everywhere
    stable.nushell # useful for simple scripting

    stable.yazi
    stable.ncdu
    stable.htop
    stable.tealdeer # tldr, examples for many programs (offline once DB cached)

    stable.entr # Run arbitrary commands when files change
    stable.tokei # Count your code, quickly.

    stable.units # gnu's unit converter, has MANY units (https://www.gnu.org/software/units/)
    # Best alias: units -1 --compact FROM-UNIT TO-UNIT

    # network tools
    (mypkglib.linkBins "doggo-as-dig" { dig = "${stable.doggo}/bin/doggo"; }) # nicer `dig`
    stable.xh # httpie but fasterrr
    stable.resterm # nice TUI REST HTTP client
  ];
}
