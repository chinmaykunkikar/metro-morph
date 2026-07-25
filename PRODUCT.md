# Product

## Register

brand

## Users

Two audiences, one surface. The first is a hiring manager or design-literate
stranger who lands on a link from a portfolio, gives it eight seconds, and
decides whether the person who made it can be trusted with visual work. The
second is the transit-map and philately crowd, who will check whether the line
colours are the real BMRCL hexes and whether the topology is right, and who
will not forgive an invented notation.

The job to be done: look at an Indian metro network and feel that geography
has been resolved into design, at a level of craft that reads as printed rather
than generated.

## Product Purpose

Recreate the geographic-to-schematic morph for Indian metro networks, built on
real OSM coordinates, real official line colours and real station conventions.
Bengaluru and Mumbai first, extensible to Delhi, Chennai, Kolkata, Hyderabad,
Kochi and Pune.

The settled state of each city is a commemorative postage stamp carrying the
octilinear schematic. The stamp is the exportable artefact and the thing that
goes on the portfolio; the animated transition is the door, not the product. If
a stamp is only good because you watched it assemble, it is not good.

Success: the exported artefact, opened cold with no context, is something worth
putting on a portfolio without explaining it.

## Brand Personality

Printed, civic, exact. The voice of a state printing works rather than a design
studio: specifications instead of adjectives, plate numbers instead of
taglines, philatelic condition terms instead of marketing copy. Nothing on the
surface should sound like it is selling itself.

Emotionally: the satisfaction of a mechanism engaging, and the particular
pleasure of a small precise object.

## Anti-references

- **The build this replaced.** A schematic floated in a rounded box in the
  middle of dead beige, at 30% of the viewport, with a debug toolbar visible
  and pill-shaped buttons underneath. Rejected on sight, correctly.
- **Data-viz register.** Thin strokes, default component library chrome,
  legends, tooltips, an axis. This is a poster, not a chart.
- **Cream-paper vintage philately.** Sepia, kraft, faux-aged parchment,
  distressed rubber-stamp textures, "collect them all" nostalgia. The
  references are mid-century India Post commemoratives and Vignelli, which are
  flat and saturated, not aged and brown.
- **Editorial-typographic.** Display serif plus small mono labels plus ruled
  separators plus monochrome restraint. Not this project's lane.
- **Shape-coded stations.** Mini Metro's circles, triangles and squares invent
  a notation no Indian metro map uses, which would break the real-data claim
  the whole pipeline exists to support. The Mini Metro read comes from flat
  saturated ground, heavy strokes, mitred 45 degree joints and a limited
  palette, not from the glyphs.

## Design Principles

1. **The register carries the transformation, not the node positions.** Both
   endpoints of the old morph lived in one visual language, so nothing appeared
   to move. Map, schematic and stamp must be three different visual worlds:
   basemap, stroke weight, type case, framing.
2. **Printed, not rendered.** Flat vector reads as generated. Misregistration,
   dot gain, paper grain, punched perforation and a real shadow are what make
   an artefact feel manufactured. Texture is structure here, not decoration.
3. **Every value on the surface is real or is honestly decorative.** Coordinates
   come from the OSM node bbox, colours from official artwork, station counts
   from the graph. The denomination is decoration and is allowed to be, because
   that is what a denomination is.
4. **The object breaks the frame.** Nothing centred inside a box. Off-square,
   off-centre, overlapping, cropped. Symmetry is what made the rejected build
   read as a widget.
5. **Legibility beats completeness at every scale.** 83 station glyphs on a 4cm
   stamp is a dash pattern. Draw what the register can hold and let the next
   register hold the rest.

## Accessibility & Inclusion

- WCAG 2.2 AA on all text. The dark field forces the check on the pale
  annotation type, which is the easiest thing to get wrong here.
- The schematic is never colour-only: interchanges and termini carry distinct
  glyphs and every terminus is named, so the network is readable without
  colour discrimination.
- Every SVG surface has a meaningful `role="img"` and `aria-label` naming the
  city and network, since the diagram itself is unreachable to a screen reader.
- `prefers-reduced-motion` lands directly on the settled stamp state with no
  transition. The stamp is the product, so the reduced-motion path is the
  primary path, not a degraded one.
