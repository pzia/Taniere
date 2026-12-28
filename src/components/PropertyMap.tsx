import { useEffect, useRef } from "react";
import L from "leaflet";
import type { Destination, Property } from "../shared/types";

interface PropertyMapProps {
  properties: Property[];
  destinations: Destination[];
}

export function PropertyMap({ properties, destinations }: PropertyMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!container.current || map.current) return;
    map.current = L.map(container.current, { zoomControl: true }).setView(
      [48.8566, 2.3522],
      12,
    );
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap contributors",
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !layer.current) return;
    layer.current.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    for (const property of properties) {
      const location = property.location;
      if (!location) continue;
      const point: L.LatLngExpression = [location.latitude, location.longitude];
      const marker = L.circleMarker(point, {
        radius: 10,
        color: property.status_color,
        weight: 3,
        fillColor: property.status_color,
        fillOpacity: 0.75,
      });
      marker.bindTooltip(`#${property.numeric_id} — ${property.address_label}`);
      marker.bindPopup(
        `<strong>#${property.numeric_id}</strong><br>${escapeHtml(property.address_label)}<br>${property.price_eur.toLocaleString("fr-FR")} €`,
      );
      marker.addTo(layer.current);
      if ((location.uncertainty_radius_m ?? 0) > 0) {
        L.circle(point, {
          radius: location.uncertainty_radius_m ?? 0,
          color: property.status_color,
          weight: 1,
          dashArray: "5 5",
          fillOpacity: 0.05,
        })
          .bindTooltip(`± ${location.uncertainty_radius_m} m`)
          .addTo(layer.current);
      }
      bounds.push(point);
    }
    for (const destination of destinations.filter(
      (item) =>
        item.active && item.latitude !== null && item.longitude !== null,
    )) {
      const point: L.LatLngExpression = [
        destination.latitude!,
        destination.longitude!,
      ];
      L.marker(point, {
        icon: L.divIcon({
          className: "destination-marker",
          html: `<span>${escapeHtml(destination.name)}</span>`,
          iconSize: [140, 32],
        }),
      }).addTo(layer.current);
      bounds.push(point);
    }
    if (bounds.length > 0)
      map.current.fitBounds(L.latLngBounds(bounds), {
        padding: [30, 30],
        maxZoom: 15,
      });
    setTimeout(() => map.current?.invalidateSize(), 0);
  }, [properties, destinations]);

  const withoutLocation = properties.filter(
    (property) => !property.location,
  ).length;
  return (
    <section className="map-panel" aria-label="Carte des biens filtrés">
      <div ref={container} className="map-canvas" />
      <p className="map-summary">
        {properties.length - withoutLocation} bien(s) cartographié(s) ·{" "}
        {withoutLocation} sans localisation ·{" "}
        {destinations.filter((item) => item.active).length} destination(s)
        active(s)
      </p>
    </section>
  );
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[character] ?? character,
  );
}
