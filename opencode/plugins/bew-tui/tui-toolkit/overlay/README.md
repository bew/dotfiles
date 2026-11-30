# overlay

## Purpose
An element drawn over the host's surface rather than inside its layout: a box positioned against another element's box, constrained to the room left around it, and kept in step with that element for as long as its caller shows it.
Placement, constraint, and lifecycle are the whole of its job; what it holds and how it draws it belong to its caller.
It also ships the state a hover or click driven overlay needs, so callers spread handlers instead of reimplementing them.

## Responsibilities
- Placement: the maths that decides where the overlay goes and keeps it on screen.
- Anchoring: reading the anchored element's box through a ref the caller owns, so the overlay stays beside it.
- Sizing budget: offering the caller the cells and rows a placement leaves, and placing the size it returns.
- Drawing: mounting whatever the caller builds inside the placed box, so the overlay holds no content of its own.
- Visibility: hiding on request without discarding the caller's state.
- State: visibility, pinning, and the pointer events a hover-driven overlay needs, built once per widget.

## Architecture
`component.tsx` exports `Overlay`, which takes `when`, `anchorRef`, `side`, `body`, `size`, and `children`, and draws the caller's element at the box it decided for this placement.
`room.ts` decides which side of the anchor the overlay goes on and how many rows that side leaves; `position.ts` turns the anchor box, the chosen side, the overlay's size, and the terminal width into coordinates.
Both stay renderer-free, so the decision can be tested without a terminal.
`anchor.ts` reads the anchored element's box, and `state.ts` holds the state ladder.
`popup/` composes this overlay with a titled panel for callers that want the common case.

The overlay offers the caller a budget: the cells the terminal margins leave, and the rows the anchor's side leaves.
The caller's `size` turns that budget and its own body into a width and a height, which is where the panel's padding, cap, title, and close-control arithmetic lives.
It may also return a `signature`, an opaque tag the overlay compares from one placement to the next: the runtime applies a node's props when it creates it, so a caller folds what its element draws from props into that tag and gets a rebuilt element instead of a repainted one.
A size is expected to stay inside that budget; the overlay places it as given and only clamps the coordinates back into the area.

`createPopupState` owns whether an overlay shows and what pins it open, and `createTooltipState` adds the hover that opens it plus the handlers the caller spreads on its own renderable.
Each layer widens the one before: an overlay is visibility alone, a popup can be pinned, a tooltip opens on hover, so a click-driven overlay reuses the pinning half without faking a hover.
A widget builds its state once, in the plugin factory: the host recreates a slot subtree on its own schedule, and state created inside it dies with that subtree.
The overlay never sees the anchored element, only its box, so the caller spreads the state's mouse handlers onto the renderable itself and evaluates the state's `when` itself, passing the boolean to the overlay, plus its `close` only while `pinned` says a pin holds the overlay open.
A transient overlay therefore draws no close control, since the hover that opened it is what closes it, while a pinned one keeps the glyph that clears the pin.
That glyph, and the click swallowing that keeps a click inside the element from reaching what lies behind, belong to the panel the caller builds, not to the overlay.

A pin is an identity, not a flag: the caller gives rules that build a record of fields, merged in order with later fields winning, and the overlay is pinned while that record matches one it pinned before.
`pinPerSession` contributes the session the route shows, so leaving a session hides its overlay and keeps the pin, and returning brings the overlay back; off a session route, where there is nothing to key a pin on, the overlay stays transient.
A rule that yields nothing makes the overlay unpinnable, and an overlay given no rules at all states that it is only ever opened by its caller.
A widget with two overlays passes one state per overlay, so which overlay is open is which one is pinned, and closing it needs no separate bookkeeping.

A dismissal drops the hover that opened the overlay too, and the next entry counts as a fresh hover only once the pointer has really left, so an overlay closed by a click does not reappear under the pointer that closed it.

Placement draws the overlay on the side of its anchor the caller asks for, and on the side the anchor leaves the room for when the caller states none: `onTop` when the anchor sits in the lower half of the area, `onBottom` otherwise.
The side values name the edge of the anchor the overlay is placed at, so placing an overlay at the anchor's left or right edge later needs no renaming.
It is centred on the anchor, held inside a left and a right margin, and kept inside the area the overlay may occupy.

The caller passes a `body` builder rather than rows, because only the caller can re-pack its content: the overlay calls it with the cells the terminal margins leave and receives back a title, a row count, a requested width, and a function that draws the content.
The builder runs again whenever that width changes, so a narrowing terminal repacks the rows instead of leaving them wider than the element.
A builder that returns nothing gets the placeholder body: a centred `no data` note between blank rows.
The overlay hands that body, the budget, and the final coordinates to `size` and `children`, so the fill colour, the padding, and the close control are the caller's to choose.

A side that leaves less room than the body needs does not send the overlay to the other side of its anchor: the body is cut to that room and scrolls, so an open overlay stays where its caller put it.
The overlay keeps a minimum body regardless, so a side with almost no room overlaps the anchor rather than drawing an unreadable overlay.

The area is the host's main area, not the whole terminal: the host draws its own bottom bars inside the terminal, and the dimensions an overlay can read do not know about them.
The slot publishes no geometry, so the overlay measures the area through a zero-width box it stretches between the area's top and bottom edges, and reads that box from the renderer's frames the way it reads the anchor.
Until that box has been laid out once, the whole terminal stands in for the area.
`when` hides the overlay without unmounting it: while hidden it reads no anchor and builds no body, so showing it again measures the anchor afresh rather than flashing at the old spot.
The measuring box stays laid out while the overlay is hidden, so the area it reports is already current on the frame the overlay comes back.
Flipping `when` asks the renderer for that frame from inside the overlay, which covers a caller-supplied accessor that no state factory can observe.

The caller passes a ref that yields the anchored element's box, and it is read from the renderer's frame events, so a resize keeps the overlay beside the element it belongs to.
A ref that yields no box, because the element is not laid out yet or the host destroyed it, leaves the overlay undrawn.
A renderable reports the terminal origin until the frame that mounts or moves it has been laid out, so the overlay waits for the first frame after it mounts before placing itself.
An overlay that mounts while the pointer already rests on its anchor asks the renderer for that frame, since the event that opened it may be the last one the host repaints for.
Moving the overlay means rebuilding it, since the runtime applies a node's props when it creates that node, so consecutive moves are rate limited to one rebuild per interval; a delayed move is measured again when it runs, which places the overlay exactly once the anchor settles.
A caller whose element draws something new from props changes that `signature`, and the overlay rebuilds the element on the next placement it makes.
A terminal resize places the overlay again before the frame that lays the new size out, clamped into the shrunken terminal, so it is never painted against the screen it used to fit.
The body rows keep the width they were built for, so a row too wide for the shrunken overlay is truncated at its edge rather than running past it.

## Failure behaviour
- Out-of-range coordinates are clamped back into the area, and no placement error is thrown at the caller.
- A side with less room than the body needs cuts the overlay to that room and scrolls; an overlay that still cannot fit, which only happens when the room is smaller than its frame rows, is pulled inside the area and overlaps its anchor.
- An area that has not been measured yet leaves the whole terminal as the room a placement is made against.
- A builder that returns nothing shows the placeholder body instead of an empty overlay.
- An anchor that is not laid out yet, or that the host destroyed, leaves the overlay undrawn until it has a box again.

## Trade-offs
- Moving the overlay rebuilds it, because the runtime applies a node's props when it creates it, so a move costs the overlay's subtree and is rate limited.
- The caller owns the size, so the overlay only caps what it is offered; a caller that ignores the budget draws past the margins at its own risk.
- The overlay draws a zero-width box of its own to measure the area it overlays; it spans no cells, so it paints nothing and takes no click, but it is one more renderable per overlay.
- The vertical room is measured against the host's main area, while the horizontal margins are still kept inside the terminal width, which the area spans.
- The caller draws its own element, so what the overlay's `children` builds dies with the placement that mounted it, and an open overlay follows content changes without reusing dead nodes.
- A pin is kept for the life of the process, so a session pinned and never revisited leaves its entry behind; it is one short key per pinned identity.
