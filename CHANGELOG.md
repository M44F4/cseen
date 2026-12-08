# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/), and the project will follow [Semantic Versioning](https://semver.org/) once it reaches 1.0.

## 0.2.1 - 2026-12-08

- `problems()` and `check()` on `uml` now report a label that sits on the edge of a frame, as they already did for lane borders. A diagram that passed `check()` with 0.2.0 can throw now: the label was already on the edge, it just went unreported.
- The message for a label on a border, in `uml` and `sequence`, reads "a border crosses label" instead of "a column border crosses label".
- In a `uml` diagram, text of several lines is centred in its box. It used to sit higher by half a line for each line after the first.
- A frame round an actor is tall enough for the actor's name.
- A `uml` line that is routed round boxes no longer runs through the boxes at its own ends.
- A word with no free spot beside its line sits on the line, on a small patch of background that hides no other line and neither end of its own.
- In a wide `uml` diagram, a column holding two labelled lines between the same two nodes is wide enough for both labels.
- Once a `uml` diagram has a frame, every gap is wide enough for the padding of two frames and tall enough for a frame title.
- A narrow `uml` diagram that still has problems tries taller gaps and wider side margins and keeps the layout with the fewest problems, preferring any layout that fits 358 px to one that does not.

## 0.2.0 - 2026-12-06

- `cseen/uml`: use case, class, state and activity diagrams with the notation of UML, from one description. `uml(spec)` takes actors, use cases, classes with compartments and stereotypes, states, actions, decisions, start and end points, lanes, plain boxes and frames with a title tab, and lines with inheritance, composition, aggregation, open and solid arrows, dashes, words and multiplicities. `uml(spec, { narrow: true })` draws the same description for a phone, at most 358 px wide with text of 12 px. Lines go through no box, and the defaults of UML (a dashed line for a «keyword», a hollow triangle towards an interface, no head between an actor and a use case) apply unless you say otherwise.
- In a `uml` diagram, a line between two nodes of a frame stays inside the frame.
- `UmlEdge.role` colours a line and its head.
- `problems()` and `check()` on `uml` and `sequence`: every box, label or line that sits on another, every text wider than its box or leaving the diagram, and a narrow diagram that is too wide. `check()` throws; `problems()` returns the whole list.
- Nodes that are links: `href` on a diagram or sequence node and on a `uml` node. A linked node is one Tab stop with a readable name and a visible focus outline, however many pieces it is drawn as. A picture with links is a labelled group whose drawing is hidden from screen readers; one without links keeps its markup. Links work with `mount`, keep keyboard focus when it redraws, and an address such as `javascript:` is refused.
- `Sequence`: `extent()`, which includes the words of a message to itself; `opt`, `loop` and `alt` blocks; `narrow` for phones, which wraps words and puts alternate boxes on a second row; notes and messages are part of the same overlap check. Calls are drawn with a filled head and replies dashed with an open one.
- A `hud` or `hudPlane` in a picture that also has links stays readable to screen readers: only the drawing is hidden.
- The ground lattice of an orthographic camera is drawn as plain lines instead of a tiled pattern, which Firefox drew as blotches under a sheared view such as `iso`.
- Docs: the UML page shows each diagram next to its code, and the gallery has a UML section.
- Playground: a loop that never ends in a callback is stopped with a message instead of freezing the page in Firefox.
- `npm test` runs `test/*.test.ts`, so it works with Node 22 as well as newer versions.
- `hud(text, { anchor, pad })` and the `Hud` node: text pinned to a point of the frame, such as a caption in a corner. The camera, zoom and fit do not move it, it is drawn above the scene in the same `<svg>`, and `fadeIn`, `fadeOut`, `typeOn` and `tween` animate it.
- `hudPlane(svg | draw(W, H), { anchor, pad, dx, dy, size })` and the `HudPlane` class: a drawing pinned to the frame, like `hud` but for SVG. Give it SVG source or a `draw` function, or subclass `HudPlane` and override `draw` to redraw from `props` each frame, so a `tween` can drive them. Works in `renderStill` and `mount`.

## 0.1.0 - 2026-10-15

First public version.

- Core: scenes, parallel and perspective cameras, exact depth ordering, and cutting of faces that pierce each other (off by default, turn it on with `new Scene({ split: true })`)
- Shapes, text and code on planes, SVG on planes, a pen, arrows and pulses
- Animation: timeline with chapters, tweens, orbit controls, `mount` and `renderStill`
- Packs: `devices`, `ui`, `charts`, `waves`, `optics`, `math`, `flow` (layered, tree and force layouts, flowcharts, trees, sequence diagrams)
- Theming from up to three CSS variables
- Docs site with gallery, playground, guides and a generated API reference
- Playground security: the visitor's code runs in a sandboxed iframe (`sandbox="allow-scripts"`, opaque origin, a policy that closes the network), not on the site's page; code from a share link is shown but runs only when Run is pressed; a frame that stops answering is replaced; share links over 200 KB are refused
