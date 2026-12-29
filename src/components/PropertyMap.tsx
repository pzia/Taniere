import { useCallback, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import L from "leaflet";
import { accessibleStatusColor } from "../shared/colors";
import type { Destination, Property, Status } from "../shared/types";
import {
  MapKeyboardList,
  MapLegend,
  PropertyMapSummary,
} from "./PropertyMapSummary";

interface PropertyMapProps {
  properties: Property[];
  destinations: Destination[];
  statuses: Status[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}

export function PropertyMap({
  properties,
  destinations,
  statuses,
  selectedId,
  onSelect,
  onOpen,
}: PropertyMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef<Map<string, L.Marker>>(new Map());
  const activePopupRoot = useRef<Root | null>(null);
  const activePopupContent = useRef<HTMLElement | null>(null);
  const previousSelectedId = useRef(selectedId);
  const clearActivePopup = useCallback(() => {
    activePopupRoot.current?.unmount();
    activePopupRoot.current = null;
    activePopupContent.current = null;
  }, []);

  useEffect(() => {
    if (!container.current || map.current) return;
    const currentMarkers = markers.current;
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
      clearActivePopup();
      currentMarkers.clear();
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, [clearActivePopup]);

  useEffect(() => {
    if (!map.current || !layer.current) return;
    clearActivePopup();
    markers.current.clear();
    layer.current.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    for (const property of properties) {
      const location = property.location;
      if (!location) continue;
      const point: L.LatLngExpression = [location.latitude, location.longitude];
      const statusColor = accessibleStatusColor(property.status_color);
      const marker = L.marker(point, {
        icon: L.divIcon({
          className: "property-marker",
          html: `<span class="map-marker-dot" style="background-color:${statusColor};border-color:${statusColor}"></span>`,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        }),
        keyboard: false,
        title: `#${property.numeric_id} — ${property.address_label}`,
        alt: `Résumé de ${property.address_label}, statut ${property.status_label}`,
        riseOnHover: true,
      });
      const popupContent = document.createElement("div");
      marker.bindPopup(popupContent, {
        autoPan: false,
        closeButton: true,
        maxWidth: 360,
        minWidth: 260,
      });
      marker.on("click", () => onSelect(property.id));
      marker.on("popupopen", () => {
        clearActivePopup();
        const root = createRoot(popupContent);
        activePopupRoot.current = root;
        activePopupContent.current = popupContent;
        root.render(<PropertyMapSummary property={property} onOpen={onOpen} />);
        const popup = marker.getPopup()?.getElement();
        if (!popup) return;
        popup.tabIndex = -1;
        popup.setAttribute("aria-label", `Résumé de ${property.address_label}`);
        popup.onkeydown = (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          marker.closePopup();
          marker.getElement()?.focus();
        };
      });
      marker.on("popupclose", () => {
        if (activePopupContent.current !== popupContent) return;
        clearActivePopup();
      });
      marker.addTo(layer.current);
      const element = marker.getElement();
      if (element) {
        element.tabIndex = 0;
        element.dataset.propertyId = property.id;
        element.setAttribute("role", "button");
        element.setAttribute(
          "aria-label",
          `Afficher le résumé de ${property.address_label}, statut ${property.status_label}`,
        );
        element.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          onSelect(property.id);
          marker.openPopup();
          setTimeout(() => marker.getPopup()?.getElement()?.focus(), 0);
        });
      }
      markers.current.set(property.id, marker);
      if ((location.uncertainty_radius_m ?? 0) > 0) {
        L.circle(point, {
          radius: location.uncertainty_radius_m ?? 0,
          color: statusColor,
          weight: 1,
          dashArray: "5 5",
          fillOpacity: 0.05,
        })
          .bindTooltip(
            `Rayon d’incertitude : ± ${location.uncertainty_radius_m} m`,
          )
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
          iconSize: [140, 44],
          iconAnchor: [70, 22],
        }),
        keyboard: false,
      }).addTo(layer.current);
      bounds.push(point);
    }
    if (bounds.length > 0)
      map.current.fitBounds(L.latLngBounds(bounds), {
        padding: [30, 30],
        maxZoom: 15,
      });
    setTimeout(() => map.current?.invalidateSize(), 0);
  }, [properties, destinations, onOpen, onSelect, clearActivePopup]);

  useEffect(() => {
    const selectionChanged = previousSelectedId.current !== selectedId;
    previousSelectedId.current = selectedId;
    for (const [id, marker] of markers.current) {
      marker.getElement()?.classList.toggle("is-selected", id === selectedId);
    }
    if (!selectedId) return;
    const marker = markers.current.get(selectedId);
    marker?.openPopup();
    if (selectionChanged)
      setTimeout(() => marker?.getPopup()?.getElement()?.focus(), 0);
  }, [selectedId, properties]);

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
      <MapLegend statuses={statuses} />
      <MapKeyboardList
        properties={properties}
        selectedId={selectedId}
        onSelect={onSelect}
      />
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
