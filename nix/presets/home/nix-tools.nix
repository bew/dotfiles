{ pkgsets, lib, mypkglib, ... }:

let
  inherit (pkgsets) stable bleedingedge;
in {
  home.packages = [
    # Nix tools
    (mypkglib.linkBins "some-nix-tools" {
      # TUI to browse the dependencies of a derivation (https://github.com/utdemir/nix-tree)
      nix-explore = "${lib.getExe stable.nix-tree}";
      # CLI to explain why 2 derivations differ (https://github.com/Gabriel439/nix-diff)
      nix-diff-drv = "${lib.getExe stable.nix-diff}";
    })
    stable.nixfmt # a standard Nix formatter

    # latest necessary to fix <https://github.com/maralorn/nix-output-monitor/issues/320>
    bleedingedge.nix-output-monitor # great build tracking ✨
  ];
}
