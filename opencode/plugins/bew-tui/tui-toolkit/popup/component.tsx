/** @jsxImportSource @opentui/solid */
// Popup: the titled-panel overlay case, composed once so a widget states what
// it draws and where the popup hangs from, and nothing about placement or frame
// arithmetic.
//
// It composes the toolkit's two layers: `overlay/` decides where the box goes
// and when it is on screen, `panel/` decides what that box costs in cells and
// rows.

import type { ColorInput } from "@opentui/core";
import type { Accessor, JSX } from "solid-js";
import type { AnchorRef } from "../overlay/anchor";
import { Overlay } from "../overlay/component";
import type { Side } from "../overlay/room";
import type { ScrollMemory } from "../overlay/state";
import { Panel } from "../panel/component";
import { bodyWidthFor, panelBoxFor } from "../panel/metrics";

// What the caller's builder returns: the rows it packed for the cells it was
// given, and how to draw them.
export type PopupBody = {
  // Cells the content needs, its own chrome excluded; the popup narrows the
  // panel to it, never widening it past the cells the builder was given.
  readonly width: number;
  // Rows the content occupies, built for the width the builder was given.
  readonly bodyRows: number;
  // Draws the content, on the panel background.
  readonly renderContent: () => JSX.Element;
};

// Everything the popup needs to render.
export type PopupProps = {
  // Whether the popup is drawn at all; see `Overlay`'s `when`.
  readonly when?: boolean;
  // Ref for the element the popup points at.
  readonly anchorRef: AnchorRef;
  // Side of the anchor to draw the popup on; see `Overlay`'s `side`.
  readonly side?: Side;
  // Widest body the caller wants, in cells, padding excluded: the panel adds its
  // own padding and the terminal narrows both.
  readonly preferredBodyWidth: number;
  // Heading drawn in the panel's title band.
  readonly title?: string;
  // Builds the content for the cells its body may use: the caller's preference
  // held inside what the terminal leaves, so rows wrap to the panel instead of
  // running past it.
  // Called again whenever that width changes.
  // Returning nothing shows the panel's placeholder instead.
  readonly body: (contentWidth: number) => PopupBody | undefined;
  // Called when the caller clicks the panel's close control.
  // Without it the popup cannot be dismissed from the panel and shows no glyph.
  readonly onClose?: () => void;
  // Fill colour of the panel.
  // Defaults to the neutral panel grey.
  readonly background?: ColorInput;
  // Whether a click on the panel is stopped where it lands instead of rising to
  // the caller's ancestors.
  // Defaults to true.
  readonly swallowClicks?: boolean;
  // Cell where the panel's scroll sits, kept by the caller across the panel's
  // rebuilds. Left out, the panel keeps its own scroll.
  readonly scroll?: Accessor<ScrollMemory>;
};

// The popup places a titled panel beside the element its caller points at.
//
// It is the composition most callers want: the overlay's placement and
// visibility around the panel's frame, with the body contract narrowed to the
// rows a widget has to pack.
export function Popup(props: PopupProps) {
  // Cells the body may use: the caller's preference, held inside what the
  // terminal leaves once the panel has paid for its padding.
  const contentWidthFor = (maxWidth: number): number =>
    Math.min(props.preferredBodyWidth, bodyWidthFor(maxWidth));

  return (
    <Overlay
      when={props.when}
      anchorRef={props.anchorRef}
      side={props.side}
      body={(maxWidth) => {
        const contentWidth = contentWidthFor(maxWidth);
        const built = props.body(contentWidth);
        if (built === undefined) {
          return undefined;
        }
        return {
          width: built.width,
          title: props.title,
          bodyRows: built.bodyRows,
          renderContent: built.renderContent,
        };
      }}
      size={(body, budget) => {
        const box = panelBoxFor(
          { width: body.width, bodyRows: body.bodyRows, title: props.title },
          budget,
          props.onClose,
        );
        // The panel draws the close control from the props it was created with,
        // so gaining one has to rebuild it rather than repaint it.
        return { ...box, signature: props.onClose === undefined ? "bare" : "close" };
      }}
    >
      {({ width, height, body }) => (
        <Panel
          width={width}
          height={height}
          title={props.title}
          onClose={props.onClose}
          background={props.background}
          swallowClicks={props.swallowClicks}
          scroll={props.scroll}
        >
          {body.renderContent()}
        </Panel>
      )}
    </Overlay>
  );
}
