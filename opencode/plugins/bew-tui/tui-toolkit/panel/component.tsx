/** @jsxImportSource @opentui/solid */
// Panel: the drawn box a popup or tooltip shows.
//
// It draws only. Where it goes, how big it is, and whether it is on screen at
// all belong to the layer that places it.

import { usePlugin } from "@opencode/plugin/tui";
import type { ColorInput, MouseEvent } from "@opentui/core";
import { Show } from "solid-js";
import type { JSX } from "solid-js";
import { BODY_PADDING_X, panelFrameRows, panelHasHeader } from "./metrics";

// Glyph of the close control, drawn at the right end of the header band.
const CLOSE_GLYPH = "✕";

// Half-block glyph row that caps the top edge, filled on its lower half so the
// band meets the content below.
const TOP_CAP = "▄";

// Half-block glyph row that caps the bottom edge, filled on its upper half so
// the band meets the content above.
const BOTTOM_CAP = "▀";

// Spaces that pad the title text inside its inverted band, on each side.
const TITLE_PADDING = "   ";

// Everything the panel needs to draw itself.
export type PanelProps = {
  // Cells the panel spans, its padding included.
  readonly width: number;
  // Rows the panel spans, its caps and header band included.
  // The body scrolls when it needs more rows than this leaves.
  readonly height: number;
  // Heading for the header band, drawn centred above the content.
  readonly title?: string;
  // Called when the close glyph is clicked.
  // Without it the panel shows no close control and cannot be dismissed from
  // itself.
  // The runtime applies a node's props when it creates it, so a panel that gains
  // this prop has to come back rebuilt: the layer that places the panel carries
  // it in its placement, see `OverlaySize.signature`.
  readonly onClose?: () => void;
  // Fill colour of the panel.
  // Defaults to the neutral panel grey; callers pass one when the panel opens
  // over a surface that grey would blend into.
  readonly background?: ColorInput;
  // Whether a click on the panel is stopped where it lands instead of rising to
  // the caller's ancestors.
  // Defaults to true, which keeps the panel opaque to clicks meant for the host.
  readonly swallowClicks?: boolean;
  // The rows to draw, already built for the cells the body has.
  readonly children: JSX.Element;
};

// The panel box: half-block caps around a filled, scrolling body.
//
// The caps carry no background: the half-block glyph is drawn in the panel
// colour and the half it leaves free shows the terminal background.
// The body carries none either: the panel's own colour fills behind it.
export function Panel(props: PanelProps) {
  const tuiCtx = usePlugin();

  // Whether the panel spends a header band: a title or a close control is what
  // the band exists for.
  const hasHeader = (): boolean => panelHasHeader(props.title, props.onClose);

  // Rows the body may use: what the frame leaves of the height the placement
  // gave the panel.
  const bodyHeight = (): number => props.height - panelFrameRows(props.title, props.onClose);

  // Fill colour of the panel: the caller's, for a panel that must stand apart
  // from the surface it covers; the neutral panel grey otherwise.
  // The grey palette is optional at runtime, so a missing one falls back to the
  // terminal's named bright black instead of leaving the fill undefined.
  const panelColor = (): ColorInput =>
    props.background ?? tuiCtx.theme.hue.gray[600];
    props.background ?? tuiCtx.theme.hue.gray?.[600] ?? "brightBlack";

  // Close the panel on a left click; other buttons are left to the host.
  const handleClose = (event: MouseEvent): void => {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    props.onClose?.();
  };

  // Swallow left clicks over the panel so they do not fall through to whatever
  // sits under it; other buttons are left to the host.
  const swallowClick = (event: MouseEvent): void => {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
  };

  return (
    <box
      width={props.width}
      height={props.height}
      flexDirection="column"
      onMouseDown={props.swallowClicks === false ? undefined : swallowClick}
      onMouseUp={props.swallowClicks === false ? undefined : swallowClick}
    >
      <text fg={panelColor()} selectable={false} wrapMode="none">
        {TOP_CAP.repeat(props.width)}
      </text>
      <Show when={hasHeader()}>
        <box
          backgroundColor={panelColor()}
          flexDirection="row"
          paddingX={BODY_PADDING_X}
          flexShrink={0}
        >
          {/* Balances the close glyph so the title still centres. */}
          <box width={1} flexShrink={0} />
          <box flexDirection="row" justifyContent="center" flexGrow={1}>
            <Show when={props.title}>
              {(title) => (
                <text
                  fg={panelColor()}
                  bg={tuiCtx.theme.text.base}
                  selectable={false}
                  wrapMode="none"
                  truncate
                >
                  {`${TITLE_PADDING}${title()}${TITLE_PADDING}`}
                </text>
              )}
            </Show>
          </box>
          {/* The glyph sits in a cell of its own so the header row keeps its
              shape; the panel is rebuilt when its placement gains the control. */}
          <Show when={props.onClose !== undefined} fallback={<box width={1} flexShrink={0} />}>
            <text
              fg={tuiCtx.theme.text.muted}
              selectable={false}
              wrapMode="none"
              onMouseUp={handleClose}
            >
              {CLOSE_GLYPH}
            </text>
          </Show>
        </box>
      </Show>
      <box backgroundColor={panelColor()} flexDirection="column" flexGrow={1}>
        <scrollbox
          focusable={false}
          height={bodyHeight()}
          width="100%"
          scrollX={false}
          scrollY
          verticalScrollbarOptions={{ showArrows: false }}
        >
          <box flexDirection="column" paddingX={BODY_PADDING_X}>
            {props.children}
          </box>
        </scrollbox>
      </box>
      <text fg={panelColor()} selectable={false} wrapMode="none">
        {BOTTOM_CAP.repeat(props.width)}
      </text>
    </box>
  );
}
