import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { EuropeData, EuropeSnapshot } from "./europe";

interface EuropeMapCallbacks {
  onCountry(id: string): void;
}

const BOUNDS = L.latLngBounds([34, -13], [72, 36]);

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const COLORS = {
  boundary: cssVar("--color-map-boundary"),
  highlight: cssVar("--color-map-highlight"),
  march: cssVar("--color-map-march"),
};

const OWNER_TOKENS = [
  "--color-friend",
  "--color-success",
  "--color-warning",
  "--color-accent",
  "--color-danger",
  "--color-route-shinkansen",
  "--color-route-rail",
  "--color-surface-3",
];

function hash(value: string): number {
  let result = 0;
  for (const char of value) result = (Math.imul(result, 31) + char.charCodeAt(0)) >>> 0;
  return result;
}

function ownerColor(owner: string, player: string): string {
  if (owner === player) return cssVar("--color-map-player");
  return cssVar(OWNER_TOKENS[hash(owner) % OWNER_TOKENS.length]);
}

export class EuropeMap {
  private readonly map: L.Map;
  private readonly data: EuropeData;
  private readonly callbacks: EuropeMapCallbacks;
  private layer: L.GeoJSON | null = null;
  private snap: EuropeSnapshot | null = null;
  private selected = "";

  constructor(elementId: string, data: EuropeData, callbacks: EuropeMapCallbacks) {
    this.data = data;
    this.callbacks = callbacks;
    this.map = L.map(elementId, {
      preferCanvas: true,
      zoomControl: true,
      attributionControl: true,
      minZoom: 3,
      maxZoom: 8,
      zoomSnap: 0.25,
      worldCopyJump: false,
      tapTolerance: 24,
      tapHold: false,
      touchZoom: true,
      bounceAtZoomLimits: false,
    });
    this.map.setView([51, 12], 4);
    L.control
      .attribution({ prefix: false })
      .addAttribution("Natural Earth / world-atlas")
      .addTo(this.map);
    this.buildLayer();
    this.map.fitBounds(BOUNDS, { padding: [12, 12] });
    window.visualViewport?.addEventListener("resize", () => this.resize());
  }

  private buildLayer(): void {
    const topology = this.data.topology as Topology<{ countries: GeometryCollection }>;
    const collection = feature(topology, topology.objects.countries);
    this.layer = L.geoJSON(collection as unknown as GeoJSON.GeoJsonObject, {
      style: (item) => this.styleOf(item as GeoJSON.Feature<GeoJSON.Geometry, { id?: string }>),
      onEachFeature: (item, layer) => {
        const id = (item as GeoJSON.Feature<GeoJSON.Geometry, { id?: string }>).properties?.id ?? "";
        layer.on("click", () => this.callbacks.onCountry(id));
        const meta = this.data.countries.find((country) => country.id === id);
        layer.bindTooltip(meta?.nameJa ?? id, { sticky: true, direction: "top" });
      },
    }).addTo(this.map);
  }

  private styleOf(item: GeoJSON.Feature<GeoJSON.Geometry, { id?: string }>): L.PathOptions {
    const id = item.properties?.id ?? "";
    const nation = this.snap?.nations.find((entry) => entry.id === id);
    const selected = id === this.selected;
    return {
      color: selected ? COLORS.highlight : COLORS.boundary,
      weight: selected ? 3.2 : 1,
      opacity: 0.95,
      fillColor: nation ? ownerColor(nation.owner, this.snap?.player ?? "") : cssVar("--color-map-neutral"),
      fillOpacity: selected ? 0.9 : 0.65,
      lineJoin: "round",
    };
  }

  update(snap: EuropeSnapshot, selected: string): void {
    this.snap = snap;
    this.selected = selected;
    this.layer?.eachLayer((layer) => {
      if (layer instanceof L.Path) {
        const path = layer as L.Path & { feature?: GeoJSON.Feature<GeoJSON.Geometry, { id?: string }> };
        if (path.feature) layer.setStyle(this.styleOf(path.feature));
      }
    });
  }

  resetView(): void {
    this.map.fitBounds(BOUNDS, { padding: [12, 12] });
  }

  focus(id: string): void {
    const meta = this.data.countries.find((country) => country.id === id);
    if (!meta) return;
    this.map.setView([meta.label[1], meta.label[0]], Math.max(this.map.getZoom(), 5));
  }

  resize(): void {
    this.map.invalidateSize();
  }

  invalidate(): void {
    this.map.invalidateSize();
    this.layer?.eachLayer((layer) => {
      if (layer instanceof L.Path) layer.redraw();
    });
  }
}
